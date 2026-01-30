const logger = require('../utils/logger');

// Custom error classes
class AppError extends Error {
  constructor(message, statusCode, code = null, details = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message, details = null) {
    super(message, 400, 'VALIDATION_ERROR', details);
  }
}

class AuthenticationError extends AppError {
  constructor(message = 'Authentication failed') {
    super(message, 401, 'AUTHENTICATION_ERROR');
  }
}

class AuthorizationError extends AppError {
  constructor(message = 'Access denied') {
    super(message, 403, 'AUTHORIZATION_ERROR');
  }
}

class NotFoundError extends AppError {
  constructor(message = 'Resource not found') {
    super(message, 404, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Resource conflict') {
    super(message, 409, 'CONFLICT');
  }
}

class RateLimitError extends AppError {
  constructor(message = 'Rate limit exceeded') {
    super(message, 429, 'RATE_LIMIT_EXCEEDED');
  }
}

class InternalServerError extends AppError {
  constructor(message = 'Internal server error') {
    super(message, 500, 'INTERNAL_SERVER_ERROR');
  }
}

// Error handling middleware
const errorHandler = (error, req, res, next) => {
  let err = { ...error };
  err.message = error.message;

  // Log error
  logger.logError(error, {
    operation: 'request_handler',
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id
  });

  // Mongoose bad ObjectId
  if (error.name === 'CastError') {
    const message = 'Resource not found';
    err = new NotFoundError(message);
  }

  // Mongoose duplicate key
  if (error.code === 11000) {
    const field = Object.keys(error.keyValue)[0];
    const value = error.keyValue[field];
    const message = `${field} '${value}' already exists`;
    err = new ConflictError(message);
  }

  // Mongoose validation error
  if (error.name === 'ValidationError') {
    const message = 'Validation failed';
    const details = Object.values(error.errors).map(val => ({
      field: val.path,
      message: val.message,
      value: val.value
    }));
    err = new ValidationError(message, details);
  }

  // JWT errors
  if (error.name === 'JsonWebTokenError') {
    const message = 'Invalid token';
    err = new AuthenticationError(message);
  }

  if (error.name === 'TokenExpiredError') {
    const message = 'Token expired';
    err = new AuthenticationError(message);
  }

  // Multer errors
  if (error.code === 'LIMIT_FILE_SIZE') {
    const message = 'File too large';
    err = new ValidationError(message);
  }

  if (error.code === 'LIMIT_FILE_COUNT') {
    const message = 'Too many files';
    err = new ValidationError(message);
  }

  if (error.code === 'LIMIT_UNEXPECTED_FILE') {
    const message = 'Unexpected file field';
    err = new ValidationError(message);
  }

  // Database connection errors
  if (error.name === 'MongoNetworkError' || error.name === 'MongoTimeoutError') {
    const message = 'Database connection error';
    err = new InternalServerError(message);
  }

  // Default error
  if (!err.isOperational) {
    const message = 'Something went wrong';
    err = new InternalServerError(message);
  }

  // Build error response
  const errorResponse = {
    success: false,
    error: {
      message: err.message,
      code: err.code || 'UNKNOWN_ERROR',
      timestamp: new Date().toISOString(),
      path: req.path,
      method: req.method
    }
  };

  // Add details if available
  if (err.details) {
    errorResponse.error.details = err.details;
  }

  // Add request ID if available
  if (req.requestId) {
    errorResponse.error.requestId = req.requestId;
  }

  // Add stack trace in development
  if (process.env.NODE_ENV === 'development') {
    errorResponse.error.stack = error.stack;
  }

  // Send error response
  res.status(err.statusCode || 500).json(errorResponse);
};

// Async error wrapper
const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

// 404 handler
const notFoundHandler = (req, res) => {
  const error = new NotFoundError(`Route ${req.originalUrl} not found`);
  
  res.status(404).json({
    success: false,
    error: {
      message: error.message,
      code: error.code,
      timestamp: new Date().toISOString(),
      path: req.path,
      method: req.method
    }
  });
};

// Validation error handler
const validationErrorHandler = (errors) => {
  const formattedErrors = errors.array().map(error => ({
    field: error.param,
    message: error.msg,
    value: error.value,
    location: error.location
  }));

  return new ValidationError('Validation failed', formattedErrors);
};

// Rate limit error handler
const rateLimitHandler = (req, res) => {
  const error = new RateLimitError('Too many requests, please try again later');
  
  res.status(429).json({
    success: false,
    error: {
      message: error.message,
      code: error.code,
      timestamp: new Date().toISOString(),
      retryAfter: res.get('Retry-After') || '60'
    }
  });
};

// Security error handler
const securityErrorHandler = (error, req, res, next) => {
  // Log security events
  logger.logSecurity('Security error detected', {
    error: error.message,
    ip: req.ip,
    userAgent: req.get('User-Agent'),
    url: req.url,
    method: req.method,
    userId: req.user?.id
  });

  // Don't expose sensitive information
  const message = process.env.NODE_ENV === 'production' 
    ? 'Security violation detected' 
    : error.message;

  const securityError = new AppError(message, 403, 'SECURITY_VIOLATION');
  
  res.status(403).json({
    success: false,
    error: {
      message: securityError.message,
      code: securityError.code,
      timestamp: new Date().toISOString()
    }
  });
};

// Performance monitoring
const performanceMonitor = (req, res, next) => {
  const start = Date.now();
  
  res.on('finish', () => {
    const duration = Date.now() - start;
    
    logger.logPerformance(req.method + ' ' + req.path, duration, {
      statusCode: res.statusCode,
      ip: req.ip,
      userAgent: req.get('User-Agent'),
      userId: req.user?.id
    });

    // Log slow requests
    if (duration > 5000) { // 5 seconds
      logger.warn(`Slow request detected: ${req.method} ${req.path} took ${duration}ms`, {
        ip: req.ip,
        userAgent: req.get('User-Agent'),
        userId: req.user?.id
      });
    }
  });

  next();
};

// Request ID middleware
const requestId = (req, res, next) => {
  req.requestId = require('crypto').randomBytes(16).toString('hex');
  res.set('X-Request-ID', req.requestId);
  next();
};

module.exports = {
  // Error classes
  AppError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  InternalServerError,
  
  // Middleware
  errorHandler,
  asyncHandler,
  notFoundHandler,
  validationErrorHandler,
  rateLimitHandler,
  securityErrorHandler,
  performanceMonitor,
  requestId
};
