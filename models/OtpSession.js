const mongoose = require('mongoose');

const INDIAN_PHONE_REGEX = /^[6-9]\d{9}$/;
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_OTP_ATTEMPTS = 5;

const otpSessionSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: [true, 'Mobile number is required'],
      trim: true,
      match: [INDIAN_PHONE_REGEX, 'Mobile number must be a valid 10-digit Indian number'],
      index: true,
    },
    otpHash: {
      type: String,
      required: [true, 'OTP hash is required'],
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
      max: [MAX_OTP_ATTEMPTS, 'Maximum OTP verification attempts exceeded'],
    },
    verified: {
      type: Boolean,
      default: false,
    },
    expiresAt: {
      type: Date,
      required: true,
      default: () => new Date(Date.now() + OTP_TTL_MS),
      index: { expires: 0 }, // MongoDB TTL index: auto-deletes document when expiresAt is reached
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('OtpSession', otpSessionSchema);
module.exports.INDIAN_PHONE_REGEX = INDIAN_PHONE_REGEX;
module.exports.OTP_TTL_MS = OTP_TTL_MS;
module.exports.MAX_OTP_ATTEMPTS = MAX_OTP_ATTEMPTS;
