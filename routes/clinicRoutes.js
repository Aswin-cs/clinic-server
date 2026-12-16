const express = require('express');
const Doctor = require('../models/Doctor');
const Patient = require('../models/Patient');
const Appointment = require('../models/Appointment');
const VisitRecord = require('../models/VisitRecord');
const Bill = require('../models/Bill');
const { protect, authorize } = require('../middleware/authMiddleware');

const router = express.Router();

// ---------------------------------------------------------------------------
// Doctors
// ---------------------------------------------------------------------------

// GET /api/clinic/doctors
router.get('/doctors', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.availableToday === 'true') {
      filter.isAvailableToday = true;
    }
    const doctors = await Doctor.find(filter).sort({ name: 1 });
    res.json({ doctors });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Patients Directory (by phone / UHID / fullName)
// ---------------------------------------------------------------------------

// GET /api/clinic/patients
router.get('/patients', async (req, res, next) => {
  try {
    const filter = { isActive: true };
    if (req.query.phone) {
      filter.phone = String(req.query.phone).trim();
    }
    if (req.query.uhid) {
      filter.uhid = String(req.query.uhid).trim();
    }
    if (req.query.search) {
      const q = String(req.query.search).trim();
      filter.$or = [
        { fullName: { $regex: q, $options: 'i' } },
        { phone: { $regex: q, $options: 'i' } },
        { uhid: { $regex: q, $options: 'i' } },
      ];
    }

    const patients = await Patient.find(filter).sort({ createdAt: -1 });
    res.json({ patients });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Appointments (Daily Queue)
// ---------------------------------------------------------------------------

// GET /api/clinic/appointments
router.get('/appointments', async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.doctorId) filter.doctorId = req.query.doctorId;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.patientId) filter.patientId = req.query.patientId;
    if (req.query.date) {
      const dayStart = new Date(`${req.query.date}T00:00:00.000Z`);
      const dayEnd = new Date(`${req.query.date}T23:59:59.999Z`);
      filter.appointmentDate = { $gte: dayStart, $lte: dayEnd };
    }

    const appointments = await Appointment.find(filter)
      .populate('patientId', 'uhid fullName relation age gender bloodGroup allergies chronicConditions phone')
      .populate('doctorId', 'name specialization consultationFee')
      .sort({ appointmentDate: -1, tokenNumber: 1 });

    res.json({ appointments });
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
      const allowedFields = ['status', 'chiefComplaint', 'timeSlot'];
      const updates = {};
      for (const field of allowedFields) {
        if (req.body[field] !== undefined) updates[field] = req.body[field];
      }

      const appointment = await Appointment.findByIdAndUpdate(req.params.id, updates, {
        new: true,
        runValidators: true,
      })
        .populate('patientId', 'uhid fullName relation age gender phone')
        .populate('doctorId', 'name specialization consultationFee');

      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      const io = req.app.get('io');
      if (io) io.emit('queue:updated', { type: 'UPDATED', appointment });

      res.json({ appointment });
    } catch (err) {
      next(err);
    }
  }
);

// ---------------------------------------------------------------------------
// Visit Records & Bills (INR ₹)
// ---------------------------------------------------------------------------

// GET /api/clinic/visits/:appointmentId
router.get('/visits/:appointmentId', protect, async (req, res, next) => {
  try {
    const visit = await VisitRecord.findOne({ appointmentId: req.params.appointmentId })
      .populate('patientId', 'uhid fullName age gender bloodGroup allergies chronicConditions')
      .populate('doctorId', 'name specialization');
    res.json({ visit });
  } catch (err) {
    next(err);
  }
});

// GET /api/clinic/bills
router.get('/bills', protect, async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.patientId) filter.patientId = req.query.patientId;
    if (req.query.appointmentId) filter.appointmentId = req.query.appointmentId;
    if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;

    const bills = await Bill.find(filter)
      .populate('patientId', 'uhid fullName phone')
      .populate('appointmentId', 'appointmentDate timeSlot tokenNumber')
      .sort({ createdAt: -1 });

    res.json({ bills });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
