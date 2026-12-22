import mongoose from 'mongoose';

export const PAYMENT_STATUSES = ['Pending', 'Paid', 'Partially Paid', 'Refunded'];
export const PAYMENT_METHODS = ['UPI', 'Cash', 'Card', 'None'];

const billItemSchema = new mongoose.Schema(
  {
    description: {
      type: String,
      required: [true, 'Item description is required'],
      trim: true,
    },
    quantity: {
      type: Number,
      required: true,
      default: 1,
      min: [1, 'Quantity must be at least 1'],
    },
    unitPrice: {
      type: Number, // INR (₹)
      required: [true, 'Unit price (INR) is required'],
      min: [0, 'Unit price cannot be negative'],
    },
    amount: {
      type: Number, // INR (₹)
      min: 0,
    },
  },
  { _id: false }
);

const billSchema = new mongoose.Schema(
  {
    invoiceNumber: {
      type: String,
      required: [true, 'Invoice number is required'],
      unique: true,
      trim: true,
    },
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
    },
    items: {
      type: [billItemSchema],
      default: [],
    },
    subTotal: {
      type: Number, // INR (₹)
      default: 0,
      min: 0,
    },
    discount: {
      type: Number, // INR (₹)
      default: 0,
      min: 0,
    },
    grandTotal: {
      type: Number, // INR (₹)
      default: 0,
      min: 0,
    },
    amountPaid: {
      type: Number, // INR (₹)
      default: 0,
      min: [0, 'Amount paid cannot be negative'],
    },
    dueAmount: {
      type: Number, // INR (₹)
      default: 0,
      min: [0, 'Due amount cannot be negative'],
    },
    paymentStatus: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'Pending',
    },
    paymentMethod: {
      type: String,
      enum: PAYMENT_METHODS,
      default: 'None',
    },
    paidAt: {
      type: Date,
    },
  },
  { timestamps: true }
);

// Recompute item amounts, subTotal, grandTotal, amountPaid, and dueAmount in INR (₹) before saving.
billSchema.pre('save', function (next) {
  let subTotal = 0;
  for (const item of this.items) {
    item.amount = Number(item.quantity || 1) * Number(item.unitPrice || 0);
    subTotal += item.amount;
  }

  const discount = Math.max(0, Number(this.discount || 0));
  const grandTotal = Math.max(0, subTotal - discount);
  this.subTotal = subTotal;
  this.discount = discount;
  this.grandTotal = grandTotal;

  // Compute clamped amountPaid and authoritative dueAmount.
  let paid = Math.max(0, Number(this.amountPaid || 0));
  if (
    !this.isModified('amountPaid') &&
    this.paymentStatus === 'Paid' &&
    paid === 0
  ) {
    paid = grandTotal;
  }
  paid = Math.min(paid, grandTotal);
  const due = Math.max(0, grandTotal - paid);

  this.amountPaid = paid;
  this.dueAmount = due;

  // Keep paymentStatus synchronized unless explicitly marked Refunded.
  if (this.paymentStatus !== 'Refunded') {
    if (grandTotal > 0 && due === 0) {
      this.paymentStatus = 'Paid';
    } else if (paid > 0 && due > 0) {
      this.paymentStatus = 'Partially Paid';
    } else if (grandTotal > 0 && paid === 0) {
      this.paymentStatus = 'Pending';
    }
  }

  if (this.paymentStatus === 'Paid' && !this.paidAt) {
    this.paidAt = new Date();
  }

  next();
});

const Bill = mongoose.model('Bill', billSchema);
export default Bill;
