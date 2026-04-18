const mongoose = require('mongoose');

const uploadBatchSchema = new mongoose.Schema({
  notificationEmail: {
    type: String,
    required: true,
    lowercase: true,
    trim: true
  },
  videoCount: {
    type: Number,
    required: true,
    min: 1
  },
  startedNotificationSent: {
    type: Boolean,
    default: false
  },
  startedNotificationSentAt: {
    type: Date,
    default: null
  },
  completedNotificationSent: {
    type: Boolean,
    default: false
  },
  completedNotificationSentAt: {
    type: Date,
    default: null
  }
}, { timestamps: true });

module.exports = {
  UploadBatch: mongoose.model('UploadBatch', uploadBatchSchema)
};
