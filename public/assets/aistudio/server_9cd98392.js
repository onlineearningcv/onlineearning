/**
 * =============================================================================
 * GmailPay Platform API Server (Node.js + Express + MongoDB)
 * Production-ready for Vercel Serverless & Render.com Web Service
 * =============================================================================
 */

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

// Import Models
const User = require('./models/User');
const Task = require('./models/Task');
const Submission = require('./models/Submission');
const Withdrawal = require('./models/Withdrawal');
const Settings = require('./models/Settings');
const Complaint = require('./models/Complaint');
const Notification = require('./models/Notification');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'gmailpay_super_jwt_secret_2026';
const MONGODB_URI = process.env.MONGODB_URI;

// Middleware
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Database Connection with Auto-Reconnect
let isConnected = false;
async function connectDB() {
  if (isConnected) return;
  if (!MONGODB_URI) {
    console.error('❌ MONGODB_URI environment variable is missing!');
    return;
  }
  try {
    const db = await mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
      autoIndex: true
    });
    isConnected = db.connections[0].readyState === 1;
    console.log(`✅ Connected to MongoDB Atlas: ${db.connection.host}/${db.connection.name}`);
  } catch (err) {
    console.error('❌ MongoDB Connection Error:', err.message);
  }
}

// Ensure DB is connected for serverless invocations (Vercel)
app.use(async (req, res, next) => {
  if (!isConnected && MONGODB_URI) {
    await connectDB();
  }
  next();
});

// ─── AUTHENTICATION HELPERS & MIDDLEWARE ─────────────────────────────────────
function generateToken(user) {
  return jwt.sign(
    { id: user._id, email: user.email, role: user.role, appId: user.appId },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Token missing' });
  }
  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Invalid token' });
  }
}

function adminMiddleware(req, res, next) {
  authMiddleware(req, res, () => {
    if (req.user && req.user.role === 'admin') {
      next();
    } else {
      res.status(403).json({ success: false, error: 'Forbidden: Admin access required' });
    }
  });
}

// ─── 1. HEALTH & SYSTEM DIAGNOSTICS ─────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    database: isConnected ? 'connected' : 'disconnected',
    platform: 'GmailPay API v2.0 (Vercel + MongoDB + Render Stack)'
  });
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', database: isConnected ? 'connected' : 'disconnected' });
});

// ─── 2. USER AUTHENTICATION & REGISTRATION ──────────────────────────────────
app.post('/api/auth/register', async (req, res) => {
  try {
    const { name, email, password, mobile, referralCode } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ success: false, error: 'Name, email and password are required' });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(400).json({ success: false, error: 'User with this email already exists' });
    }

    // Generate unique 6-digit App ID
    let appId;
    let isUnique = false;
    while (!isUnique) {
      appId = String(Math.floor(100000 + Math.random() * 900000));
      const found = await User.findOne({ appId });
      if (!found) isUnique = true;
    }

    // Generate referral code
    const userRefCode = 'GP' + appId;

    let referredBy = null;
    if (referralCode) {
      const parent = await User.findOne({ referralCode: referralCode.toUpperCase().trim() });
      if (parent) {
        referredBy = parent.referralCode;
        parent.referralCount += 1;
        await parent.save();
      }
    }

    const newUser = new User({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      password,
      mobile: mobile ? mobile.trim() : '',
      appId,
      referralCode: userRefCode,
      referredBy,
      role: email.toLowerCase().trim() === (process.env.ADMIN_EMAIL || 'sunnyroy121521@gmail.com') ? 'admin' : 'user'
    });

    await newUser.save();
    const token = generateToken(newUser);

    res.status(201).json({
      success: true,
      token,
      user: {
        id: newUser._id,
        name: newUser.name,
        email: newUser.email,
        appId: newUser.appId,
        role: newUser.role,
        balance: newUser.balance,
        referralCode: newUser.referralCode
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Email and password required' });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ success: false, error: 'Invalid email or password' });
    }

    user.lastLogin = new Date();
    await user.save();

    const token = generateToken(user);
    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        appId: user.appId,
        role: user.role,
        balance: user.balance,
        lifetimeEarned: user.lifetimeEarned,
        pendingVerify: user.pendingVerify,
        withdrawnTotal: user.withdrawnTotal,
        referralCode: user.referralCode
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/auth/me', authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── 3. TASK MANAGEMENT API ─────────────────────────────────────────────────
app.get('/api/tasks', async (req, res) => {
  try {
    const tasks = await Task.find({ active: true }).sort({ createdAt: -1 });
    res.json({ success: true, tasks });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/tasks', adminMiddleware, async (req, res) => {
  try {
    const task = new Task(req.body);
    await task.save();
    res.status(201).json({ success: true, task });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── 4. SUBMISSION & VERIFICATION API ────────────────────────────────────────
app.post('/api/submissions', authMiddleware, async (req, res) => {
  try {
    const { taskId, submittedEmail, submittedPassword, proof, extraFieldVal } = req.body;
    if (!submittedEmail || !submittedPassword) {
      return res.status(400).json({ success: false, error: 'Email and password are required' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    let taskTitle = 'Fresh Gmail Account Creation';
    let reward = 20;
    if (taskId) {
      const task = await Task.findById(taskId);
      if (task) {
        taskTitle = task.title;
        reward = task.reward;
      }
    }

    const submission = new Submission({
      taskId,
      taskTitle,
      userId: user._id,
      userEmail: user.email,
      userName: user.name,
      appId: user.appId,
      submittedEmail: submittedEmail.toLowerCase().trim(),
      submittedPassword: submittedPassword.trim(),
      proof: proof || '',
      extraFieldVal: extraFieldVal || '',
      reward,
      status: 'pending'
    });

    await submission.save();

    // Increment pending verification balance
    user.pendingVerify = (user.pendingVerify || 0) + reward;
    await user.save();

    res.status(201).json({ success: true, submission });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/submissions/my', authMiddleware, async (req, res) => {
  try {
    const submissions = await Submission.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.json({ success: true, submissions });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Admin Review Submission (Approve / Reject)
app.patch('/api/admin/submissions/:id', adminMiddleware, async (req, res) => {
  try {
    const { status, creditedAmount, adminRemark } = req.body;
    const sub = await Submission.findById(req.params.id);
    if (!sub) return res.status(404).json({ success: false, error: 'Submission not found' });

    const user = await User.findById(sub.userId);
    const prevStatus = sub.status;

    sub.status = status;
    sub.adminRemark = adminRemark || '';
    sub.reviewedAt = new Date();
    sub.verifiedBy = req.user.email;

    if (status === 'approved') {
      const credit = Number(creditedAmount || sub.reward || 20);
      sub.creditedAmount = credit;

      if (user && prevStatus !== 'approved') {
        user.balance = (user.balance || 0) + credit;
        user.lifetimeEarned = (user.lifetimeEarned || 0) + credit;
        user.pendingVerify = Math.max(0, (user.pendingVerify || 0) - sub.reward);
        await user.save();
      }
    } else if (status === 'rejected') {
      if (user && prevStatus === 'pending') {
        user.pendingVerify = Math.max(0, (user.pendingVerify || 0) - sub.reward);
        await user.save();
      }
    }

    await sub.save();
    res.json({ success: true, submission: sub });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── 5. WITHDRAWALS API ─────────────────────────────────────────────────────
app.post('/api/withdrawals', authMiddleware, async (req, res) => {
  try {
    const { amount, method, upiId, bankDetails } = req.body;
    const amt = Number(amount);
    if (!amt || amt < 15) {
      return res.status(400).json({ success: false, error: 'Minimum withdrawal amount is ₹15' });
    }

    const user = await User.findById(req.user.id);
    if (!user) return res.status(404).json({ success: false, error: 'User not found' });

    if (user.balance < amt) {
      return res.status(400).json({ success: false, error: 'Insufficient balance' });
    }

    const wd = new Withdrawal({
      userId: user._id,
      userEmail: user.email,
      userName: user.name,
      appId: user.appId,
      amount: amt,
      method: method || 'upi',
      upiId: upiId || '',
      bankDetails: bankDetails || {},
      status: 'pending'
    });

    user.balance -= amt;
    await user.save();
    await wd.save();

    res.status(201).json({ success: true, withdrawal: wd, balance: user.balance });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/withdrawals/my', authMiddleware, async (req, res) => {
  try {
    const withdrawals = await Withdrawal.find({ userId: req.user.id }).sort({ createdAt: -1 });
    res.json({ success: true, withdrawals });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── 6. PLATFORM SETTINGS & TELEGRAM CONFIG ──────────────────────────────────
app.get('/api/settings/:key', async (req, res) => {
  try {
    const setting = await Settings.findOne({ key: req.params.key });
    res.json({ success: true, data: setting ? setting.value : null });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put('/api/settings/:key', adminMiddleware, async (req, res) => {
  try {
    const setting = await Settings.findOneAndUpdate(
      { key: req.params.key },
      { value: req.body.value, updatedBy: req.user.email, updatedAt: new Date() },
      { upsert: true, new: true }
    );
    res.json({ success: true, data: setting.value });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── START SERVER ───────────────────────────────────────────────────────────
if (process.env.NODE_ENV !== 'production' || process.env.RENDER) {
  connectDB().then(() => {
    app.listen(PORT, () => {
      console.log(`🚀 GmailPay Express Server running on port ${PORT}`);
    });
  });
}

// Export app for Vercel Serverless Functions
module.exports = app;
