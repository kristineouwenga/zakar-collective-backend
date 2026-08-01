const jwt = require('jsonwebtoken');
const bcryptjs = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');

const generateTokens = (userId, email) => {
  const accessToken = jwt.sign(
    { id: userId, email: email },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );

  const refreshToken = jwt.sign(
    { id: userId, email: email },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );

  return { accessToken, refreshToken };
};

const signup = async (req, res) => {
  try {
    const { email, password, name } = req.body;

    if (!email || !password || !name) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Email, password, and name are required'
        }
      });
    }

    const existingUser = await query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        error: {
          code: 'CONFLICT',
          message: 'User with this email already exists'
        }
      });
    }

    const passwordHash = await bcryptjs.hash(password, 10);
    const userId = uuidv4();

    const newUser = await query(
      'INSERT INTO users (id, email, password_hash, name) VALUES ($1, $2, $3, $4) RETURNING id, email, name, created_at',
      [userId, email, passwordHash, name]
    );

    const workspaceId = uuidv4();
    await query(
      'INSERT INTO workspaces (id, name, owner_id) VALUES ($1, $2, $3)',
      [workspaceId, `${name}'s Projects`, userId]
    );

    await query(
      'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, $3)',
      [workspaceId, userId, 'author']
    );

    const tokens = generateTokens(userId, email);

    res.status(201).json({
      id: newUser.rows[0].id,
      email: newUser.rows[0].email,
      name: newUser.rows[0].name,
      workspaceId: workspaceId,
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken
    });
  } catch (err) {
    console.error('SIGNUP ERROR:', err.message, err);
    res.status(500).json({
      error: {
        code: 'SERVER_ERROR',
        message: 'Error creating user'
      }
    });
  }
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Email and password are required'
        }
      });
    }

    const result = await query(
      'SELECT id, email, name, password_hash FROM users WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid email or password'
        }
      });
    }

    const user = result.rows[0];
    const passwordMatch = await bcryptjs.compare(password, user.password_hash);

    if (!passwordMatch) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid email or password'
        }
      });
    }

    const workspaceResult = await query(
      'SELECT id FROM workspaces WHERE owner_id = $1 LIMIT 1',
      [user.id]
    );

    const workspaceId = workspaceResult.rows[0]?.id || null;
    const tokens = generateTokens(user.id, user.email);

    res.json({
      id: user.id,
      email: user.email,
      name: user.name,
      workspaceId: workspaceId,
      token: tokens.accessToken,
      refreshToken: tokens.refreshToken
    });
  } catch (err) {
    console.error('LOGIN ERROR:', err.message, err);
    res.status(500).json({
      error: {
        code: 'SERVER_ERROR',
        message: 'Error logging in'
      }
    });
  }
};

const refresh = async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Refresh token is required'
        }
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    } catch (err) {
      return res.status(401).json({
        error: {
          code: 'INVALID_REFRESH_TOKEN',
          message: 'Invalid or expired refresh token'
        }
      });
    }

    const newAccessToken = jwt.sign(
      { id: decoded.id, email: decoded.email },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      token: newAccessToken,
      refreshToken: refreshToken
    });
  } catch (err) {
    console.error('REFRESH ERROR:', err.message, err);
    res.status(500).json({
      error: {
        code: 'SERVER_ERROR',
        message: 'Error refreshing token'
      }
    });
  }
};

module.exports = {
  signup,
  login,
  refresh
};
