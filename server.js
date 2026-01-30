const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const morgan = require('morgan');
const path = require('path');
require('dotenv').config();

const DeepFakeDetector = require('./services/deepfakeDetector');
const DatabaseService = require('./services/database');
const AuthService = require('./services/auth');
const logger = require('./utils/logger');
const { errorHandler } = require('./middleware/errorHandler');

const app = express();
const PORT = process.env.PORT || 3000;

// Initialize services
const deepfakeDetector = new DeepFakeDetector();
const databaseService = new DatabaseService();
const authService = new AuthService();

// Security middleware
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "blob:"],
      connectSrc: ["'self'"]
    }
  }
}));

// Rate limiting
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  message: {
    error: 'Too many requests from this IP, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

const uploadLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 50, // limit uploads to 50 per hour
  message: {
    error: 'Upload limit exceeded, please try again later.'
  }
});

app.use(limiter);

// General middleware
app.use(compression());
app.use(morgan('combined', { stream: { write: message => logger.info(message.trim()) } }));
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'],
  credentials: true
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    version: process.env.npm_package_version || '1.0.0'
  });
});

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/analyze', require('./routes/analyze'));
app.use('/api/history', require('./routes/history'));
app.use('/api/users', require('./routes/users'));
app.use('/api/models', require('./routes/models'));

// File upload endpoint with enhanced security
const multer = require('multer');
const { fileFilter, storage } = require('./middleware/upload');

const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB max
    files: 10 // max 10 files at once
  }
});

app.post('/api/upload', uploadLimiter, upload.array('files', 10), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }

    const results = [];
    
    for (const file of req.files) {
      try {
        // Analyze file for deepfake
        const analysis = await deepfakeDetector.analyzeFile(file);
        
        // Save to database if user is authenticated
        if (req.user) {
          await databaseService.saveAnalysis(req.user.id, analysis);
        }
        
        results.push({
          id: analysis.id,
          filename: file.originalname,
          size: file.size,
          type: file.mimetype,
          analysis: analysis
        });
      } catch (error) {
        logger.error(`Error analyzing file ${file.originalname}:`, error);
        results.push({
          filename: file.originalname,
          error: error.message
        });
      }
    }

    res.json({
      success: true,
      results: results,
      processed: results.filter(r => !r.error).length,
      failed: results.filter(r => r.error).length
    });

  } catch (error) {
    logger.error('Upload error:', error);
    res.status(500).json({ error: 'Internal server error during upload' });
  }
});

// Real-time analysis endpoint
app.post('/api/analyze/realtime', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    // Set headers for streaming response
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*'
    });

    // Send real-time updates
    const sendUpdate = (data) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // Start analysis
    sendUpdate({ status: 'started', message: 'Initializing analysis...' });

    try {
      const analysis = await deepfakeDetector.analyzeFileRealtime(req.file, sendUpdate);
      sendUpdate({ status: 'completed', analysis: analysis });
    } catch (error) {
      sendUpdate({ status: 'error', error: error.message });
    }

    res.end();

  } catch (error) {
    logger.error('Realtime analysis error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Batch analysis endpoint
app.post('/api/analyze/batch', uploadLimiter, upload.array('files', 50), async (req, res) => {
  try {
    const { options = {} } = req.body;
    
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files provided' });
    }

    const batchId = require('uuid').v4();
    
    // Start batch processing in background
    deepfakeDetector.processBatch(req.files, batchId, options)
      .then(results => {
        logger.info(`Batch ${batchId} completed: ${results.length} files processed`);
      })
      .catch(error => {
        logger.error(`Batch ${batchId} failed:`, error);
      });

    res.json({
      success: true,
      batchId: batchId,
      message: 'Batch processing started',
      filesCount: req.files.length
    });

  } catch (error) {
    logger.error('Batch analysis error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get batch status
app.get('/api/analyze/batch/:batchId/status', async (req, res) => {
  try {
    const { batchId } = req.params;
    const status = await deepfakeDetector.getBatchStatus(batchId);
    
    if (!status) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    res.json(status);

  } catch (error) {
    logger.error('Batch status error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Model management endpoints
app.get('/api/models/status', async (req, res) => {
  try {
    const models = await deepfakeDetector.getModelStatus();
    res.json(models);
  } catch (error) {
    logger.error('Model status error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

app.post('/api/models/reload', async (req, res) => {
  try {
    await deepfakeDetector.reloadModels();
    res.json({ success: true, message: 'Models reloaded successfully' });
  } catch (error) {
    logger.error('Model reload error:', error);
    res.status(500).json({ error: 'Failed to reload models' });
  }
});

// Statistics endpoint
app.get('/api/stats', async (req, res) => {
  try {
    const stats = await databaseService.getStatistics();
    const modelStats = await deepfakeDetector.getStatistics();
    
    res.json({
      ...stats,
      models: modelStats,
      uptime: process.uptime(),
      memory: process.memoryUsage()
    });
  } catch (error) {
    logger.error('Stats error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Serve the main application
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Catch-all handler for SPA
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// Error handling middleware
app.use(errorHandler);

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received, shutting down gracefully');
  
  try {
    await deepfakeDetector.cleanup();
    await databaseService.disconnect();
    process.exit(0);
  } catch (error) {
    logger.error('Error during shutdown:', error);
    process.exit(1);
  }
});

process.on('SIGINT', async () => {
  logger.info('SIGINT received, shutting down gracefully');
  
  try {
    await deepfakeDetector.cleanup();
    await databaseService.disconnect();
    process.exit(0);
  } catch (error) {
    logger.error('Error during shutdown:', error);
    process.exit(1);
  }
});

// Initialize services and start server
async function initializeServer() {
  try {
    logger.info('Initializing DeepFake Detector Backend...');
    
    // Initialize database
    await databaseService.connect();
    logger.info('Database connected successfully');
    
    // Initialize deepfake detector
    await deepfakeDetector.initialize();
    logger.info('DeepFake detector initialized successfully');
    
    // Start server
    app.listen(PORT, () => {
      logger.info(`🚀 DeepFake Detector Backend running on port ${PORT}`);
      logger.info(`📊 Health check: http://localhost:${PORT}/api/health`);
      logger.info(`🔍 API documentation: http://localhost:${PORT}/api/docs`);
    });
    
  } catch (error) {
    logger.error('Failed to initialize server:', error);
    process.exit(1);
  }
}

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  logger.error('Uncaught Exception:', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error('Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

// Start the server
initializeServer();

module.exports = app;
