const winston = require('winston');
const path = require('path');

// Define log levels
const levels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  debug: 4
};

// Define colors for each level
const colors = {
  error: 'red',
  warn: 'yellow',
  info: 'green',
  http: 'magenta',
  debug: 'white'
};

// Tell winston that you want to link the colors
winston.addColors(colors);

// Define which level to log based on environment
const level = () => {
  const env = process.env.NODE_ENV || 'development';
  const isDevelopment = env === 'development';
  return isDevelopment ? 'debug' : 'warn';
};

// Define format for logs
const format = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss:ms' }),
  winston.format.colorize({ all: true }),
  winston.format.printf(
    (info) => `${info.timestamp} ${info.level}: ${info.message}`
  )
);

// Define transports
const transports = [
  // Console transport
  new winston.transports.Console({
    format: winston.format.combine(
      winston.format.colorize(),
      winston.format.simple()
    )
  }),
  
  // File transport for errors
  new winston.transports.File({
    filename: path.join(__dirname, '../logs/error.log'),
    level: 'error',
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.json()
    )
  }),
  
  // File transport for all logs
  new winston.transports.File({
    filename: path.join(__dirname, '../logs/combined.log'),
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.json()
    )
  })
];

// Add file transport for HTTP logs in production
if (process.env.NODE_ENV === 'production') {
  transports.push(
    new winston.transports.File({
      filename: path.join(__dirname, '../logs/http.log'),
      level: 'http',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      )
    })
  );
}

// Create the logger
const logger = winston.createLogger({
  level: level(),
  levels,
  format,
  transports,
  exitOnError: false
});

// Create logs directory if it doesn't exist
const fs = require('fs');
const logsDir = path.join(__dirname, '../logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

// Add custom methods for specific logging scenarios
logger.logAnalysis = (filename, result, processingTime) => {
  logger.info(`Analysis completed: ${filename} | Confidence: ${result.confidence}% | Threat: ${result.threatLevel} | Time: ${processingTime}ms`);
};

logger.logBatch = (batchId, totalFiles, completedFiles, failedFiles) => {
  logger.info(`Batch ${batchId}: ${completedFiles}/${totalFiles} completed, ${failedFiles} failed`);
};

logger.logUserActivity = (userId, activity, details = {}) => {
  logger.info(`User ${userId}: ${activity}`, details);
};

logger.logSecurity = (event, details = {}) => {
  logger.warn(`Security event: ${event}`, details);
};

logger.logPerformance = (operation, duration, details = {}) => {
  logger.http(`Performance: ${operation} completed in ${duration}ms`, details);
};

logger.logError = (error, context = {}) => {
  logger.error(`Error in ${context.operation || 'unknown'}: ${error.message}`, {
    stack: error.stack,
    ...context
  });
};

// Log rotation and cleanup
const scheduleLogCleanup = () => {
  const cron = require('node-cron');
  
  // Clean up old logs daily at 2 AM
  cron.schedule('0 2 * * *', () => {
    logger.info('Starting log cleanup...');
    
    const fs = require('fs');
    const maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days
    const now = Date.now();
    
    try {
      const logFiles = fs.readdirSync(logsDir);
      
      logFiles.forEach(file => {
        const filePath = path.join(logsDir, file);
        const stats = fs.statSync(filePath);
        
        if (now - stats.mtime.getTime() > maxAge) {
          fs.unlinkSync(filePath);
          logger.info(`Deleted old log file: ${file}`);
        }
      });
      
      logger.info('Log cleanup completed');
    } catch (error) {
      logger.error('Log cleanup failed:', error);
    }
  });
};

// Start log cleanup if in production
if (process.env.NODE_ENV === 'production') {
  scheduleLogCleanup();
}

// Handle uncaught exceptions and rejections
logger.exceptions.handle(
  new winston.transports.File({
    filename: path.join(__dirname, '../logs/exceptions.log'),
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.json()
    )
  })
);

logger.rejections.handle(
  new winston.transports.File({
    filename: path.join(__dirname, '../logs/rejections.log'),
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.json()
    )
  })
);

module.exports = logger;
