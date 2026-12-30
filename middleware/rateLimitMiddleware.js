import { rateLimit } from 'express-rate-limit';

const createLimiter = ({ windowMs, max, message, skip }) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip,
    message: { message },
  });

/**
 * General API limiter applied across /api (skips /api/health).
 */
export const apiLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 120,
  message: 'Too many requests. Please slow down and try again shortly.',
  skip: (req) => req.path === '/health',
});

/**
 * Stricter limiter for staff login attempts (brute-force protection).
 */
export const authLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: 'Too many login attempts. Please try again after 15 minutes.',
});

/**
 * Limiter for patient OTP send/verify endpoints.
 */
export const otpLimiter = createLimiter({
  windowMs: 5 * 60 * 1000,
  max: 10,
  message: 'Too many OTP requests. Please wait 5 minutes and try again.',
});

/**
 * Limiter for Gemini AI assistant chat requests (protects free-tier quota).
 */
export const aiLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 20,
  message: 'AI assistant rate limit reached. Please wait a minute before asking again.',
});

/**
 * Limiter for Excel export generation.
 */
export const exportLimiter = createLimiter({
  windowMs: 60 * 1000,
  max: 10,
  message: 'Too many Excel export requests. Please wait a minute and try again.',
});
