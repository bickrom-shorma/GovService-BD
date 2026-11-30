
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { getJwtSecret } = require('../utils/jwtSecret');

// JWT Authentication Middleware
const verifyToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      message: 'Access denied. No token provided.'
    });
  }

  const parts = authHeader.trim().split(/\s+/);
  if (parts.length !== 2 || !parts[1]) {
    return res.status(401).json({
      message: 'Access denied. No token provided.'
    });
  }

  const token = parts[1];
  let decoded;
  try {
    decoded = jwt.verify(token, getJwtSecret());
  } catch {
    return res.status(401).json({
      message: 'Invalid or expired token.'
    });
  }

  const userId = Number(decoded?.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(401).json({
      message: 'Invalid or expired token.'
    });
  }

  try {
    const [users] = await db.query('SELECT * FROM users WHERE id = ?', [userId]);
    if (users.length === 0) {
      return res.status(401).json({
        message: 'Invalid or expired token.'
      });
    }

    const user = users[0];
    if (user.is_active === 0) {
      return res.status(403).json({
        message: 'Your account has been deactivated. Please contact support.'
      });
    }

    req.user = {
      id: user.id,
      email: user.email,
      role: user.role || 'user',
    };
    return next();
  } catch (err) {
    console.error('Auth verification error:', err.message);
    return res.status(500).json({
      message: 'Authentication verification failed.'
    });
  }
};

module.exports = verifyToken;
