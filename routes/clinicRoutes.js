const crypto = require('crypto');
const express = require('express');
const PhoneAccount = require('../models/PhoneAccount');
const Patient = require('../models/Patient');
const Appointment = require('../models/Appointment');
const Invoice = require('../models/Invoice');
const { protect, authorize } = require('../middleware/authMiddleware');

const router = express.Router();

const PHONE_REGEX = /^[0-9]{10}$/;
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes

const getTodayDateString = () => new Date().toISOString().slice(0, 10);

const emitQueueUpdate = (req, payload) => {
  const io = req.app.get('io');
  if (io) {
    io.emit('queue:updated', payload);
  }
};

// ---------------------------------------------------------------------------
// Phone Account Lookup & OTP Verification
// ---------------------------------------------------------------------------

const handleAccountLookup = async (req, res, next) => {
  try {
    const phone = String(req.query.phone || req.body?.phone || '').trim();
    if (!PHONE_REGEX.test(phone)) {
      return res.status(400).json({ message: 'Valid 10-digit phone number is required' });
    }

    const account = await PhoneAccount.findOne({ phone });
    if (!account) {
      return res.json({ exists: false, account: null, patients: [] });
    }

    const patients = await Patient.find({ phoneAccount: account._id }).sort({ createdAt: 1 });
    return res.json({ exists: true, account, patients });
  } catch (err) {
    next(err);
  }
};

// GET /api/clinic/accounts/lookup?phone=9876543210
router.get('/accounts/lookup', handleAccountLookup);
// POST /api/clinic/accounts/lookup
router.post('/accounts/lookup', handleAccountLookup);

// POST /api/clinic/otp/send
router.post('/otp/send', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').trim();
    if (!PHONE_REGEX.test(phone)) {
      return res.status(400).json({ message: 'Valid 10-digit phone number is required' });
    }

    const otpCode = crypto.randomInt(100000, 1000000).toString();
    const otpExpiresAt = new Date(Date.now() + OTP_TTL_MS);

    const account = await PhoneAccount.findOneAndUpdate(
      { phone },
      { phone, otpCode, otpExpiresAt, isVerified: false },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    // TODO: Integrate SMS gateway (e.g. Twilio / MSG91) in production.
    const response = {
      message: 'OTP sent successfully',
      phone: account.phone,
      expiresAt: otpExpiresAt,
    };

    if (process.env.NODE_ENV !== 'production') {
      response.devOtp = otpCode;
    }

    res.json(response);
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/otp/verify
router.post('/otp/verify', async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').trim();
    const otp = String(req.body.otp || '').trim();

    if (!PHONE_REGEX.test(phone) || !otp) {
      return res.status(400).json({ message: 'Phone number and OTP are required' });
    }

    const account = await PhoneAccount.findOne({ phone }).select('+otpCode +otpExpiresAt');
    if (!account || !account.otpCode || !account.otpExpiresAt) {
      return res.status(400).json({ message: 'No active OTP found for this phone number' });
    }

    if (account.otpExpiresAt < new Date()) {
      return res.status(400).json({ message: 'OTP has expired. Please request a new one' });
    }

    if (account.otpCode !== otp) {
      return res.status(400).json({ message: 'Invalid OTP' });
    }

    account.isVerified = true;
    account.verifiedAt = new Date();
    account.otpCode = undefined;
    account.otpExpiresAt = undefined;
    await account.save();

    const patients = await Patient.find({ phoneAccount: account._id }).sort({ createdAt: 1 });
    res.json({
      verified: true,
      account: {
        _id: account._id,
        phone: account.phone,
        isVerified: account.isVerified,
        verifiedAt: account.verifiedAt,
      },
      patients,
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Patients (Up to 4 family profiles per PhoneAccount)
// ---------------------------------------------------------------------------

// GET /api/clinic/patients
router.get('/patients', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.phoneAccountId) {
      filter.phoneAccount = req.query.phoneAccountId;
    } else if (req.query.phone) {
      const account = await PhoneAccount.findOne({ phone: String(req.query.phone).trim() });
      if (!account) return res.json({ patients: [] });
      filter.phoneAccount = account._id;
    }

    if (req.query.search) {
      filter.name = { $regex: String(req.query.search).trim(), $options: 'i' };
    }

    const patients = await Patient.find(filter)
      .populate('phoneAccount', 'phone isVerified')
      .sort({ createdAt: -1 });

    res.json({ patients });
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/patients
router.post('/patients', async (req, res, next) => {
  try {
    const { phoneAccountId, phone, name, age, gender, relation, bloodGroup, allergies } = req.body;

    let account = null;
    if (phoneAccountId) {
      account = await PhoneAccount.findById(phoneAccountId);
    } else if (phone) {
      account = await PhoneAccount.findOne({ phone: String(phone).trim() });
    }

    if (!account) {
      return res.status(404).json({ message: 'PhoneAccount not found' });
    }

    const patient = await Patient.create({
      phoneAccount: account._id,
      name,
      age,
      gender,
      relation,
      bloodGroup,
      allergies,
    });

    res.status(201).json({ patient });
  } catch (err) {
    if (err.message && err.message.includes('Maximum of')) {
      return res.status(400).json({ message: err.message });
    }
    next(err);
  }
});

// GET /api/clinic/patients/:id
router.get('/patients/:id', async (req, res, next) => {
  try {
    const patient = await Patient.findById(req.params.id).populate(
      'phoneAccount',
      'phone isVerified'
    );
    if (!patient) {
      return res.status(404).json({ message: 'Patient not found' });
    }
    res.json({ patient });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/clinic/patients/:id
router.patch('/patients/:id', async (req, res, next) => {
  try {
    const allowedFields = ['name', 'age', 'gender', 'relation', 'bloodGroup', 'allergies'];
    const updates = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    }

    const patient = await Patient.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true,
    });

    if (!patient) {
      return res.status(404).json({ message: 'Patient not found' });
    }
    res.json({ patient });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/clinic/patients/:id
router.delete('/patients/:id', protect, authorize('ADMIN', 'RECEPTIONIST'), async (req, res, next) => {
  try {
    const patient = await Patient.findByIdAndDelete(req.params.id);
    if (!patient) {
      return res.status(404).json({ message: 'Patient not found' });
    }
    res.json({ message: 'Patient deleted successfully' });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Appointments (Daily queue, token #, problem, diagnosis & notes)
// ---------------------------------------------------------------------------

// GET /api/clinic/appointments
router.get('/appointments', async (req, res, next) => {
  try {
    const filter = {};
    filter.date = req.query.date ? String(req.query.date).trim() : getTodayDateString();

    if (req.query.status) {
      filter.status = req.query.status.toUpperCase();
    }
    if (req.query.doctor) {
      filter.doctor = req.query.doctor;
    }
    if (req.query.patientId) {
      filter.patient = req.query.patientId;
      delete filter.date;
    }

    const appointments = await Appointment.find(filter)
      .populate('patient', 'name age gender relation bloodGroup allergies')
      .populate('phoneAccount', 'phone')
      .populate('doctor', 'name specialization role')
      .sort({ date: -1, tokenNumber: 1 });

    res.json({ appointments });
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/appointments
router.post('/appointments', async (req, res, next) => {
  try {
    const { patientId, doctorId, date, problem } = req.body;
    if (!patientId) {
      return res.status(400).json({ message: 'patientId is required' });
    }

    const patient = await Patient.findById(patientId);
    if (!patient) {
      return res.status(404).json({ message: 'Patient not found' });
    }

    const targetDate = date ? String(date).trim() : getTodayDateString();

    const lastAppointment = await Appointment.findOne({ date: targetDate })
      .sort({ tokenNumber: -1 })
      .select('tokenNumber');
    const tokenNumber = lastAppointment ? lastAppointment.tokenNumber + 1 : 1;

    const appointment = await Appointment.create({
      patient: patient._id,
      phoneAccount: patient.phoneAccount,
      doctor: doctorId || undefined,
      date: targetDate,
      tokenNumber,
      problem: problem || '',
    });

    const populated = await Appointment.findById(appointment._id)
      .populate('patient', 'name age gender relation')
      .populate('phoneAccount', 'phone')
      .populate('doctor', 'name specialization');

    emitQueueUpdate(req, { type: 'CREATED', date: targetDate, appointment: populated });
    res.status(201).json({ appointment: populated });
  } catch (err) {
    next(err);
  }
});

// GET /api/clinic/appointments/:id
router.get('/appointments/:id', async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(req.params.id)
      .populate('patient', 'name age gender relation bloodGroup allergies')
      .populate('phoneAccount', 'phone')
      .populate('doctor', 'name specialization role');

    if (!appointment) {
      return res.status(404).json({ message: 'Appointment not found' });
    }
    res.json({ appointment });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/clinic/appointments/:id
router.patch(
  '/appointments/:id',
  protect,
  authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const allowedFields = [
        'status',
        'doctor',
        'problem',
        'diagnosis',
        'notes',
        'prescription',
      ];
      const updates = {};
      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          updates[field] = req.body[field];
        }
      }

      const appointment = await Appointment.findByIdAndUpdate(req.params.id, updates, {
        new: true,
        runValidators: true,
      })
        .populate('patient', 'name age gender relation')
        .populate('phoneAccount', 'phone')
        .populate('doctor', 'name specialization');

      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      emitQueueUpdate(req, { type: 'UPDATED', date: appointment.date, appointment });
      res.json({ appointment });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/clinic/appointments/:id
router.delete(
  '/appointments/:id',
  protect,
  authorize('ADMIN', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const appointment = await Appointment.findByIdAndDelete(req.params.id);
      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      emitQueueUpdate(req, {
        type: 'DELETED',
        date: appointment.date,
        appointmentId: appointment._id,
      });
      res.json({ message: 'Appointment deleted successfully' });
    } catch (err) {
      next(err);
    }
  }
);

// ---------------------------------------------------------------------------
// Invoices (Itemized bills, partial payments & balance due)
// ---------------------------------------------------------------------------

const generateInvoiceNumber = () => {
  const datePart = getTodayDateString().replace(/-/g, '');
  const randomPart = crypto.randomInt(1000, 9999);
  return `INV-${datePart}-${randomPart}`;
};

// GET /api/clinic/invoices
router.get('/invoices', protect, async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.status) filter.status = req.query.status.toUpperCase();
    if (req.query.patientId) filter.patient = req.query.patientId;
    if (req.query.appointmentId) filter.appointment = req.query.appointmentId;

    const invoices = await Invoice.find(filter)
      .populate('patient', 'name age gender')
      .populate('phoneAccount', 'phone')
      .populate('appointment', 'date tokenNumber status')
      .sort({ createdAt: -1 });

    res.json({ invoices });
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/invoices
router.post(
  '/invoices',
  protect,
  authorize('ADMIN', 'RECEPTIONIST', 'DOCTOR'),
  async (req, res, next) => {
    try {
      const { appointmentId, items = [], discount = 0, payments = [] } = req.body;
      if (!appointmentId) {
        return res.status(400).json({ message: 'appointmentId is required' });
      }

      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      const existing = await Invoice.findOne({ appointment: appointmentId });
      if (existing) {
        return res.status(409).json({ message: 'Invoice already exists for this appointment' });
      }

      const invoice = await Invoice.create({
        appointment: appointment._id,
        patient: appointment.patient,
        phoneAccount: appointment.phoneAccount,
        invoiceNumber: generateInvoiceNumber(),
        items,
        discount,
        payments,
      });

      const populated = await Invoice.findById(invoice._id)
        .populate('patient', 'name age gender')
        .populate('phoneAccount', 'phone')
        .populate('appointment', 'date tokenNumber status');

      res.status(201).json({ invoice: populated });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/clinic/invoices/:id
router.get('/invoices/:id', protect, async (req, res, next) => {
  try {
    const invoice = await Invoice.findById(req.params.id)
      .populate('patient', 'name age gender')
      .populate('phoneAccount', 'phone')
      .populate('appointment', 'date tokenNumber status problem diagnosis');

    if (!invoice) {
      return res.status(404).json({ message: 'Invoice not found' });
    }
    res.json({ invoice });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/clinic/invoices/:id
router.patch(
  '/invoices/:id',
  protect,
  authorize('ADMIN', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const invoice = await Invoice.findById(req.params.id);
      if (!invoice) {
        return res.status(404).json({ message: 'Invoice not found' });
      }

      if (req.body.items !== undefined) invoice.items = req.body.items;
      if (req.body.discount !== undefined) invoice.discount = req.body.discount;

      await invoice.save();
      res.json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/clinic/invoices/:id/payments
router.post(
  '/invoices/:id/payments',
  protect,
  authorize('ADMIN', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const { amount, method = 'CASH', note = '' } = req.body;
      const paymentAmount = Number(amount);

      if (!paymentAmount || paymentAmount <= 0) {
        return res.status(400).json({ message: 'Valid positive payment amount is required' });
      }

      const invoice = await Invoice.findById(req.params.id);
      if (!invoice) {
        return res.status(404).json({ message: 'Invoice not found' });
      }

      if (invoice.balanceDue <= 0) {
        return res.status(400).json({ message: 'Invoice is already fully paid' });
      }

      if (paymentAmount > invoice.balanceDue) {
        return res.status(400).json({
          message: `Payment amount (${paymentAmount}) exceeds balance due (${invoice.balanceDue})`,
        });
      }

      invoice.payments.push({ amount: paymentAmount, method, note });
      await invoice.save();

      res.json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

module.exports = router;
