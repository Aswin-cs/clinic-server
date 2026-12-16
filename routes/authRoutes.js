const express = require('express');
const jwt = require('jsonwebtoken');
const Staff = require('../models/Staff');
const { protect, authorize } = require('../middleware/authMiddleware');
const { sendOtp, verifyOtp } = require('../controllers/authController');

const router = express.Router();

// Patient OTP endpoints (MongoDB-backed OtpSession)
router.post('/send-otp', sendOtp);
router.post('/verify-otp', verifyOtp);

const COOKIE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const signToken = (staffId) => {
  return jwt.sign({ id: staffId }, process.env.JWT_SECRET, { expiresIn: '7d' });
};

const getCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  maxAge: COOKIE_MAX_AGE_MS,
});

// POST /api/auth/login
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const staff = await Staff.findOne({ email: email.toLowerCase().trim() }).select('+password');
    if (!staff || !staff.isActive) {
      return res.status(401).json({ message: 'Invalid credentials or inactive account' });
    }

    const isMatch = await staff.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const token = signToken(staff._id);
    res.cookie('token', token, getCookieOptions());

    res.json({
      staff: {
        _id: staff._id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        specialization: staff.specialization,
      },
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
  });
  res.json({ message: 'Logged out successfully' });
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => {
  res.json({ staff: req.staff });
});

// GET /api/auth/staff
router.get('/staff', protect, async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.role) {
      filter.role = req.query.role.toUpperCase();
    }
    if (req.query.activeOnly === 'true') {
      filter.isActive = true;
    }

    const staffList = await Staff.find(filter).select('-password').sort({ name: 1 });
    res.json({ staff: staffList });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/staff (ADMIN only)
router.post('/staff', protect, authorize('ADMIN'), async (req, res, next) => {
  try {
    const { name, email, password, role, specialization } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email, and password are required' });
    }

    const existing = await Staff.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ message: 'Staff account with this email already exists' });
    }

    const staff = await Staff.create({ name, email, password, role, specialization });
    res.status(201).json({
      staff: {
        _id: staff._id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        specialization: staff.specialization,
        isActive: staff.isActive,
      },
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/staff/:id (ADMIN only)
router.patch('/staff/:id', protect, authorize('ADMIN'), async (req, res, next) => {
  try {
    const allowedFields = ['name', 'role', 'specialization', 'isActive'];
    const updates = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    const staff = await Staff.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true,
    }).select('-password');

    if (!staff) {
      return res.status(404).json({ message: 'Staff member not found' });
    }

    res.json({ staff });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
