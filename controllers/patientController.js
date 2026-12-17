import crypto from 'crypto';
import OtpSession from '../models/OtpSession.js';
import Patient, { MAX_FAMILY_MEMBERS } from '../models/Patient.js';
import { parseIndianPhone, sanitizeStringList } from '../utils/validators.js';

const generateUhid = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CLN-${datePart}-${randomPart}`;
};

/**
 * POST /api/patients
 * Adds a new family member under an OTP-verified Indian mobile number,
 * strictly enforcing the max-4 active family members limit.
 */
export const createPatient = async (req, res, next) => {
  try {
    const phone = parseIndianPhone(req.body?.phone);
    const {
      fullName,
      relation,
      age,
      gender,
      bloodGroup,
      allergies,
      chronicConditions,
    } = req.body ?? {};

    // Verify OTP session state directly from MongoDB (no localStorage/sessionStorage).
    const verifiedSession = await OtpSession.findOne({
      phone,
      verified: true,
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    if (!verifiedSession) {
      return res.status(401).json({
        message: 'Mobile number must be OTP-verified before registering a patient profile.',
      });
    }

    const activeCount = await Patient.countDocuments({ phone, isActive: true });
    if (activeCount >= MAX_FAMILY_MEMBERS) {
      return res.status(400).json({
        message: `Maximum of ${MAX_FAMILY_MEMBERS} active family members allowed for mobile ${phone}.`,
      });
    }

    const patient = await Patient.create({
      phone,
      uhid: generateUhid(),
      fullName,
      relation,
      age,
      gender,
      bloodGroup,
      allergies: sanitizeStringList(allergies),
      chronicConditions: sanitizeStringList(chronicConditions),
      isActive: true,
    });

    const newActiveCount = activeCount + 1;

    return res.status(201).json({
      message: 'Patient profile registered successfully.',
      patient,
      activeFamilyCount: newActiveCount,
      remainingSlots: Math.max(0, MAX_FAMILY_MEMBERS - newActiveCount),
    });
  } catch (err) {
    next(err);
  }
};
