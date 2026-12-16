const mongoose = require('mongoose');

const APPOINTMENT_STATUSES = [
  'WAITING',
  'IN_CONSULTATION',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
];

const appointmentSchema = new mongoose.Schema(
  {
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: [true, 'Patient is required'],
    },
    phoneAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PhoneAccount',
      required: [true, 'PhoneAccount is required'],
    },
    doctor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
    },
    date: {
      type: String, // YYYY-MM-DD for daily queue grouping
      required: [true, 'Appointment date is required'],
      match: [/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format'],
      index: true,
    },
    tokenNumber: {
      type: Number,
      required: [true, 'Token number is required'],
      min: 1,
    },
    status: {
      type: String,
      enum: APPOINTMENT_STATUSES,
      default: 'WAITING',
    },
    problem: {
      type: String,
      trim: true,
      default: '',
    },
    diagnosis: {
      type: String,
      trim: true,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    prescription: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

appointmentSchema.index({ date: 1, tokenNumber: 1 }, { unique: true });

module.exports = mongoose.model('Appointment', appointmentSchema);
module.exports.APPOINTMENT_STATUSES = APPOINTMENT_STATUSES;
