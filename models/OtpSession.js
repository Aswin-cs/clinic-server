import mongoose from 'mongoose';
import { INDIAN_PHONE_REGEX } from '../utils/validators.js';

export const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_OTP_ATTEMPTS = 5;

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

otpSessionSchema.statics.findVerifiedForPhone = function (phone) {
  return this.findOne({
    phone,
    verified: true,
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });
};

const OtpSession = mongoose.model('OtpSession', otpSessionSchema);
export default OtpSession;
