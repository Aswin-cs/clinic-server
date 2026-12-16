const mongoose = require('mongoose');

const INDIAN_PHONE_REGEX = /^[6-9]\d{9}$/;
const MAX_FAMILY_MEMBERS = 4;
const RELATIONS = ['Self', 'Spouse', 'Child', 'Parent', 'Sibling', 'Other'];
const GENDERS = ['Male', 'Female', 'Other'];
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', 'Unknown', ''];

const patientSchema = new mongoose.Schema(
  {
    phone: {
      type: String,
      required: [true, 'Mobile number is required'],
      trim: true,
      match: [INDIAN_PHONE_REGEX, 'Mobile number must be a valid 10-digit Indian number'],
      index: true,
    },
    uhid: {
      type: String,
      required: [true, 'UHID is required'],
      unique: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
    },
    relation: {
      type: String,
      required: [true, 'Relation is required'],
      enum: RELATIONS,
      default: 'Self',
    },
    age: {
      type: Number,
      required: [true, 'Age is required'],
      min: [0, 'Age cannot be negative'],
      max: [130, 'Age must be 130 or below'],
    },
    gender: {
      type: String,
      required: [true, 'Gender is required'],
      enum: GENDERS,
    },
    bloodGroup: {
      type: String,
      enum: BLOOD_GROUPS,
      default: '',
    },
    allergies: {
      type: [String],
      default: [],
    },
    chronicConditions: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

// Strictly block creating (or reactivating) more than 4 active family members under the same phone.
patientSchema.pre('save', async function (next) {
  if (!this.isActive || (!this.isNew && !this.isModified('isActive') && !this.isModified('phone'))) {
    return next();
  }

  const activeCount = await this.constructor.countDocuments({
    phone: this.phone,
    isActive: true,
    _id: { $ne: this._id },
  });

  if (activeCount >= MAX_FAMILY_MEMBERS) {
    const err = new Error(
      `Maximum of ${MAX_FAMILY_MEMBERS} active family members allowed under phone ${this.phone}`
    );
    err.statusCode = 400;
    return next(err);
  }

  next();
});

module.exports = mongoose.model('Patient', patientSchema);
module.exports.MAX_FAMILY_MEMBERS = MAX_FAMILY_MEMBERS;
module.exports.RELATIONS = RELATIONS;
module.exports.GENDERS = GENDERS;
