const { Video } = require('../models/Video');
const AppError = require('../utils/AppError');
const {
  createMp4Conversion,
  ConversionCancelledError
} = require('../services/ffmpegService');
const {
  sendBatchStartedNotificationIfNeeded,
  sendBatchCompletedSummaryIfReady
} = require('../services/uploadBatchNotifications');

let queue = [];
let isProcessing = false;
let currentJobId = null;
let currentJobControl = null;
let currentProcessingPromise = null;
const queuedVideoIds = new Set();
const USER_CANCELLED_MESSAGE = 'Cancelled by user.';

const createDeferred = () => {
  let resolve;
  let reject;

  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
};

const createCurrentJobControl = (videoId) => {
  const cancelHandlerDeferred = createDeferred();
  let handlerBound = false;
  let cancelPromise = null;

  return {
    videoId,
    bindCancelHandler(cancelHandler) {
      if (handlerBound) {
        return;
      }

      handlerBound = true;
      cancelHandlerDeferred.resolve(cancelHandler);
    },
    rejectCancelHandler(error) {
      if (handlerBound) {
        return;
      }

      handlerBound = true;
      cancelHandlerDeferred.reject(error);
    },
    async cancel() {
      if (!cancelPromise) {
        cancelPromise = (async () => {
          const cancelHandler = await cancelHandlerDeferred.promise;
          return cancelHandler();
        })();
      }

      return cancelPromise;
    }
  };
};

const removeQueuedVideo = (videoId) => {
  const normalizedVideoId = String(videoId);
  const previousLength = queue.length;
  queue = queue.filter((queuedVideoId) => queuedVideoId !== normalizedVideoId);
  const removed = previousLength !== queue.length;
  const removedFromSet = queuedVideoIds.delete(normalizedVideoId);

  return removed || removedFromSet;
};

const markVideoCancelled = async (video, progressOverride = null) => {
  const updatePayload = {
    status: 'cancelled',
    convertedFilePath: null,
    errorMessage: USER_CANCELLED_MESSAGE
  };

  if (typeof progressOverride === 'number') {
    updatePayload.progress = Math.max(0, Math.min(100, Math.round(progressOverride)));
  }

  await Video.findByIdAndUpdate(video._id, updatePayload);
  await sendBatchCompletedSummaryIfReady(video.uploadBatchId);
};

const enqueue = (videoId) => {
  const normalizedVideoId = String(videoId);

  if (queuedVideoIds.has(normalizedVideoId) || currentJobId === normalizedVideoId) {
    console.log(`[Queue] Duplicate enqueue ignored for video: ${normalizedVideoId}`);
    return false;
  }

  queue.push(normalizedVideoId);
  queuedVideoIds.add(normalizedVideoId);
  console.log(`[Queue] Video added to queue: ${normalizedVideoId}. Queue length: ${queue.length}`);
  void processNext();
  return normalizedVideoId;
};

const processVideo = async (videoId, jobControl) => {
  console.log(`[Queue] Job started: ${videoId}`);

  let cancelHandlerBound = false;

  try {
    const video = await Video.findById(videoId);
    if (!video) {
      throw new Error(`Video not found: ${videoId}`);
    }

    if (!video.filePath) {
      throw new Error(`filePath is missing for video ${videoId}`);
    }

    await Video.findByIdAndUpdate(videoId, {
      status: 'converting',
      progress: 0,
      errorMessage: null
    });

    await sendBatchStartedNotificationIfNeeded(video.uploadBatchId);

    let lastProgress = -1;
    const persistProgress = async (rawProgress) => {
      const normalizedProgress = Math.max(0, Math.min(100, Math.round(rawProgress)));
      if (normalizedProgress <= lastProgress) {
        return;
      }
      lastProgress = normalizedProgress;

      try {
        await Video.findByIdAndUpdate(videoId, {
          status: 'converting',
          progress: normalizedProgress
        });
      } catch (progressError) {
        const message = progressError instanceof Error ? progressError.message : String(progressError);
        console.error(`[Queue] Failed to persist progress for ${videoId}: ${message}`);
      }
    };

    const conversion = createMp4Conversion(video.filePath, {
      outputBaseName: videoId,
      onProgress: (progress) => {
        void persistProgress(progress);
      }
    });

    jobControl.bindCancelHandler(() => conversion.cancel());
    cancelHandlerBound = true;

    try {
      const convertedFilePath = await conversion.promise;

      await Video.findByIdAndUpdate(videoId, {
        status: 'completed',
        progress: 100,
        convertedFilePath,
        errorMessage: null
      });

      await sendBatchCompletedSummaryIfReady(video.uploadBatchId);

      console.log(`[Queue] Job completed: ${videoId}`);
      return { outcome: 'completed' };
    } catch (error) {
      if (error instanceof ConversionCancelledError) {
        const cancelledProgress = Math.max(0, lastProgress);
        console.warn(`[Queue] Job cancelled: ${videoId}`);
        console.warn(`[Queue] Cancellation details: ${error.message}`);

        await markVideoCancelled(video, cancelledProgress);
        return { outcome: 'cancelled' };
      }

      throw error;
    }
  } catch (error) {
    if (!cancelHandlerBound) {
      jobControl.rejectCancelHandler(error);
    }

    throw error;
  }
};

const processNext = async () => {
  if (isProcessing) {
    return;
  }

  const nextVideoId = queue.shift() || null;
  if (!nextVideoId) {
    return;
  }

  isProcessing = true;
  currentJobId = nextVideoId;
  currentJobControl = createCurrentJobControl(nextVideoId);
  queuedVideoIds.delete(nextVideoId);
  currentProcessingPromise = processVideo(nextVideoId, currentJobControl);

  try {
    await currentProcessingPromise;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown conversion error';
    const stack = error instanceof Error ? error.stack : String(error);
    console.error(`[Queue] Job failed: ${nextVideoId}. ${message}`);
    console.error(`[Queue] Failure stack: ${stack}`);

    await Video.findByIdAndUpdate(nextVideoId, {
      status: 'failed',
      errorMessage: message
    });

    const failedVideo = await Video.findById(nextVideoId)
      .select('uploadBatchId')
      .lean();

    await sendBatchCompletedSummaryIfReady(failedVideo?.uploadBatchId || null);
  } finally {
    currentProcessingPromise = null;
    currentJobControl = null;
    currentJobId = null;
    isProcessing = false;

    // Auto-trigger next queued job (FIFO).
    void processNext();
  }
};

const getQueueStatus = () => ({
  isProcessing,
  currentJobId,
  queueLength: queue.length,
  queuedVideoIds: [...queue]
});

const cancelVideo = async (videoId) => {
  const normalizedVideoId = String(videoId);
  const video = await Video.findById(normalizedVideoId);

  if (!video) {
    throw new AppError('Video not found.', 404);
  }

  if (currentJobId === normalizedVideoId && currentJobControl) {
    await currentJobControl.cancel();

    if (currentProcessingPromise) {
      await currentProcessingPromise.catch(() => undefined);
    }

    const refreshedVideo = await Video.findById(normalizedVideoId).lean();
    return {
      cancelled: true,
      scope: 'active',
      video: refreshedVideo
    };
  }

  if (queuedVideoIds.has(normalizedVideoId)) {
    removeQueuedVideo(normalizedVideoId);
    await markVideoCancelled(video, video.progress);

    const refreshedVideo = await Video.findById(normalizedVideoId).lean();
    return {
      cancelled: true,
      scope: 'pending',
      video: refreshedVideo
    };
  }

  if (video.status === 'cancelled') {
    throw new AppError('Video is already cancelled.', 409);
  }

  if (['completed', 'failed'].includes(video.status)) {
    throw new AppError(`Cannot cancel a ${video.status} video.`, 409);
  }

  throw new AppError('Only active and pending videos can be cancelled.', 409);
};

const cancelAllVideos = async () => {
  const pendingVideoIds = [...queue];
  const cancelledVideoIds = [];

  for (const pendingVideoId of pendingVideoIds) {
    const pendingVideo = await Video.findById(pendingVideoId);
    removeQueuedVideo(pendingVideoId);

    if (!pendingVideo) {
      continue;
    }

    await markVideoCancelled(pendingVideo, pendingVideo.progress);
    cancelledVideoIds.push(String(pendingVideo._id));
  }

  const activeVideoId = currentJobId;
  if (activeVideoId && currentJobControl) {
    await currentJobControl.cancel();

    if (currentProcessingPromise) {
      await currentProcessingPromise.catch(() => undefined);
    }

    cancelledVideoIds.push(activeVideoId);
  }

  return {
    cancelledCount: cancelledVideoIds.length,
    cancelledVideoIds
  };
};

const rehydrateQueue = async () => {
  const staleStatuses = ['pending', 'uploading', 'converting'];
  const staleVideos = await Video.find({
    status: { $in: staleStatuses }
  })
    .sort({ createdAt: 1 })
    .select('_id status originalName')
    .lean();

  if (staleVideos.length === 0) {
    console.log('[Queue] No stale jobs found during startup rehydration.');
    return 0;
  }

  queue = [];
  queuedVideoIds.clear();
  isProcessing = false;
  currentJobId = null;
  currentJobControl = null;
  currentProcessingPromise = null;

  let requeuedCount = 0;

  for (const staleVideo of staleVideos) {
    const staleVideoId = String(staleVideo._id);
    if (staleVideo.status !== 'pending') {
      await Video.findByIdAndUpdate(staleVideoId, {
        status: 'pending',
        errorMessage: null
      });
    }

    queue.push(staleVideoId);
    queuedVideoIds.add(staleVideoId);
    requeuedCount += 1;
  }

  console.log(`[Queue] Rehydrated ${requeuedCount} pending job(s) on startup.`);

  if (requeuedCount > 0) {
    void processNext();
  }

  return requeuedCount;
};

module.exports = {
  enqueue,
  processNext,
  getQueueStatus,
  rehydrateQueue,
  cancelVideo,
  cancelAllVideos
};
