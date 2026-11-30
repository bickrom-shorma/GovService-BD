const express = require('express');
const db = require('../config/db');
const verifyToken = require('../middleware/authMiddleware');

const router = express.Router();

const ALLOWED_FEEDBACK_TYPES = [
  'Suggestion',
  'Bug Report',
  'Service Info Correction',
  'General Inquiry',
];

function parsePositiveIntId(raw) {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number(str);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

// Submit Feedback / Report
router.post('/', verifyToken, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const rawType = body.feedback_type;
    const rawSubject = body.subject;
    const rawMessage = body.message;

    if (
      typeof rawType !== 'string' ||
      typeof rawSubject !== 'string' ||
      typeof rawMessage !== 'string'
    ) {
      return res.status(400).json({
        message: 'Feedback type, subject and message are required.'
      });
    }

    const feedback_type = rawType.trim();
    const subject = rawSubject.trim();
    const message = rawMessage.trim();

    if (!feedback_type || !subject || !message) {
      return res.status(400).json({
        message: 'Feedback type, subject and message are required.'
      });
    }

    if (feedback_type.length > 80 || subject.length > 255 || message.length > 5000) {
      return res.status(400).json({
        message: 'One or more input fields exceed maximum allowed length.'
      });
    }

    const normalizedType = ALLOWED_FEEDBACK_TYPES.includes(feedback_type)
      ? feedback_type
      : feedback_type;

    const [result] = await db.query(
      `INSERT INTO feedback_reports
      (user_id, feedback_type, subject, message)
      VALUES (?, ?, ?, ?)`,
      [req.user.id, normalizedType, subject, message]
    );

    return res.status(201).json({
      message: 'Feedback submitted successfully!',
      feedback: {
        id: result.insertId,
        user_id: req.user.id,
        feedback_type: normalizedType,
        subject,
        message,
        status: 'pending',
        admin_response: null,
        created_at: new Date().toISOString()
      }
    });
  } catch (error) {
    console.error('Submit feedback error:', error.message);
    return res.status(500).json({
      message: 'Server error while submitting feedback.'
    });
  }
});

// Get Logged-in User's Feedback History
router.get('/', verifyToken, async (req, res) => {
  try {
    const [feedbacks] = await db.query(
      `SELECT * FROM feedback_reports
       WHERE user_id = ?
       ORDER BY id DESC`,
      [req.user.id]
    );

    return res.status(200).json({
      feedbacks
    });
  } catch (error) {
    console.error('Get feedback error:', error.message);
    return res.status(500).json({
      message: 'Server error while retrieving feedback.'
    });
  }
});

// Delete Feedback belonging to Logged-in User
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const feedbackId = parsePositiveIntId(req.params.id);
    if (!feedbackId) {
      return res.status(404).json({
        message: 'Feedback or report not found.'
      });
    }

    const [result] = await db.query(
      `DELETE FROM feedback_reports
       WHERE id = ? AND user_id = ?`,
      [feedbackId, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: 'Feedback or report not found.'
      });
    }

    return res.status(200).json({
      message: 'Feedback or report deleted successfully!'
    });
  } catch (error) {
    console.error('Delete feedback error:', error.message);
    return res.status(500).json({
      message: 'Server error while deleting feedback.'
    });
  }
});

module.exports = router;
