const express = require('express');
const router = express.Router();
const {
  upload,
  MAX_FILES_PER_UPLOAD
} = require('../middleware/upload');
const {
  uploadVideo,
  getVideos,
  getVideoById,
  cancelVideoById,
  cancelAllQueuedVideos,
  downloadVideoFile
} = require('../controllers/videoController');

router.post('/upload', upload.array('videos', MAX_FILES_PER_UPLOAD), uploadVideo);
router.post('/cancel-all', cancelAllQueuedVideos);
router.get('/', getVideos);
router.post('/:id/cancel', cancelVideoById);
router.get('/:id/download', downloadVideoFile);
router.get('/:id', getVideoById);

module.exports = router;
