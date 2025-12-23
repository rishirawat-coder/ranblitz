const { uploadFile, hasS3Credentials } = require('../utils/fileUpload');

/**
 * Upload a file (image)
 */
const upload = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file uploaded'
      });
    }

    const result = await uploadFile(req.file);

    res.status(200).json({
      success: true,
      message: 'File uploaded successfully',
      data: {
        url: result.url,
        filename: result.filename,
        size: result.size,
        mimetype: result.mimetype,
        storage: result.storage
      }
    });
  } catch (error) {
    console.error('Upload error:', error);
    
    if (error.message.includes('Invalid file type')) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    if (error.message.includes('File too large')) {
      return res.status(400).json({
        success: false,
        message: 'File size exceeds 500MB limit'
      });
    }

    res.status(500).json({
      success: false,
      message: 'File upload failed',
      error: error.message
    });
  }
};

/**
 * Get upload configuration info
 */
const getUploadInfo = async (req, res) => {
  try {
    res.status(200).json({
      success: true,
      data: {
        storage: hasS3Credentials() ? 's3' : 'local',
        maxFileSize: '500MB',
        allowedTypes: [
          // Images
          'image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp',
          // Videos
          'video/mp4', 'video/mpeg', 'video/quicktime', 'video/x-msvideo', // avi
          'video/x-matroska', // mkv
          'video/webm'
        ],
        s3Configured: hasS3Credentials()
      }
    });
  } catch (error) {
    console.error('Get upload info error:', error);
    res.status(500).json({
      success: false,
      message: 'Internal server error'
    });
  }
};

module.exports = {
  upload,
  getUploadInfo
};

