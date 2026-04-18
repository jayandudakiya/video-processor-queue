const mongoose = require('mongoose');

const VIDEO_STATUSES = ['pending', 'uploading', 'converting', 'completed', 'failed', 'cancelled'];

const videoSchema = new mongoose.Schema({
  originalName: { type: String, required: true },
  notificationEmail: {
    type: String,
    required: true,
    lowercase: true,
    trim: true
  },
  uploadBatchId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'UploadBatch',
    required: true
  },
  fileSize: {
    type: Number,
    min: 0,
    default: 0
  },
  filePath: { type: String, required: true },
  convertedFilePath: { type: String, default: null },
  status: {
    type: String,
    enum: VIDEO_STATUSES,
    default: 'pending'
  },
  progress: {
    type: Number,
    min: 0,
    max: 100,
    default: 0
  },
  errorMessage: { type: String, default: null }
}, { timestamps: true });

module.exports = {
  Video: mongoose.model('Video', videoSchema),
  VIDEO_STATUSES
};
