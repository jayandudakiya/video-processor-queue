const express = require('express');
const {
  requestEmailOtp,
  verifyEmailOtp,
  validateEmailSession
} = require('../controllers/notificationController');

const router = express.Router();

router.post('/request-otp', requestEmailOtp);
router.post('/verify-otp', verifyEmailOtp);
router.post('/validate-session', validateEmailSession);

module.exports = router;
