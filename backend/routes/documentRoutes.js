const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');
const upload = require('../middleware/uploadMiddleware');

const router = express.Router();

const uploadDir = path.join(__dirname, '../uploads');
const RESOLVED_UPLOAD_DIR = path.resolve(uploadDir);

const MIME_BY_EXT = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

function parsePositiveIntId(raw) {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function resolveStoredFilePath(fileName) {
  if (typeof fileName !== 'string' || !fileName.trim()) {
    return null;
  }
  const safeFileName = path.basename(fileName.trim());
  if (!safeFileName || safeFileName === '.' || safeFileName === '..') {
    return null;
  }
  const resolvedPath = path.resolve(RESOLVED_UPLOAD_DIR, safeFileName);
  if (!resolvedPath.startsWith(RESOLVED_UPLOAD_DIR + path.sep)) {
    return null;
  }
  return { safeFileName, resolvedPath };
}

function isExistingFile(resolvedPath) {
  if (!resolvedPath) return false;
  try {
    return fs.statSync(resolvedPath).isFile();
  } catch {
    return false;
  }
}

function removeUploadedFileSafely(filePath) {
  if (!filePath) return;
  try {
    const resolved = path.resolve(filePath);
    if (resolved.startsWith(RESOLVED_UPLOAD_DIR + path.sep) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore cleanup failure
  }
}

let personalDocColumnsCache = null;
async function getPersonalDocColumns() {
  if (db.isMockMode()) {
    return new Set(['file_size', 'mime_type']);
  }
  if (personalDocColumnsCache) {
    return personalDocColumnsCache;
  }
  try {
    const [cols] = await db.query('SHOW COLUMNS FROM personal_documents');
    const colSet = new Set(cols.map((c) => String(c.Field || '').toLowerCase()));
    personalDocColumnsCache = colSet;
    return colSet;
  } catch {
    return null;
  }
}

// Wrap Multer to return clean 400 errors on invalid file types or oversized files
const handleDocumentUpload = (req, res, next) => {
  upload.single('document')(req, res, (err) => {
    if (err) {
      removeUploadedFileSafely(req.file?.path);
      return res.status(400).json({
        message: err.message || 'Invalid document upload.'
      });
    }
    next();
  });
};

// Upload Personal Document
router.post('/upload', verifyToken, handleDocumentUpload, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const rawDocName = body.document_name !== undefined ? body.document_name : req.file?.originalname;
    const rawDocType = body.document_type;

    if (rawDocName !== undefined && typeof rawDocName !== 'string') {
      removeUploadedFileSafely(req.file?.path);
      return res.status(400).json({
        message: 'Document name must be a valid string.'
      });
    }
    if (rawDocType !== undefined && rawDocType !== null && typeof rawDocType !== 'string') {
      removeUploadedFileSafely(req.file?.path);
      return res.status(400).json({
        message: 'Document type must be a valid string.'
      });
    }

    const document_name = String(rawDocName || '').trim();
    const document_type = String(rawDocType || '').trim();

    if (!document_name || !req.file) {
      removeUploadedFileSafely(req.file?.path);
      return res.status(400).json({
        message: 'Document name and file are required.'
      });
    }

    if (document_name.length > 255) {
      removeUploadedFileSafely(req.file.path);
      return res.status(400).json({
        message: 'Document name must be 255 characters or fewer.'
      });
    }

    if (document_type.length > 100) {
      removeUploadedFileSafely(req.file.path);
      return res.status(400).json({
        message: 'Document type must be 100 characters or fewer.'
      });
    }

    if (Number(req.file.size) <= 0) {
      removeUploadedFileSafely(req.file.path);
      return res.status(400).json({
        message: 'Uploaded file cannot be empty.'
      });
    }

    const cols = await getPersonalDocColumns();
    const insertExtended = !cols || (cols.has('file_size') && cols.has('mime_type'));

    let result;
    if (insertExtended) {
      try {
        [result] = await db.query(
          `INSERT INTO personal_documents
          (user_id, document_name, document_type, file_name, file_path, file_size, mime_type)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            req.user.id,
            document_name,
            document_type || null,
            req.file.filename,
            `uploads/${req.file.filename}`,
            req.file.size,
            req.file.mimetype
          ]
        );
      } catch (insertErr) {
        if (insertErr && insertErr.code === 'ER_BAD_FIELD_ERROR') {
          personalDocColumnsCache = null;
          [result] = await db.query(
            `INSERT INTO personal_documents
            (user_id, document_name, document_type, file_name, file_path)
            VALUES (?, ?, ?, ?, ?)`,
            [
              req.user.id,
              document_name,
              document_type || null,
              req.file.filename,
              `uploads/${req.file.filename}`,
            ]
          );
        } else {
          throw insertErr;
        }
      }
    } else {
      [result] = await db.query(
        `INSERT INTO personal_documents
        (user_id, document_name, document_type, file_name, file_path)
        VALUES (?, ?, ?, ?, ?)`,
        [
          req.user.id,
          document_name,
          document_type || null,
          req.file.filename,
          `uploads/${req.file.filename}`,
        ]
      );
    }

    return res.status(201).json({
      message: 'Document uploaded successfully!',
      documentId: result.insertId,
      fileName: req.file.filename,
      document: {
        id: result.insertId,
        document_name,
        document_type: document_type || null,
        file_name: req.file.filename,
        file_size: req.file.size,
        mime_type: req.file.mimetype,
        file_exists: true,
        uploaded_at: new Date().toISOString()
      }
    });
  } catch (error) {
    removeUploadedFileSafely(req.file?.path);
    console.error('Document upload error:', error.message);
    return res.status(500).json({
      message: 'Document upload failed.'
    });
  }
});

// Get All Personal Documents for Logged-in User
router.get('/', verifyToken, async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT *
       FROM personal_documents
       WHERE user_id = ?
       ORDER BY uploaded_at DESC`,
      [req.user.id]
    );

    const documents = rows.map((doc) => {
      const resolved = resolveStoredFilePath(doc.file_name);
      const fileExists = resolved ? isExistingFile(resolved.resolvedPath) : false;

      return {
        id: doc.id,
        document_name: doc.document_name,
        document_type: doc.document_type ?? null,
        file_name: doc.file_name,
        file_path: doc.file_path,
        file_size: doc.file_size ?? null,
        mime_type: doc.mime_type || MIME_BY_EXT[path.extname(doc.file_name || '').toLowerCase()] || null,
        file_exists: fileExists,
        uploaded_at: doc.uploaded_at ?? null,
      };
    });

    return res.status(200).json({
      message: 'Documents retrieved successfully!',
      documents
    });
  } catch (error) {
    console.error('Get documents error:', error.message);
    return res.status(500).json({
      message: 'Failed to retrieve documents.'
    });
  }
});

// Securely View or Download a Personal Document (Ownership Verified)
router.get('/:id/download', verifyToken, async (req, res) => {
  try {
    const documentId = parsePositiveIntId(req.params.id);
    if (!documentId) {
      return res.status(400).json({
        message: 'Invalid document ID.'
      });
    }

    const [documents] = await db.query(
      `SELECT *
       FROM personal_documents
       WHERE id = ?`,
      [documentId]
    );

    if (documents.length === 0) {
      return res.status(404).json({
        message: 'Document not found.'
      });
    }

    const doc = documents[0];
    if (Number(doc.user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Access denied. You do not own this document.'
      });
    }

    const resolved = resolveStoredFilePath(doc.file_name);
    if (!resolved || !isExistingFile(resolved.resolvedPath)) {
      return res.status(404).json({
        message: 'Document file is missing from storage.'
      });
    }

    const ext = path.extname(resolved.safeFileName);
    const baseDocName = String(doc.document_name || 'document').replace(/[\r\n"/\\]/g, '_').trim() || 'document';
    const downloadName = baseDocName.toLowerCase().endsWith(ext.toLowerCase())
      ? baseDocName
      : `${baseDocName}${ext}`;
    const asciiFallback = downloadName.replace(/[^\x20-\x7E]/g, '_') || `document${ext}`;
    const resolvedMime = doc.mime_type || MIME_BY_EXT[ext.toLowerCase()] || '';

    if (req.query.inline === '1') {
      if (resolvedMime) {
        res.setHeader('Content-Type', resolvedMime);
      }
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      );
      return res.sendFile(resolved.resolvedPath, (err) => {
        if (err && !res.headersSent) {
          res.status(404).json({ message: 'Document file is missing from storage.' });
        }
      });
    }

    return res.download(resolved.resolvedPath, downloadName, (err) => {
      if (err && !res.headersSent) {
        res.status(404).json({ message: 'Document file is missing from storage.' });
      }
    });
  } catch (error) {
    console.error('Document download error:', error.message);
    return res.status(500).json({
      message: 'Failed to access document.'
    });
  }
});

// Delete Personal Document
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const documentId = parsePositiveIntId(req.params.id);
    if (!documentId) {
      return res.status(400).json({
        message: 'Invalid document ID.'
      });
    }

    const [documents] = await db.query(
      `SELECT id, user_id, file_name
       FROM personal_documents
       WHERE id = ?`,
      [documentId]
    );

    if (documents.length === 0) {
      return res.status(404).json({
        message: 'Document not found.'
      });
    }

    if (Number(documents[0].user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Access denied. You do not own this document.'
      });
    }

    const resolved = resolveStoredFilePath(documents[0].file_name);

    const [deleteResult] = await db.query(
      `DELETE FROM personal_documents
       WHERE id = ? AND user_id = ?`,
      [documentId, req.user.id]
    );

    if (deleteResult.affectedRows === 0) {
      return res.status(404).json({
        message: 'Document not found.'
      });
    }

    let fileDeleted = false;
    if (resolved && isExistingFile(resolved.resolvedPath)) {
      try {
        fs.unlinkSync(resolved.resolvedPath);
        fileDeleted = true;
      } catch (unlinkErr) {
        console.warn('Physical file cleanup warning:', unlinkErr.message);
      }
    }

    return res.status(200).json({
      message: 'Document deleted successfully!',
      fileDeleted
    });
  } catch (error) {
    console.error('Document delete error:', error.message);
    return res.status(500).json({
      message: 'Document deletion failed.'
    });
  }
});

module.exports = router;
