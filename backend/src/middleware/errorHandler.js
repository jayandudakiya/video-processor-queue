const multer = require('multer');
const AppError = require('../utils/AppError');

const mapMulterError = (error) => {
  const codeToMessage = {
    LIMIT_FILE_SIZE: `File too large. Max allowed size per file is ${process.env.MAX_UPLOAD_FILE_SIZE_MB || 500}MB.`,
    LIMIT_FILE_COUNT: `Too many files in one upload. Max allowed is ${process.env.MAX_UPLOAD_FILES || 10}.`,
    LIMIT_UNEXPECTED_FILE: 'Invalid multipart field. Upload files using the "videos" field.'
  };

  return {
    statusCode: 400,
    message: codeToMessage[error.code] || error.message || 'Invalid upload payload.',
    details: { code: error.code }
  };
};

const mapMongoError = (error) => {
  if (error.name === 'ValidationError') {
    return {
      statusCode: 400,
      message: 'Validation failed.',
      details: Object.values(error.errors).map((item) => item.message)
    };
  }

  if (error.name === 'CastError') {
    return {
      statusCode: 400,
      message: 'Invalid identifier format.',
      details: { path: error.path, value: error.value }
    };
  }

  if (error.code === 11000) {
    return {
      statusCode: 409,
      message: 'Duplicate database record.',
      details: error.keyValue
    };
  }

  return null;
};

const errorHandler = (error, req, res, next) => {
  let statusCode = 500;
  let message = 'Internal server error.';
  let details = null;

  if (error instanceof AppError) {
    statusCode = error.statusCode;
    message = error.message;
    details = error.details;
  } else if (error instanceof multer.MulterError) {
    const mappedMulterError = mapMulterError(error);
    statusCode = mappedMulterError.statusCode;
    message = mappedMulterError.message;
    details = mappedMulterError.details;
  } else {
    const mappedMongoError = mapMongoError(error);
    if (mappedMongoError) {
      statusCode = mappedMongoError.statusCode;
      message = mappedMongoError.message;
      details = mappedMongoError.details;
    } else if (typeof error?.message === 'string' && error.message.trim().length > 0) {
      message = error.message;
    }
  }

  const logMessage = error instanceof Error ? error.stack || error.message : String(error);
  console.error('[ErrorHandler]', logMessage);

  const payload = {
    success: false,
    message
  };

  if (details) {
    payload.details = details;
  }

  res.status(statusCode).json(payload);
};

module.exports = { errorHandler };
