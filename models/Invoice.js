const mongoose = require('mongoose');

const invoiceItemSchema = new mongoose.Schema(
  {
    description: {
      type: String,
      required: [true, 'Item description is required'],
      trim: true,
    },
    quantity: {
      type: Number,
      default: 1,
      min: [1, 'Quantity must be at least 1'],
    },
    unitPrice: {
      type: Number,
      required: [true, 'Unit price is required'],
      min: [0, 'Unit price cannot be negative'],
    },
    total: {
      type: Number,
      min: 0,
    },
  },
  { _id: false }
);

const paymentEntrySchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [0.01, 'Payment amount must be positive'],
    },
    method: {
      type: String,
      enum: ['CASH', 'UPI', 'CARD', 'OTHER'],
      default: 'CASH',
    },
    paidAt: {
      type: Date,
      default: Date.now,
    },
    note: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const invoiceSchema = new mongoose.Schema(
  {
    appointment: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Appointment',
      required: [true, 'Appointment reference is required'],
      unique: true,
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Patient',
      required: [true, 'Patient reference is required'],
    },
    phoneAccount: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PhoneAccount',
      required: [true, 'PhoneAccount reference is required'],
    },
    invoiceNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    items: {
      type: [invoiceItemSchema],
      default: [],
    },
    subtotal: {
      type: Number,
      default: 0,
      min: 0,
    },
    discount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    payments: {
      type: [paymentEntrySchema],
      default: [],
    },
    amountPaid: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceDue: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['UNPAID', 'PARTIAL', 'PAID'],
      default: 'UNPAID',
    },
  },
  { timestamps: true }
);

// Recompute totals, payments, balanceDue, and status before saving.
invoiceSchema.pre('save', function (next) {
  let subtotal = 0;
  for (const item of this.items) {
    item.total = Number(item.quantity || 1) * Number(item.unitPrice || 0);
    subtotal += item.total;
  }

  const discount = Math.max(0, Number(this.discount || 0));
  const totalAmount = Math.max(0, subtotal - discount);
  const amountPaid = this.payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const balanceDue = Math.max(0, totalAmount - amountPaid);

  this.subtotal = subtotal;
  this.discount = discount;
  this.totalAmount = totalAmount;
  this.amountPaid = amountPaid;
  this.balanceDue = balanceDue;

  if (totalAmount === 0 || balanceDue === 0) {
    this.status = amountPaid > 0 || totalAmount === 0 ? 'PAID' : 'UNPAID';
  } else if (amountPaid > 0) {
    this.status = 'PARTIAL';
  } else {
    this.status = 'UNPAID';
  }

  next();
});

module.exports = mongoose.model('Invoice', invoiceSchema);
