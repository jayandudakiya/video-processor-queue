const asyncHandler = require('../utils/asyncHandler');
const {
  requestOtpForEmail,
  verifyOtpForEmail,
  getVerifiedEmailSession
} = require('../services/emailVerificationService');

const requestEmailOtp = asyncHandler(async (req, res) => {
  const result = await requestOtpForEmail(req.body?.email);

  res.json({
    success: true,
    message: 'OTP sent successfully.',
    data: result
  });
});

const verifyEmailOtp = asyncHandler(async (req, res) => {
  const result = await verifyOtpForEmail(req.body?.email, req.body?.otp);

  res.json({
    success: true,
    message: 'Email verified successfully.',
    data: result
  });
});

const validateEmailSession = asyncHandler(async (req, res) => {
  const result = await getVerifiedEmailSession(req.body?.email, req.body?.verificationToken);

  res.json({
    success: true,
    message: 'Saved email verification is still valid.',
    data: result
  });
});

module.exports = {
  requestEmailOtp,
  verifyEmailOtp,
  validateEmailSession
};
