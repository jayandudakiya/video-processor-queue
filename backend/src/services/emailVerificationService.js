const crypto = require('crypto');
const AppError = require('../utils/AppError');
const { EmailVerification } = require('../models/EmailVerification');
const { sendOtpVerificationEmail } = require('./schedulerNotifier');

const OTP_EXPIRY_MINUTES = Number(process.env.OTP_EXPIRY_MINUTES || 10);
const OTP_COOLDOWN_SECONDS = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 30);
const OTP_MAX_ATTEMPTS = Number(process.env.OTP_MAX_ATTEMPTS || 5);
const VERIFICATION_TOKEN_EXPIRY_HOURS = Number(process.env.EMAIL_VERIFICATION_TOKEN_HOURS || 24);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const normalizeEmail = (rawValue) => String(rawValue || '').trim().toLowerCase();

const assertValidEmail = (rawValue) => {
  const normalizedEmail = normalizeEmail(rawValue);
  if (!EMAIL_PATTERN.test(normalizedEmail)) {
    throw new AppError('Enter a valid email address.', 400);
  }

  return normalizedEmail;
};

const hashValue = (rawValue) =>
  crypto.createHash('sha256').update(String(rawValue)).digest('hex');

const createOtpCode = () => String(Math.floor(1000 + Math.random() * 9000));

const createVerificationToken = () => crypto.randomBytes(24).toString('hex');

const maskEmail = (email) => {
  const [localPart, domainPart] = email.split('@');
  if (!localPart || !domainPart) {
    return email;
  }

  const visiblePrefix = localPart.slice(0, 2);
  const hiddenPart = '*'.repeat(Math.max(1, localPart.length - visiblePrefix.length));
  return `${visiblePrefix}${hiddenPart}@${domainPart}`;
};

const requestOtpForEmail = async (rawEmail) => {
  const email = assertValidEmail(rawEmail);
  const now = new Date();
  const existingRecord = await EmailVerification.findOne({ email });

  if (existingRecord?.lastOtpSentAt) {
    const elapsedMs = now.getTime() - existingRecord.lastOtpSentAt.getTime();
    const remainingCooldownSeconds = Math.ceil((OTP_COOLDOWN_SECONDS * 1000 - elapsedMs) / 1000);

    if (remainingCooldownSeconds > 0) {
      throw new AppError(`Please wait ${remainingCooldownSeconds}s before requesting another OTP.`, 429);
    }
  }

  const otp = createOtpCode();
  const otpExpiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);

  await EmailVerification.findOneAndUpdate(
    { email },
    {
      $set: {
        email,
        otpHash: hashValue(otp),
        otpExpiresAt,
        otpAttempts: 0,
        lastOtpSentAt: now,
        verificationTokenHash: null,
        verificationTokenExpiresAt: null,
        verifiedAt: null
      }
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true
    }
  );

  await sendOtpVerificationEmail({
    email,
    otp,
    expiresInMinutes: OTP_EXPIRY_MINUTES
  });

  return {
    email,
    maskedEmail: maskEmail(email),
    expiresAt: otpExpiresAt.toISOString()
  };
};

const verifyOtpForEmail = async (rawEmail, rawOtp) => {
  const email = assertValidEmail(rawEmail);
  const otp = String(rawOtp || '').trim();

  if (!/^\d{4}$/.test(otp)) {
    throw new AppError('Enter the 4-digit OTP sent to your email.', 400);
  }

  const verificationRecord = await EmailVerification.findOne({ email });
  if (!verificationRecord || !verificationRecord.otpHash || !verificationRecord.otpExpiresAt) {
    throw new AppError('OTP session not found. Request a new code.', 404);
  }

  const now = new Date();
  if (verificationRecord.otpExpiresAt.getTime() < now.getTime()) {
    throw new AppError('OTP has expired. Request a new code.', 410);
  }

  if (verificationRecord.otpAttempts >= OTP_MAX_ATTEMPTS) {
    throw new AppError('Maximum OTP attempts reached. Request a new code.', 429);
  }

  if (verificationRecord.otpHash !== hashValue(otp)) {
    verificationRecord.otpAttempts += 1;
    await verificationRecord.save();
    throw new AppError('Incorrect OTP. Please try again.', 401);
  }

  const verificationToken = createVerificationToken();
  const verificationTokenExpiresAt = new Date(
    now.getTime() + VERIFICATION_TOKEN_EXPIRY_HOURS * 60 * 60 * 1000
  );

  verificationRecord.otpHash = null;
  verificationRecord.otpExpiresAt = null;
  verificationRecord.otpAttempts = 0;
  verificationRecord.verificationTokenHash = hashValue(verificationToken);
  verificationRecord.verificationTokenExpiresAt = verificationTokenExpiresAt;
  verificationRecord.verifiedAt = now;
  await verificationRecord.save();

  return {
    email,
    verificationToken,
    expiresAt: verificationTokenExpiresAt.toISOString()
  };
};

const getVerifiedEmailSession = async (rawEmail, verificationToken) => {
  const email = assertValidEmail(rawEmail);
  const normalizedToken = String(verificationToken || '').trim();

  if (!normalizedToken) {
    throw new AppError('Email verification token is required before uploading.', 401);
  }

  const verificationRecord = await EmailVerification.findOne({ email });
  if (
    !verificationRecord ||
    !verificationRecord.verificationTokenHash ||
    !verificationRecord.verificationTokenExpiresAt
  ) {
    throw new AppError('Email verification is required before uploading.', 401);
  }

  if (verificationRecord.verificationTokenExpiresAt.getTime() < Date.now()) {
    throw new AppError('Email verification has expired. Verify your email again.', 401);
  }

  if (verificationRecord.verificationTokenHash !== hashValue(normalizedToken)) {
    throw new AppError('Email verification token is invalid. Verify your email again.', 403);
  }

  return {
    email,
    expiresAt: verificationRecord.verificationTokenExpiresAt.toISOString()
  };
};

const assertVerifiedEmailToken = async (rawEmail, verificationToken) => {
  const session = await getVerifiedEmailSession(rawEmail, verificationToken);

  return {
    email: session.email
  };
};

module.exports = {
  normalizeEmail,
  assertValidEmail,
  requestOtpForEmail,
  verifyOtpForEmail,
  getVerifiedEmailSession,
  assertVerifiedEmailToken
};
