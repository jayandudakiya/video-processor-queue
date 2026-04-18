const multer = require('multer');
const fs = require('fs');
const path = require('path');
const AppError = require('../utils/AppError');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const UPLOADS_DIR = path.join(BACKEND_ROOT, 'uploads');

const MAX_FILES_PER_UPLOAD = Number(process.env.MAX_UPLOAD_FILES || 10);
const MAX_FILE_SIZE_MB = Number(process.env.MAX_UPLOAD_FILE_SIZE_MB || 500);
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;

const SUPPORTED_VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.mkv',
  '.mov',
  '.avi',
  '.webm',
  '.flv',
  '.wmv',
  '.m4v',
  '.mpg',
  '.mpeg',
  '.3gp'
]);

const SUPPORTED_VIDEO_MIME_TYPES = new Set([
  'video/mp4',
  'video/x-matroska',
  'video/quicktime',
  'video/x-msvideo',
  'video/webm',
  'video/x-flv',
  'video/x-ms-wmv',
  'video/x-m4v',
  'video/mpeg',
  'video/3gpp'
]);

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function uploadDestination(req, file, cb) {
    cb(null, UPLOADS_DIR);
  },
  filename: function uploadFilename(req, file, cb) {
    const uniqueSuffix = `${Date.now()}-${Math.round(Math.random() * 1E9)}`;
    cb(null, `${uniqueSuffix}${path.extname(file.originalname)}`);
  }
});

const fileFilter = (req, file, cb) => {
  const extension = path.extname(file.originalname || '').toLowerCase();
  const mimeType = (file.mimetype || '').toLowerCase();

  const isSupportedExtension = Boolean(extension) && SUPPORTED_VIDEO_EXTENSIONS.has(extension);
  const isSupportedMime =
    (Boolean(mimeType) && mimeType.startsWith('video/')) || SUPPORTED_VIDEO_MIME_TYPES.has(mimeType);

  if (!isSupportedExtension && !isSupportedMime) {
    return cb(new AppError(`"${file.originalname}" is not a supported video format.`, 415));
  }

  return cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    files: MAX_FILES_PER_UPLOAD,
    fileSize: MAX_FILE_SIZE_BYTES
  }
});

module.exports = {
  upload,
  UPLOADS_DIR,
  MAX_FILES_PER_UPLOAD,
  MAX_FILE_SIZE_BYTES,
  MAX_FILE_SIZE_MB,
  SUPPORTED_VIDEO_EXTENSIONS,
  SUPPORTED_VIDEO_MIME_TYPES
};
