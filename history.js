const express = require('express');
const { query } = require('express-validator');
const router = express.Router();

const DatabaseService = require('../services/database');
const { authenticate, asyncHandler, validationErrorHandler } = require('../middleware/auth');
const { asyncHandler: wrapAsync } = require('../middleware/errorHandler');

const databaseService = new DatabaseService();

// Validation rules
const historyQueryValidation = [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  query('sortBy').optional().isIn(['timestamp', 'confidence', 'threatLevel', 'filename']).withMessage('Invalid sort field'),
  query('sortOrder').optional().isIn(['asc', 'desc']).withMessage('Sort order must be asc or desc'),
  query('threatLevel').optional().isIn(['minimal', 'low', 'medium', 'high', 'critical']).withMessage('Invalid threat level'),
  query('isDeepfake').optional().isBoolean().withMessage('isDeepfake must be boolean'),
  query('dateFrom').optional().isISO8601().withMessage('Invalid date format'),
  query('dateTo').optional().isISO8601().withMessage('Invalid date format')
];

// GET /api/history - Get user's analysis history
router.get('/', authenticate, historyQueryValidation, wrapAsync(async (req, res) => {
  // Check validation errors
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    throw validationErrorHandler(errors);
  }

  const {
    page = 1,
    limit = 20,
    sortBy = 'timestamp',
    sortOrder = 'desc',
    threatLevel,
    isDeepfake,
    dateFrom,
    dateTo
  } = req.query;

  // Build filter object
  const filter = {};
  
  if (threatLevel) {
    filter.threatLevel = threatLevel;
  }
  
  if (isDeepfake !== undefined) {
    filter.isDeepfake = isDeepfake === 'true';
  }
  
  if (dateFrom || dateTo) {
    filter.timestamp = {};
    if (dateFrom) {
      filter.timestamp.$gte = new Date(dateFrom);
    }
    if (dateTo) {
      filter.timestamp.$lte = new Date(dateTo);
    }
  }

  const options = {
    page: parseInt(page),
    limit: parseInt(limit),
    sortBy,
    sortOrder
  };

  const result = await databaseService.getUserAnalyses(req.user.id, options);
  
  res.json({
    success: true,
    data: result,
    filters: {
      threatLevel,
      isDeepfake,
      dateFrom,
      dateTo
    }
  });
}));

// GET /api/history/:analysisId - Get specific analysis by ID
router.get('/:analysisId', authenticate, wrapAsync(async (req, res) => {
  const { analysisId } = req.params;

  const analysis = await databaseService.getAnalysisById(analysisId);
  
  if (!analysis) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'Analysis not found',
        code: 'ANALYSIS_NOT_FOUND'
      }
    });
  }

  // Check if user owns this analysis
  if (analysis.userId && analysis.userId.toString() !== req.user.id) {
    return res.status(403).json({
      success: false,
      error: {
        message: 'Access denied',
        code: 'ACCESS_DENIED'
      }
    });
  }

  res.json({
    success: true,
    data: analysis
  });
}));

// GET /api/history/stats - Get user's analysis statistics
router.get('/stats/overview', authenticate, wrapAsync(async (req, res) => {
  const userId = req.user.id;
  
  // Get user's analyses
  const userAnalyses = await databaseService.getUserAnalyses(userId, { limit: 1000 });
  const analyses = userAnalyses.analyses;

  // Calculate statistics
  const totalAnalyses = analyses.length;
  const deepfakesDetected = analyses.filter(a => a.isDeepfake).length;
  const avgConfidence = analyses.length > 0 
    ? analyses.reduce((sum, a) => sum + a.confidence, 0) / analyses.length 
    : 0;

  // Threat level distribution
  const threatLevelStats = analyses.reduce((acc, analysis) => {
    acc[analysis.threatLevel] = (acc[analysis.threatLevel] || 0) + 1;
    return acc;
  }, {});

  // File type distribution
  const fileTypeStats = analyses.reduce((acc, analysis) => {
    const category = analysis.fileType.startsWith('image/') ? 'images' : 'videos';
    acc[category] = (acc[category] || 0) + 1;
    return acc;
  }, {});

  // Monthly trend (last 6 months)
  const monthlyTrend = [];
  const now = new Date();
  
  for (let i = 5; i >= 0; i--) {
    const monthDate = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const nextMonth = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    
    const monthAnalyses = analyses.filter(a => 
      new Date(a.timestamp) >= monthDate && new Date(a.timestamp) < nextMonth
    );
    
    monthlyTrend.push({
      month: monthDate.toLocaleString('default', { month: 'short', year: 'numeric' }),
      total: monthAnalyses.length,
      deepfakes: monthAnalyses.filter(a => a.isDeepfake).length
    });
  }

  // Recent activity
  const recentAnalyses = analyses
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 5)
    .map(a => ({
      id: a.analysisId,
      filename: a.filename,
      confidence: a.confidence,
      threatLevel: a.threatLevel,
      timestamp: a.timestamp
    }));

  res.json({
    success: true,
    data: {
      overview: {
        totalAnalyses,
        deepfakesDetected,
        avgConfidence: Math.round(avgConfidence),
        detectionRate: totalAnalyses > 0 ? Math.round((deepfakesDetected / totalAnalyses) * 100) : 0
      },
      threatLevelStats,
      fileTypeStats,
      monthlyTrend,
      recentAnalyses
    }
  });
}));

// DELETE /api/history/:analysisId - Delete specific analysis
router.delete('/:analysisId', authenticate, wrapAsync(async (req, res) => {
  const { analysisId } = req.params;

  const analysis = await databaseService.getAnalysisById(analysisId);
  
  if (!analysis) {
    return res.status(404).json({
      success: false,
      error: {
        message: 'Analysis not found',
        code: 'ANALYSIS_NOT_FOUND'
      }
    });
  }

  // Check if user owns this analysis
  if (analysis.userId && analysis.userId.toString() !== req.user.id) {
    return res.status(403).json({
      success: false,
      error: {
        message: 'Access denied',
        code: 'ACCESS_DENIED'
      }
    });
  }

  // Delete analysis (you'd need to implement this method in DatabaseService)
  await databaseService.deleteAnalysis(analysisId);

  res.json({
    success: true,
    message: 'Analysis deleted successfully'
  });
}));

// DELETE /api/history - Clear all history (with confirmation)
router.delete('/', authenticate, wrapAsync(async (req, res) => {
  const { confirmed } = req.query;

  if (confirmed !== 'true') {
    return res.status(400).json({
      success: false,
      error: {
        message: 'Confirmation required. Add ?confirmed=true to delete all history.',
        code: 'CONFIRMATION_REQUIRED'
      }
    });
  }

  // Delete all user analyses (you'd need to implement this method)
  await databaseService.clearUserHistory(req.user.id);

  res.json({
    success: true,
    message: 'All analysis history cleared successfully'
  });
}));

// GET /api/history/export - Export analysis history
router.get('/export', authenticate, wrapAsync(async (req, res) => {
  const { format = 'json' } = req.query;

  const userAnalyses = await databaseService.getUserAnalyses(req.user.id, { limit: 1000 });
  const analyses = userAnalyses.analyses;

  if (format === 'csv') {
    // Convert to CSV
    const csv = convertToCSV(analyses);
    
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="deepfake-analysis-${Date.now()}.csv"`);
    res.send(csv);
  } else if (format === 'pdf') {
    // Convert to PDF (you'd need a PDF library like pdfkit)
    res.status(501).json({
      success: false,
      error: {
        message: 'PDF export not yet implemented',
        code: 'NOT_IMPLEMENTED'
      }
    });
  } else {
    // Default to JSON
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="deepfake-analysis-${Date.now()}.json"`);
    res.json({
      success: true,
      data: analyses,
      exportedAt: new Date().toISOString(),
      totalRecords: analyses.length
    });
  }
}));

// Helper function to convert analyses to CSV
function convertToCSV(analyses) {
  const headers = [
    'Analysis ID',
    'Filename',
    'File Type',
    'File Size',
    'Timestamp',
    'Is Deepfake',
    'Confidence',
    'Threat Level',
    'Processing Time',
    'Manipulation Type'
  ];

  const rows = analyses.map(analysis => [
    analysis.analysisId,
    analysis.filename,
    analysis.fileType,
    analysis.fileSize,
    analysis.timestamp,
    analysis.isDeepfake,
    analysis.confidence,
    analysis.threatLevel,
    analysis.processingTime,
    analysis.manipulationType ? analysis.manipulationType.join(';') : ''
  ]);

  const csvContent = [
    headers.join(','),
    ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
  ].join('\n');

  return csvContent;
}

module.exports = router;
