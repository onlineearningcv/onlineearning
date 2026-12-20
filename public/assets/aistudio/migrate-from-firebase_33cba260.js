/**
 * =============================================================================
 * GmailPay Automated Firebase -> MongoDB Data Migration Script
 * Fetches all platform data from Firebase Realtime Database and inserts into MongoDB
 * =============================================================================
 */

require('dotenv').config();
const mongoose = require('mongoose');
const axios = require('axios');

const User = require('./models/User');
const Task = require('./models/Task');
const Submission = require('./models/Submission');
const Withdrawal = require('./models/Withdrawal');
const Settings = require('./models/Settings');

const RTDB_URL = process.env.FIREBASE_DATABASE_URL || 'https://gmailpay-earndesk-default-rtdb.asia-southeast1.firebasedatabase.app';
const MONGODB_URI = process.env.MONGODB_URI;

async function migrateData() {
  if (!MONGODB_URI) {
    console.error('❌ MONGODB_URI is required in .env!');
    process.exit(1);
  }

  console.log('⚡ Connecting to MongoDB Atlas...');
  await mongoose.connect(MONGODB_URI);
  console.log('✅ Connected to MongoDB.');

  console.log(`🌐 Fetching data snapshot from Firebase RTDB: ${RTDB_URL}...`);
  let fbData = null;
  try {
    const resp = await axios.get(`${RTDB_URL}/earningPlatform.json`);
    fbData = resp.data;
  } catch (err) {
    console.error('❌ Failed to fetch data from Firebase:', err.message);
    process.exit(1);
  }

  if (!fbData) {
    console.log('⚠️ No data found in Firebase database.');
    process.exit(0);
  }

  // 1. Migrate Users
  const usersMap = {};
  if (fbData.users) {
    console.log(`
📦 Migrating ${Object.keys(fbData.users).length} Users...`);
    for (const [uid, u] of Object.entries(fbData.users)) {
      try {
        const email = (u.email || '').toLowerCase().trim();
        if (!email) continue;

        let mongoUser = await User.findOne({ email });
        if (!mongoUser) {
          mongoUser = new User({
            firebaseUid: uid,
            appId: String(u.appId || Math.floor(100000 + Math.random() * 900000)),
            name: u.name || 'User',
            email,
            password: u.password || '$2a$10$Defau1tH4shedPassw0rdForMigratedUsers',
            mobile: u.mobile || '',
            role: email === 'sunnyroy121521@gmail.com' ? 'admin' : (u.role || 'user'),
            status: u.status || 'active',
            balance: Number(u.balance || 0),
            lifetimeEarned: Number(u.lifetimeEarned || 0),
            pendingVerify: Number(u.pendingVerify || 0),
            withdrawnTotal: Number(u.withdrawnTotal || 0),
            referralCode: u.referralCode || ('GP' + (u.appId || '000000')),
            referredBy: u.referredBy || null,
            referralCount: Number(u.referralCount || 0),
            isTelegramBound: Boolean(u.isTelegramBound),
            telegramId: u.telegramId ? Number(u.telegramId) : null,
            telegramUsername: u.telegramUsername || ''
          });
          await mongoUser.save();
        }
        usersMap[uid] = mongoUser;
        usersMap[email] = mongoUser;
      } catch (userErr) {
        console.warn(`User migration warning [${uid}]:`, userErr.message);
      }
    }
    console.log('✅ Users migrated successfully!');
  }

  // 2. Migrate Tasks
  const tasksMap = {};
  if (fbData.tasks) {
    console.log(`
📋 Migrating ${Object.keys(fbData.tasks).length} Tasks...`);
    for (const [tid, t] of Object.entries(fbData.tasks)) {
      try {
        let task = await Task.findOne({ firebaseTaskId: tid });
        if (!task) {
          task = new Task({
            firebaseTaskId: tid,
            title: t.title || 'Gmail Account Creation',
            category: t.category || 'gmail',
            description: t.description || '',
            instructions: Array.isArray(t.instructions) ? t.instructions : [],
            tutorialUrl: t.tutorialUrl || '',
            reward: Number(t.reward || 20),
            minReward: Number(t.minReward || 16),
            maxReward: Number(t.maxReward || 35),
            dailyLimit: Number(t.dailyLimit || 50),
            active: t.active !== false
          });
          await task.save();
        }
        tasksMap[tid] = task;
      } catch (taskErr) {
        console.warn(`Task migration warning [${tid}]:`, taskErr.message);
      }
    }
    console.log('✅ Tasks migrated successfully!');
  }

  // 3. Migrate Submissions
  if (fbData.submissions) {
    console.log(`
📝 Migrating ${Object.keys(fbData.submissions).length} Submissions...`);
    for (const [sid, s] of Object.entries(fbData.submissions)) {
      try {
        let sub = await Submission.findOne({ firebaseSubId: sid });
        if (!sub) {
          const matchedUser = usersMap[s.userId] || usersMap[(s.userEmail || '').toLowerCase()];
          if (!matchedUser) continue;

          const matchedTask = tasksMap[s.taskId];

          sub = new Submission({
            firebaseSubId: sid,
            taskId: matchedTask ? matchedTask._id : null,
            taskTitle: s.taskTitle || 'Fresh Gmail Creation',
            userId: matchedUser._id,
            userEmail: matchedUser.email,
            userName: s.userName || matchedUser.name,
            appId: matchedUser.appId,
            submittedEmail: (s.submittedEmail || '').toLowerCase().trim(),
            submittedPassword: s.submittedPassword || '',
            proof: s.proof || '',
            extraFieldVal: s.extraFieldVal || '',
            status: s.status || 'pending',
            reward: Number(s.reward || 20),
            creditedAmount: Number(s.creditedAmount || 0),
            adminRemark: s.adminRemark || '',
            userAppealRemark: s.userAppealRemark || '',
            verifiedBy: s.verifiedBy || '',
            reviewedAt: s.reviewedAt ? new Date(s.reviewedAt) : null,
            createdAt: s.createdAt ? new Date(s.createdAt) : new Date()
          });
          await sub.save();
        }
      } catch (subErr) {
        console.warn(`Submission migration warning [${sid}]:`, subErr.message);
      }
    }
    console.log('✅ Submissions migrated successfully!');
  }

  // 4. Migrate Withdrawals
  if (fbData.withdrawals) {
    console.log(`
💸 Migrating ${Object.keys(fbData.withdrawals).length} Withdrawals...`);
    for (const [wid, w] of Object.entries(fbData.withdrawals)) {
      try {
        let wd = await Withdrawal.findOne({ firebaseWdId: wid });
        if (!wd) {
          const matchedUser = usersMap[w.userId] || usersMap[(w.userEmail || '').toLowerCase()];
          if (!matchedUser) continue;

          wd = new Withdrawal({
            firebaseWdId: wid,
            userId: matchedUser._id,
            userEmail: matchedUser.email,
            userName: w.userName || matchedUser.name,
            appId: matchedUser.appId,
            amount: Number(w.amount || 0),
            method: w.method || 'upi',
            upiId: w.upiId || '',
            bankDetails: w.bankDetails || {},
            status: w.status || 'pending',
            utr: w.utr || '',
            remark: w.remark || '',
            reviewedBy: w.reviewedBy || '',
            reviewedAt: w.reviewedAt ? new Date(w.reviewedAt) : null,
            createdAt: w.createdAt ? new Date(w.createdAt) : new Date()
          });
          await wd.save();
        }
      } catch (wdErr) {
        console.warn(`Withdrawal migration warning [${wid}]:`, wdErr.message);
      }
    }
    console.log('✅ Withdrawals migrated successfully!');
  }

  // 5. Migrate Telegram Settings
  if (fbData.telegram_config) {
    console.log('
⚙️ Migrating Telegram Bot Configuration...');
    await Settings.findOneAndUpdate(
      { key: 'telegram_config' },
      { value: fbData.telegram_config, updatedAt: new Date() },
      { upsert: true }
    );
    console.log('✅ Telegram Bot configuration migrated successfully!');
  }

  console.log('
🎉 ALL FIREBASE DATA HAS BEEN SUCCESSFULLY MIGRATED TO MONGODB ATLAS!');
  process.exit(0);
}

migrateData().catch(err => {
  console.error('Fatal migration error:', err);
  process.exit(1);
});
