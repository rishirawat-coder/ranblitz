const express = require('express');
const authMiddleware = require('../../middlewares/authMiddleware');
const uploadController = require('../../controllers/uploadController');
const { upload } = require('../../utils/fileUpload');

const router = express.Router();

// Upload a file
router.post('/', authMiddleware, upload.single('file'), uploadController.upload);

// Get upload configuration info
router.get('/info', authMiddleware, uploadController.getUploadInfo);

module.exports = router;

