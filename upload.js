const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const logger = require('../utils/logger');

// Ensure upload directory exists
const uploadDir = path.join(__dirname, '../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configure storage
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const userDir = req.user ? `user_${req.user.id}` : 'anonymous';
    const userUploadDir = path.join(uploadDir, userDir);
    
    // Create user-specific directory if it doesn't exist
    if (!fs.existsSync(userUploadDir)) {
      fs.mkdirSync(userUploadDir, { recursive: true });
    }
    
    cb(null, userUploadDir);
  },
  
  filename: (req, file, cb) => {
    // Generate unique filename with timestamp and random string
    const timestamp = Date.now();
    const randomString = crypto.randomBytes(8).toString('hex');
    const ext = path.extname(file.originalname);
    const name = path.basename(file.originalname, ext);
    
    // Sanitize filename
    const sanitizedName = name.replace(/[^a-zA-Z0-9_-]/g, '_');
    
    const filename = `${sanitizedName}_${timestamp}_${randomString}${ext}`;
    cb(null, filename);
  }
});

// File filter function
const fileFilter = (req, file, cb) => {
  // Allowed MIME types
  const allowedTypes = {
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/png': ['.png'],
    'image/gif': ['.gif'],
    'image/webp': ['.webp'],
    'video/mp4': ['.mp4'],
    'video/avi': ['.avi'],
    'video/webm': ['.webm'],
    'video/mov': ['.mov'],
    'video/quicktime': ['.mov']
  };

  const allowedExtensions = Object.values(allowedTypes).flat();
  const fileExtension = path.extname(file.originalname).toLowerCase();

  // Check MIME type
  if (!allowedTypes[file.mimetype]) {
    const error = new Error('Invalid file type');
    error.code = 'INVALID_FILE_TYPE';
    error.allowedTypes = Object.keys(allowedTypes);
    return cb(error, false);
  }

  // Check file extension
  if (!allowedExtensions.includes(fileExtension)) {
    const error = new Error('Invalid file extension');
    error.code = 'INVALID_FILE_EXTENSION';
    error.allowedExtensions = allowedExtensions;
    return cb(error, false);
  }

  // Additional validation for image files
  if (file.mimetype.startsWith('image/')) {
    // Check file signature (magic numbers)
    const allowedSignatures = {
      'image/jpeg': [0xFF, 0xD8, 0xFF],
      'image/png': [0x89, 0x50, 0x4E, 0x47],
      'image/gif': [0x47, 0x49, 0x46],
      'image/webp': [0x52, 0x49, 0x46, 0x46]
    };

    // This would require reading the file buffer, which is complex with multer
    // For now, we'll rely on MIME type and extension validation
  }

  cb(null, true);
};

// Configure multer
const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 100 * 1024 * 1024, // 100MB
    files: 50, // Maximum 50 files
    fields: 20, // Maximum 20 fields
    fieldNameSize: 100, // Maximum field name size
    fieldSize: 1024 * 1024 // Maximum field value size (1MB)
  }
});

// Error handling middleware for multer
const handleUploadError = (error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        return res.status(413).json({
          error: 'File too large',
          message: 'Maximum file size is 100MB',
          code: 'FILE_SIZE_EXCEEDED'
        });
      
      case 'LIMIT_FILE_COUNT':
        return res.status(413).json({
          error: 'Too many files',
          message: 'Maximum 50 files allowed per request',
          code: 'FILE_COUNT_EXCEEDED'
        });
      
      case 'LIMIT_FIELD_COUNT':
        return res.status(413).json({
          error: 'Too many fields',
          message: 'Maximum 20 fields allowed',
          code: 'FIELD_COUNT_EXCEEDED'
        });
      
      case 'LIMIT_FIELD_KEY':
        return res.status(413).json({
          error: 'Field name too long',
          message: 'Maximum field name length is 100 characters',
          code: 'FIELD_NAME_TOO_LONG'
        });
      
      case 'LIMIT_FIELD_VALUE':
        return res.status(413).json({
          error: 'Field value too large',
          message: 'Maximum field value size is 1MB',
          code: 'FIELD_VALUE_TOO_LARGE'
        });
      
      case 'LIMIT_UNEXPECTED_FILE':
        return res.status(400).json({
          error: 'Unexpected field',
          message: 'Unexpected file field in request',
          code: 'UNEXPECTED_FILE_FIELD'
        });
      
      default:
        return res.status(400).json({
          error: 'Upload error',
          message: error.message,
          code: 'UPLOAD_ERROR'
        });
    }
  }

  if (error.code === 'INVALID_FILE_TYPE') {
    return res.status(400).json({
      error: 'Invalid file type',
      message: `Allowed types: ${error.allowedTypes.join(', ')}`,
      code: 'INVALID_FILE_TYPE'
    });
  }

  if (error.code === 'INVALID_FILE_EXTENSION') {
    return res.status(400).json({
      error: 'Invalid file extension',
      message: `Allowed extensions: ${error.allowedExtensions.join(', ')}`,
      code: 'INVALID_FILE_EXTENSION'
    });
  }

  // Pass other errors to the next middleware
  next(error);
};

// File cleanup utility
const cleanupUploadedFiles = async (files) => {
  const cleanupPromises = files.map(file => {
    return new Promise((resolve) => {
      fs.unlink(file.path, (err) => {
        if (err) {
          logger.error(`Error deleting file ${file.path}:`, err);
        } else {
          logger.info(`Deleted file: ${file.path}`);
        }
        resolve();
      });
    });
  });

  await Promise.all(cleanupPromises);
};

// File validation utility
const validateFile = async (filePath, mimeType) => {
  try {
    const stats = await fs.promises.stat(filePath);
    
    // Check if file actually exists and has content
    if (stats.size === 0) {
      throw new Error('File is empty');
    }

    // Additional validation based on file type
    if (mimeType.startsWith('image/')) {
      // Could add image-specific validation here
      // For example, checking image dimensions, format validity, etc.
    } else if (mimeType.startsWith('video/')) {
      // Could add video-specific validation here
      // For example, checking video duration, codec validity, etc.
    }

    return true;
  } catch (error) {
    logger.error(`File validation error for ${filePath}:`, error);
    throw error;
  }
};

// Virus scanning (placeholder - would integrate with actual antivirus)
const scanFile = async (filePath) => {
  try {
    // This is a placeholder for virus scanning
    // In production, you would integrate with antivirus software like:
    // - ClamAV
    // - Windows Defender
    // - McAfee
    // - etc.
    
    logger.info(`Scanning file: ${filePath}`);
    
    // Simulate scanning delay
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // For demonstration, always return clean
    return {
      clean: true,
      threats: []
    };
  } catch (error) {
    logger.error(`Virus scanning error for ${filePath}:`, error);
    throw error;
  }
};

// File metadata extraction
const extractFileMetadata = async (file) => {
  try {
    const stats = await fs.promises.stat(file.path);
    
    const metadata = {
      originalName: file.originalname,
      filename: file.filename,
      path: file.path,
      size: stats.size,
      mimeType: file.mimetype,
      encoding: file.encoding,
      uploadedAt: new Date(),
      lastModified: stats.mtime,
      created: stats.birthtime
    };

    // Calculate file hash
    const fileBuffer = await fs.promises.readFile(file.path);
    const hash = crypto.createHash('sha256');
    hash.update(fileBuffer);
    metadata.hash = hash.digest('hex');

    return metadata;
  } catch (error) {
    logger.error(`Metadata extraction error for ${file.path}:`, error);
    throw error;
  }
};

// Temporary file cleanup (run periodically)
const scheduleCleanup = () => {
  const cron = require('node-cron');
  
  // Clean up temporary files every hour
  cron.schedule('0 * * * *', async () => {
    try {
      logger.info('Starting temporary file cleanup...');
      
      const maxAge = 24 * 60 * 60 * 1000; // 24 hours
      const now = Date.now();
      
      const cleanDirectory = async (dir) => {
        const files = await fs.promises.readdir(dir);
        
        for (const file of files) {
          const filePath = path.join(dir, file);
          const stats = await fs.promises.stat(filePath);
          
          if (now - stats.mtime.getTime() > maxAge) {
            await fs.promises.unlink(filePath);
            logger.info(`Deleted old temporary file: ${filePath}`);
          }
        }
      };
      
      // Clean up user directories
      const userDirs = await fs.promises.readdir(uploadDir);
      
      for (const userDir of userDirs) {
        const userDirPath = path.join(uploadDir, userDir);
        const stats = await fs.promises.stat(userDirPath);
        
        if (stats.isDirectory()) {
          await cleanDirectory(userDirPath);
        }
      }
      
      logger.info('Temporary file cleanup completed');
    } catch (error) {
      logger.error('Temporary file cleanup failed:', error);
    }
  });
};

// Start cleanup schedule
scheduleCleanup();

module.exports = {
  upload,
  handleUploadError,
  cleanupUploadedFiles,
  validateFile,
  scanFile,
  extractFileMetadata,
  storage,
  fileFilter
};
