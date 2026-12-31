import jwt from 'jsonwebtoken';
import Staff from '../models/Staff.js';

/**
 * Verify JWT from httpOnly cookie (or Bearer header) and attach req.staff.
 */
export const protect = async (req, res, next) => {
  try {
    let token = req.cookies?.token;

    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({ message: 'Not authorized, no token provided' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256'],
    });
    const staff = await Staff.findById(decoded.id).select('-password');

    if (!staff || !staff.isActive) {
      return res.status(401).json({ message: 'Not authorized, account inactive or not found' });
    }

    req.staff = staff;
    next();
  } catch (err) {
    return res.status(401).json({ message: 'Not authorized, invalid or expired token' });
  }
};

/**
 * Restrict route access to specific staff roles.
 */
export const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.staff || !roles.includes(req.staff.role)) {
      return res.status(403).json({
        message: `Forbidden: requires one of roles [${roles.join(', ')}]`,
      });
    }
    next();
  };
};
