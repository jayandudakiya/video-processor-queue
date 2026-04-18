const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const { Video } = require('../models/Video');
const { UploadBatch } = require('../models/UploadBatch');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const {
  assertVerifiedEmailToken,
  normalizeEmail
} = require('../services/emailVerificationService');
const {
  enqueue,
  cancelVideo,
  cancelAllVideos
} = require('../queue/videoQueue');

const BACKEND_ROOT = path.resolve(__dirname, '../..');
const UPLOADS_DIR = path.join(BACKEND_ROOT, 'uploads');

const toRelativePath = (filePath) => {
  const absolutePath = path.isAbsolute(filePath)
    ? filePath
    : path.join(BACKEND_ROOT, filePath);

  return path.relative(BACKEND_ROOT, absolutePath).split(path.sep).join('/');
};

const toAbsolutePath = (filePath) => path.resolve(BACKEND_ROOT, filePath);

const ensurePathWithinUploads = (absolutePath) => {
  const relativePath = path.relative(UPLOADS_DIR, absolutePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new AppError('Resolved media path is outside the uploads directory.', 500);
  }
};

const getCompletedOutputPath = async (video) => {
  if (!video) {
    throw new AppError('Video not found.', 404);
  }

  if (video.status !== 'completed' || !video.convertedFilePath) {
    throw new AppError('Completed MP4 is not available for this video.', 409);
  }

  const absolutePath = toAbsolutePath(video.convertedFilePath);
  ensurePathWithinUploads(absolutePath);

  try {
    await fs.promises.access(absolutePath, fs.constants.F_OK | fs.constants.R_OK);
  } catch (error) {
    throw new AppError('Completed MP4 file is missing on disk.', 404);
  }

  return absolutePath;
};

const sanitizeBaseName = (rawValue, fallbackValue) => {
  const parsedName = path.parse(String(rawValue || '').trim()).name;
  const safeName = parsedName.replace(/[^a-zA-Z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  return safeName || fallbackValue;
};

const buildMp4DownloadName = (video) => `${sanitizeBaseName(video.originalName, `video-${video._id}`)}.mp4`;

const cleanupUploadedFiles = async (files) => {
  const uploadedFiles = Array.isArray(files) ? files : [];

  await Promise.all(
    uploadedFiles.map(async (file) => {
      if (!file?.path) {
        return;
      }

      try {
        await fs.promises.rm(file.path, { force: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[Upload] Failed to remove file after request rollback: ${file.path}. ${message}`);
      }
    })
  );
};

const uploadVideo = asyncHandler(async (req, res) => {
  const files = req.files || [];
  const createdVideoIds = [];
  let uploadBatch = null;

  try {
    if (!Array.isArray(files) || files.length === 0) {
      throw new AppError('Upload payload is empty. Provide at least one video file.', 400);
    }

    const notificationEmail = req.body?.notificationEmail;
    const verificationToken = req.body?.verificationToken;
    const verification = await assertVerifiedEmailToken(notificationEmail, verificationToken);

    uploadBatch = await UploadBatch.create({
      notificationEmail: verification.email,
      videoCount: files.length
    });

    const videos = [];

    for (const file of files) {
      const video = await Video.create({
        originalName: file.originalname,
        notificationEmail: verification.email,
        uploadBatchId: uploadBatch._id,
        fileSize: typeof file.size === 'number' ? file.size : 0,
        filePath: toRelativePath(file.path),
        status: 'pending',
        progress: 0
      });

      createdVideoIds.push(video._id);
      videos.push(video);
    }

    videos.forEach((video) => {
      enqueue(video._id);
    });

    res.status(201).json({
      success: true,
      message: `${videos.length} video(s) uploaded successfully and added to queue.`,
      data: { videos }
    });
  } catch (error) {
    if (createdVideoIds.length > 0) {
      await Video.deleteMany({
        _id: { $in: createdVideoIds }
      });
    }

    if (uploadBatch?._id) {
      await UploadBatch.findByIdAndDelete(uploadBatch._id);
    }

    await cleanupUploadedFiles(files);
    throw error;
  }
});

const getVideos = asyncHandler(async (req, res) => {
  const notificationEmail =
    typeof req.query?.notificationEmail === 'string' && req.query.notificationEmail.trim().length > 0
      ? normalizeEmail(req.query.notificationEmail)
      : null;

  const videos = await Video.find(notificationEmail ? { notificationEmail } : {})
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    success: true,
    data: { videos }
  });
});

const getVideoById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid video ID format.', 400);
  }

  const video = await Video.findById(id).lean();
  if (!video) {
    throw new AppError('Video not found.', 404);
  }

  res.json({
    success: true,
    data: { video }
  });
});

const cancelVideoById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid video ID format.', 400);
  }

  const result = await cancelVideo(id);

  res.json({
    success: true,
    message: result.scope === 'active'
      ? 'Active conversion cancelled successfully.'
      : 'Pending video cancelled successfully.',
    data: result
  });
});

const cancelAllQueuedVideos = asyncHandler(async (req, res) => {
  const result = await cancelAllVideos();

  res.json({
    success: true,
    message: result.cancelledCount > 0
      ? `${result.cancelledCount} video(s) cancelled successfully.`
      : 'No active or pending videos were available to cancel.',
    data: result
  });
});

const downloadVideoFile = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError('Invalid video ID format.', 400);
  }

  const video = await Video.findById(id).lean();
  const absolutePath = await getCompletedOutputPath(video);
  const downloadFileName = buildMp4DownloadName(video);

  res.download(absolutePath, downloadFileName, (error) => {
    if (!error || res.headersSent) {
      return;
    }

    next(error);
  });
});

module.exports = {
  uploadVideo,
  getVideos,
  getVideoById,
  cancelVideoById,
  cancelAllQueuedVideos,
  downloadVideoFile
};
