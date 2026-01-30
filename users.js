const express = require('express');
const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const DatabaseService = require('../services/database');
const AuthService = require('../services/auth');
const { authenticate, asyncHandler, validationErrorHandler } = require('../middleware/auth');
const { asyncHandler: wrapAsync } = require('../middleware/errorHandler');

const databaseService = new DatabaseService();
const authService = new AuthService();

// Rate limiting for user updates
const updateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 updates per window
  message: {
    error: 'Too many update attempts, please try again later.',
    retryAfter: '15 minutes'
  }
});

// Validation rules
const updateProfileValidation = [
  body('username')
    .optional()
    .trim()
    .isLength({ min: 3, max: 30 })
    .withMessage('Username must be between 3 and 30 characters')
    .matches(/^[a-zA-Z0-9_-]+$/)
    .withMessage('Username can only contain letters, numbers, underscores, and hyphens'),
  
  body('email')
    .optional()
    .trim()
    .isEmail()
    .withMessage('Please provide a valid email address')
    .normalizeEmail()
];

const changePasswordValidation = [
  body('currentPassword')
    .notEmpty()
    .withMessage('Current password is required'),
  
  body('newPassword')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character'),
  
  body('confirmPassword')
    .custom((value, { req }) => {
      if (value !== req.body.newPassword) {
        throw new Error('Password confirmation does not match');
      }
      return true;
    })
];

const updateSettingsValidation = [
  body('sensitivity')
    .optional()
    .isIn(['low', 'medium', 'high', 'paranoid'])
    .withMessage('Invalid sensitivity level'),
  
  body('confidenceThreshold')
    .optional()
    .isInt({ min: 50, max: 95 })
    .withMessage('Confidence threshold must be between 50 and 95'),
  
  body('autoSaveHistory')
    .optional()
    .isBoolean()
    .withMessage('autoSaveHistory must be boolean'),
  
  body('emailNotifications')
    .optional()
    .isBoolean()
    .withMessage('emailNotifications must be boolean')
];

// GET /api/users/profile - Get user profile
router.get('/profile', authenticate, wrapAsync(async (req, res) => {
  const user = await databaseService.findUserById(req.user.id);
  
  if (!user) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      }
    });
  }

  res.json({
    success: true,
    data: {
      id: user._id,
      username: user.username,
      email: user.email,
      plan: user.plan,
      monthlyQuota: user.monthlyQuota,
      monthlyUsage: user.monthlyUsage,
      settings: user.settings,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin
    }
  });
}));

// PUT /api/users/profile - Update user profile
router.put('/profile', authenticate, updateLimiter, updateProfileValidation, wrapAsync(async (req, res) => {
  // Check validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw validationErrorHandler(errors);
  }

  const { username, email } = req.body;
  const updateData = {};

  // Check if username is being changed
  if (username && username !== req.user.username) {
    const existingUser = await databaseService.findUserByUsername(username);
    if (existingUser) {
      return res.status(409).json({
        success: false,
        error: {
          message: 'Username already taken',
          code: 'USERNAME_TAKEN'
        }
      });
    }
    updateData.username = username;
  }

  // Check if email is being changed
  if (email && email !== req.user.email) {
    const existingUser = await databaseService.findUserByEmail(email);
    if (existingUser) {
      return res.status(409).json({
        success: false,
        error: {
          message: 'Email already exists',
          code: 'EMAIL_EXISTS'
        }
      });
    }
    updateData.email = email;
    updateData.emailVerified = false; // Require re-verification
  }

  // Update user
  const updatedUser = await databaseService.updateUser(req.user.id, updateData);

  res.json({
    success: true,
    message: 'Profile updated successfully',
    data: {
      id: updatedUser._id,
      username: updatedUser.username,
      email: updatedUser.email,
      plan: updatedUser.plan,
      emailVerified: updatedUser.emailVerified
    }
  });
}));

// PUT /api/users/password - Change password
router.put('/password', authenticate, updateLimiter, changePasswordValidation, wrapAsync(async (req, res) => {
  // Check validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw validationErrorHandler(errors);
  }

  const { currentPassword, newPassword } = req.body;

  // Get current user
  const user = await databaseService.findUserById(req.user.id);
  if (!user) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      }
    });
  }

  // Verify current password
  const isCurrentPasswordValid = await authService.comparePassword(currentPassword, user.passwordHash);
  if (!isCurrentPasswordValid) {
    return res.status(401).json({
      success: false,
      error: {
        message: 'Current password is incorrect',
        code: 'INVALID_CURRENT_PASSWORD'
      }
    });
  }

  // Hash new password
  const newPasswordHash = await authService.hashPassword(newPassword);

  // Update password
  await databaseService.updateUser(req.user.id, { passwordHash: newPasswordHash });

  res.json({
    success: true,
    message: 'Password changed successfully'
  });
}));

// PUT /api/users/settings - Update user settings
router.put('/settings', authenticate, updateSettingsValidation, wrapAsync(async (req, res) => {
  // Check validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw validationErrorHandler(errors);
  }

  const settings = {
    sensitivity: req.body.sensitivity || 'medium',
    confidenceThreshold: req.body.confidenceThreshold || 75,
    autoSaveHistory: req.body.autoSaveHistory !== undefined ? req.body.autoSaveHistory : true,
    emailNotifications: req.body.emailNotifications !== undefined ? req.body.emailNotifications : false
  };

  // Update user settings
  await databaseService.updateUser(req.user.id, { settings });

  res.json({
    success: true,
    message: 'Settings updated successfully',
    data: settings
  });
}));

// GET /api/users/usage - Get user usage statistics
router.get('/usage', authenticate, wrapAsync(async (req, res) => {
  const user = await databaseService.findUserById(req.user.id);
  
  if (!user) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      }
    });
  }

  const usagePercentage = (user.monthlyUsage / user.monthlyQuota) * 100;
  const remainingQuota = user.monthlyQuota - user.monthlyUsage;
  const daysUntilReset = Math.ceil((user.quotaResetDate - new Date()) / (1000 * 60 * 60 * 24));

  res.json({
    success: true,
    data: {
      monthlyQuota: user.monthlyQuota,
      monthlyUsage: user.monthlyUsage,
      remainingQuota,
      usagePercentage: Math.round(usagePercentage),
      quotaResetDate: user.quotaResetDate,
      daysUntilReset,
      plan: user.plan
    }
  });
}));

// GET /api/users/api-keys - Get user's API keys
router.get('/api-keys', authenticate, wrapAsync(async (req, res) => {
  const apiKeys = await databaseService.getUserApiKeys(req.user.id);
  
  // Don't expose full keys, only show last 8 characters
  const maskedKeys = apiKeys.map(key => ({
    id: key._id,
    name: key.name,
    key: key.key.substring(0, 8) + '...' + key.key.substring(key.key.length - 4),
    permissions: key.permissions,
    requestsPerHour: key.requestsPerHour,
    requestsThisHour: key.requestsThisHour,
    isActive: key.isActive,
    lastUsed: key.lastUsed,
    createdAt: key.createdAt,
    expiresAt: key.expiresAt
  }));

  res.json({
    success: true,
    data: maskedKeys
  });
}));

// POST /api/users/api-keys - Create new API key
router.post('/api-keys', authenticate, wrapAsync(async (req, res) => {
  const { name, permissions = ['analyze'], requestsPerHour = 1000, expiresAt } = req.body;

  if (!name) {
    return res.status(400).json({
      success: false,
      error: {
        message: 'API key name is required',
        code: 'NAME_REQUIRED'
      }
    });
  }

  // Generate API key
  const apiKey = authService.generateApiKey();

  const keyData = {
    name,
    key: apiKey,
    permissions,
    requestsPerHour,
    expiresAt: expiresAt ? new Date(expiresAt) : null
  };

  const createdKey = await databaseService.createApiKey(req.user.id, keyData);

  res.status(201).json({
    success: true,
    message: 'API key created successfully',
    data: {
      id: createdKey._id,
      name: createdKey.name,
      key: createdKey.key, // Only show full key on creation
      permissions: createdKey.permissions,
      requestsPerHour: createdKey.requestsPerHour,
      expiresAt: createdKey.expiresAt
    }
  });
}));

// DELETE /api/users/api-keys/:keyId - Delete API key
router.delete('/api-keys/:keyId', authenticate, wrapAsync(async (req, res) => {
  const { keyId } = req.params;

  const apiKey = await databaseService.findApiKeyById(keyId);
  
  if (!apiKey) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'API key not found',
        code: 'API_KEY_NOT_FOUND'
      }
    });
  }

  // Check if user owns this API key
  if (apiKey.userId.toString() !== req.user.id) {
    return res.status(403).json({
      success: false,
      error: {
        message: 'Access denied',
        code: 'ACCESS_DENIED'
      }
    });
  }

  // Delete API key
  await databaseService.deleteApiKey(keyId);

  res.json({
    success: true,
    message: 'API key deleted successfully'
  });
}));

// GET /api/users/batches - Get user's batch analyses
router.get('/batches', authenticate, wrapAsync(async (req, res) => {
  const { page = 1, limit = 10 } = req.query;

  const result = await databaseService.getUserBatches(req.user.id, {
    page: parseInt(page),
    limit: parseInt(limit)
  });

  res.json({
    success: true,
    data: result
  });
}));

// DELETE /api/users/account - Delete user account
router.delete('/account', authenticate, wrapAsync(async (req, res) => {
  const { confirmed } = req.query;
  const { password } = req.body;

  if (confirmed !== 'true') {
    return res.status(400).json({
      success: false,
      error: {
        message: 'Confirmation required. Add ?confirmed=true to delete account.',
        code: 'CONFIRMATION_REQUIRED'
      }
    });
  }

  if (!password) {
    return res.status(400).json({
      success: false,
      error: {
        message: 'Password is required to delete account',
        code: 'PASSWORD_REQUIRED'
      }
    });
  }

  // Get user
  const user = await databaseService.findUserById(req.user.id);
  if (!user) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      }
    });
  }

  // Verify password
  const isPasswordValid = await authService.comparePassword(password, user.passwordHash);
  if (!isPasswordValid) {
    return res.status(401).json({
      success: false,
      error: {
        message: 'Incorrect password',
        code: 'INCORRECT_PASSWORD'
      }
    });
  }

  // Delete user account (this should also delete all related data)
  await databaseService.deleteUser(req.user.id);

  res.json({
    success: true,
    message: 'Account deleted successfully'
  });
}));

module.exports = router;
