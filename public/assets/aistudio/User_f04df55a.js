const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  firebaseUid: { type: String, unique: true, sparse: true, index: true },
  appId: { type: String, unique: true, required: true, index: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  password: { type: String, required: true },
  mobile: { type: String, trim: true, default: '' },
  role: { type: String, enum: ['user', 'admin', 'worker'], default: 'user' },
  status: { type: String, enum: ['active', 'suspended'], default: 'active' },

  // Balances
  balance: { type: Number, default: 0 },
  lifetimeEarned: { type: Number, default: 0 },
  pendingVerify: { type: Number, default: 0 },
  withdrawnTotal: { type: Number, default: 0 },

  // Referrals
  referralCode: { type: String, unique: true, index: true },
  referredBy: { type: String, default: null },
  referralEarnings: { type: Number, default: 0 },
  referralCount: { type: Number, default: 0 },

  // Telegram Integration
  isTelegramBound: { type: Boolean, default: false },
  telegramId: { type: Number, default: null, index: true },
  telegramUsername: { type: String, default: '' },

  // Metadata
  lastLogin: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

UserSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  if (this.password.startsWith('$2a$') || this.password.startsWith('$2b$')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

UserSchema.methods.comparePassword = async function(candidatePassword) {
  return bcrypt.compare(candidatePassword, this.password);
};

module.exports = mongoose.model('User', UserSchema);
