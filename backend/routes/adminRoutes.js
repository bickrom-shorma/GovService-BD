const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');
const requireAdmin = require('../middleware/adminMiddleware');
const { ensureManagedServicesTable } = require('../config/schemaEnsure');

const router = express.Router();
const RESOLVED_UPLOAD_DIR = path.resolve(path.join(__dirname, '../uploads'));

router.use(verifyToken, requireAdmin);

function parsePositiveIntId(raw) {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

function parseJsonField(val, fallback) {
  if (!val) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function removeUploadedFileSafely(fileName) {
  if (typeof fileName !== 'string' || !fileName.trim()) return;
  const safeFileName = path.basename(fileName.trim());
  if (!safeFileName || safeFileName === '.' || safeFileName === '..') return;
  const resolved = path.resolve(RESOLVED_UPLOAD_DIR, safeFileName);
  if (!resolved.startsWith(RESOLVED_UPLOAD_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore file cleanup failure
  }
}

// Get Admin Dashboard Statistics
router.get('/stats', async (req, res) => {
  try {
    let rows;
    try {
      [rows] = await db.query(
        `SELECT
          (SELECT COUNT(*) FROM users) AS totalUsers,
          (SELECT COUNT(*) FROM personal_documents) AS totalDocuments,
          (SELECT COUNT(*) FROM saved_services) AS totalSavedServices,
          (SELECT COUNT(*) FROM feedback_reports) AS totalFeedback,
          (SELECT COUNT(*) FROM feedback_reports WHERE status = 'pending') AS pendingFeedback,
          (SELECT COUNT(*) FROM managed_services) AS totalManagedServices`
      );
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE' && await ensureManagedServicesTable()) {
        [rows] = await db.query(
          `SELECT
            (SELECT COUNT(*) FROM users) AS totalUsers,
            (SELECT COUNT(*) FROM personal_documents) AS totalDocuments,
            (SELECT COUNT(*) FROM saved_services) AS totalSavedServices,
            (SELECT COUNT(*) FROM feedback_reports) AS totalFeedback,
            (SELECT COUNT(*) FROM feedback_reports WHERE status = 'pending') AS pendingFeedback,
            (SELECT COUNT(*) FROM managed_services) AS totalManagedServices`
        );
      } else {
        throw err;
      }
    }

    return res.status(200).json({
      stats: rows[0] || {
        totalUsers: 0,
        totalDocuments: 0,
        totalSavedServices: 0,
        totalFeedback: 0,
        pendingFeedback: 0,
        totalManagedServices: 0,
      }
    });
  } catch (error) {
    console.error('Admin stats error:', error.message);
    return res.status(500).json({ message: 'Failed to retrieve admin statistics.' });
  }
});

// Get All Users
router.get('/users', async (req, res) => {
  try {
    const [users] = await db.query(
      'SELECT id, full_name, email, phone, role, is_active, created_at FROM users ORDER BY id DESC'
    );
    return res.status(200).json({ users });
  } catch (error) {
    console.error('Admin get users error:', error.message);
    return res.status(500).json({ message: 'Failed to retrieve users.' });
  }
});

// Update User Role or Active Status
router.put('/users/:id', async (req, res) => {
  try {
    const targetId = parsePositiveIntId(req.params.id);
    if (!targetId) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const [existingUsers] = await db.query(
      'SELECT id, role, is_active FROM users WHERE id = ?',
      [targetId]
    );
    if (existingUsers.length === 0) {
      return res.status(404).json({ message: 'User not found.' });
    }

    const current = existingUsers[0];
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};

    const nextRole = body.role !== undefined ? String(body.role).trim() : current.role;
    const nextIsActive =
      body.is_active !== undefined ? (Number(body.is_active) ? 1 : 0) : Number(current.is_active ?? 1);

    if (!['user', 'admin'].includes(nextRole)) {
      return res.status(400).json({ message: 'Invalid user role.' });
    }

    if (targetId === Number(req.user.id) && (nextRole !== 'admin' || nextIsActive === 0)) {
      return res.status(400).json({
        message: 'You cannot demote or deactivate your own administrator account.'
      });
    }

    await db.query(
      'UPDATE users SET role = ?, is_active = ? WHERE id = ?',
      [nextRole, nextIsActive, targetId]
    );

    return res.status(200).json({
      message: 'User updated successfully!',
      user: {
        id: targetId,
        role: nextRole,
        is_active: nextIsActive,
      }
    });
  } catch (error) {
    console.error('Admin update user error:', error.message);
    return res.status(500).json({ message: 'Failed to update user.' });
  }
});

// Get All Feedback & Reports
router.get('/feedback', async (req, res) => {
  try {
    const [feedbacks] = await db.query(
      `SELECT f.*, u.full_name AS user_name, u.email AS user_email
       FROM feedback_reports f
       JOIN users u ON f.user_id = u.id
       ORDER BY f.id DESC`
    );
    return res.status(200).json({ feedbacks });
  } catch (error) {
    console.error('Admin get feedback error:', error.message);
    return res.status(500).json({ message: 'Failed to retrieve feedback reports.' });
  }
});

// Update Feedback Status & Admin Response
router.put('/feedback/:id', async (req, res) => {
  try {
    const feedbackId = parsePositiveIntId(req.params.id);
    if (!feedbackId) {
      return res.status(404).json({ message: 'Feedback or report not found.' });
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const status = typeof body.status === 'string' ? body.status.trim() : 'reviewed';
    const adminResponse =
      body.admin_response !== undefined && body.admin_response !== null
        ? String(body.admin_response).trim()
        : null;

    if (!['pending', 'reviewed', 'resolved'].includes(status)) {
      return res.status(400).json({ message: 'Invalid feedback status.' });
    }

    const [result] = await db.query(
      'UPDATE feedback_reports SET status = ?, admin_response = ? WHERE id = ?',
      [status, adminResponse || null, feedbackId]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Feedback or report not found.' });
    }

    return res.status(200).json({
      message: 'Feedback updated successfully!'
    });
  } catch (error) {
    console.error('Admin update feedback error:', error.message);
    return res.status(500).json({ message: 'Failed to update feedback.' });
  }
});

// Get All Uploaded Documents
router.get('/documents', async (req, res) => {
  try {
    const [documents] = await db.query(
      `SELECT d.*, u.full_name AS user_name, u.email AS user_email
       FROM personal_documents d
       JOIN users u ON d.user_id = u.id
       ORDER BY d.id DESC`
    );
    return res.status(200).json({ documents });
  } catch (error) {
    console.error('Admin get documents error:', error.message);
    return res.status(500).json({ message: 'Failed to retrieve documents.' });
  }
});

// Delete Any Uploaded Document (Admin Moderation)
router.delete('/documents/:id', async (req, res) => {
  try {
    const documentId = parsePositiveIntId(req.params.id);
    if (!documentId) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const [docs] = await db.query(
      'SELECT id, file_name FROM personal_documents WHERE id = ?',
      [documentId]
    );
    if (docs.length === 0) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    const [result] = await db.query(
      'DELETE FROM personal_documents WHERE id = ?',
      [documentId]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Document not found.' });
    }

    removeUploadedFileSafely(docs[0].file_name);

    return res.status(200).json({
      message: 'Document removed successfully!'
    });
  } catch (error) {
    console.error('Admin delete document error:', error.message);
    return res.status(500).json({ message: 'Failed to remove document.' });
  }
});

// Get All Managed Services
router.get('/services', async (req, res) => {
  try {
    let rows;
    try {
      [rows] = await db.query('SELECT * FROM managed_services ORDER BY id DESC');
    } catch (lookupErr) {
      if (lookupErr && lookupErr.code === 'ER_NO_SUCH_TABLE' && await ensureManagedServicesTable()) {
        [rows] = await db.query('SELECT * FROM managed_services ORDER BY id DESC');
      } else {
        throw lookupErr;
      }
    }

    const services = rows.map((row) => ({
      ...row,
      required_documents: parseJsonField(row.required_documents, []),
      application_steps: parseJsonField(row.application_steps, { online: [], offline: [] }),
    }));

    return res.status(200).json({ services });
  } catch (error) {
    console.error('Admin get services error:', error.message);
    return res.status(500).json({ message: 'Failed to retrieve managed services.' });
  }
});

// Create or Update Managed Service Override
router.post('/services', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const service_key = typeof body.service_key === 'string' ? body.service_key.trim() : '';
    const category_id = typeof body.category_id === 'string' ? body.category_id.trim() : '';
    const category_name = typeof body.category_name === 'string' ? body.category_name.trim() : '';
    const service_name = typeof body.service_name === 'string' ? body.service_name.trim() : '';

    if (!service_key || !category_id || !category_name || !service_name) {
      return res.status(400).json({
        message: 'Service key, category ID, category name, and service name are required.'
      });
    }

    if (
      service_key.length > 120 ||
      category_id.length > 100 ||
      category_name.length > 255 ||
      service_name.length > 255
    ) {
      return res.status(400).json({
        message: 'One or more input fields exceed maximum allowed length.'
      });
    }

    const overview = typeof body.overview === 'string' ? body.overview.trim() : '';
    const estimated_cost =
      typeof body.estimated_cost === 'string' && body.estimated_cost.trim()
        ? body.estimated_cost.trim()
        : 'To be verified';
    const processing_time =
      typeof body.processing_time === 'string' && body.processing_time.trim()
        ? body.processing_time.trim()
        : 'To be verified';
    const relevant_office =
      typeof body.relevant_office === 'string' && body.relevant_office.trim()
        ? body.relevant_office.trim()
        : 'To be verified';
    const official_link = typeof body.official_link === 'string' ? body.official_link.trim() : '';
    const office_information =
      typeof body.office_information === 'string' ? body.office_information.trim() : '';
    const is_active = body.is_active !== undefined ? (Number(body.is_active) ? 1 : 0) : 1;

    let requiredDocsArray = [];
    if (Array.isArray(body.required_documents)) {
      requiredDocsArray = body.required_documents
        .map((d) => String(d || '').trim())
        .filter(Boolean);
    } else if (typeof body.required_documents === 'string') {
      requiredDocsArray = body.required_documents
        .split('\n')
        .map((d) => d.trim())
        .filter(Boolean);
    }

    const applicationStepsObj =
      body.application_steps && typeof body.application_steps === 'object'
        ? {
            online: Array.isArray(body.application_steps.online) ? body.application_steps.online : [],
            offline: Array.isArray(body.application_steps.offline) ? body.application_steps.offline : [],
          }
        : { online: [], offline: [] };

    const params = [
      service_key,
      category_id,
      category_name,
      service_name,
      overview,
      estimated_cost,
      processing_time,
      relevant_office,
      JSON.stringify(requiredDocsArray),
      JSON.stringify(applicationStepsObj),
      official_link,
      office_information,
      is_active,
    ];

    const sql = `INSERT INTO managed_services
      (service_key, category_id, category_name, service_name, overview, estimated_cost, processing_time, relevant_office, required_documents, application_steps, official_link, office_information, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        category_id = VALUES(category_id),
        category_name = VALUES(category_name),
        service_name = VALUES(service_name),
        overview = VALUES(overview),
        estimated_cost = VALUES(estimated_cost),
        processing_time = VALUES(processing_time),
        relevant_office = VALUES(relevant_office),
        required_documents = VALUES(required_documents),
        application_steps = VALUES(application_steps),
        official_link = VALUES(official_link),
        office_information = VALUES(office_information),
        is_active = VALUES(is_active)`;

    try {
      await db.query(sql, params);
    } catch (insertErr) {
      if (insertErr && insertErr.code === 'ER_NO_SUCH_TABLE' && await ensureManagedServicesTable()) {
        await db.query(sql, params);
      } else {
        throw insertErr;
      }
    }

    return res.status(200).json({
      message: 'Service saved successfully!'
    });
  } catch (error) {
    console.error('Admin save service error:', error.message);
    return res.status(500).json({ message: 'Failed to save service.' });
  }
});

// Delete Managed Service Override
router.delete('/services/:serviceKey', async (req, res) => {
  try {
    const serviceKey = String(req.params.serviceKey || '').trim();
    if (!serviceKey) {
      return res.status(400).json({ message: 'Service key is required.' });
    }

    let result;
    try {
      [result] = await db.query(
        'DELETE FROM managed_services WHERE service_key = ?',
        [serviceKey]
      );
    } catch (deleteErr) {
      if (deleteErr && deleteErr.code === 'ER_NO_SUCH_TABLE' && await ensureManagedServicesTable()) {
        [result] = await db.query(
          'DELETE FROM managed_services WHERE service_key = ?',
          [serviceKey]
        );
      } else {
        throw deleteErr;
      }
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Service not found.' });
    }

    return res.status(200).json({
      message: 'Managed service deleted successfully!'
    });
  } catch (error) {
    console.error('Admin delete service error:', error.message);
    return res.status(500).json({ message: 'Failed to delete managed service.' });
  }
});

module.exports = router;
