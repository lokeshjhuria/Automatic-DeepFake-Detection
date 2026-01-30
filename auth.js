const jwt = require('jsonwebtoken');
const AuthService = require('../services/auth');
const DatabaseService = require('../services/database');
const logger = require('../utils/logger');

const authService = new AuthService();
const databaseService = new DatabaseService();

// Authentication middleware
const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authService.extractTokenFromHeader(authHeader);

    if (!token) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'No token provided'
      });
    }

    // Verify token
    const decoded = authService.verifyToken(token);
    
    // Get user from database
    const user = await databaseService.findUserById(decoded.userId);
    
    if (!user || !user.isActive) {
      return res.status(401).json({
        error: 'Invalid token',
        message: 'User not found or inactive'
      });
    }

    // Update last login
    await databaseService.updateUser(user._id, { lastLogin: new Date() });

    // Attach user to request
    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      plan: user.plan,
      monthlyQuota: user.monthlyQuota,
      monthlyUsage: user.monthlyUsage
    };

    next();
  } catch (error) {
    logger.error('Authentication error:', error);
    
    if (error.message === 'Token expired') {
      return res.status(401).json({
        error: 'Token expired',
        message: 'Please refresh your token'
      });
    }
    
    return res.status(401).json({
      error: 'Authentication failed',
      message: error.message
    });
  }
};

// Optional authentication - doesn't fail if no token
const optional = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authService.extractTokenFromHeader(authHeader);

    if (token) {
      const decoded = authService.verifyToken(token);
      const user = await databaseService.findUserById(decoded.userId);
      
      if (user && user.isActive) {
        req.user = {
          id: user._id.toString(),
          username: user.username,
          email: user.email,
          plan: user.plan,
          monthlyQuota: user.monthlyQuota,
          monthlyUsage: user.monthlyUsage
        };
      }
    }

    next();
  } catch (error) {
    // Don't fail for optional auth, just continue without user
    next();
  }
};

// API key authentication
const authenticateApiKey = async (req, res, next) => {
  try {
    const apiKey = req.headers['x-api-key'];
    
    if (!apiKey) {
      return res.status(401).json({
        error: 'API key required',
        message: 'Please provide an API key in the X-API-Key header'
      });
    }

    // Find API key in database
    const keyRecord = await databaseService.findApiKey(apiKey);
    
    if (!keyRecord || !keyRecord.isActive) {
      return res.status(401).json({
        error: 'Invalid API key',
        message: 'API key not found or inactive'
      });
    }

    // Check rate limits
    if (keyRecord.requestsThisHour >= keyRecord.requestsPerHour) {
      return res.status(429).json({
        error: 'Rate limit exceeded',
        message: 'API key rate limit exceeded',
        resetTime: keyRecord.hourResetTime
      });
    }

    // Get user
    const user = await databaseService.findUserById(keyRecord.userId);
    
    if (!user || !user.isActive) {
      return res.status(401).json({
        error: 'Invalid API key',
        message: 'Associated user not found or inactive'
      });
    }

    // Update API key usage
    await databaseService.updateApiKeyUsage(keyRecord._id);

    // Attach user and API key info to request
    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      plan: user.plan,
      monthlyQuota: user.monthlyQuota,
      monthlyUsage: user.monthlyUsage
    };

    req.apiKey = {
      id: keyRecord._id.toString(),
      name: keyRecord.name,
      permissions: keyRecord.permissions
    };

    next();
  } catch (error) {
    logger.error('API key authentication error:', error);
    return res.status(401).json({
      error: 'Authentication failed',
      message: error.message
    });
  }
};

// Plan-based access control
const requirePlan = (minPlan = 'free') => {
  const planHierarchy = {
    'free': 0,
    'pro': 1,
    'enterprise': 2
  };

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required',
        message: 'This feature requires authentication'
      });
    }

    const userPlanLevel = planHierarchy[req.user.plan] || 0;
    const requiredPlanLevel = planHierarchy[minPlan] || 0;

    if (userPlanLevel < requiredPlanLevel) {
      return res.status(403).json({
        error: 'Plan upgrade required',
        message: `This feature requires a ${minPlan} plan or higher`,
        currentPlan: req.user.plan,
        requiredPlan: minPlan
      });
    }

    next();
  };
};

// Quota checking middleware
const checkQuota = (additionalUsage = 1) => {
  return async (req, res, next) => {
    if (!req.user) {
      return next(); // Skip quota check for unauthenticated users
    }

    try {
      const user = await databaseService.findUserById(req.user.id);
      
      if (user.monthlyUsage + additionalUsage > user.monthlyQuota) {
        return res.status(429).json({
          error: 'Quota exceeded',
          message: 'Monthly quota exceeded',
          currentUsage: user.monthlyUsage,
          quota: user.monthlyQuota,
          requested: additionalUsage,
          resetDate: user.quotaResetDate
        });
      }

      next();
    } catch (error) {
      logger.error('Quota check error:', error);
      return res.status(500).json({
        error: 'Quota check failed',
        message: error.message
      });
    }
  };
};

// Permission checking for API keys
const requirePermission = (permission) => {
  return (req, res, next) => {
    if (!req.apiKey) {
      return next(); // Skip permission check for non-API key requests
    }

    if (!req.apiKey.permissions.includes(permission)) {
      return res.status(403).json({
        error: 'Insufficient permissions',
        message: `API key requires '${permission}' permission`,
        requiredPermission: permission,
        currentPermissions: req.apiKey.permissions
      });
    }

    next();
  };
};

// Session-based authentication (for web interface)
const authenticateSession = async (req, res, next) => {
  try {
    const sessionId = req.cookies?.sessionId || req.headers['x-session-id'];
    
    if (!sessionId) {
      return res.status(401).json({
        error: 'Session required',
        message: 'No session found'
      });
    }

    const session = await authService.validateSession(sessionId);
    
    if (!session.isValid) {
      return res.status(401).json({
        error: 'Invalid session',
        message: session.error || 'Session validation failed'
      });
    }

    // Get user from database
    const user = await databaseService.findUserById(session.sessionData.userId);
    
    if (!user || !user.isActive) {
      return res.status(401).json({
        error: 'Invalid session',
        message: 'User not found or inactive'
      });
    }

    // Attach user to request
    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      plan: user.plan,
      monthlyQuota: user.monthlyQuota,
      monthlyUsage: user.monthlyUsage
    };

    req.sessionId = sessionId;
    next();
  } catch (error) {
    logger.error('Session authentication error:', error);
    return res.status(401).json({
      error: 'Session authentication failed',
      message: error.message
    });
  }
};

// Two-factor authentication check
const require2FA = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      error: 'Authentication required',
      message: 'Please authenticate first'
    });
  }

  try {
    const user = await databaseService.findUserById(req.user.id);
    
    if (user.twoFactorEnabled && !req.session?.twoFactorVerified) {
      return res.status(403).json({
        error: 'Two-factor authentication required',
        message: 'Please complete 2FA verification',
        requires2FA: true
      });
    }

    next();
  } catch (error) {
    logger.error('2FA check error:', error);
    return res.status(500).json({
      error: '2FA check failed',
      message: error.message
    });
  }
};

// Email verification check
const requireEmailVerification = async (req, res, next) => {
  if (!req.user) {
    return next(); // Skip for unauthenticated requests
  }

  try {
    const user = await databaseService.findUserById(req.user.id);
    
    if (!user.emailVerified) {
      return res.status(403).json({
        error: 'Email verification required',
        message: 'Please verify your email address',
        requiresEmailVerification: true
      });
    }

    next();
  } catch (error) {
    logger.error('Email verification check error:', error);
    return res.status(500).json({
      error: 'Email verification check failed',
      message: error.message
    });
  }
};

// Rate limiting based on user plan
const planBasedRateLimit = (limits = {}) => {
  const defaultLimits = {
    free: { windowMs: 15 * 60 * 1000, max: 100 },
    pro: { windowMs: 15 * 60 * 1000, max: 500 },
    enterprise: { windowMs: 15 * 60 * 1000, max: 2000 }
  };

  return async (req, res, next) => {
    if (!req.user) {
      // Apply default limits for unauthenticated users
      const defaultLimit = defaultLimits.free;
      return applyRateLimit(req, res, next, defaultLimit, 'anonymous');
    }

    const userLimits = {
      ...defaultLimits,
      ...limits
    };

    const limit = userLimits[req.user.plan] || userLimits.free;
    applyRateLimit(req, res, next, limit, req.user.id);
  };
};

function applyRateLimit(req, res, next, limit, identifier) {
  const rateLimit = require('express-rate-limit');
  
  const limiter = rateLimit({
    windowMs: limit.windowMs,
    max: limit.max,
    keyGenerator: () => identifier,
    message: {
      error: 'Rate limit exceeded',
      message: `Too many requests. Maximum ${limit.max} requests per ${limit.windowMs / 1000 / 60} minutes.`,
      resetTime: new Date(Date.now() + limit.windowMs)
    },
    standardHeaders: true,
    legacyHeaders: false
  });

  return limiter(req, res, next);
}

module.exports = {
  authenticate,
  optional,
  authenticateApiKey,
  requirePlan,
  checkQuota,
  requirePermission,
  authenticateSession,
  require2FA,
  requireEmailVerification,
  planBasedRateLimit
};
