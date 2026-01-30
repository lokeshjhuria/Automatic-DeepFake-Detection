const mongoose = require('mongoose');
const logger = require('../utils/logger');

// Analysis Schema
const analysisSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false },
  filename: { type: String, required: true },
  fileSize: { type: Number, required: true },
  fileType: { type: String, required: true },
  fileHash: { type: String, required: true, unique: true },
  
  // Analysis results
  isDeepfake: { type: Boolean, required: true },
  confidence: { type: Number, required: true, min: 0, max: 100 },
  threatLevel: { type: String, enum: ['minimal', 'low', 'medium', 'high', 'critical'] },
  manipulationType: [{ type: String }],
  
  // Model scores
  modelScores: {
    facial: { type: Number, min: 0, max: 100 },
    frequency: { type: Number, min: 0, max: 100 },
    artifact: { type: Number, min: 0, max: 100 },
    ensemble: { type: Number, min: 0, max: 100 }
  },
  
  // Detailed analysis
  detailedAnalysis: {
    facialLandmarks: Object,
    compressionArtifacts: Object,
    noisePatterns: Object,
    colorConsistency: Object,
    edgeArtifacts: Object
  },
  
  // Metadata
  metadata: {
    created: Date,
    modified: Date,
    exif: Object
  },
  
  // Quality and processing
  qualityScore: { type: Number, min: 0, max: 100 },
  processingTime: { type: Number }, // in milliseconds
  
  // Recommendations
  recommendations: [{ type: String }],
  
  // Timestamps
  timestamp: { type: Date, default: Date.now },
  analysisId: { type: String, required: true, unique: true }
});

// User Schema
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  
  // Usage statistics
  totalAnalyses: { type: Number, default: 0 },
  deepfakesDetected: { type: Number, default: 0 },
  
  // Subscription/plan info
  plan: { type: String, enum: ['free', 'pro', 'enterprise'], default: 'free' },
  monthlyQuota: { type: Number, default: 100 },
  monthlyUsage: { type: Number, default: 0 },
  quotaResetDate: { type: Date },
  
  // Preferences
  settings: {
    sensitivity: { type: String, enum: ['low', 'medium', 'high', 'paranoid'], default: 'medium' },
    confidenceThreshold: { type: Number, default: 75, min: 50, max: 95 },
    autoSaveHistory: { type: Boolean, default: true },
    emailNotifications: { type: Boolean, default: false }
  },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now },
  lastLogin: { type: Date },
  isActive: { type: Boolean, default: true }
});

// Batch Schema
const batchSchema = new mongoose.Schema({
  batchId: { type: String, required: true, unique: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: false },
  
  // Batch details
  totalFiles: { type: Number, required: true },
  completedFiles: { type: Number, default: 0 },
  failedFiles: { type: Number, default: 0 },
  
  // Status
  status: { type: String, enum: ['pending', 'processing', 'completed', 'failed'], default: 'pending' },
  progress: { type: Number, default: 0, min: 0, max: 100 },
  
  // Options used
  options: {
    sensitivity: String,
    analysisMode: String,
    outputFormat: String
  },
  
  // Results
  results: [{
    filename: String,
    status: String,
    analysisId: String,
    error: String
  }],
  
  // Timestamps
  createdAt: { type: Date, default: Date.now },
  completedAt: Date,
  processingTime: Number // in milliseconds
});

// API Key Schema
const apiKeySchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  key: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  
  // Usage limits
  requestsPerHour: { type: Number, default: 1000 },
  requestsThisHour: { type: Number, default: 0 },
  hourResetTime: { type: Date },
  
  // Permissions
  permissions: [{
    type: String,
    enum: ['analyze', 'batch', 'history', 'stats']
  }],
  
  // Status
  isActive: { type: Boolean, default: true },
  lastUsed: { type: Date },
  
  // Timestamps
  createdAt: { type: Date, default: Date.now },
  expiresAt: Date
});

class DatabaseService {
  constructor() {
    this.connection = null;
    this.models = {
      Analysis: null,
      User: null,
      Batch: null,
      ApiKey: null
    };
  }

  async connect() {
    try {
      const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017/deepfake-detector';
      
      this.connection = await mongoose.connect(mongoUri, {
        useNewUrlParser: true,
        useUnifiedTopology: true,
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 5000,
        socketTimeoutMS: 45000,
      });
      
      // Initialize models
      this.models.Analysis = mongoose.model('Analysis', analysisSchema);
      this.models.User = mongoose.model('User', userSchema);
      this.models.Batch = mongoose.model('Batch', batchSchema);
      this.models.ApiKey = mongoose.model('ApiKey', apiKeySchema);
      
      logger.info('Connected to MongoDB successfully');
      
      // Create indexes for better performance
      await this.createIndexes();
      
    } catch (error) {
      logger.error('Database connection error:', error);
      throw error;
    }
  }

  async createIndexes() {
    try {
      // Analysis indexes
      await this.models.Analysis.createIndexes([
        { key: { fileHash: 1 }, unique: true },
        { key: { userId: 1, timestamp: -1 } },
        { key: { timestamp: -1 } },
        { key: { isDeepfake: 1 } },
        { key: { threatLevel: 1 } }
      ]);
      
      // User indexes
      await this.models.User.createIndexes([
        { key: { username: 1 }, unique: true },
        { key: { email: 1 }, unique: true },
        { key: { createdAt: -1 } }
      ]);
      
      // Batch indexes
      await this.models.Batch.createIndexes([
        { key: { batchId: 1 }, unique: true },
        { key: { userId: 1, createdAt: -1 } },
        { key: { status: 1 } }
      ]);
      
      // API Key indexes
      await this.models.ApiKey.createIndexes([
        { key: { key: 1 }, unique: true },
        { key: { userId: 1 } },
        { key: { isActive: 1 } }
      ]);
      
      logger.info('Database indexes created successfully');
      
    } catch (error) {
      logger.error('Error creating database indexes:', error);
    }
  }

  async disconnect() {
    try {
      if (this.connection) {
        await mongoose.disconnect();
        logger.info('Disconnected from MongoDB');
      }
    } catch (error) {
      logger.error('Error disconnecting from database:', error);
    }
  }

  // User management
  async createUser(userData) {
    try {
      const user = new this.models.User(userData);
      return await user.save();
    } catch (error) {
      logger.error('Error creating user:', error);
      throw error;
    }
  }

  async findUserById(userId) {
    try {
      return await this.models.User.findById(userId);
    } catch (error) {
      logger.error('Error finding user by ID:', error);
      throw error;
    }
  }

  async findUserByEmail(email) {
    try {
      return await this.models.User.findOne({ email });
    } catch (error) {
      logger.error('Error finding user by email:', error);
      throw error;
    }
  }

  async updateUser(userId, updateData) {
    try {
      return await this.models.User.findByIdAndUpdate(userId, updateData, { new: true });
    } catch (error) {
      logger.error('Error updating user:', error);
      throw error;
    }
  }

  // Analysis management
  async saveAnalysis(userId, analysisData) {
    try {
      const analysis = new this.models.Analysis({
        userId,
        ...analysisData
      });
      
      const result = await analysis.save();
      
      // Update user statistics
      if (userId) {
        await this.updateUserStats(userId, analysisData.isDeepfake);
      }
      
      return result;
    } catch (error) {
      logger.error('Error saving analysis:', error);
      throw error;
    }
  }

  async getAnalysisById(analysisId) {
    try {
      return await this.models.Analysis.findOne({ analysisId });
    } catch (error) {
      logger.error('Error getting analysis by ID:', error);
      throw error;
    }
  }

  async getUserAnalyses(userId, options = {}) {
    try {
      const {
        page = 1,
        limit = 20,
        sortBy = 'timestamp',
        sortOrder = 'desc',
        filter = {}
      } = options;
      
      const query = { userId, ...filter };
      const sort = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };
      
      const analyses = await this.models.Analysis
        .find(query)
        .sort(sort)
        .limit(limit * 1)
        .skip((page - 1) * limit)
        .exec();
      
      const total = await this.models.Analysis.countDocuments(query);
      
      return {
        analyses,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit)
        }
      };
    } catch (error) {
      logger.error('Error getting user analyses:', error);
      throw error;
    }
  }

  async getAnalysesByHash(fileHash) {
    try {
      return await this.models.Analysis.findOne({ fileHash });
    } catch (error) {
      logger.error('Error getting analysis by hash:', error);
      throw error;
    }
  }

  async updateUserStats(userId, isDeepfake) {
    try {
      await this.models.User.findByIdAndUpdate(userId, {
        $inc: {
          totalAnalyses: 1,
          deepfakesDetected: isDeepfake ? 1 : 0,
          monthlyUsage: 1
        }
      });
    } catch (error) {
      logger.error('Error updating user stats:', error);
    }
  }

  // Batch management
  async createBatch(batchData) {
    try {
      const batch = new this.models.Batch(batchData);
      return await batch.save();
    } catch (error) {
      logger.error('Error creating batch:', error);
      throw error;
    }
  }

  async updateBatch(batchId, updateData) {
    try {
      return await this.models.Batch.findOneAndUpdate(
        { batchId },
        updateData,
        { new: true }
      );
    } catch (error) {
      logger.error('Error updating batch:', error);
      throw error;
    }
  }

  async getBatch(batchId) {
    try {
      return await this.models.Batch.findOne({ batchId });
    } catch (error) {
      logger.error('Error getting batch:', error);
      throw error;
    }
  }

  async getUserBatches(userId, options = {}) {
    try {
      const {
        page = 1,
        limit = 10,
        sortBy = 'createdAt',
        sortOrder = 'desc'
      } = options;
      
      const query = { userId };
      const sort = { [sortBy]: sortOrder === 'desc' ? -1 : 1 };
      
      const batches = await this.models.Batch
        .find(query)
        .sort(sort)
        .limit(limit * 1)
        .skip((page - 1) * limit)
        .exec();
      
      const total = await this.models.Batch.countDocuments(query);
      
      return {
        batches,
        pagination: {
          page,
          limit,
          total,
          pages: Math.ceil(total / limit)
        }
      };
    } catch (error) {
      logger.error('Error getting user batches:', error);
      throw error;
    }
  }

  // API Key management
  async createApiKey(userId, keyData) {
    try {
      const apiKey = new this.models.ApiKey({
        userId,
        ...keyData
      });
      return await apiKey.save();
    } catch (error) {
      logger.error('Error creating API key:', error);
      throw error;
    }
  }

  async findApiKey(key) {
    try {
      return await this.models.ApiKey.findOne({ key, isActive: true });
    } catch (error) {
      logger.error('Error finding API key:', error);
      throw error;
    }
  }

  async updateApiKeyUsage(keyId) {
    try {
      return await this.models.ApiKey.findByIdAndUpdate(keyId, {
        $inc: { requestsThisHour: 1 },
        lastUsed: new Date()
      });
    } catch (error) {
      logger.error('Error updating API key usage:', error);
    }
  }

  async resetApiKeyHourlyUsage() {
    try {
      await this.models.ApiKey.updateMany(
        {},
        {
          requestsThisHour: 0,
          hourResetTime: new Date()
        }
      );
      logger.info('API key hourly usage reset');
    } catch (error) {
      logger.error('Error resetting API key usage:', error);
    }
  }

  // Statistics
  async getStatistics() {
    try {
      const [
        totalAnalyses,
        totalDeepfakes,
        totalUsers,
        totalBatches,
        recentAnalyses
      ] = await Promise.all([
        this.models.Analysis.countDocuments(),
        this.models.Analysis.countDocuments({ isDeepfake: true }),
        this.models.User.countDocuments({ isActive: true }),
        this.models.Batch.countDocuments(),
        this.models.Analysis.countDocuments({
          timestamp: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
        })
      ]);
      
      const threatLevelStats = await this.models.Analysis.aggregate([
        { $group: { _id: '$threatLevel', count: { $sum: 1 } } }
      ]);
      
      const fileTypeStats = await this.models.Analysis.aggregate([
        { $group: { _id: '$fileType', count: { $sum: 1 } } }
      ]);
      
      return {
        totalAnalyses,
        totalDeepfakes,
        totalUsers,
        totalBatches,
        recentAnalyses,
        threatLevelStats: threatLevelStats.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        fileTypeStats: fileTypeStats.reduce((acc, item) => {
          acc[item._id] = item.count;
          return acc;
        }, {}),
        deepfakeDetectionRate: totalAnalyses > 0 ? (totalDeepfakes / totalAnalyses * 100).toFixed(2) : 0
      };
    } catch (error) {
      logger.error('Error getting statistics:', error);
      throw error;
    }
  }

  // Cleanup
  async cleanupOldData() {
    try {
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      
      // Clean up old analyses for free users
      await this.models.Analysis.deleteMany({
        userId: { $exists: true },
        timestamp: { $lt: thirtyDaysAgo },
        'userId.plan': 'free'
      });
      
      logger.info('Old data cleanup completed');
    } catch (error) {
      logger.error('Error during data cleanup:', error);
    }
  }
}

module.exports = DatabaseService;
