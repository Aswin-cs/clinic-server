const crypto = require('crypto');
const OtpSession = require('../models/OtpSession');
const Patient = require('../models/Patient');

const { INDIAN_PHONE_REGEX } = OtpSession;
const { MAX_FAMILY_MEMBERS } = Patient;

const generateUhid = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomInt(1000, 10000);
  return `CLN-${datePart}-${randomPart}`;
};

/**
 * POST /api/patients
 * Adds a new family member under an OTP-verified Indian mobile number,
 * strictly enforcing the max-4 active family members limit.
 */
const createPatient = async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').trim();
    const {
      fullName,
      relation,
      age,
      gender,
      bloodGroup,
      allergies,
      chronicConditions,
    } = req.body;

    if (!INDIAN_PHONE_REGEX.test(phone)) {
      return res.status(400).json({
        message: 'Please enter a valid 10-digit Indian mobile number starting with 6-9.',
      });
    }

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
      allergies: Array.isArray(allergies) ? allergies : [],
      chronicConditions: Array.isArray(chronicConditions) ? chronicConditions : [],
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
    if (err.statusCode === 400) {
      return res.status(400).json({ message: err.message });
    }
    next(err);
  }
};

module.exports = { createPatient };
