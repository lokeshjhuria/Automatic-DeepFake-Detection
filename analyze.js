const express = require('express');
const multer = require('multer');
const { body, validationResult } = require('express-validator');
const rateLimit = require('express-rate-limit');
const router = express.Router();

const DeepFakeDetector = require('../services/deepfakeDetector');
const DatabaseService = require('../services/database');
const authMiddleware = require('../middleware/auth');
const { errorHandler } = require('../middleware/errorHandler');
const logger = require('../utils/logger');

// Initialize services
const deepfakeDetector = new DeepFakeDetector();
const databaseService = new DatabaseService();

// Rate limiting for analysis endpoints
const analysisLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10, // 10 analyses per minute
  message: {
    error: 'Too many analysis requests, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false
});

const batchLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 batch requests per hour
  message: {
    error: 'Too many batch requests, please try again later.'
  }
});

// File upload configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB
    files: 10 // max 10 files
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'image/jpeg', 'image/png', 'image/gif', 'image/webp',
      'video/mp4', 'video/avi', 'video/webm', 'video/mov'
    ];
    
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only images and videos are allowed.'), false);
    }
  }
});

// Validation middleware
const validateAnalysisOptions = [
  body('sensitivity').optional().isIn(['low', 'medium', 'high', 'paranoid']),
  body('confidenceThreshold').optional().isInt({ min: 50, max: 95 }),
  body('analysisMode').optional().isIn(['fast', 'standard', 'thorough', 'forensic']),
  body('outputFormat').optional().isIn(['summary', 'detailed', 'technical', 'forensic'])
];

// POST /api/analyze/single - Analyze single file
router.post('/single', analysisLimiter, upload.single('file'), validateAnalysisOptions, authMiddleware.optional, async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    // Check user quota if authenticated
    if (req.user) {
      const user = await databaseService.findUserById(req.user.id);
      if (user.monthlyUsage >= user.monthlyQuota) {
        return res.status(429).json({
          error: 'Monthly quota exceeded',
          quota: user.monthlyQuota,
          usage: user.monthlyUsage,
          resetDate: user.quotaResetDate
        });
      }
    }

    // Prepare analysis options
    const options = {
      sensitivity: req.body.sensitivity || 'medium',
      confidenceThreshold: parseInt(req.body.confidenceThreshold) || 75,
      analysisMode: req.body.analysisMode || 'standard',
      outputFormat: req.body.outputFormat || 'detailed',
      userId: req.user?.id
    };

    logger.info(`Starting analysis for file: ${req.file.originalname}`);

    // Perform analysis
    const analysis = await deepfakeDetector.analyzeFile(req.file, options);

    // Save to database if user is authenticated
    if (req.user) {
      await databaseService.saveAnalysis(req.user.id, analysis);
    }

    res.json({
      success: true,
      analysis: analysis,
      processingTime: analysis.processingTime,
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    logger.error('Single file analysis error:', error);
    res.status(500).json({
      error: 'Analysis failed',
      message: error.message
    });
  }
});

// POST /api/analyze/batch - Analyze multiple files
router.post('/batch', batchLimiter, upload.array('files', 50), validateAnalysisOptions, authMiddleware.optional, async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files provided' });
    }

    // Check user quota if authenticated
    if (req.user) {
      const user = await databaseService.findUserById(req.user.id);
      if (user.monthlyUsage + req.files.length > user.monthlyQuota) {
        return res.status(429).json({
          error: 'Insufficient quota for batch analysis',
          requested: req.files.length,
          available: user.monthlyQuota - user.monthlyUsage
        });
      }
    }

    // Prepare batch options
    const options = {
      sensitivity: req.body.sensitivity || 'medium',
      confidenceThreshold: parseInt(req.body.confidenceThreshold) || 75,
      analysisMode: req.body.analysisMode || 'standard',
      outputFormat: req.body.outputFormat || 'detailed',
      userId: req.user?.id
    };

    // Create batch record
    const batchId = require('uuid').v4();
    await databaseService.createBatch({
      batchId,
      userId: req.user?.id,
      totalFiles: req.files.length,
      options
    });

    logger.info(`Starting batch analysis ${batchId} with ${req.files.length} files`);

    // Start batch processing in background
    deepfakeDetector.processBatch(req.files, batchId, options)
      .then(async (results) => {
        // Update batch with results
        const completedFiles = results.filter(r => r.status === 'completed').length;
        const failedFiles = results.filter(r => r.status === 'failed').length;
        
        await databaseService.updateBatch(batchId, {
          status: 'completed',
          completedFiles,
          failedFiles,
          progress: 100,
          completedAt: new Date(),
          results: results
        });

        // Save individual analyses to database
        if (req.user) {
          for (const result of results) {
            if (result.status === 'completed' && result.result) {
              await databaseService.saveAnalysis(req.user.id, result.result);
            }
          }
        }

        logger.info(`Batch ${batchId} completed: ${completedFiles} successful, ${failedFiles} failed`);
      })
      .catch(async (error) => {
        logger.error(`Batch ${batchId} failed:`, error);
        await databaseService.updateBatch(batchId, {
          status: 'failed',
          progress: 0
        });
      });

    res.json({
      success: true,
      batchId: batchId,
      message: 'Batch analysis started',
      totalFiles: req.files.length,
      estimatedTime: Math.ceil(req.files.length * 0.5), // 0.5s per file estimate
      statusEndpoint: `/api/analyze/batch/${batchId}/status`
    });

  } catch (error) {
    logger.error('Batch analysis error:', error);
    res.status(500).json({
      error: 'Batch analysis failed',
      message: error.message
    });
  }
});

// GET /api/analyze/batch/:batchId/status - Get batch status
router.get('/batch/:batchId/status', authMiddleware.optional, async (req, res) => {
  try {
    const { batchId } = req.params;

    const batch = await databaseService.getBatch(batchId);
    
    if (!batch) {
      return res.status(404).json({ error: 'Batch not found' });
    }

    // Check if user owns this batch (if authenticated)
    if (req.user && batch.userId && batch.userId.toString() !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({
      batchId: batch.batchId,
      status: batch.status,
      progress: batch.progress,
      totalFiles: batch.totalFiles,
      completedFiles: batch.completedFiles,
      failedFiles: batch.failedFiles,
      createdAt: batch.createdAt,
      completedAt: batch.completedAt,
      processingTime: batch.processingTime,
      results: batch.status === 'completed' ? batch.results : null
    });

  } catch (error) {
    logger.error('Batch status error:', error);
    res.status(500).json({
      error: 'Failed to get batch status',
      message: error.message
    });
  }
});

// POST /api/analyze/realtime - Real-time analysis with streaming
router.post('/realtime', analysisLimiter, upload.single('file'), validateAnalysisOptions, authMiddleware.optional, async (req, res) => {
  try {
    // Check validation errors
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    if (!req.file) {
      return res.status(400).json({ error: 'No file provided' });
    }

    // Set headers for Server-Sent Events
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Cache-Control'
    });

    // Send function for streaming updates
    const sendUpdate = (data) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    // Prepare options
    const options = {
      sensitivity: req.body.sensitivity || 'medium',
      confidenceThreshold: parseInt(req.body.confidenceThreshold) || 75,
      analysisMode: req.body.analysisMode || 'standard',
      userId: req.user?.id
    };

    logger.info(`Starting realtime analysis for: ${req.file.originalname}`);

    try {
      // Perform real-time analysis
      const analysis = await deepfakeDetector.analyzeFileRealtime(req.file, sendUpdate, options);

      // Save to database if user is authenticated
      if (req.user) {
        await databaseService.saveAnalysis(req.user.id, analysis);
      }

      // Send final result
      sendUpdate({
        stage: 'completed',
        progress: 100,
        analysis: analysis,
        timestamp: new Date().toISOString()
      });

    } catch (error) {
      logger.error('Realtime analysis error:', error);
      sendUpdate({
        stage: 'error',
        error: error.message,
        timestamp: new Date().toISOString()
      });
    }

    res.on('close', () => {
      logger.info('Realtime analysis connection closed');
    });

  } catch (error) {
    logger.error('Realtime analysis setup error:', error);
    res.status(500).json({
      error: 'Realtime analysis failed',
      message: error.message
    });
  }
});

// GET /api/analyze/history/:fileHash - Get analysis by file hash
router.get('/history/:fileHash', authMiddleware.optional, async (req, res) => {
  try {
    const { fileHash } = req.params;

    const analysis = await databaseService.getAnalysesByHash(fileHash);
    
    if (!analysis) {
      return res.status(404).json({ error: 'Analysis not found' });
    }

    // Check if user owns this analysis or if it's public
    if (req.user && analysis.userId && analysis.userId.toString() !== req.user.id) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json({
      success: true,
      analysis: analysis
    });

  } catch (error) {
    logger.error('Get analysis by hash error:', error);
    res.status(500).json({
      error: 'Failed to retrieve analysis',
      message: error.message
    });
  }
});

// POST /api/analyze/compare - Compare two files
router.post('/compare', analysisLimiter, upload.array('files', 2), authMiddleware.optional, async (req, res) => {
  try {
    if (!req.files || req.files.length !== 2) {
      return res.status(400).json({ error: 'Exactly 2 files required for comparison' });
    }

    logger.info(`Starting comparison analysis for: ${req.files[0].originalname} vs ${req.files[1].originalname}`);

    // Analyze both files
    const [analysis1, analysis2] = await Promise.all([
      deepfakeDetector.analyzeFile(req.files[0]),
      deepfakeDetector.analyzeFile(req.files[1])
    ]);

    // Perform comparison analysis
    const comparison = {
      file1: {
        filename: analysis1.filename,
        confidence: analysis1.confidence,
        threatLevel: analysis1.threatLevel
      },
      file2: {
        filename: analysis2.filename,
        confidence: analysis2.confidence,
        threatLevel: analysis2.threatLevel
      },
      similarity: calculateSimilarity(analysis1, analysis2),
      differences: identifyDifferences(analysis1, analysis2),
      recommendation: generateComparisonRecommendation(analysis1, analysis2)
    };

    // Save analyses if user is authenticated
    if (req.user) {
      await Promise.all([
        databaseService.saveAnalysis(req.user.id, analysis1),
        databaseService.saveAnalysis(req.user.id, analysis2)
      ]);
    }

    res.json({
      success: true,
      comparison: comparison,
      analyses: [analysis1, analysis2]
    });

  } catch (error) {
    logger.error('Comparison analysis error:', error);
    res.status(500).json({
      error: 'Comparison analysis failed',
      message: error.message
    });
  }
});

// Helper functions
function calculateSimilarity(analysis1, analysis2) {
  // Calculate similarity based on various factors
  const confidenceDiff = Math.abs(analysis1.confidence - analysis2.confidence);
  const threatMatch = analysis1.threatLevel === analysis2.threatLevel ? 1 : 0;
  const manipulationMatch = analysis1.manipulationType.filter(m => 
    analysis2.manipulationType.includes(m)
  ).length / Math.max(analysis1.manipulationType.length, analysis2.manipulationType.length);

  return {
    overall: Math.round((1 - confidenceDiff / 100) * 0.4 + threatMatch * 0.3 + manipulationMatch * 0.3) * 100,
    confidence: Math.round((1 - confidenceDiff / 100) * 100),
    threatLevel: threatMatch * 100,
    manipulationType: Math.round(manipulationMatch * 100)
  };
}

function identifyDifferences(analysis1, analysis2) {
  const differences = [];

  if (Math.abs(analysis1.confidence - analysis2.confidence) > 20) {
    differences.push({
      type: 'confidence',
      description: `Significant confidence difference: ${analysis1.confidence}% vs ${analysis2.confidence}%`
    });
  }

  if (analysis1.threatLevel !== analysis2.threatLevel) {
    differences.push({
      type: 'threat_level',
      description: `Different threat levels: ${analysis1.threatLevel} vs ${analysis2.threatLevel}`
    });
  }

  const uniqueManipulations1 = analysis1.manipulationType.filter(m => 
    !analysis2.manipulationType.includes(m)
  );
  const uniqueManipulations2 = analysis2.manipulationType.filter(m => 
    !analysis1.manipulationType.includes(m)
  );

  if (uniqueManipulations1.length > 0 || uniqueManipulations2.length > 0) {
    differences.push({
      type: 'manipulation_type',
      description: `Different manipulation types detected`
    });
  }

  return differences;
}

function generateComparisonRecommendation(analysis1, analysis2) {
  const avgConfidence = (analysis1.confidence + analysis2.confidence) / 2;
  const maxThreatLevel = getThreatLevelSeverity(analysis1.threatLevel) > getThreatLevelSeverity(analysis2.threatLevel) 
    ? analysis1.threatLevel 
    : analysis2.threatLevel;

  if (avgConfidence > 70 || maxThreatLevel === 'critical') {
    return 'HIGH RISK: Both files show strong evidence of manipulation. Exercise extreme caution.';
  } else if (avgConfidence > 50 || maxThreatLevel === 'high') {
    return 'ELEVATED RISK: At least one file shows significant manipulation indicators. Verify sources carefully.';
  } else if (avgConfidence > 30 || maxThreatLevel === 'medium') {
    return 'MODERATE RISK: Some manipulation indicators detected. Additional verification recommended.';
  } else {
    return 'LOW RISK: Both files appear authentic, but continue to verify sources when possible.';
  }
}

function getThreatLevelSeverity(level) {
  const levels = {
    'minimal': 1,
    'low': 2,
    'medium': 3,
    'high': 4,
    'critical': 5
  };
  return levels[level] || 0;
}

// Error handling middleware
router.use(errorHandler);

module.exports = router;
