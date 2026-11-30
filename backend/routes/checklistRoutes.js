const express = require('express');
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');

const router = express.Router();

function parsePositiveIntId(raw) {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

// GET: Retrieve user's document checklist
router.get('/', verifyToken, async (req, res) => {
  try {
    const { service_key } = req.query;

    if (service_key !== undefined && typeof service_key !== 'string') {
      return res.status(400).json({
        message: 'Invalid service key filter.'
      });
    }

    const cleanServiceKey = typeof service_key === 'string' ? service_key.trim() : '';
    if (cleanServiceKey.length > 120) {
      return res.status(400).json({
        message: 'Service key must be 120 characters or fewer.'
      });
    }

    let sql = `
      SELECT * FROM document_checklists
      WHERE user_id = ?
    `;
    const values = [req.user.id];

    if (cleanServiceKey) {
      sql += ' AND service_key = ?';
      values.push(cleanServiceKey);
    }

    sql += ' ORDER BY created_at DESC';

    const [checklists] = await db.query(sql, values);

    return res.status(200).json({
      message: 'Document checklist retrieved successfully!',
      checklists
    });
  } catch (error) {
    console.error('Get checklist error:', error.message);
    return res.status(500).json({
      message: 'Server error while retrieving checklist.'
    });
  }
});

// PUT: Upsert / Toggle a checklist item by service_key + document_name
router.put('/toggle', verifyToken, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
    if (!body) {
      return res.status(400).json({
        message: 'Invalid request body.'
      });
    }

    const { service_key, document_name, is_completed } = body;

    if (typeof service_key !== 'string' || typeof document_name !== 'string' || typeof is_completed !== 'boolean') {
      return res.status(400).json({
        message: 'Service key, document name, and boolean completion status are required.'
      });
    }

    const cleanServiceKey = service_key.trim();
    const cleanDocName = document_name.trim();

    if (!cleanServiceKey || !cleanDocName) {
      return res.status(400).json({
        message: 'Service key, document name, and boolean completion status are required.'
      });
    }

    if (cleanServiceKey.length > 120 || cleanDocName.length > 255) {
      return res.status(400).json({
        message: 'Service key or document name exceeds maximum length.'
      });
    }

    const [result] = await db.query(
      `INSERT INTO document_checklists (user_id, service_key, document_name, is_completed)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE is_completed = VALUES(is_completed), id = LAST_INSERT_ID(id)`,
      [req.user.id, cleanServiceKey, cleanDocName, is_completed ? 1 : 0]
    );

    return res.status(200).json({
      message: 'Checklist item updated successfully!',
      checklistId: result.insertId,
      is_completed: Boolean(is_completed)
    });
  } catch (error) {
    console.error('Toggle checklist error:', error.message);
    return res.status(500).json({
      message: 'Server error while updating checklist.'
    });
  }
});

// POST: Add a document to checklist
router.post('/', verifyToken, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
    if (!body) {
      return res.status(400).json({
        message: 'Invalid request body.'
      });
    }

    const { service_key, document_name, is_completed } = body;

    if (typeof service_key !== 'string' || typeof document_name !== 'string') {
      return res.status(400).json({
        message: 'Service key and document name are required.'
      });
    }

    const cleanServiceKey = service_key.trim();
    const cleanDocName = document_name.trim();

    if (!cleanServiceKey || !cleanDocName) {
      return res.status(400).json({
        message: 'Service key and document name are required.'
      });
    }

    if (cleanServiceKey.length > 120) {
      return res.status(400).json({
        message: 'Service key must be 120 characters or fewer.'
      });
    }

    if (cleanDocName.length > 255) {
      return res.status(400).json({
        message: 'Document name must be 255 characters or fewer.'
      });
    }

    let completedFlag = 0;
    if (is_completed !== undefined) {
      if (typeof is_completed !== 'boolean' && is_completed !== 0 && is_completed !== 1) {
        return res.status(400).json({
          message: 'A valid completion status is required.'
        });
      }
      completedFlag = is_completed ? 1 : 0;
    }

    const [existing] = await db.query(
      `SELECT id FROM document_checklists
       WHERE user_id = ? AND service_key = ? AND document_name = ?`,
      [req.user.id, cleanServiceKey, cleanDocName]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: 'This document is already in the checklist.'
      });
    }

    const [result] = await db.query(
      `INSERT INTO document_checklists
       (user_id, service_key, document_name, is_completed)
       VALUES (?, ?, ?, ?)`,
      [req.user.id, cleanServiceKey, cleanDocName, completedFlag]
    );

    return res.status(201).json({
      message: 'Document added to checklist successfully!',
      checklistId: result.insertId,
      is_completed: Boolean(completedFlag)
    });
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'This document is already in the checklist.'
      });
    }
    console.error('Add checklist error:', error.message);
    return res.status(500).json({
      message: 'Server error while adding document.'
    });
  }
});

// PATCH: Update document completion status
router.patch('/:id', verifyToken, async (req, res) => {
  try {
    const checklistId = parsePositiveIntId(req.params.id);
    if (!checklistId) {
      return res.status(400).json({
        message: 'Invalid checklist item ID.'
      });
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
    if (!body) {
      return res.status(400).json({
        message: 'Invalid request body.'
      });
    }

    const { is_completed } = body;

    if (
      typeof is_completed !== 'boolean' &&
      is_completed !== 0 &&
      is_completed !== 1
    ) {
      return res.status(400).json({
        message: 'A valid completion status is required.'
      });
    }

    const [rows] = await db.query(
      'SELECT id, user_id FROM document_checklists WHERE id = ?',
      [checklistId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: 'Checklist item not found.'
      });
    }

    if (Number(rows[0].user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Access denied. You do not own this checklist item.'
      });
    }

    await db.query(
      `UPDATE document_checklists
       SET is_completed = ?
       WHERE id = ? AND user_id = ?`,
      [is_completed ? 1 : 0, checklistId, req.user.id]
    );

    return res.status(200).json({
      message: 'Checklist status updated successfully!',
      is_completed: Boolean(is_completed)
    });
  } catch (error) {
    console.error('Update checklist error:', error.message);
    return res.status(500).json({
      message: 'Server error while updating checklist.'
    });
  }
});

// DELETE: Remove a checklist item
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const checklistId = parsePositiveIntId(req.params.id);
    if (!checklistId) {
      return res.status(400).json({
        message: 'Invalid checklist item ID.'
      });
    }

    const [rows] = await db.query(
      'SELECT id, user_id FROM document_checklists WHERE id = ?',
      [checklistId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: 'Checklist item not found.'
      });
    }

    if (Number(rows[0].user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Access denied. You do not own this checklist item.'
      });
    }

    await db.query(
      `DELETE FROM document_checklists
       WHERE id = ? AND user_id = ?`,
      [checklistId, req.user.id]
    );

    return res.status(200).json({
      message: 'Checklist item deleted successfully!'
    });
  } catch (error) {
    console.error('Delete checklist error:', error.message);
    return res.status(500).json({
      message: 'Server error while deleting checklist item.'
    });
  }
});

module.exports = router;
