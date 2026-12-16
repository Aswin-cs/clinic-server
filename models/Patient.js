const mongoose = require('mongoose');

const MAX_PROFILES_PER_ACCOUNT = 4;

const patientSchema = new mongoose.Schema(
  {
    phoneAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PhoneAccount',
      required: [true, 'PhoneAccount reference is required'],
      index: true,
    },
    name: {
      type: String,
      required: [true, 'Patient name is required'],
      trim: true,
    },
    age: {
      type: Number,
      min: [0, 'Age cannot be negative'],
      max: [130, 'Age is out of range'],
    },
    gender: {
      type: String,
      enum: ['MALE', 'FEMALE', 'OTHER'],
      default: 'OTHER',
    },
    relation: {
      type: String,
      enum: ['SELF', 'SPOUSE', 'CHILD', 'PARENT', 'OTHER'],
      default: 'SELF',
    },
    bloodGroup: {
      type: String,
      trim: true,
      default: '',
    },
    allergies: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

// Enforce a maximum of 4 family profiles per PhoneAccount on creation.
patientSchema.pre('validate', async function (next) {
  if (!this.isNew || !this.phoneAccount) return next();

  const existingCount = await this.constructor.countDocuments({
    phoneAccount: this.phoneAccount,
  });

  if (existingCount >= MAX_PROFILES_PER_ACCOUNT) {
    return next(
      new Error(`Maximum of ${MAX_PROFILES_PER_ACCOUNT} family profiles allowed per phone account`)
    );
  }
  next();
});

module.exports = mongoose.model('Patient', patientSchema);
module.exports.MAX_PROFILES_PER_ACCOUNT = MAX_PROFILES_PER_ACCOUNT;
