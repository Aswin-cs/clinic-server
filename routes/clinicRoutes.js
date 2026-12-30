import express from 'express';
import ExcelJS from 'exceljs';
import Doctor from '../models/Doctor.js';
import Patient from '../models/Patient.js';
import Appointment from '../models/Appointment.js';
import VisitRecord from '../models/VisitRecord.js';
import Bill from '../models/Bill.js';
import Medicine from '../models/Medicine.js';
import OtpSession from '../models/OtpSession.js';
import { protect, authorize } from '../middleware/authMiddleware.js';
import { exportLimiter } from '../middleware/rateLimitMiddleware.js';
import {
  ISO_DATE_REGEX,
  buildPaginationMeta,
  escapeRegex,
  generateDatedCode,
  parseIndianPhone,
  parsePagination,
  pickDefinedFields,
} from '../utils/validators.js';

const router = express.Router();
const DEFAULT_QUERY_LIMIT = 100;

const APPOINTMENT_PATIENT_SELECT =
  'uhid fullName relation age gender bloodGroup allergies chronicConditions phone';
const DOCTOR_SELECT = 'name specialization consultationFee';
const VISIT_PATIENT_SELECT =
  'uhid fullName age gender bloodGroup allergies chronicConditions';
const PRESCRIPTION_MEDICINE_SELECT =
  'medicineCode name genericName strength dosageForm unit unitPrice stockQuantity';
const BILL_PATIENT_SELECT = 'uhid fullName phone age gender relation';
const BILL_APPOINTMENT_SELECT =
  'appointmentDate timeSlot tokenNumber chiefComplaint doctorId';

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
      const safePattern = escapeRegex(String(req.query.search).trim());
      if (safePattern) {
        filter.$or = [
          { fullName: { $regex: safePattern, $options: 'i' } },
          { phone: { $regex: safePattern, $options: 'i' } },
          { uhid: { $regex: safePattern, $options: 'i' } },
        ];
      }
    }

    const { page, limit, skip } = parsePagination(
      req.query,
      DEFAULT_QUERY_LIMIT,
      DEFAULT_QUERY_LIMIT
    );

    const [patients, total] = await Promise.all([
      Patient.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Patient.countDocuments(filter),
    ]);

    res.json({
      patients,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/clinic/patients/export
router.get(
  '/patients/export',
  exportLimiter,
  protect,
  authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const patientFilter = { isActive: true };
      const searchStr = String(req.query.search || '').trim();
      if (searchStr) {
        const safePattern = escapeRegex(searchStr);
        patientFilter.$or = [
          { fullName: { $regex: safePattern, $options: 'i' } },
          { phone: { $regex: safePattern, $options: 'i' } },
          { uhid: { $regex: safePattern, $options: 'i' } },
        ];
      }

      const mode = String(req.query.filter || 'all').toLowerCase();
      const partialOnly = req.query.partialOnly === 'true';

      const [patients, bills] = await Promise.all([
        Patient.find(patientFilter).sort({ createdAt: -1 }).lean(),
        Bill.find({})
          .select('patientId grandTotal amountPaid dueAmount paymentStatus')
          .lean(),
      ]);

      const billingMap = new Map();
      for (const bill of bills) {
        const pid = String(bill.patientId || '');
        if (!pid) continue;
        const grandTotal = Number(bill.grandTotal ?? 0);
        const paidAmt =
          bill.amountPaid !== undefined && bill.amountPaid !== null
            ? Number(bill.amountPaid)
            : bill.paymentStatus === 'Paid'
              ? grandTotal
              : 0;
        const dueAmt =
          bill.dueAmount !== undefined && bill.dueAmount !== null
            ? Math.max(0, Number(bill.dueAmount))
            : Math.max(0, grandTotal - paidAmt);
        const isPartial =
          bill.paymentStatus === 'Partially Paid' ||
          (paidAmt > 0 && dueAmt > 0);

        const curr = billingMap.get(pid) || {
          totalBilled: 0,
          totalPaid: 0,
          totalDue: 0,
          hasPartial: false,
          billCount: 0,
        };
        curr.billCount += 1;
        curr.totalBilled += grandTotal;
        curr.totalPaid += paidAmt;
        if (bill.paymentStatus !== 'Refunded') {
          curr.totalDue += dueAmt;
        }
        if (isPartial) curr.hasPartial = true;
        billingMap.set(pid, curr);
      }

      let rows = patients.map((p) => {
        const stats = billingMap.get(String(p._id)) || {
          totalBilled: 0,
          totalPaid: 0,
          totalDue: 0,
          hasPartial: false,
          billCount: 0,
        };
        const status =
          stats.billCount === 0
            ? 'No Bills'
            : stats.hasPartial
              ? 'Partial Payment'
              : stats.totalDue > 0
                ? 'Due Pending'
                : 'Cleared';
        return { patient: p, stats, status };
      });

      if (mode === 'dues') {
        rows = rows.filter((r) => r.stats.totalDue > 0);
        if (partialOnly) {
          rows = rows.filter((r) => r.stats.hasPartial);
        }
      } else if (mode === 'family') {
        rows.sort((a, b) =>
          String(a.patient.phone || '').localeCompare(
            String(b.patient.phone || '')
          )
        );
      }

      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'CarePlus Clinic Desk';
      workbook.created = new Date();

      const sheet = workbook.addWorksheet('Patients', {
        views: [{ state: 'frozen', ySplit: 1 }],
      });

      sheet.columns = [
        { header: 'UHID', key: 'uhid', width: 20 },
        { header: 'Full Name', key: 'fullName', width: 24 },
        { header: 'Relation', key: 'relation', width: 12 },
        { header: 'Age', key: 'age', width: 8 },
        { header: 'Gender', key: 'gender', width: 10 },
        { header: 'Phone', key: 'phone', width: 16 },
        { header: 'Blood Group', key: 'bloodGroup', width: 12 },
        { header: 'Allergies', key: 'allergies', width: 24 },
        { header: 'Chronic Conditions', key: 'chronicConditions', width: 24 },
        { header: 'Total Billed (INR)', key: 'totalBilled', width: 18 },
        { header: 'Amount Paid (INR)', key: 'totalPaid', width: 18 },
        { header: 'Due Amount (INR)', key: 'totalDue', width: 18 },
        { header: 'Billing Status', key: 'billingStatus', width: 18 },
        { header: 'Registered Date', key: 'createdAt', width: 16 },
      ];

      const headerRow = sheet.getRow(1);
      headerRow.height = 26;
      headerRow.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF006A6A' },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      });

      for (const { patient: p, stats, status } of rows) {
        const added = sheet.addRow({
          uhid: p.uhid || '',
          fullName: p.fullName || '',
          relation: p.relation || '',
          age: p.age ?? '',
          gender: p.gender || '',
          phone: p.phone ? `+91 ${p.phone}` : '',
          bloodGroup: p.bloodGroup || '',
          allergies: Array.isArray(p.allergies) ? p.allergies.join(', ') : '',
          chronicConditions: Array.isArray(p.chronicConditions)
            ? p.chronicConditions.join(', ')
            : '',
          totalBilled: stats.totalBilled,
          totalPaid: stats.totalPaid,
          totalDue: stats.totalDue,
          billingStatus: status,
          createdAt: p.createdAt
            ? new Date(p.createdAt).toISOString().slice(0, 10)
            : '',
        });

        ['totalBilled', 'totalPaid', 'totalDue'].forEach((colKey) => {
          added.getCell(colKey).numFmt = '#,##0.00';
        });
      }

      sheet.autoFilter = {
        from: 'A1',
        to: `N${Math.max(1, rows.length + 1)}`,
      };

      const today = new Date().toISOString().slice(0, 10);
      const suffix =
        mode === 'dues'
          ? partialOnly
            ? 'dues-partial'
            : 'dues'
          : mode === 'family'
            ? 'families'
            : 'all';
      const filename = `patients-${suffix}-${today}.xlsx`;

      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${filename}"`
      );

      await workbook.xlsx.write(res);
      res.end();
    } catch (err) {
      next(err);
    }
  }
);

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
      const dateStr = String(req.query.date).trim();
      if (!ISO_DATE_REGEX.test(dateStr)) {
        return res.status(400).json({ message: 'date must be in YYYY-MM-DD format' });
      }
      const dayStart = new Date(`${dateStr}T00:00:00.000Z`);
      const dayEnd = new Date(`${dateStr}T23:59:59.999Z`);
      filter.appointmentDate = { $gte: dayStart, $lte: dayEnd };
    }

    if (req.query.search) {
      const rawSearch = String(req.query.search).trim();
      const safePattern = escapeRegex(rawSearch);
      if (safePattern) {
        const matchingPatients = await Patient.find({
          $or: [
            { fullName: { $regex: safePattern, $options: 'i' } },
            { phone: { $regex: safePattern, $options: 'i' } },
            { uhid: { $regex: safePattern, $options: 'i' } },
          ],
        })
          .select('_id')
          .lean();

        const matchingDoctors = await Doctor.find({
          name: { $regex: safePattern, $options: 'i' },
        })
          .select('_id')
          .lean();

        const orConditions = [
          { bookedByPhone: { $regex: safePattern, $options: 'i' } },
          { chiefComplaint: { $regex: safePattern, $options: 'i' } },
        ];
        if (matchingPatients.length > 0) {
          orConditions.push({
            patientId: { $in: matchingPatients.map((p) => p._id) },
          });
        }
        if (matchingDoctors.length > 0) {
          orConditions.push({
            doctorId: { $in: matchingDoctors.map((d) => d._id) },
          });
        }
        const strippedToken = rawSearch.replace(/^#/, '');
        if (/^\d+$/.test(strippedToken)) {
          orConditions.push({ tokenNumber: Number(strippedToken) });
        }
        filter.$or = orConditions;
      }
    }

    const { page, limit, skip } = parsePagination(
      req.query,
      DEFAULT_QUERY_LIMIT,
      DEFAULT_QUERY_LIMIT
    );

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .populate('patientId', APPOINTMENT_PATIENT_SELECT)
        .populate('doctorId', DOCTOR_SELECT)
        .sort({ appointmentDate: -1, tokenNumber: 1 })
        .skip(skip)
        .limit(limit),
      Appointment.countDocuments(filter),
    ]);

    res.json({
      appointments,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/appointments
router.post(
  '/appointments',
  protect,
  authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const {
        patientId,
        doctorId,
        bookedByPhone,
        appointmentDate,
        timeSlot,
        bookingType,
        chiefComplaint,
      } = req.body ?? {};

      if (!patientId || !doctorId) {
        return res
          .status(400)
          .json({ message: 'patientId and doctorId are required' });
      }

      const phone = parseIndianPhone(bookedByPhone);

      const verifiedSession = await OtpSession.findOne({
        phone,
        verified: true,
        expiresAt: { $gt: new Date() },
      }).sort({ createdAt: -1 });

      if (!verifiedSession) {
        return res.status(401).json({
          message:
            'Mobile number must be OTP-verified before booking an appointment.',
        });
      }

      const dateStr =
        appointmentDate && ISO_DATE_REGEX.test(String(appointmentDate).trim())
          ? String(appointmentDate).trim()
          : new Date().toISOString().slice(0, 10);
      const normalizedDate = new Date(`${dateStr}T00:00:00.000Z`);

      const [patient, doctor] = await Promise.all([
        Patient.findById(patientId),
        Doctor.findById(doctorId),
      ]);

      if (!patient) {
        return res.status(404).json({ message: 'Patient not found' });
      }
      if (!doctor) {
        return res.status(404).json({ message: 'Doctor not found' });
      }

      const lastAppt = await Appointment.findOne({
        doctorId,
        appointmentDate: normalizedDate,
      })
        .sort({ tokenNumber: -1 })
        .select('tokenNumber');

      const nextToken = (lastAppt?.tokenNumber || 0) + 1;

      const created = await Appointment.create({
        patientId,
        doctorId,
        bookedByPhone: phone,
        appointmentDate: normalizedDate,
        timeSlot:
          String(timeSlot || '').trim() ||
          new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          }),
        tokenNumber: nextToken,
        bookingType: bookingType === 'Online' ? 'Online' : 'Walk-In',
        status: 'Scheduled',
        chiefComplaint: String(chiefComplaint || '').trim(),
      });

      const appointment = await Appointment.findById(created._id)
        .populate('patientId', APPOINTMENT_PATIENT_SELECT)
        .populate('doctorId', DOCTOR_SELECT);

      const io = req.app.get('io');
      if (io) io.emit('queue:updated', { type: 'CREATED', appointment });

      return res.status(201).json({ appointment });
    } catch (err) {
      next(err);
    }
  }
);

// PATCH /api/clinic/appointments/:id
router.patch(
  '/appointments/:id',
  protect,
  authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const updates = pickDefinedFields(req.body, [
        'status',
        'chiefComplaint',
        'timeSlot',
      ]);

      const appointment = await Appointment.findByIdAndUpdate(req.params.id, updates, {
        new: true,
        runValidators: true,
      })
        .populate('patientId', 'uhid fullName relation age gender phone')
        .populate('doctorId', 'name specialization consultationFee');

      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      const bill =
        appointment.status === 'In-Consultation'
          ? await Bill.findOne({ appointmentId: appointment._id })
          : null;

      const io = req.app.get('io');
      if (io) io.emit('queue:updated', { type: 'UPDATED', appointment });

      res.json(bill ? { appointment, bill } : { appointment });
    } catch (err) {
      next(err);
    }
  }
);

// ---------------------------------------------------------------------------
// Medicines Catalog (Read-Only Search)
// ---------------------------------------------------------------------------

// GET /api/clinic/medicines
router.get('/medicines', async (req, res, next) => {
  try {
    const filter = { isActive: true };
    if (req.query.category) {
      filter.category = String(req.query.category).trim();
    }
    if (req.query.inStockOnly === 'true') {
      filter.stockQuantity = { $gt: 0 };
    }
    if (req.query.search) {
      const safePattern = escapeRegex(String(req.query.search).trim());
      if (safePattern) {
        filter.$or = [
          { name: { $regex: safePattern, $options: 'i' } },
          { genericName: { $regex: safePattern, $options: 'i' } },
          { brandName: { $regex: safePattern, $options: 'i' } },
          { medicineCode: { $regex: safePattern, $options: 'i' } },
          { category: { $regex: safePattern, $options: 'i' } },
        ];
      }
    }

    const { page, limit, skip } = parsePagination(req.query, 20, 100);

    const [medicines, total] = await Promise.all([
      Medicine.find(filter).sort({ name: 1 }).skip(skip).limit(limit).lean(),
      Medicine.countDocuments(filter),
    ]);

    res.json({
      medicines,
      pagination: buildPaginationMeta(total, page, limit),
    });
  } catch (err) {
    next(err);
  }
});

// ---------------------------------------------------------------------------
// Visit Records & Bills (INR ₹)
// ---------------------------------------------------------------------------

// GET /api/clinic/visits/:appointmentId
router.get('/visits/:appointmentId', protect, async (req, res, next) => {
  try {
    const visit = await VisitRecord.findOne({ appointmentId: req.params.appointmentId })
      .populate('patientId', VISIT_PATIENT_SELECT)
      .populate('doctorId', DOCTOR_SELECT)
      .populate('prescriptions.medicineId', PRESCRIPTION_MEDICINE_SELECT);
    res.json({ visit });
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/visits (create or update VisitRecord including prescriptions)
router.post(
  '/visits',
  protect,
  authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const {
        appointmentId,
        encounterType,
        vitals,
        soap,
        diagnosis,
        diagnoses,
        clinicalNotes,
        prescriptions,
        labOrders,
        procedures,
        referral,
        followUpDate,
        followUpNotes,
        isSigned,
      } = req.body ?? {};

      if (!appointmentId) {
        return res.status(400).json({ message: 'appointmentId is required' });
      }

      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      let visit = await VisitRecord.findOne({ appointmentId });
      const isNew = !visit;

      const normalizedPrescriptions = Array.isArray(prescriptions)
        ? prescriptions
            .filter((item) => item && String(item.medicineName || '').trim())
            .map((item) => ({
              medicineId: item.medicineId || undefined,
              medicineName: String(item.medicineName).trim(),
              dosage: String(item.dosage || 'As directed').trim(),
              frequency: String(item.frequency || '').trim(),
              route: item.route || 'Oral',
              timing: item.timing || 'After Food',
              duration: String(item.duration || '5 days').trim(),
              quantity:
                item.quantity !== undefined && Number(item.quantity) >= 1
                  ? Math.trunc(Number(item.quantity))
                  : 1,
              instructions: String(item.instructions || '').trim(),
            }))
        : undefined;

      if (isNew) {
        visit = new VisitRecord({
          appointmentId,
          patientId: appointment.patientId,
          doctorId: appointment.doctorId,
          encounterType: encounterType || 'In-Person',
          vitals: vitals || {},
          soap: soap || {},
          diagnosis: String(diagnosis || '').trim(),
          diagnoses: Array.isArray(diagnoses) ? diagnoses : [],
          clinicalNotes: String(clinicalNotes || '').trim(),
          prescriptions: normalizedPrescriptions || [],
          labOrders: Array.isArray(labOrders) ? labOrders : [],
          procedures: Array.isArray(procedures) ? procedures : [],
          referral: referral || {},
          followUpDate: followUpDate ? new Date(followUpDate) : undefined,
          followUpNotes: String(followUpNotes || '').trim(),
          isSigned: Boolean(isSigned),
          signedBy: isSigned ? req.staff?._id : undefined,
        });
      } else {
        if (encounterType) visit.encounterType = encounterType;
        if (vitals && typeof vitals === 'object') {
          visit.vitals = { ...(visit.vitals?.toObject?.() || visit.vitals || {}), ...vitals };
        }
        if (soap && typeof soap === 'object') {
          visit.soap = { ...(visit.soap?.toObject?.() || visit.soap || {}), ...soap };
        }
        if (diagnosis !== undefined) visit.diagnosis = String(diagnosis || '').trim();
        if (Array.isArray(diagnoses)) visit.diagnoses = diagnoses;
        if (clinicalNotes !== undefined) {
          visit.clinicalNotes = String(clinicalNotes || '').trim();
        }
        if (normalizedPrescriptions !== undefined) {
          visit.prescriptions = normalizedPrescriptions;
        }
        if (Array.isArray(labOrders)) visit.labOrders = labOrders;
        if (Array.isArray(procedures)) visit.procedures = procedures;
        if (referral && typeof referral === 'object') visit.referral = referral;
        if (followUpDate !== undefined) {
          visit.followUpDate = followUpDate ? new Date(followUpDate) : undefined;
        }
        if (followUpNotes !== undefined) {
          visit.followUpNotes = String(followUpNotes || '').trim();
        }
        if (isSigned !== undefined) {
          visit.isSigned = Boolean(isSigned);
          if (isSigned && !visit.signedBy) {
            visit.signedBy = req.staff?._id;
          }
        }
      }

      await visit.save();

      const populated = await VisitRecord.findById(visit._id)
        .populate('patientId', VISIT_PATIENT_SELECT)
        .populate('doctorId', DOCTOR_SELECT)
        .populate('prescriptions.medicineId', PRESCRIPTION_MEDICINE_SELECT);

      return res.status(isNew ? 201 : 200).json({ visit: populated });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/clinic/bills
router.get('/bills', protect, async (req, res, next) => {
  try {
    const filter = {};
    if (req.query.patientId) filter.patientId = req.query.patientId;
    if (req.query.appointmentId) filter.appointmentId = req.query.appointmentId;
    if (req.query.paymentStatus) filter.paymentStatus = req.query.paymentStatus;

    const bills = await Bill.find(filter)
      .populate('patientId', BILL_PATIENT_SELECT)
      .populate('appointmentId', BILL_APPOINTMENT_SELECT)
      .sort({ createdAt: -1 })
      .limit(DEFAULT_QUERY_LIMIT);

    res.json({ bills });
  } catch (err) {
    next(err);
  }
});

// POST /api/clinic/bills (create or update bill for an appointment)
router.post(
  '/bills',
  protect,
  authorize('ADMIN', 'DOCTOR', 'RECEPTIONIST'),
  async (req, res, next) => {
    try {
      const {
        appointmentId,
        patientId,
        items,
        discount,
        amountPaid,
        paymentStatus,
        paymentMethod,
      } = req.body ?? {};

      if (!appointmentId) {
        return res.status(400).json({ message: 'appointmentId is required' });
      }

      if (amountPaid !== undefined) {
        const parsedPaid = Number(amountPaid);
        if (!Number.isFinite(parsedPaid) || parsedPaid < 0) {
          return res
            .status(400)
            .json({ message: 'amountPaid must be a non-negative number' });
        }
      }

      const appointment = await Appointment.findById(appointmentId);
      if (!appointment) {
        return res.status(404).json({ message: 'Appointment not found' });
      }

      const resolvedPatientId = patientId || appointment.patientId;
      let bill = await Bill.findOne({ appointmentId });
      const isNew = !bill;

      if (isNew) {
        bill = new Bill({
          invoiceNumber: generateDatedCode('INV', 2),
          appointmentId,
          patientId: resolvedPatientId,
          items: Array.isArray(items) ? items : [],
          discount: Math.max(0, Number(discount) || 0),
          amountPaid:
            amountPaid !== undefined ? Math.max(0, Number(amountPaid)) : 0,
          paymentStatus: paymentStatus || 'Pending',
          paymentMethod: paymentMethod || 'None',
        });
      } else {
        if (Array.isArray(items)) bill.items = items;
        if (discount !== undefined) {
          bill.discount = Math.max(0, Number(discount) || 0);
        }
        if (amountPaid !== undefined) {
          bill.amountPaid = Math.max(0, Number(amountPaid));
        }
        if (paymentStatus) bill.paymentStatus = paymentStatus;
        if (paymentMethod) bill.paymentMethod = paymentMethod;
      }

      // Bill pre('save') authoritatively recomputes subTotal, grandTotal, dueAmount, and status.
      await bill.save();

      const populated = await Bill.findById(bill._id)
        .populate('patientId', BILL_PATIENT_SELECT)
        .populate('appointmentId', BILL_APPOINTMENT_SELECT);

      return res.status(isNew ? 201 : 200).json({ bill: populated });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
