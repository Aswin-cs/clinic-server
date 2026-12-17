import mongoose from 'mongoose';
import { INDIAN_PHONE_REGEX } from '../utils/validators.js';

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

const Appointment = mongoose.model('Appointment', appointmentSchema);
export default Appointment;
