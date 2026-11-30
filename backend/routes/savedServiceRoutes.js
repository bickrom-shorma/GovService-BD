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

// Add a Saved Service
router.post('/', verifyToken, async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : null;
    if (!body) {
      return res.status(400).json({
        message: 'Invalid request body.'
      });
    }

    const {
      service_key,
      category_id,
      service_index,
      service_name,
      category_name
    } = body;

    if (typeof service_key !== 'string' || typeof service_name !== 'string') {
      return res.status(400).json({
        message: 'Service key and service name are required.'
      });
    }

    const cleanServiceKey = service_key.trim();
    const cleanServiceName = service_name.trim();

    if (!cleanServiceKey || !cleanServiceName) {
      return res.status(400).json({
        message: 'Service key and service name are required.'
      });
    }

    if (cleanServiceKey.length > 120) {
      return res.status(400).json({
        message: 'Service key must be 120 characters or fewer.'
      });
    }

    if (cleanServiceName.length > 255) {
      return res.status(400).json({
        message: 'Service name must be 255 characters or fewer.'
      });
    }

    let cleanCategoryId = null;
    if (category_id !== undefined && category_id !== null) {
      if (typeof category_id !== 'string') {
        return res.status(400).json({ message: 'Category ID must be a string.' });
      }
      const trimmed = category_id.trim();
      if (trimmed.length > 100) {
        return res.status(400).json({ message: 'Category ID must be 100 characters or fewer.' });
      }
      cleanCategoryId = trimmed || null;
    }

    let cleanCategoryName = null;
    if (category_name !== undefined && category_name !== null) {
      if (typeof category_name !== 'string') {
        return res.status(400).json({ message: 'Category name must be a string.' });
      }
      const trimmed = category_name.trim();
      if (trimmed.length > 255) {
        return res.status(400).json({ message: 'Category name must be 255 characters or fewer.' });
      }
      cleanCategoryName = trimmed || null;
    }

    let cleanServiceIndex = null;
    if (service_index !== undefined && service_index !== null) {
      if (typeof service_index === 'string') {
        const trimmed = service_index.trim();
        if (trimmed !== '') {
          if (!/^\d+$/.test(trimmed)) {
            return res.status(400).json({
              message: 'Service index must be a non-negative integer.'
            });
          }
          const parsedIndex = Number(trimmed);
          if (!Number.isSafeInteger(parsedIndex)) {
            return res.status(400).json({
              message: 'Service index must be a non-negative integer.'
            });
          }
          cleanServiceIndex = parsedIndex;
        }
      } else if (typeof service_index === 'number') {
        if (!Number.isSafeInteger(service_index) || service_index < 0) {
          return res.status(400).json({
            message: 'Service index must be a non-negative integer.'
          });
        }
        cleanServiceIndex = service_index;
      } else {
        return res.status(400).json({
          message: 'Service index must be a non-negative integer.'
        });
      }
    }

    const [existing] = await db.query(
      'SELECT id FROM saved_services WHERE user_id = ? AND service_key = ?',
      [req.user.id, cleanServiceKey]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: 'This service is already saved.'
      });
    }

    const [result] = await db.query(
      `INSERT INTO saved_services
      (user_id, service_key, category_id, service_index, service_name, category_name)
      VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.user.id,
        cleanServiceKey,
        cleanCategoryId,
        cleanServiceIndex,
        cleanServiceName,
        cleanCategoryName
      ]
    );

    return res.status(201).json({
      message: 'Service saved successfully!',
      savedServiceId: result.insertId,
      service: {
        id: result.insertId,
        user_id: req.user.id,
        service_key: cleanServiceKey,
        category_id: cleanCategoryId,
        service_index: cleanServiceIndex,
        service_name: cleanServiceName,
        category_name: cleanCategoryName
      }
    });
  } catch (error) {
    if (error && error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        message: 'This service is already saved.'
      });
    }
    console.error('Save service error:', error.message);
    return res.status(500).json({
      message: 'Server error while saving service.'
    });
  }
});

// Get Logged-in User's Saved Services
router.get('/', verifyToken, async (req, res) => {
  try {
    const [services] = await db.query(
      'SELECT * FROM saved_services WHERE user_id = ? ORDER BY saved_at DESC',
      [req.user.id]
    );

    return res.status(200).json({
      services
    });
  } catch (error) {
    console.error('Get saved services error:', error.message);
    return res.status(500).json({
      message: 'Server error while fetching saved services.'
    });
  }
});

// Remove a Saved Service by service_key
router.delete('/by-key/:serviceKey', verifyToken, async (req, res) => {
  try {
    const serviceKey = String(req.params.serviceKey || '').trim();
    if (!serviceKey || serviceKey.length > 120) {
      return res.status(400).json({
        message: 'Invalid service key.'
      });
    }

    const [result] = await db.query(
      'DELETE FROM saved_services WHERE service_key = ? AND user_id = ?',
      [serviceKey, req.user.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        message: 'Saved service not found.'
      });
    }

    return res.status(200).json({
      message: 'Saved service removed successfully!'
    });
  } catch (error) {
    console.error('Remove saved service by key error:', error.message);
    return res.status(500).json({
      message: 'Server error while removing saved service.'
    });
  }
});

// Remove a Saved Service by ID
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const savedId = parsePositiveIntId(req.params.id);
    if (!savedId) {
      return res.status(400).json({
        message: 'Invalid saved service ID.'
      });
    }

    const [rows] = await db.query(
      'SELECT id, user_id FROM saved_services WHERE id = ?',
      [savedId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: 'Saved service not found.'
      });
    }

    if (Number(rows[0].user_id) !== Number(req.user.id)) {
      return res.status(403).json({
        message: 'Access denied. You do not own this saved service.'
      });
    }

    await db.query(
      'DELETE FROM saved_services WHERE id = ? AND user_id = ?',
      [savedId, req.user.id]
    );

    return res.status(200).json({
      message: 'Saved service removed successfully!'
    });
  } catch (error) {
    console.error('Remove saved service error:', error.message);
    return res.status(500).json({
      message: 'Server error while removing saved service.'
    });
  }
});

module.exports = router;
