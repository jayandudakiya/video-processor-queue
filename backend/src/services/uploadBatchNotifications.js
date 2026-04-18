const { Video } = require('../models/Video');
const { UploadBatch } = require('../models/UploadBatch');
const {
  sendBatchStartedEmail,
  sendBatchCompletedSummaryEmail
} = require('./schedulerNotifier');

const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled']);

const sendBatchStartedNotificationIfNeeded = async (uploadBatchId) => {
  if (!uploadBatchId) {
    return false;
  }

  const batch = await UploadBatch.findOneAndUpdate(
    { _id: uploadBatchId, startedNotificationSent: false },
    {
      $set: {
        startedNotificationSent: true,
        startedNotificationSentAt: new Date()
      }
    },
    { new: true }
  );

  if (!batch) {
    return false;
  }

  const videos = await Video.find({ uploadBatchId })
    .sort({ createdAt: 1 })
    .lean();

  await sendBatchStartedEmail({
    email: batch.notificationEmail,
    batchId: String(batch._id),
    videos
  });

  return true;
};

const sendBatchCompletedSummaryIfReady = async (uploadBatchId) => {
  if (!uploadBatchId) {
    return false;
  }

  const videos = await Video.find({ uploadBatchId })
    .sort({ createdAt: 1 })
    .lean();

  if (videos.length === 0 || videos.some((video) => !TERMINAL_STATUSES.has(video.status))) {
    return false;
  }

  const batch = await UploadBatch.findOneAndUpdate(
    { _id: uploadBatchId, completedNotificationSent: false },
    {
      $set: {
        completedNotificationSent: true,
        completedNotificationSentAt: new Date()
      }
    },
    { new: true }
  );

  if (!batch) {
    return false;
  }

  await sendBatchCompletedSummaryEmail({
    email: batch.notificationEmail,
    batchId: String(batch._id),
    videos
  });

  return true;
};

module.exports = {
  sendBatchStartedNotificationIfNeeded,
  sendBatchCompletedSummaryIfReady
};
