const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Configure AWS S3 Client (v3)
const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY ? {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
  } : undefined
});

// Check if S3 credentials are available
const hasS3Credentials = () => {
  return !!(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY);
};

// Create uploads directory if it doesn't exist (for local storage)
const uploadsDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Configure multer for memory storage (for S3) or disk storage (for local)
const storage = multer.memoryStorage();

// File filter to accept images and videos
const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    // Images
    'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp',
    // Videos
    'video/mp4', 'video/mpeg', 'video/quicktime', 'video/x-msvideo', // avi
    'video/x-matroska', // mkv
    'video/webm'
  ];
  
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Invalid file type. Allowed: images (JPEG, PNG, GIF, WebP) and videos (MP4, MPEG, MOV, AVI, MKV, WEBM).'), false);
  }
};

// Multer upload configuration
const upload = multer({
  storage: storage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 500 * 1024 * 1024 // 500MB limit
  }
});

/**
 * Generate unique filename
 * @param {string} originalName - Original filename
 * @returns {string} Unique filename
 */
const generateUniqueFilename = (originalName) => {
  const timestamp = Date.now();
  const randomString = crypto.randomBytes(8).toString('hex');
  const ext = path.extname(originalName);
  return `${timestamp}-${randomString}${ext}`;
};

/**
 * Upload file to S3
 * @param {Buffer} fileBuffer - File buffer
 * @param {string} filename - Filename
 * @param {string} mimetype - File mimetype
 * @returns {Promise<string>} S3 file URL
 */
const uploadToS3 = async (fileBuffer, filename, mimetype) => {
  const key = `uploads/${filename}`;
  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_REGION || 'us-east-1';

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    Body: fileBuffer,
    ContentType: mimetype,
    // Note: ACL is deprecated in v3, use bucket policies for public access instead
    // ACL: 'public-read'
  });

  await s3Client.send(command);
  
  // Construct the S3 URL manually
  // Handle different S3 URL formats based on region
  let url;
  if (region === 'us-east-1') {
    // us-east-1 uses s3.amazonaws.com (no region in URL)
    url = `https://${bucket}.s3.amazonaws.com/${key}`;
  } else {
    // Other regions use s3.{region}.amazonaws.com
    url = `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
  }
  return url;
};

/**
 * Upload file locally
 * @param {Buffer} fileBuffer - File buffer
 * @param {string} filename - Filename
 * @returns {Promise<string>} Local file URL
 */
const uploadLocally = async (fileBuffer, filename) => {
  const filePath = path.join(uploadsDir, filename);
  await fs.promises.writeFile(filePath, fileBuffer);
  
  // Return URL path
  const baseUrl = process.env.APP_URL || 'http://localhost:3000';
  return `${baseUrl}/uploads/${filename}`;
};

/**
 * Upload file (to S3 or locally based on credentials)
 * @param {Object} file - Multer file object
 * @returns {Promise<Object>} Upload result with URL
 */
const uploadFile = async (file) => {
  if (!file) {
    throw new Error('No file provided');
  }

  const filename = generateUniqueFilename(file.originalname);
  let fileUrl;

  if (hasS3Credentials()) {
    // Upload to S3
    fileUrl = await uploadToS3(file.buffer, filename, file.mimetype);
  } else {
    // Upload locally
    fileUrl = await uploadLocally(file.buffer, filename);
  }

  return {
    filename: filename,
    url: fileUrl,
    size: file.size,
    mimetype: file.mimetype,
    storage: hasS3Credentials() ? 's3' : 'local'
  };
};

/**
 * Delete file from S3
 * @param {string} fileUrl - File URL
 * @returns {Promise<void>}
 */
const deleteFromS3 = async (fileUrl) => {
  // Extract key from URL
  const urlParts = fileUrl.split('/');
  const key = `uploads/${urlParts[urlParts.length - 1]}`;

  const command = new DeleteObjectCommand({
    Bucket: process.env.AWS_S3_BUCKET,
    Key: key
  });

  await s3Client.send(command);
};

/**
 * Delete file locally
 * @param {string} fileUrl - File URL
 * @returns {Promise<void>}
 */
const deleteLocally = async (fileUrl) => {
  const filename = path.basename(fileUrl);
  const filePath = path.join(uploadsDir, filename);
  
  if (fs.existsSync(filePath)) {
    await fs.promises.unlink(filePath);
  }
};

/**
 * Delete file (from S3 or locally)
 * @param {string} fileUrl - File URL
 * @returns {Promise<void>}
 */
const deleteFile = async (fileUrl) => {
  if (!fileUrl) return;

  try {
    if (fileUrl.includes('amazonaws.com')) {
      // S3 file
      await deleteFromS3(fileUrl);
    } else {
      // Local file
      await deleteLocally(fileUrl);
    }
  } catch (error) {
    console.error('Error deleting file:', error);
    // Don't throw error, just log it
  }
};

module.exports = {
  upload,
  uploadFile,
  deleteFile,
  hasS3Credentials
};

