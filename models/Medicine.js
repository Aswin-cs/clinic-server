import mongoose from 'mongoose';

export const MEDICINE_CATEGORIES = [
  'Antibiotic',
  'Analgesic',
  'Antipyretic',
  'Antacid',
  'Antihistamine',
  'Antiseptic',
  'Antidiabetic',
  'Cardiovascular',
  'Respiratory',
  'Vitamin / Supplement',
  'Dental',
  'Dermatology',
  'Other',
];

export const DOSAGE_FORMS = [
  'Tablet',
  'Capsule',
  'Syrup',
  'Suspension',
  'Injection',
  'Ointment',
  'Cream',
  'Gel',
  'Drops',
  'Inhaler',
  'Powder',
  'Other',
];

export const MEDICINE_UNITS = [
  'Tablet',
  'Capsule',
  'Strip',
  'Bottle',
  'Vial',
  'Ampoule',
  'Tube',
  'Sachet',
  'Piece',
];

const medicineSchema = new mongoose.Schema(
  {
    medicineCode: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      uppercase: true,
    },
    name: {
      type: String,
      required: [true, 'Medicine name is required'],
      trim: true,
      index: true,
    },
    genericName: {
      type: String,
      required: [true, 'Generic name is required'],
      trim: true,
      index: true,
    },
    brandName: {
      type: String,
      trim: true,
      default: '',
    },
    category: {
      type: String,
      required: [true, 'Category is required'],
      enum: MEDICINE_CATEGORIES,
      default: 'Other',
      index: true,
    },
    dosageForm: {
      type: String,
      required: [true, 'Dosage form is required'],
      enum: DOSAGE_FORMS,
      default: 'Tablet',
    },
    strength: {
      type: String, // e.g., "500mg", "100mg/5ml"
      required: [true, 'Strength is required'],
      trim: true,
    },
    unit: {
      type: String,
      enum: MEDICINE_UNITS,
      default: 'Tablet',
    },
    manufacturer: {
      type: String,
      trim: true,
      default: '',
    },
    batchNumber: {
      type: String,
      trim: true,
      default: '',
    },
    expiryDate: {
      type: Date,
      index: true,
    },
    stockQuantity: {
      type: Number,
      default: 0,
      min: [0, 'Stock quantity cannot be negative'],
    },
    minimumStockThreshold: {
      type: Number,
      default: 10,
      min: [0, 'Minimum stock threshold cannot be negative'],
    },
    unitPrice: {
      type: Number, // Amount in INR (₹)
      required: [true, 'Unit price (INR) is required'],
      min: [0, 'Unit price cannot be negative'],
    },
    taxPercent: {
      type: Number, // GST %
      default: 0,
      min: [0, 'Tax percent cannot be negative'],
      max: [100, 'Tax percent cannot exceed 100'],
    },
    requiresPrescription: {
      type: Boolean,
      default: true,
    },
    isControlledSubstance: {
      type: Boolean,
      default: false,
      index: true,
    },
    storageInstructions: {
      type: String,
      trim: true,
      default: '',
    },
    sideEffects: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'medicines',
  }
);

// Text index for fast pharmacy/clinic counter search
medicineSchema.index({
  name: 'text',
  genericName: 'text',
  brandName: 'text',
  category: 'text',
});

// Compound index for FEFO (First Expired, First Out) expiry & low-stock checks
medicineSchema.index({ expiryDate: 1, stockQuantity: 1 });

const Medicine = mongoose.model('Medicine', medicineSchema);
export default Medicine;
