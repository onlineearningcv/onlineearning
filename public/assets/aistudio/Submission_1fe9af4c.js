const mongoose = require('mongoose');

const SubmissionSchema = new mongoose.Schema({
  firebaseSubId: { type: String, unique: true, sparse: true, index: true },
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: 'Task' },
  taskTitle: { type: String, default: 'Fresh Gmail Account Creation' },
  
  // Submitting User
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  userEmail: { type: String, required: true, lowercase: true, trim: true, index: true },
  userName: { type: String, default: '' },
  appId: { type: String, default: '' },

  // Submitted Account Credentials
  submittedEmail: { type: String, required: true, lowercase: true, trim: true },
  submittedPassword: { type: String, required: true },
  proof: { type: String, default: '' },
  extraFieldVal: { type: String, default: '' },

  // Verification & Status
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  reward: { type: Number, default: 20 },
  creditedAmount: { type: Number, default: 0 },
  adminRemark: { type: String, default: '' },
  userAppealRemark: { type: String, default: '' },
  verifiedBy: { type: String, default: '' },
  reviewedAt: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now, index: true }
}, { timestamps: true });

module.exports = mongoose.model('Submission', SubmissionSchema);
