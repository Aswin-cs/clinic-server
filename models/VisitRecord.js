import mongoose from 'mongoose';

export const ENCOUNTER_TYPES = [
  'In-Person',
  'Follow-Up',
  'Emergency',
  'Teleconsultation',
];

export const DIAGNOSIS_TYPES = [
  'Primary',
  'Secondary',
  'Provisional',
  'Differential',
];

export const MEDICATION_ROUTES = [
  'Oral',
  'Topical',
  'Sublingual',
  'Inhalation',
  'IV',
  'IM',
  'Drops',
  'Other',
];

export const MEDICATION_TIMINGS = [
  'Before Food',
  'After Food',
  'With Food',
  'Bedtime',
  'Anytime',
];

const diagnosisItemSchema = new mongoose.Schema(
  {
    code: {
      type: String, // ICD-10-CM code, e.g. "E11.9", "I10"
      trim: true,
      uppercase: true,
      default: '',
    },
    description: {
      type: String,
      required: [true, 'Diagnosis description is required'],
      trim: true,
    },
    type: {
      type: String,
      enum: DIAGNOSIS_TYPES,
      default: 'Primary',
    },
  },
  { _id: false }
);

const prescriptionItemSchema = new mongoose.Schema(
  {
    medicineId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Medicine',
    },
    medicineName: {
      type: String,
      required: [true, 'Medicine name is required'],
      trim: true,
    },
    dosage: {
      type: String, // e.g. "500mg", "5ml"
      required: [true, 'Dosage is required'],
      trim: true,
    },
    frequency: {
      type: String, // e.g. "1-0-1", "Twice daily"
      trim: true,
      default: '',
    },
    route: {
      type: String,
      enum: MEDICATION_ROUTES,
      default: 'Oral',
    },
    timing: {
      type: String,
      enum: MEDICATION_TIMINGS,
      default: 'After Food',
    },
    duration: {
      type: String, // e.g. "5 days", "2 weeks"
      required: [true, 'Duration is required'],
      trim: true,
    },
    quantity: {
      type: Number,
      min: [1, 'Quantity must be at least 1'],
    },
    instructions: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const labOrderSchema = new mongoose.Schema(
  {
    testName: {
      type: String,
      required: [true, 'Lab test name is required'],
      trim: true,
    },
    category: {
      type: String, // e.g. "Blood", "Urine", "Imaging", "Dental X-Ray"
      trim: true,
      default: 'General',
    },
    status: {
      type: String,
      enum: ['Ordered', 'Pending', 'Completed'],
      default: 'Ordered',
    },
    resultSummary: {
      type: String,
      trim: true,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const procedureItemSchema = new mongoose.Schema(
  {
    name: {
      type: String, // e.g. "Scaling", "Nebulization", "Wound Dressing"
      required: [true, 'Procedure name is required'],
      trim: true,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    performedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const visitRecordSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: [true, 'appointmentId is required'],
      unique: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: [true, 'patientId is required'],
      index: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Doctor',
      required: [true, 'doctorId is required'],
      index: true,
    },
    encounterType: {
      type: String,
      enum: ENCOUNTER_TYPES,
      default: 'In-Person',
    },
    vitals: {
      bloodPressure: { type: String, trim: true, default: '' }, // e.g. "120/80"
      temperatureF: { type: Number },
      pulseBpm: { type: Number },
      respiratoryRate: { type: Number }, // breaths per minute
      spo2Percent: { type: Number, min: 0, max: 100 }, // Oxygen saturation %
      weightKg: { type: Number, min: 0 },
      heightCm: { type: Number, min: 0 },
      bmi: { type: Number, min: 0 }, // Auto-computed from weightKg & heightCm
      bloodGlucoseMgDl: { type: Number, min: 0 },
      painScore: { type: Number, min: 0, max: 10 },
    },
    soap: {
      subjective: { type: String, trim: true, default: '' }, // Chief complaint / HPI
      objective: { type: String, trim: true, default: '' }, // Physical exam findings
      assessment: { type: String, trim: true, default: '' }, // Clinical reasoning
      plan: { type: String, trim: true, default: '' }, // Treatment & advice
    },
    diagnosis: {
      type: String, // Primary summary (kept for backwards compatibility)
      trim: true,
      default: '',
    },
    diagnoses: {
      type: [diagnosisItemSchema], // Structured ICD-10-ready diagnoses
      default: [],
    },
    clinicalNotes: {
      type: String,
      trim: true,
      default: '',
    },
    prescriptions: {
      type: [prescriptionItemSchema],
      default: [],
    },
    labOrders: {
      type: [labOrderSchema],
      default: [],
    },
    procedures: {
      type: [procedureItemSchema],
      default: [],
    },
    referral: {
      referredTo: { type: String, trim: true, default: '' },
      department: { type: String, trim: true, default: '' },
      reason: { type: String, trim: true, default: '' },
      urgency: {
        type: String,
        enum: ['Routine', 'Urgent', 'Emergency'],
        default: 'Routine',
      },
    },
    followUpDate: {
      type: Date,
    },
    followUpNotes: {
      type: String,
      trim: true,
      default: '',
    },
    isSigned: {
      type: Boolean,
      default: false,
    },
    signedAt: {
      type: Date,
    },
    signedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Staff',
    },
  },
  { timestamps: true }
);

visitRecordSchema.index({ patientId: 1, createdAt: -1 });
visitRecordSchema.index({ doctorId: 1, createdAt: -1 });

// Auto-compute BMI and keep top-level diagnosis summary synced with Primary diagnosis
visitRecordSchema.pre('save', function (next) {
  const weight = Number(this.vitals?.weightKg);
  const heightCm = Number(this.vitals?.heightCm);
  if (weight > 0 && heightCm > 0) {
    const heightM = heightCm / 100;
    this.vitals.bmi = Math.round((weight / (heightM * heightM)) * 10) / 10;
  }

  if (!this.diagnosis && Array.isArray(this.diagnoses) && this.diagnoses.length > 0) {
    const primary =
      this.diagnoses.find((d) => d.type === 'Primary') || this.diagnoses[0];
    this.diagnosis = primary.code
      ? `${primary.code} — ${primary.description}`
      : primary.description;
  }

  if (this.isSigned && !this.signedAt) {
    this.signedAt = new Date();
  }

  next();
});

const VisitRecord = mongoose.model('VisitRecord', visitRecordSchema);
export default VisitRecord;
