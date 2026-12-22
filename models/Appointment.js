import crypto from 'crypto';
import mongoose from 'mongoose';
import { INDIAN_PHONE_REGEX } from '../utils/validators.js';

const generateInvoiceNumber = () => {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `INV-${datePart}-${randomPart}`;
};

/**
 * Automatically create a pending consultation Bill seeded with the assigned
 * Doctor's consultationFee (INR ₹) when an Appointment enters In-Consultation.
 */
const ensureConsultationBill = async (doc) => {
  if (!doc || doc.status !== 'In-Consultation') return;

  const Bill = mongoose.model('Bill');
  const Doctor = mongoose.model('Doctor');

  const existingBill = await Bill.findOne({ appointmentId: doc._id })
    .select('_id')
    .lean();
  if (existingBill) return;

  const doctorId = doc.doctorId?._id || doc.doctorId;
  const patientId = doc.patientId?._id || doc.patientId;
  const doctor = await Doctor.findById(doctorId)
    .select('name consultationFee')
    .lean();
  const fee = Math.max(0, Number(doctor?.consultationFee ?? 0));

  try {
    await Bill.create({
      invoiceNumber: generateInvoiceNumber(),
      appointmentId: doc._id,
      patientId,
      items: [
        {
          description: doc.chiefComplaint
            ? `Consultation (${doc.chiefComplaint})`
            : `Consultation — ${doctor?.name || 'Doctor'}`,
          quantity: 1,
          unitPrice: fee,
        },
      ],
      discount: 0,
      amountPaid: 0,
      dueAmount: fee,
      paymentStatus: fee > 0 ? 'Pending' : 'Paid',
      paymentMethod: 'None',
    });
  } catch (err) {
    // Ignore duplicate key race if another request created the bill concurrently.
    if (err.code !== 11000) throw err;
  }
};

export const BOOKING_TYPES = ['Online', 'Walk-In'];
export const APPOINTMENT_STATUSES = [
  'Scheduled',
  'Checked-In',
  'In-Consultation',
  'Completed',
  'Cancelled',
  'No-Show',
];

const appointmentSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: [true, 'patientId is required'],
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: [true, 'doctorId is required'],
    },
    bookedByPhone: {
      type: String,
      required: [true, 'bookedByPhone is required'],
      trim: true,
      match: [INDIAN_PHONE_REGEX, 'Mobile number must be a valid 10-digit Indian number'],
    },
    appointmentDate: {
      type: Date,
      required: [true, 'appointmentDate is required'],
    },
    timeSlot: {
      type: String,
      required: [true, 'timeSlot is required'],
      trim: true,
    },
    tokenNumber: {
      type: Number,
      required: [true, 'tokenNumber is required'],
      min: [1, 'Token number must be at least 1'],
    },
    bookingType: {
      type: String,
      enum: BOOKING_TYPES,
      default: 'Walk-In',
    },
    status: {
      type: String,
      enum: APPOINTMENT_STATUSES,
      default: 'Scheduled',
    },
    chiefComplaint: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

appointmentSchema.index(
  { doctorId: 1, appointmentDate: 1, tokenNumber: 1 },
  { unique: true }
);

appointmentSchema.post('save', async function (doc) {
  await ensureConsultationBill(doc);
});

appointmentSchema.post('findOneAndUpdate', async function (doc) {
  await ensureConsultationBill(doc);
});

const Appointment = mongoose.model('Appointment', appointmentSchema);
export default Appointment;
