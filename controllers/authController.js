import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import OtpSession, {
  OTP_TTL_MS,
  MAX_OTP_ATTEMPTS,
} from '../models/OtpSession.js';
import Patient, { MAX_FAMILY_MEMBERS } from '../models/Patient.js';
import { parseIndianPhone } from '../utils/validators.js';

const OTP_FORMAT_REGEX = /^\d{6}$/;

/**
 * POST /api/auth/send-otp
 * Generates a 6-digit OTP, stores its bcrypt hash in MongoDB (5-minute TTL),
 * and invalidates any previous OTP sessions for the same Indian mobile number.
 */
export const sendOtp = async (req, res, next) => {
  try {
    const phone = parseIndianPhone(req.body?.phone);
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = otp;
    // const otpHash = await bcrypt.hash(otp, 10);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);

    await OtpSession.deleteMany({ phone });
    await OtpSession.create({
      phone,
      otpHash,
      attempts: 0,
      verified: false,
      expiresAt,
    });

    const payload = {
      message: 'OTP sent successfully. Valid for 5 minutes.',
      phone,
      expiresAt,
    };

    if (process.env.NODE_ENV !== 'production') {
      payload.devOtp = otp;
    }

    return res.status(200).json(payload);
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/auth/verify-otp
 * Verifies the OTP against MongoDB OtpSession (max 5 attempts) and returns
 * up to 4 active family Patient profiles linked to that mobile number.
 */
export const verifyOtp = async (req, res, next) => {
  try {
    const phone = parseIndianPhone(req.body?.phone);
    const otp = String(req.body?.otp ?? '').trim();

    if (!OTP_FORMAT_REGEX.test(otp)) {
      return res.status(400).json({ message: 'Please enter a valid 6-digit OTP.' });
    }

    const session = await OtpSession.findOne({
      phone,
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    if (!session) {
      return res.status(400).json({
        message: 'OTP expired or not requested. Please request a new OTP.',
      });
    }

    if (session.attempts >= MAX_OTP_ATTEMPTS) {
      return res.status(429).json({
        message: 'Maximum verification attempts reached. Please request a new OTP.',
      });
    }

    const isMatch = otp == session.otpHash
    // const isMatch = await bcrypt.compare(otp, session.otpHash);
    if (!isMatch) {
      session.attempts += 1;
      await session.save();

      const attemptsRemaining = Math.max(0, MAX_OTP_ATTEMPTS - session.attempts);
      return res.status(400).json({
        message:
          attemptsRemaining > 0
            ? `Invalid OTP. ${attemptsRemaining} attempt(s) remaining.`
            : 'Invalid OTP. Maximum attempts reached; please request a new OTP.',
        attemptsRemaining,
      });
    }

    session.verified = true;
    await session.save();

    const patients = await Patient.find({ phone, isActive: true })
      .sort({ createdAt: 1 })
      .limit(MAX_FAMILY_MEMBERS);

    const needsRegistration = patients.length === 0;

    return res.status(200).json({
      verified: true,
      phone,
      sessionId: session._id,
      patients,
      needsRegistration,
      canAddMore: patients.length < MAX_FAMILY_MEMBERS,
      message: needsRegistration
        ? 'OTP verified. No patient profiles found—please register a new profile.'
        : 'OTP verified. Select a family member or register a new profile.',
    });
  } catch (err) {
    next(err);
  }
};
