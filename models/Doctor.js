const mongoose = require('mongoose');

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const doctorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Doctor name is required'],
      trim: true,
    },
    specialization: {
      type: String,
      required: [true, 'Specialization is required'],
      trim: true,
    },
    consultationFee: {
      type: Number, // Amount in INR (₹)
      required: [true, 'Consultation fee (INR) is required'],
      min: [0, 'Consultation fee cannot be negative'],
    },
    availableDays: {
      type: [String],
      enum: DAYS_OF_WEEK,
      default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
    slotDurationMins: {
      type: Number,
      default: 15,
      min: [5, 'Slot duration must be at least 5 minutes'],
    },
    isAvailableToday: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Doctor', doctorSchema);
module.exports.DAYS_OF_WEEK = DAYS_OF_WEEK;
