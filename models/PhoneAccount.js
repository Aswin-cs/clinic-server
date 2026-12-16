const mongoose = require('mongoose');

const phoneAccountSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: [true, '10-digit mobile number is required'],
      unique: true,
      trim: true,
      match: [/^[0-9]{10}$/, 'Phone number must be exactly 10 digits'],
    },
    otpCode: {
      type: String,
      select: false,
    },
    otpExpiresAt: {
      type: Date,
      select: false,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    verifiedAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PhoneAccount', phoneAccountSchema);
