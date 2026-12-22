import React, { useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Eye,
  EyeOff,
  Gift,
  Home,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Send,
  ShieldCheck,
  User as UserIcon,
  Wallet,
  X,
} from 'lucide-react';
import {
  APK_DOWNLOAD_URL,
  MOBILE_APP_VERSION,
  MOBILE_RTDB_URL,
  mobileAuth,
  mobileDb,
} from './firebase';

type MobileTab = 'home' | 'tasks' | 'wallet' | 'refer' | 'profile';
type AuthTab = 'register' | 'login';

interface MobileUser {
  id: string;
  appId: string;
  name: string;
  email: string;
  phone: string;
  status: string;
  balance: number;
  pendingHold: number;
  totalEarned: number;
  referralCode: string;
  verifiedGmails: number;
  activeReferrals: number;
  upiId: string;
  bankHolder: string;
  bankAccount: string;
  bankIfsc: string;
}

interface MobileTask {
  id: string;
  code: string;
  title: string;
  category: string;
  rewardLabel: string;
  minReward: number;
  maxReward: number;
  shortDesc: string;
  active: boolean;
  steps: string[];
}

interface MobileSubmission {
  id: string;
  taskTitle: string;
  taskCode: string;
  proofSummary: string;
  amount: number;
  status: string;
  submittedAt: string;
  adminRemark?: string;
}

interface MobileWithdrawal {
  id: string;
  method: string;
  destination: string;
  amount: number;
  status: string;
  requestedAt: string;
  note?: string;
}

interface MobileNotice {
  id: string;
  category: string;
  title?: string;
  message: string;
  date: string;
  isNew?: boolean;
}

interface MobileReferral {
  id: string;
  name: string;
  joinedAt: string;
  bonusAmount: number;
  bonusStatus: string;
}

const FIXED_OTP = '121521';

const fmtINR = (n: number) =>
  `₹${Number(n || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

function nowLabel(): string {
  return new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getDeviceTag(): string {
  try {
    let saved = localStorage.getItem('oe_mobile_device_id');
    if (!saved) {
      const rnd = Math.random().toString(16).slice(2, 10).toUpperCase();
      saved = `DEV-${rnd.slice(0, 2)}:${rnd.slice(2, 4)}:${rnd.slice(4, 6)}:${rnd.slice(6, 8)}`;
      localStorage.setItem('oe_mobile_device_id', saved);
    }
    return saved;
  } catch {
    return 'DEV-ANDROID';
  }
}

export const MobileApp: React.FC = () => {
  const [authReady, setAuthReady] = useState(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<MobileUser | null>(null);
  const [tab, setTab] = useState<MobileTab>('home');
  const [toast, setToast] = useState<string | null>(null);

  // Live Firestore collections
  const [tasks, setTasks] = useState<MobileTask[]>([]);
  const [submissions, setSubmissions] = useState<MobileSubmission[]>([]);
  const [withdrawals, setWithdrawals] = useState<MobileWithdrawal[]>([]);
  const [notices, setNotices] = useState<MobileNotice[]>([]);
  const [referrals, setReferrals] = useState<MobileReferral[]>([]);

  // Auth form state
  const [authTab, setAuthTab] = useState<AuthTab>('register');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState(() => {
    try { return localStorage.getItem('oe_mob_saved_email') || ''; } catch { return ''; }
  });
  const [authPhone, setAuthPhone] = useState('');
  const [authOtp, setAuthOtp] = useState('');
  const [authPw, setAuthPw] = useState(() => {
    try { return localStorage.getItem('oe_mob_saved_pw') || ''; } catch { return ''; }
  });
  const [authRef, setAuthRef] = useState('OE100');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPw, setShowPw] = useState(false);
  const [otpCountdown, setOtpCountdown] = useState(0);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Task submission sheet
  const [activeTask, setActiveTask] = useState<MobileTask | null>(null);
  const [proofText, setProofText] = useState('');
  const [proofEmail, setProofEmail] = useState('');
  const [proofPw, setProofPw] = useState('');
  const [submittingTask, setSubmittingTask] = useState(false);

  // Withdrawal state
  const [wdMethod, setWdMethod] = useState<'UPI' | 'Bank' | 'Voucher'>('UPI');
  const [wdDest, setWdDest] = useState('');
  const [wdAmount, setWdAmount] = useState('100');
  const [wdLoading, setWdLoading] = useState(false);

  // Profile / Payment / Support state
  const [upiDraft, setUpiDraft] = useState('');
  const [bankHolderDraft, setBankHolderDraft] = useState('');
  const [bankAccDraft, setBankAccDraft] = useState('');
  const [bankIfscDraft, setBankIfscDraft] = useState('');
  const [savingPay, setSavingPay] = useState(false);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMsg, setTicketMsg] = useState('');
  const [sendingTicket, setSendingTicket] = useState(false);

  // In-app update check
  const [latestRemoteVersion, setLatestRemoteVersion] = useState<string | null>(null);
  const [showUpdateSheet, setShowUpdateSheet] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  // OTP countdown timer
  useEffect(() => {
    if (otpCountdown <= 0) return;
    const t = window.setInterval(() => setOtpCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(t);
  }, [otpCountdown]);

  // Listen to Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(mobileAuth, async (user) => {
      setFbUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setSubmissions([]);
        setWithdrawals([]);
        setReferrals([]);
        return;
      }
      // Ensure user profile doc exists in Firestore
      const uRef = doc(mobileDb, 'users', user.uid);
      const snap = await getDoc(uRef);
      if (!snap.exists()) {
        const refCode =
          ((user.displayName || 'OE').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'OE') +
          Math.floor(100 + Math.random() * 899);
        const appId = `OE-${Math.floor(100000 + Math.random() * 899999)}`;
        await setDoc(uRef, {
          id: user.uid,
          appId,
          name: user.displayName || user.email?.split('@')[0] || 'Member',
          email: user.email || '',
          phone: '',
          status: 'active',
          role: 'user',
          balance: 0,
          pendingHold: 0,
          totalEarned: 0,
          referralCode: refCode,
          verifiedGmails: 0,
          activeReferrals: 0,
          whatsappShares: 0,
          specialLoginBoxes: [],
          deviceId: getDeviceTag(),
          joinedAt: nowLabel(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to user profile, tasks, notices, submissions, withdrawals, referrals
  useEffect(() => {
    const unsubTasks = onSnapshot(query(collection(mobileDb, 'tasks'), limit(100)), (snap) => {
      const list: MobileTask[] = [];
      snap.forEach((d) => {
        const data = d.data();
        if (data.active === false) return;
        list.push({
          id: d.id,
          code: String(data.code || 'smart_gmail'),
          title: String(data.title || 'Micro Task'),
          category: String(data.category || 'Task'),
          rewardLabel: String(data.rewardLabel || `₹${data.minReward || 10}`),
          minReward: Number(data.minReward || 10),
          maxReward: Number(data.maxReward || data.minReward || 20),
          shortDesc: String(data.shortDesc || ''),
          active: data.active !== false,
          steps: Array.isArray(data.steps) ? data.steps.map(String) : [],
        });
      });
      setTasks(list);
    });

    const unsubNotices = onSnapshot(query(collection(mobileDb, 'notices'), limit(20)), (snap) => {
      const list: MobileNotice[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          category: String(data.category || 'notification'),
          title: data.title ? String(data.title) : undefined,
          message: String(data.message || ''),
          date: String(data.date || ''),
          isNew: Boolean(data.isNew),
        });
      });
      setNotices(list);
    });

    return () => {
      unsubTasks();
      unsubNotices();
    };
  }, []);

  useEffect(() => {
    if (!fbUser) return;

    const unsubUser = onSnapshot(doc(mobileDb, 'users', fbUser.uid), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const sp = (d.savedPayment || {}) as Record<string, string>;
      const next: MobileUser = {
        id: fbUser.uid,
        appId: String(d.appId || ''),
        name: String(d.name || fbUser.displayName || 'Member'),
        email: String(d.email || fbUser.email || ''),
        phone: String(d.phone || d.mobile || ''),
        status: String(d.status || 'active'),
        balance: Number(d.balance ?? d.walletBalance ?? 0),
        pendingHold: Number(d.pendingHold ?? 0),
        totalEarned: Number(d.totalEarned ?? d.earnings ?? 0),
        referralCode: String(d.referralCode || ''),
        verifiedGmails: Number(d.verifiedGmails || 0),
        activeReferrals: Number(d.activeReferrals || 0),
        upiId: String(sp.upiId || d.upiId || ''),
        bankHolder: String(sp.bankHolder || ''),
        bankAccount: String(sp.bankAccount || ''),
        bankIfsc: String(sp.bankIfsc || ''),
      };
      setProfile(next);
      setUpiDraft((prev) => prev || next.upiId);
      setBankHolderDraft((prev) => prev || next.bankHolder);
      setBankAccDraft((prev) => prev || next.bankAccount);
      setBankIfscDraft((prev) => prev || next.bankIfsc);
      setWdDest((prev) => prev || next.upiId);
    });

    const unsubSubs = onSnapshot(
      query(collection(mobileDb, 'submissions'), where('userId', '==', fbUser.uid), limit(100)),
      (snap) => {
        const list: MobileSubmission[] = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            id: d.id,
            taskTitle: String(data.taskTitle || 'Task'),
            taskCode: String(data.taskCode || ''),
            proofSummary: String(data.proofSummary || ''),
            amount: Number(data.creditedAmount ?? data.amount ?? data.reward ?? 0),
            status: String(data.status || 'Pending'),
            submittedAt: String(data.submittedAt || ''),
            adminRemark: data.adminRemark ? String(data.adminRemark) : undefined,
          });
        });
        setSubmissions(list.reverse());
      }
    );

    const unsubWds = onSnapshot(
      query(collection(mobileDb, 'withdrawals'), where('userId', '==', fbUser.uid), limit(100)),
      (snap) => {
        const list: MobileWithdrawal[] = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            id: d.id,
            method: String(data.method || 'UPI'),
            destination: String(data.destination || ''),
            amount: Number(data.amount || 0),
            status: String(data.status || 'Pending'),
            requestedAt: String(data.requestedAt || ''),
            note: data.note ? String(data.note) : undefined,
          });
        });
        setWithdrawals(list.reverse());
      }
    );

    const unsubRefs = onSnapshot(
      query(collection(mobileDb, 'referrals'), where('referrerId', '==', fbUser.uid), limit(50)),
      (snap) => {
        const list: MobileReferral[] = [];
        snap.forEach((d) => {
          const data = d.data();
          list.push({
            id: d.id,
            name: String(data.name || 'Member'),
            joinedAt: String(data.joinedAt || ''),
            bonusAmount: Number(data.bonusAmount || 0),
            bonusStatus: String(data.bonusStatus || 'Pending'),
          });
        });
        setReferrals(list);
      }
    );

    return () => {
      unsubUser();
      unsubSubs();
      unsubWds();
      unsubRefs();
    };
  }, [fbUser]);

  // Check remote app version from Firebase RTDB
  const checkAppUpdate = async (manual = false) => {
    try {
      const res = await fetch(`${MOBILE_RTDB_URL}/earningPlatform/appVersion.json`);
      const data = await res.json();
      const ver = typeof data === 'object' && data ? String(data.version || data.appVersion || '') : String(data || '');
      if (ver) {
        setLatestRemoteVersion(ver);
        const seen = localStorage.getItem('oe_mob_ver_seen');
        if (manual || (seen && seen !== ver)) {
          setShowUpdateSheet(true);
        } else if (!seen) {
          localStorage.setItem('oe_mob_ver_seen', ver);
        }
      } else if (manual) {
        notify(`You are on the latest version (${MOBILE_APP_VERSION}).`);
      }
    } catch {
      if (manual) notify('Could not check updates. Check internet.');
    }
  };

  useEffect(() => {
    const t = window.setTimeout(() => checkAppUpdate(false), 1800);
    return () => window.clearTimeout(t);
  }, []);

  const stats = useMemo(() => {
    const approved = submissions.filter((s) => s.status.toLowerCase() === 'approved').length;
    const pending = submissions.filter((s) => s.status.toLowerCase() === 'pending').length;
    const totalWithdrawn = withdrawals
      .filter((w) => w.status.toLowerCase() === 'paid' || w.status.toLowerCase() === 'approved')
      .reduce((acc, w) => acc + w.amount, 0);
    return { approved, pending, totalWithdrawn };
  }, [submissions, withdrawals]);

  // Auth actions
  const handleSendOtp = () => {
    const digits = authPhone.replace(/\D/g, '');
    if (digits.length !== 10) {
      setAuthError('Enter a valid 10-digit mobile number.');
      return;
    }
    setAuthError('');
    setOtpCountdown(60);
    notify(`OTP sent! Testing fixed OTP: ${FIXED_OTP}`);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const digits = authPhone.replace(/\D/g, '');
    if (digits.length !== 10) {
      setAuthError('Enter a valid 10-digit mobile number.');
      return;
    }
    if (authOtp.trim() !== FIXED_OTP) {
      setAuthError(`Invalid OTP. Testing fixed OTP is ${FIXED_OTP}.`);
      return;
    }
    if (!authEmail.trim() || !authEmail.includes('@')) {
      setAuthError('Enter a valid email address.');
      return;
    }
    if (authPw.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }

    setAuthLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(mobileAuth, authEmail.trim(), authPw);
      const displayName = authName.trim() || authEmail.split('@')[0];
      await updateProfile(cred.user, { displayName });

      const refCode =
        (displayName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5) || 'OE') +
        Math.floor(100 + Math.random() * 899);
      const appId = `OE-${Math.floor(100000 + Math.random() * 899999)}`;

      await setDoc(doc(mobileDb, 'users', cred.user.uid), {
        id: cred.user.uid,
        appId,
        name: displayName,
        email: authEmail.trim(),
        phone: digits,
        mobileVerified: true,
        status: 'active',
        role: 'user',
        balance: 0,
        pendingHold: 0,
        totalEarned: 0,
        referralCode: refCode,
        referredBy: authRef.trim() || '',
        verifiedGmails: 0,
        activeReferrals: 0,
        whatsappShares: 0,
        specialLoginBoxes: [],
        deviceId: getDeviceTag(),
        joinedAt: nowLabel(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(mobileDb, 'users', cred.user.uid, 'private', 'info'), {
        email: authEmail.trim(),
        phone: digits,
        deviceId: getDeviceTag(),
        updatedAt: serverTimestamp(),
      });

      if (rememberMe) {
        localStorage.setItem('oe_mob_saved_email', authEmail.trim());
        localStorage.setItem('oe_mob_saved_pw', authPw);
      }
      notify('Account created successfully!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      setAuthError(msg.replace('Firebase: ', ''));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!authEmail.trim() || !authPw) {
      setAuthError('Enter your email and password.');
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(mobileAuth, authEmail.trim(), authPw);
      if (rememberMe) {
        localStorage.setItem('oe_mob_saved_email', authEmail.trim());
        localStorage.setItem('oe_mob_saved_pw', authPw);
      } else {
        localStorage.removeItem('oe_mob_saved_email');
        localStorage.removeItem('oe_mob_saved_pw');
      }
      notify('Welcome back!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login failed.';
      setAuthError(msg.replace('Firebase: ', ''));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSubmitTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask || !profile) return;
    const summary = proofText.trim() || proofEmail.trim();
    if (!summary) {
      notify('Please enter proof details.');
      return;
    }
    setSubmittingTask(true);
    try {
      const id = `SUB-${Date.now()}`;
      await setDoc(doc(mobileDb, 'submissions', id), {
        id,
        userId: profile.id,
        userName: profile.name,
        userEmail: profile.email,
        taskCode: activeTask.code,
        taskTitle: activeTask.title,
        proofSummary: summary.slice(0, 240),
        ...(proofEmail.trim() ? { submittedEmail: proofEmail.trim() } : {}),
        ...(proofPw.trim() ? { submittedPassword: proofPw.trim() } : {}),
        amount: Math.min(500, Math.max(1, activeTask.minReward || 10)),
        status: 'Pending',
        submittedAt: nowLabel(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setActiveTask(null);
      setProofText('');
      setProofEmail('');
      setProofPw('');
      notify('Task submitted for verification!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Submit failed.');
    } finally {
      setSubmittingTask(false);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const amt = Number(wdAmount);
    if (!Number.isFinite(amt) || amt < 100 || amt > 1000) {
      notify('Amount must be between ₹100 and ₹1000.');
      return;
    }
    if (!wdDest.trim()) {
      notify('Enter UPI ID / Bank / Voucher details.');
      return;
    }
    setWdLoading(true);
    try {
      const id = `WD-${Date.now()}`;
      const uRef = doc(mobileDb, 'users', profile.id);
      const wRef = doc(mobileDb, 'withdrawals', id);
      await runTransaction(mobileDb, async (tx) => {
        const snap = await tx.get(uRef);
        if (!snap.exists()) throw new Error('Account not found.');
        const curBal = Number(snap.data().balance || 0);
        if (amt > curBal) throw new Error(`Insufficient balance (${fmtINR(curBal)}).`);
        tx.set(wRef, {
          id,
          userId: profile.id,
          userName: profile.name,
          method: wdMethod,
          destination: wdDest.trim(),
          amount: amt,
          status: 'Pending',
          requestedAt: nowLabel(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        tx.update(uRef, {
          balance: Number((curBal - amt).toFixed(2)),
          updatedAt: serverTimestamp(),
        });
      });
      setWdAmount('100');
      notify('Withdrawal requested successfully!');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Withdrawal failed.');
    } finally {
      setWdLoading(false);
    }
  };

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingPay(true);
    try {
      await updateDoc(doc(mobileDb, 'users', profile.id), {
        savedPayment: {
          upiId: upiDraft.trim(),
          bankHolder: bankHolderDraft.trim(),
          bankAccount: bankAccDraft.trim(),
          bankIfsc: bankIfscDraft.trim().toUpperCase(),
          voucherType: 'Amazon Voucher',
          voucherEmail: profile.email,
        },
        updatedAt: serverTimestamp(),
      });
      notify('Payment details saved!');
    } catch {
      notify('Failed to save payment details.');
    } finally {
      setSavingPay(false);
    }
  };

  const handleSendTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile || !ticketSubject.trim() || !ticketMsg.trim()) {
      notify('Enter subject and message.');
      return;
    }
    setSendingTicket(true);
    try {
      const id = `TKT-${Date.now()}`;
      await setDoc(doc(mobileDb, 'complaints', id), {
        id,
        userId: profile.id,
        userName: profile.name,
        category: 'App Support',
        subject: ticketSubject.trim(),
        message: ticketMsg.trim(),
        status: 'Open',
        createdAt: nowLabel(),
      });
      setTicketSubject('');
      setTicketMsg('');
      notify('Support ticket sent!');
    } catch {
      notify('Could not send ticket.');
    } finally {
      setSendingTicket(false);
    }
  };

  if (!authReady) {
    return (
      <div className="mobile-shell flex flex-col items-center justify-center bg-white">
        <img src="./logo.png" alt="Online Earning" className="w-20 h-20 rounded-2xl shadow-lg mb-4 object-cover" />
        <div className="text-lg font-extrabold text-emerald-700">Online Earning</div>
        <div className="text-xs text-slate-500 mt-1">Connecting to Firebase...</div>
      </div>
    );
  }

  // ===== AUTH SCREEN (EXACT PDF-STYLE GREEN/WHITE DESIGN) =====
  if (!fbUser) {
    return (
      <div className="mobile-shell bg-white pb-10">
        <div className="hero-arch">
          <div className="absolute right-4 top-3 z-10 bg-white text-slate-800 rounded-full px-3 py-1 text-[11px] font-bold shadow-md flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center justify-center text-[10px]">✓</span>
            Verified Tasks
          </div>
          <div className="absolute left-3 top-28 z-10 bg-white text-slate-800 rounded-full px-3 py-1 text-[11px] font-bold shadow-md flex items-center gap-1.5">
            <span className="w-4 h-4 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center justify-center text-[10px]">₹</span>
            Fast Payouts
          </div>

          <div className="w-[244px] mx-auto bg-[#0d1612] rounded-[26px] pt-2 px-2 border-[3px] border-[#2a332e] shadow-2xl relative z-[2]">
            <div className="bg-gradient-to-br from-emerald-900 via-emerald-700 to-green-600 rounded-t-[18px] px-3 pt-2.5 pb-14 text-left text-white">
              <div className="flex justify-between text-[10px] font-bold opacity-90 mb-2">
                <span>9:41</span>
                <span>5G • 100%</span>
              </div>
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-1.5 bg-white/20 rounded-full px-2 py-0.5 text-[10px] font-extrabold">
                  <img src="./logo.png" alt="OE" className="w-4 h-4 rounded-full object-cover" />
                  Online Earning
                </span>
                <span className="text-[10px] opacity-90">EN</span>
              </div>
              <div className="text-xl font-black tracking-tight">Daily Earning</div>
              <div className="text-[10px] opacity-90 mt-0.5">Micro-tasks • Direct UPI payout</div>
              <div className="flex gap-1.5 mt-2.5">
                <span className="bg-white/20 rounded-md px-2 py-0.5 text-[9px] font-bold">Gmail</span>
                <span className="bg-white/20 rounded-md px-2 py-0.5 text-[9px] font-bold">Share</span>
                <span className="bg-white/20 rounded-md px-2 py-0.5 text-[9px] font-bold">Refer</span>
              </div>
            </div>
          </div>

          <div className="relative z-[5] -mt-12 pb-2">
            <span className="inline-block bg-gradient-to-r from-orange-500 to-red-600 text-white text-[11px] font-extrabold px-3 py-1 rounded-lg rotate-6 shadow-md absolute right-5 -top-3">
              Android App
            </span>
            <div className="text-[48px] font-black text-white leading-none tracking-tight hero-amount-stroke">
              Online Earning
            </div>
            <div className="text-xs font-bold text-white mt-2 drop-shadow">
              Registration And Login Required
            </div>
          </div>
        </div>

        {/* Auth Switcher */}
        <div className="px-6 pt-5">
          <div className="text-center mb-5">
            <h2 className="text-[15px] font-extrabold text-slate-800">
              Start earning with <span className="block text-emerald-700 text-lg font-black">Online Earning App</span>
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">Direct Firebase Account Sync</p>
          </div>

          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-full mb-5">
            <button
              type="button"
              onClick={() => { setAuthTab('register'); setAuthError(''); }}
              className={`py-2 rounded-full text-xs font-extrabold transition ${
                authTab === 'register' ? 'bg-emerald-600 text-white shadow' : 'text-slate-600'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              onClick={() => { setAuthTab('login'); setAuthError(''); }}
              className={`py-2 rounded-full text-xs font-extrabold transition ${
                authTab === 'login' ? 'bg-emerald-600 text-white shadow' : 'text-slate-600'
              }`}
            >
              Log In
            </button>
          </div>

          {authTab === 'register' ? (
            <form onSubmit={handleRegister} className="space-y-3">
              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <UserIcon className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type="text"
                  placeholder="Full Name"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
              </div>

              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <span className="text-sm font-bold text-slate-700 shrink-0">+91</span>
                <input
                  type="tel"
                  placeholder="Phone Number"
                  maxLength={10}
                  inputMode="numeric"
                  value={authPhone}
                  onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
                <div className="india-flag-mini">
                  <span className="s" />
                  <span className="w" />
                  <span className="g" />
                </div>
              </div>

              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <ShieldCheck className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type="text"
                  placeholder="Enter OTP (121521)"
                  maxLength={6}
                  inputMode="numeric"
                  value={authOtp}
                  onChange={(e) => setAuthOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
                <button
                  type="button"
                  disabled={otpCountdown > 0}
                  onClick={handleSendOtp}
                  className="text-xs font-bold text-emerald-700 disabled:text-slate-400 shrink-0"
                >
                  {otpCountdown > 0 ? `${otpCountdown}s` : 'Send Code'}
                </button>
              </div>

              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <Mail className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type="email"
                  placeholder="Email Address"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
              </div>

              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type={showPw ? 'text' : 'password'}
                  placeholder="Input Password (min 6 chars)"
                  value={authPw}
                  onChange={(e) => setAuthPw(e.target.value)}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
                <button type="button" onClick={() => setShowPw((v) => !v)} className="text-slate-500">
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <Gift className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type="text"
                  placeholder="Referral Code"
                  value={authRef}
                  onChange={(e) => setAuthRef(e.target.value)}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                />
              </div>

              {authError && (
                <div className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3.5 mt-2 rounded-full bg-gradient-to-r from-emerald-700 to-green-500 text-white text-sm font-extrabold shadow-lg shadow-emerald-600/30 disabled:opacity-60"
              >
                {authLoading ? 'Creating Account...' : 'Register'}
              </button>

              <div className="text-center pt-1">
                <span className="text-[11px] text-emerald-700 bg-emerald-50 border border-dashed border-emerald-400 rounded-lg px-2.5 py-1 font-bold">
                  Testing OTP: 121521 (MSG91 Ready)
                </span>
              </div>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <Mail className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type="email"
                  placeholder="Registered Email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
              </div>

              <div className="flex items-center border-b border-slate-200 py-2.5 gap-3">
                <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                <input
                  type={showPw ? 'text' : 'password'}
                  placeholder="Password"
                  value={authPw}
                  onChange={(e) => setAuthPw(e.target.value)}
                  className="flex-1 text-sm outline-none bg-transparent text-slate-900"
                  required
                />
                <button type="button" onClick={() => setShowPw((v) => !v)} className="text-slate-500">
                  {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-600 font-semibold pt-1">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="accent-emerald-600"
                />
                Remember login on this device
              </label>

              {authError && (
                <div className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3.5 mt-2 rounded-full bg-gradient-to-r from-emerald-700 to-green-500 text-white text-sm font-extrabold shadow-lg shadow-emerald-600/30 disabled:opacity-60"
              >
                {authLoading ? 'Signing In...' : 'Log In'}
              </button>
            </form>
          )}

          {/* About Us Ribbon (PDF Page 2 Style) */}
          <div className="mt-9">
            <div className="text-center text-sm font-bold text-slate-700 mb-3">About Us</div>
            <div className="about-ribbon-mobile text-white text-center rounded-md px-4 py-5 mb-6">
              <div className="text-base font-extrabold">Online Earning</div>
              <div className="text-xs font-semibold opacity-95 mt-1">Trusted Micro-Task &amp; Payout App</div>
            </div>
            <div className="space-y-4 px-1">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-base font-bold text-emerald-800">Offline UI</div>
                  <div className="text-xs text-slate-500">All screens bundled inside APK — only data uses internet</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Wallet className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-base font-bold text-emerald-800">24 Hours</div>
                  <div className="text-xs text-slate-500">Fast UPI, Bank &amp; Voucher payout processing</div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="text-base font-bold text-emerald-800">Live Firebase</div>
                  <div className="text-xs text-slate-500">Direct real-time balance, tasks &amp; status sync</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {toast && (
          <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-2.5 rounded-full shadow-xl max-w-[90vw] text-center">
            {toast}
          </div>
        )}
      </div>
    );
  }

  // ===== LOGGED-IN NATIVE MOBILE APP SHELL =====
  return (
    <div className="mobile-shell flex flex-col pb-24">
      {/* Top Emerald App Bar */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-emerald-800 to-green-600 text-white px-4 py-3 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="./logo.png" alt="Online Earning" className="w-9 h-9 rounded-full object-cover border-2 border-white/60 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-black leading-tight truncate">Online Earning</div>
            <div className="text-[10px] text-emerald-100 truncate">
              {profile?.name || fbUser.displayName || 'Member'} • {MOBILE_APP_VERSION}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setTab('wallet')}
            className="bg-white/20 backdrop-blur px-2.5 py-1 rounded-full text-xs font-extrabold"
          >
            {fmtINR(profile?.balance || 0)}
          </button>
          <button
            type="button"
            onClick={() => checkAppUpdate(true)}
            className="p-1.5 rounded-full bg-white/15"
            title="Check for update"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 p-4 space-y-4">
        {/* HOME TAB */}
        {tab === 'home' && (
          <>
            <div className="rounded-2xl bg-gradient-to-br from-emerald-700 via-green-600 to-emerald-500 text-white p-5 shadow-lg">
              <div className="text-[11px] uppercase tracking-wider font-bold text-emerald-100">Available Balance</div>
              <div className="text-3xl font-black mt-1 tracking-tight">{fmtINR(profile?.balance || 0)}</div>
              <div className="flex items-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => setTab('tasks')}
                  className="flex-1 bg-white text-emerald-800 py-2.5 rounded-xl text-xs font-extrabold shadow"
                >
                  Start Earning
                </button>
                <button
                  type="button"
                  onClick={() => setTab('wallet')}
                  className="flex-1 bg-emerald-900/40 border border-white/30 text-white py-2.5 rounded-xl text-xs font-extrabold"
                >
                  Withdraw
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm">
                <div className="text-[11px] text-slate-500 font-semibold">Total Earned</div>
                <div className="text-lg font-black text-emerald-700 mt-0.5">{fmtINR(profile?.totalEarned || 0)}</div>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm">
                <div className="text-[11px] text-slate-500 font-semibold">Withdrawn</div>
                <div className="text-lg font-black text-slate-800 mt-0.5">{fmtINR(stats.totalWithdrawn)}</div>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm">
                <div className="text-[11px] text-slate-500 font-semibold">Approved Tasks</div>
                <div className="text-lg font-black text-emerald-600 mt-0.5">{stats.approved}</div>
              </div>
              <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm">
                <div className="text-[11px] text-slate-500 font-semibold">Pending Review</div>
                <div className="text-lg font-black text-amber-600 mt-0.5">{stats.pending}</div>
              </div>
            </div>

            {/* Live Notices */}
            <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-slate-800">
                <Bell className="w-4 h-4 text-emerald-600" /> Latest Notices
              </div>
              {notices.length === 0 ? (
                <div className="text-xs text-slate-400">No announcements right now.</div>
              ) : (
                notices.slice(0, 5).map((n) => (
                  <div key={n.id} className="rounded-xl bg-emerald-50/70 border border-emerald-100 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">{n.title || 'Update'}</span>
                      {n.isNew && (
                        <span className="text-[9px] font-extrabold bg-emerald-600 text-white px-1.5 py-0.5 rounded-full">
                          NEW
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                    {n.date && <div className="text-[10px] text-slate-400 mt-1">{n.date}</div>}
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* TASKS TAB */}
        {tab === 'tasks' && (
          <div className="space-y-3">
            <div className="text-base font-extrabold text-slate-800">Available Tasks ({tasks.length})</div>
            {tasks.length === 0 ? (
              <div className="bg-white rounded-2xl p-6 text-center text-xs text-slate-400 border border-slate-100">
                Loading active tasks from Firebase...
              </div>
            ) : (
              tasks.map((t) => (
                <div key={t.id} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                        {t.category}
                      </span>
                      <div className="text-sm font-extrabold text-slate-900 mt-1">{t.title}</div>
                    </div>
                    <div className="text-sm font-black text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-xl shrink-0">
                      {t.rewardLabel}
                    </div>
                  </div>
                  {t.shortDesc && <p className="text-xs text-slate-500">{t.shortDesc}</p>}
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTask(t);
                      setProofText('');
                      setProofEmail('');
                      setProofPw('');
                    }}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold"
                  >
                    Open &amp; Submit Task
                  </button>
                </div>
              ))
            )}

            {/* Recent Submissions */}
            <div className="pt-2 space-y-2">
              <div className="text-sm font-extrabold text-slate-800">My Submissions ({submissions.length})</div>
              {submissions.length === 0 ? (
                <div className="bg-white rounded-xl p-4 text-xs text-slate-400 border border-slate-100">
                  No submissions yet.
                </div>
              ) : (
                submissions.slice(0, 15).map((s) => (
                  <div key={s.id} className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 truncate">{s.taskTitle}</div>
                      <div className="text-[11px] text-slate-500 truncate">{s.proofSummary}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{s.submittedAt}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-slate-800">{fmtINR(s.amount)}</div>
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 ${
                          s.status.toLowerCase() === 'approved'
                            ? 'bg-emerald-100 text-emerald-700'
                            : s.status.toLowerCase() === 'rejected'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {s.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* WALLET TAB */}
        {tab === 'wallet' && (
          <div className="space-y-4">
            <div className="rounded-2xl bg-gradient-to-r from-emerald-800 to-green-600 text-white p-5 shadow-md">
              <div className="text-[11px] uppercase font-bold text-emerald-100">Wallet Balance</div>
              <div className="text-3xl font-black mt-1">{fmtINR(profile?.balance || 0)}</div>
              <div className="text-xs text-emerald-100 mt-1">Min withdraw: ₹100 • Max: ₹1000</div>
            </div>

            <form onSubmit={handleWithdraw} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-3">
              <div className="text-sm font-extrabold text-slate-800">Request Withdrawal</div>
              <div className="grid grid-cols-3 gap-2">
                {(['UPI', 'Bank', 'Voucher'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setWdMethod(m)}
                    className={`py-2 rounded-xl text-xs font-bold border ${
                      wdMethod === m
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                type="text"
                placeholder={wdMethod === 'UPI' ? 'Enter UPI ID (name@upi)' : wdMethod === 'Bank' ? 'Account No & IFSC' : 'Voucher Email'}
                value={wdDest}
                onChange={(e) => setWdDest(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none focus:border-emerald-600"
                required
              />
              <input
                type="number"
                min={100}
                max={1000}
                placeholder="Amount (₹100 - ₹1000)"
                value={wdAmount}
                onChange={(e) => setWdAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none focus:border-emerald-600"
                required
              />
              <button
                type="submit"
                disabled={wdLoading}
                className="w-full py-3 rounded-xl bg-emerald-600 text-white text-sm font-extrabold disabled:opacity-60"
              >
                {wdLoading ? 'Processing...' : 'Submit Withdrawal'}
              </button>
            </form>

            <div className="space-y-2">
              <div className="text-sm font-extrabold text-slate-800">Withdrawal History</div>
              {withdrawals.length === 0 ? (
                <div className="bg-white rounded-xl p-4 text-xs text-slate-400 border border-slate-100">
                  No withdrawals yet.
                </div>
              ) : (
                withdrawals.map((w) => (
                  <div key={w.id} className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800">{w.method} • {w.destination}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{w.requestedAt}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-black text-slate-800">{fmtINR(w.amount)}</div>
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 ${
                          w.status.toLowerCase() === 'paid'
                            ? 'bg-emerald-100 text-emerald-700'
                            : w.status.toLowerCase() === 'rejected'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {w.status}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* REFER TAB */}
        {tab === 'refer' && (
          <div className="space-y-4">
            <div className="bg-gradient-to-br from-emerald-700 to-green-500 text-white rounded-2xl p-5 text-center shadow-lg">
              <Gift className="w-10 h-10 mx-auto mb-2" />
              <div className="text-lg font-black">Invite Friends &amp; Earn</div>
              <p className="text-xs text-emerald-100 mt-1">Share your referral code and earn bonus on active referrals.</p>
              <div className="mt-4 bg-white text-emerald-900 rounded-xl px-4 py-3 flex items-center justify-between gap-2">
                <span className="font-mono font-black text-lg tracking-wider">{profile?.referralCode || 'OE100'}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(profile?.referralCode || '');
                    notify('Referral code copied!');
                  }}
                  className="bg-emerald-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
              </div>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Join Online Earning App & complete simple daily tasks! Use my referral code: ${profile?.referralCode || ''}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-900/40 border border-white/30 text-white text-xs font-extrabold"
              >
                <Send className="w-4 h-4" /> Share on WhatsApp
              </a>
            </div>

            <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-2">
              <div className="text-sm font-extrabold text-slate-800">My Referrals ({referrals.length})</div>
              {referrals.length === 0 ? (
                <div className="text-xs text-slate-400">No referrals joined yet.</div>
              ) : (
                referrals.map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0">
                    <div>
                      <div className="text-xs font-bold text-slate-800">{r.name}</div>
                      <div className="text-[10px] text-slate-400">{r.joinedAt}</div>
                    </div>
                    <div className="text-xs font-extrabold text-emerald-700">+{fmtINR(r.bonusAmount)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* PROFILE TAB */}
        {tab === 'profile' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm flex items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 font-black text-lg flex items-center justify-center shrink-0">
                {(profile?.name || 'M')[0].toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900 truncate">{profile?.name}</div>
                <div className="text-xs text-slate-500 truncate">{profile?.email}</div>
                <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                  {profile?.phone ? `+91 ${profile.phone}` : 'Phone not added'} • {profile?.status?.toUpperCase()}
                </div>
              </div>
            </div>

            <form onSubmit={handleSavePayment} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-2.5">
              <div className="text-sm font-extrabold text-slate-800">Saved Payment Details</div>
              <input
                type="text"
                placeholder="UPI ID (e.g. name@upi)"
                value={upiDraft}
                onChange={(e) => setUpiDraft(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none"
              />
              <input
                type="text"
                placeholder="Bank Account Holder Name"
                value={bankHolderDraft}
                onChange={(e) => setBankHolderDraft(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Account Number"
                  value={bankAccDraft}
                  onChange={(e) => setBankAccDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none"
                />
                <input
                  type="text"
                  placeholder="IFSC Code"
                  value={bankIfscDraft}
                  onChange={(e) => setBankIfscDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={savingPay}
                className="w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold disabled:opacity-60"
              >
                {savingPay ? 'Saving...' : 'Save Payment Details'}
              </button>
            </form>

            <form onSubmit={handleSendTicket} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm space-y-2.5">
              <div className="text-sm font-extrabold text-slate-800 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-emerald-600" /> Support / Help
              </div>
              <input
                type="text"
                placeholder="Subject"
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none"
              />
              <textarea
                placeholder="Describe your issue..."
                rows={2}
                value={ticketMsg}
                onChange={(e) => setTicketMsg(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs outline-none"
              />
              <button
                type="submit"
                disabled={sendingTicket}
                className="w-full py-2.5 rounded-xl bg-slate-800 text-white text-xs font-extrabold disabled:opacity-60"
              >
                {sendingTicket ? 'Sending...' : 'Send Support Ticket'}
              </button>
            </form>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => checkAppUpdate(true)}
                className="py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-4 h-4" /> Check Update
              </button>
              <button
                type="button"
                onClick={() => signOut(mobileAuth)}
                className="py-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
              >
                <LogOut className="w-4 h-4" /> Logout
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Tab Navigation */}
      <nav className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[440px] bg-white border-t border-slate-200 px-2 pt-2 safe-bottom flex items-center justify-around z-30 shadow-[0_-6px_20px_rgba(15,23,42,0.06)]">
        {[
          { id: 'home', label: 'Home', Icon: Home },
          { id: 'tasks', label: 'Tasks', Icon: ClipboardList },
          { id: 'wallet', label: 'Wallet', Icon: Wallet },
          { id: 'refer', label: 'Refer', Icon: Gift },
          { id: 'profile', label: 'Profile', Icon: UserIcon },
        ].map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id as MobileTab)}
              className={`flex flex-col items-center gap-0.5 px-3 py-1 rounded-xl text-[10px] font-bold transition ${
                active ? 'text-emerald-700 bg-emerald-50' : 'text-slate-500'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : ''}`} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Task Submit Bottom Sheet */}
      {activeTask && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-end justify-center">
          <div className="w-full max-w-[440px] bg-white rounded-t-3xl p-5 space-y-3 max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-base font-black text-slate-900">{activeTask.title}</div>
                <div className="text-xs font-bold text-emerald-700">{activeTask.rewardLabel}</div>
              </div>
              <button type="button" onClick={() => setActiveTask(null)} className="p-1.5 rounded-full bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            {activeTask.steps.length > 0 && (
              <ul className="text-xs text-slate-600 list-disc list-inside space-y-1 bg-slate-50 rounded-xl p-3">
                {activeTask.steps.map((st, idx) => (
                  <li key={idx}>{st}</li>
                ))}
              </ul>
            )}
            <form onSubmit={handleSubmitTask} className="space-y-2.5">
              <input
                type="email"
                placeholder="Submitted Gmail / Email (if applicable)"
                value={proofEmail}
                onChange={(e) => setProofEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none"
              />
              <input
                type="text"
                placeholder="Password (only if task asks)"
                value={proofPw}
                onChange={(e) => setProofPw(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none"
              />
              <textarea
                placeholder="Proof summary / Link / Details"
                rows={3}
                value={proofText}
                onChange={(e) => setProofText(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm outline-none"
              />
              <button
                type="submit"
                disabled={submittingTask}
                className="w-full py-3 rounded-xl bg-emerald-600 text-white text-sm font-extrabold disabled:opacity-60"
              >
                {submittingTask ? 'Submitting...' : 'Submit Proof'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* In-App Update Modal (Native APK) */}
      {showUpdateSheet && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-white rounded-3xl p-5 text-center space-y-3 shadow-2xl">
            <div className="mx-auto w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Download className="w-6 h-6" />
            </div>
            <div className="text-base font-black text-slate-900">App Update Available</div>
            <p className="text-xs text-slate-600">
              Latest version <strong className="text-emerald-700">{latestRemoteVersion || MOBILE_APP_VERSION}</strong> is ready to install.
            </p>
            <a
              href={APK_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                if (latestRemoteVersion) localStorage.setItem('oe_mob_ver_seen', latestRemoteVersion);
              }}
              className="block w-full py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
            >
              Download &amp; Update APK
            </a>
            <button
              type="button"
              onClick={() => {
                if (latestRemoteVersion) localStorage.setItem('oe_mob_ver_seen', latestRemoteVersion);
                setShowUpdateSheet(false);
              }}
              className="text-xs text-slate-500 font-semibold"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-2 rounded-full shadow-xl max-w-[90vw] text-center">
          {toast}
        </div>
      )}
    </div>
  );
};
