const mongoose = require('mongoose');

const WithdrawalSchema = new mongoose.Schema({
  firebaseWdId: { type: String, unique: true, sparse: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  userEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
  userName: { type: String, default: '' },
  appId: { type: String, default: '' },

  amount: { type: Number, required: true, min: 1 },
  method: { type: String, enum: ['upi', 'bank', 'redeem', 'recharge'], default: 'upi' },
  upiId: { type: String, default: '' },
  bankDetails: {
    accountNumber: { type: String, default: '' },
    ifsc: { type: String, default: '' },
    holderName: { type: String, default: '' }
  },

  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  utr: { type: String, default: '' },
  remark: { type: String, default: '' },
  reviewedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

module.exports = mongoose.model('Withdrawal', WithdrawalSchema);
