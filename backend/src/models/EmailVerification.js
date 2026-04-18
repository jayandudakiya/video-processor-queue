const mongoose = require('mongoose');

const emailVerificationSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true
  },
  otpHash: { type: String, default: null },
  otpExpiresAt: { type: Date, default: null },
  otpAttempts: { type: Number, default: 0, min: 0 },
  lastOtpSentAt: { type: Date, default: null },
  verificationTokenHash: { type: String, default: null },
  verificationTokenExpiresAt: { type: Date, default: null },
  verifiedAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = {
  EmailVerification: mongoose.model('EmailVerification', emailVerificationSchema)
};
