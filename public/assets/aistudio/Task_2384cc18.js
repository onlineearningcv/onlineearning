const mongoose = require('mongoose');

const TaskSchema = new mongoose.Schema({
  firebaseTaskId: { type: String, unique: true, sparse: true, index: true },
  title: { type: String, required: true, trim: true },
  category: { type: String, default: 'gmail' },
  description: { type: String, default: '' },
  instructions: [{ type: String }],
  tutorialUrl: { type: String, default: '' },
  
  // Rewards
  reward: { type: Number, required: true, default: 20 },
  minReward: { type: Number, default: 16 },
  maxReward: { type: Number, default: 35 },
  
  // Limits & Status
  dailyLimit: { type: Number, default: 50 },
  completedCount: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  extraFieldPrompt: { type: String, default: 'Recovery Email / Phone' },
  
  createdAt: { type: Date, default: Date.now }
}, { timestamps: true });

module.exports = mongoose.model('Task', TaskSchema);
