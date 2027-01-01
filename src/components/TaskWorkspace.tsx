import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { auth } from '../firebase';
import { PORTAL_CONFIG, generateIndianIdentity } from '../store/portalStore';
import { canonicalizeGmailAddress, isValidGmailFormat } from '../../shared/gmailIdentity.mjs';
import type { GeneratedIdentity, TaskDefinition, TaskSubmission, UserAccount } from '../types';
import { getVisibleUserTasks, selectWorkspaceTask, UPCOMING_FACEBOOK_TASK } from '../utils/taskSync';

const SMART_GMAIL_STORAGE_KEY = 'oe_active_smart_gmail_v1';
const USED_GMAILS_STORAGE_KEY = 'oe_used_gmails_v1';
const FIRST_COPY_TS_PREFIX = 'oe_first_copy_ts_v1_';

interface TaskWorkspaceProps {
  user: UserAccount;
  tasks: TaskDefinition[];
  submissions: TaskSubmission[];
  initialSelectedTask?: TaskDefinition['code'];
  initialSelectedTaskId?: string;
  submitCooldownSec?: number;
  gatewayUrl?: string;
  onSubmitTask: (payload: {
    taskId?: string;
    taskCode: TaskDefinition['code'];
    taskTitle: string;
    proofSummary: string;
    proofImage?: string;
    amount: number;
    submittedEmail?: string;
    submittedPassword?: string;
  }) => Promise<void> | void;
  onToggleSpecialBox: (boxNum: number) => void;
  onIncrementShare: (step?: number) => void;
  onResetShares: () => void;
  onToast: (msg: string) => void;
}

function loadSavedIdentity(): GeneratedIdentity {
  try {
    const raw = localStorage.getItem(SMART_GMAIL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as GeneratedIdentity;
      if (
        parsed.fullName &&
        parsed.suggestedEmail &&
        parsed.password &&
        isValidGmailFormat(parsed.suggestedEmail, { forbidDots: true }) &&
        /[A-Za-z].*[0-9]{6}@gmail\.com$/.test(parsed.suggestedEmail)
      ) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  const fresh = generateIndianIdentity();
  try {
    localStorage.setItem(SMART_GMAIL_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // ignore
  }
  return fresh;
}

export const TaskWorkspace: React.FC<TaskWorkspaceProps> = ({
  user,
  tasks,
  submissions,
  initialSelectedTask = 'smart_gmail',
  initialSelectedTaskId,
  submitCooldownSec = 0,
  gatewayUrl,
  onSubmitTask,
  onToggleSpecialBox,
  onIncrementShare,
  onResetShares,
  onToast,
}) => {
  const visibleTasks = useMemo(() => getVisibleUserTasks(tasks), [tasks]);
  const [subView, setSubView] = useState<'available' | 'tutorial' | 'history'>('available');
  const [activeTaskId, setActiveTaskId] = useState<string>(() => {
    const resolved = selectWorkspaceTask(visibleTasks, initialSelectedTaskId, initialSelectedTask);
    return resolved?.id || '';
  });
  const [lang, setLang] = useState<'hi' | 'en'>('en');

  // Smart Gmail state with strict copy-gate & 60s first-copy creation timer
  const [identity, setIdentity] = useState<GeneratedIdentity>(loadSavedIdentity);
  const [copiedSteps, setCopiedSteps] = useState<Record<string, boolean>>({});
  const [gmailProof, setGmailProof] = useState('');
  const [firstCopyAtMs, setFirstCopyAtMs] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem(`${FIRST_COPY_TS_PREFIX}${identity.suggestedEmail}`);
      return saved ? Number(saved) || null : null;
    } catch {
      return null;
    }
  });
  const [firstCopyWaitSec, setFirstCopyWaitSec] = useState<number>(0);
  const [isSecureSubmitting, setIsSecureSubmitting] = useState<boolean>(false);
  const [checkingApiStage, setCheckingApiStage] = useState<boolean>(false);
  const [gmailVerifyError, setGmailVerifyError] = useState<string | null>(null);

  // WhatsApp Share state + 6-second cooldown for +5 batch
  const [waScreenshotName, setWaScreenshotName] = useState('');
  const [waScreenshotPreview, setWaScreenshotPreview] = useState<string | null>(null);
  const [waCooldown, setWaCooldown] = useState(0);

  // Extra task proof state
  const [genericProof, setGenericProof] = useState('');
  const [genericScreenshot, setGenericScreenshot] = useState<string | null>(null);

  useEffect(() => {
    if (!firstCopyAtMs) {
      setFirstCopyWaitSec(0);
      return;
    }
    const calcRem = () => Math.max(0, 60 - Math.floor((Date.now() - firstCopyAtMs) / 1000));
    setFirstCopyWaitSec(calcRem());
    const id = window.setInterval(() => {
      const rem = calcRem();
      setFirstCopyWaitSec(rem);
      if (rem <= 0) window.clearInterval(id);
    }, 500);
    return () => window.clearInterval(id);
  }, [firstCopyAtMs]);

  useEffect(() => {
    if (waCooldown <= 0) return;
    const t = window.setTimeout(() => setWaCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [waCooldown]);

  const existingEmails = useMemo(() => {
    const s = new Set<string>();
    submissions.forEach((sub) => {
      if (sub.taskCode === 'smart_gmail' && sub.status !== 'Rejected') {
        s.add(canonicalizeGmailAddress(sub.submittedEmail || sub.proofSummary));
      }
    });
    return s;
  }, [submissions]);

  const requiredKeys = ['name', 'dob', 'email', 'password'] as const;
  const allCopied = requiredKeys.every((k) => copiedSteps[k]);
  const copiedCount = requiredKeys.filter((k) => copiedSteps[k]).length;

  const markFirstCopyStarted = () => {
    if (firstCopyAtMs) return;
    const now = Date.now();
    setFirstCopyAtMs(now);
    setFirstCopyWaitSec(60);
    try {
      localStorage.setItem(`${FIRST_COPY_TS_PREFIX}${identity.suggestedEmail}`, String(now));
    } catch {
      // ignore
    }
  };

  const handleCopy = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Fallback ignored if clipboard blocked
    }
    markFirstCopyStarted();
    setCopiedSteps((prev) => ({ ...prev, [key]: true }));
    onToast(`${label} copied`);
  };

  const handleRegenerateIdentity = (markCurrentUsed = false) => {
    const exclude = new Set<string>(existingEmails);
    try {
      const savedUsed = JSON.parse(localStorage.getItem(USED_GMAILS_STORAGE_KEY) || '[]') as string[];
      savedUsed.forEach((e) => exclude.add(canonicalizeGmailAddress(e)));
      if (markCurrentUsed && identity.suggestedEmail) {
        exclude.add(canonicalizeGmailAddress(identity.suggestedEmail));
      }
      localStorage.setItem(
        USED_GMAILS_STORAGE_KEY,
        JSON.stringify(Array.from(exclude).slice(-150))
      );
      localStorage.removeItem(`${FIRST_COPY_TS_PREFIX}${identity.suggestedEmail}`);
    } catch {
      // ignore
    }
    const fresh = generateIndianIdentity(exclude);
    setIdentity(fresh);
    try {
      localStorage.setItem(SMART_GMAIL_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      // ignore
    }
    setFirstCopyAtMs(null);
    setFirstCopyWaitSec(0);
    setCopiedSteps({});
    setGmailProof('');
    onToast(markCurrentUsed ? 'Replaced taken Gmail with a fresh 6-digit Indian identity' : 'Fresh 6-digit Indian Gmail details generated');
  };

  const handleCopyAllFour = async () => {
    const bundle = `Name: ${identity.fullName}\nDOB: ${identity.dob}\nGmail: ${identity.suggestedEmail}\nPassword: ${identity.password}`;
    try {
      await navigator.clipboard.writeText(bundle);
    } catch {
      // ignore
    }
    markFirstCopyStarted();
    setCopiedSteps({ name: true, dob: true, email: true, password: true });
    onToast('All 4 Gmail credentials copied! 60s creation timer running.');
  };

  const handleSubmitGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSecureSubmitting) return;
    if (submitCooldownSec > 0) {
      onToast(`Security cooldown: please wait ${submitCooldownSec}s before submitting next task.`);
      return;
    }
    if (!allCopied) {
      onToast(`Copy all 4 fields first (${copiedCount}/4 copied).`);
      return;
    }
    if (firstCopyWaitSec > 0) {
      onToast(`Please finish creating the Gmail account first (${firstCopyWaitSec}s remaining from first copy).`);
      return;
    }
    const proof = (gmailProof.trim() || identity.suggestedEmail).toLowerCase();
    const canonicalProof = canonicalizeGmailAddress(proof);
    setGmailVerifyError(null);
    if (!isValidGmailFormat(proof, { forbidDots: true })) {
      onToast('Enter a valid dotless @gmail.com address (dots are disabled to prevent Gmail alias duplicates).');
      return;
    }
    if (existingEmails.has(canonicalProof)) {
      onToast('Duplicate Gmail detected (canonical match): this address or a dot-alias is already submitted.');
      return;
    }
    setIsSecureSubmitting(true);
    setCheckingApiStage(true);
    try {
      // Pre-submission live API existence verification (4 tries max + 15-min pause enforced server-side)
      try {
        const cleanGw = (gatewayUrl || 'https://onlineearning-portal.onrender.com').replace(/\/+$/, '');
        const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
        if (idToken) {
          const chkRes = await fetch(`${cleanGw}/api/email-verify/check`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken, email: proof }),
          });
          const chkJson = await chkRes.json().catch(() => null);
          if (!chkRes.ok || !chkJson?.ok) {
            const msg = String(chkJson?.error || 'Could not verify Gmail address with validation API.');
            setGmailVerifyError(msg);
            onToast(msg);
            return;
          }
        }
      } catch (err) {
        if (err instanceof TypeError) {
          onToast('Gateway unreachable — retrying shortly.');
        }
      }

      setCheckingApiStage(false);
      await Promise.all([
        Promise.resolve(
          onSubmitTask({
            taskId: selectedDef?.id,
            taskCode: 'smart_gmail',
            taskTitle: selectedDef?.title || 'Fresh Gmail Account Creation',
            proofSummary: proof,
            submittedEmail: proof,
            submittedPassword: identity.password,
            amount: selectedDef?.minReward || PORTAL_CONFIG.smartTaskMinReward,
          })
        ),
        new Promise((resolve) => window.setTimeout(resolve, 1100)),
      ]);
      try {
        localStorage.removeItem(`${FIRST_COPY_TS_PREFIX}${identity.suggestedEmail}`);
        const prevUsed = JSON.parse(localStorage.getItem(USED_GMAILS_STORAGE_KEY) || '[]') as string[];
        localStorage.setItem(
          USED_GMAILS_STORAGE_KEY,
          JSON.stringify(Array.from(new Set([...prevUsed.map(canonicalizeGmailAddress), canonicalProof])).slice(-150))
        );
      } catch {
        // ignore
      }
      const nextExclude = new Set<string>(existingEmails);
      nextExclude.add(canonicalProof);
      const fresh = generateIndianIdentity(nextExclude);
      setIdentity(fresh);
      try {
        localStorage.setItem(SMART_GMAIL_STORAGE_KEY, JSON.stringify(fresh));
      } catch {
        // ignore
      }
      setFirstCopyAtMs(null);
      setFirstCopyWaitSec(0);
      setGmailProof('');
      setGmailVerifyError(null);
      setCopiedSteps({});
    } finally {
      setCheckingApiStage(false);
      setIsSecureSubmitting(false);
    }
  };

  const handleWhatsAppShareClick = (step = 1) => {
    if (step > 1 && waCooldown > 0) {
      onToast(`Anti-spam cooldown active. Wait ${waCooldown}s before next +5 batch.`);
      return;
    }
    onIncrementShare(step);
    const nextCount = Math.min(100, user.whatsappShares + step);
    if (step > 1) {
      setWaCooldown(6);
    }
    onToast(`Share count updated: ${nextCount} / 100`);
  };

  const handleImagePick = (
    file: File | undefined,
    onName: (name: string) => void,
    onPreview: (url: string | null) => void
  ) => {
    if (!file) {
      onName('');
      onPreview(null);
      return;
    }
    onName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        onPreview(null);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxSide = 720;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const compressed = canvas.toDataURL('image/jpeg', 0.65);
          onPreview(compressed.slice(0, 145000));
        } else {
          onPreview(rawUrl.slice(0, 145000));
        }
      };
      img.onerror = () => onPreview(rawUrl.slice(0, 145000));
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  };

  const handleWhatsAppClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSecureSubmitting) return;
    const reward =
      user.whatsappShares >= 100
        ? 100
        : user.whatsappShares >= 50
        ? 50
        : user.whatsappShares >= 25
        ? 25
        : 0;
    if (reward === 0) {
      onToast('Complete at least 25 shares to claim your milestone reward.');
      return;
    }
    setIsSecureSubmitting(true);
    try {
      await Promise.all([
        Promise.resolve(
          onSubmitTask({
            taskId: selectedDef?.id,
            taskCode: 'whatsapp_share',
            taskTitle: selectedDef?.title || 'WhatsApp & Social Share',
            proofSummary: `${user.whatsappShares} Shares Milestone${waScreenshotName ? ` · ${waScreenshotName}` : ''}`,
            ...(waScreenshotPreview ? { proofImage: waScreenshotPreview } : {}),
            amount: reward,
          })
        ),
        new Promise((resolve) => window.setTimeout(resolve, 1100)),
      ]);
      setWaScreenshotName('');
      setWaScreenshotPreview(null);
    } finally {
      setIsSecureSubmitting(false);
    }
  };

  const handleGenericSubmit = (task: TaskDefinition) => async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSecureSubmitting) return;
    const needsImage =
      Boolean(task.requiresScreenshot) ||
      task.code === 'image_task' ||
      task.code === 'instagram_video';
    if (needsImage && !genericScreenshot) {
      onToast('Please upload your verification screenshot / image first.');
      return;
    }
    if (!genericProof.trim()) {
      onToast(
        needsImage
          ? 'Please enter a brief caption / handle for your uploaded image.'
          : 'Please enter your proof handle or confirmation code.'
      );
      return;
    }
    setIsSecureSubmitting(true);
    try {
      await Promise.all([
        Promise.resolve(
          onSubmitTask({
            taskId: task.id,
            taskCode: task.code,
            taskTitle: task.title,
            proofSummary: genericProof.trim(),
            ...(genericScreenshot ? { proofImage: genericScreenshot } : {}),
            amount: task.minReward,
          })
        ),
        new Promise((resolve) => window.setTimeout(resolve, 1100)),
      ]);
      setGenericProof('');
      setGenericScreenshot(null);
    } finally {
      setIsSecureSubmitting(false);
    }
  };

  const mySubmissions = submissions.filter((s) => s.userId === user.id);
  const [upcomingSelected, setUpcomingSelected] = useState(false);
  const selectedDef = useMemo(
    () => selectWorkspaceTask(visibleTasks, activeTaskId, initialSelectedTask),
    [visibleTasks, activeTaskId, initialSelectedTask]
  );
  const activeTask = selectedDef?.code;

  useEffect(() => {
    if (selectedDef && selectedDef.id !== activeTaskId) {
      setActiveTaskId(selectedDef.id);
    }
  }, [selectedDef, activeTaskId]);

  const boxCount = user.specialLoginBoxes.length;
  const sharePct = Math.min(100, user.whatsappShares);
  const candidateEmail = (gmailProof.trim() || identity.suggestedEmail).toLowerCase();
  const isCandidateDuplicate = Boolean(
    candidateEmail && existingEmails.has(canonicalizeGmailAddress(candidateEmail))
  );

  return (
    <div className="space-y-6">
      {isSecureSubmitting && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-xl border border-emerald-400/35 bg-[#060d1b] p-6 text-center shadow-2xl space-y-4">
            <div className="relative mx-auto w-14 h-14 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full border-4 border-emerald-500/20 border-t-emerald-400 animate-spin" />
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-white">
                {checkingApiStage ? '🔄 Checking Gmail Creation Status...' : 'Secure Submitting...'}
              </h3>
              <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                {checkingApiStage
                  ? 'Verifying live with email validation API whether this Gmail has been created on Google...'
                  : 'Verifying anti-spam check, capturing IP & device security signature, and saving submission safely...'}
              </p>
            </div>
          </div>
        </div>
      )}
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 rounded-md bg-[#030a17] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/20">
          {[
            { key: 'available', label: 'Available Tasks' },
            { key: 'tutorial', label: 'Tutorial & Guide' },
            { key: 'history', label: `My Submissions (${mySubmissions.length})` },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubView(t.key as typeof subView)}
              className={`px-3.5 py-1.5 rounded text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                subView === t.key
                  ? 'bg-[#060d1b] dark:bg-sky-600 text-white dark:text-white shadow-sm'
                  : 'text-slate-300 dark:text-slate-300'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <a
          href={PORTAL_CONFIG.tutorialUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-sky-400/25 dark:border-sky-400/30 bg-[#060d1b] dark:bg-[#060d1b] text-xs font-semibold text-white dark:text-sky-300 hover:bg-[#030a17] dark:hover:bg-[#092646]"
        >
          <ExternalLink className="w-3.5 h-3.5" /> Video Tutorial
        </a>
      </div>

      {subView === 'available' && (
        visibleTasks.length === 0 ? (
          <div className="oe-theme-card bg-[#060d1b] border border-sky-400/25 rounded-xl p-8 text-center space-y-2">
            <h2 className="font-display text-lg font-bold text-white">No Active Tasks Available Right Now</h2>
            <p className="text-xs text-slate-300 max-w-md mx-auto">
              All campaigns are currently paused or completed by Admin. Check back soon or explore your Referrals, Streak, and Spin &amp; Win rewards.
            </p>
          </div>
        ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Task Picker List */}
          <div className="xl:col-span-4 space-y-2.5">
            {visibleTasks.map((task) => {
              const selected = !upcomingSelected && selectedDef?.id === task.id;
              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => {
                    setUpcomingSelected(false);
                    setActiveTaskId(task.id);
                    setGenericProof('');
                    setGenericScreenshot(null);
                  }}
                  className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[#0F172A] dark:bg-sky-900/50 border-[#0F172A] dark:border-sky-400 text-white'
                      : 'oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border-sky-400/25 dark:border-sky-400/20 text-white dark:text-slate-100 hover:border-[#0D9488] dark:hover:border-teal-400'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs opacity-80">
                    <span className="truncate">{task.category}</span>
                    <span className="font-mono-nums font-bold text-emerald-300">{task.rewardLabel}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 mt-1">
                    <p className="font-display font-bold text-sm truncate">{task.title}</p>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-300 shrink-0">
                      LIVE
                    </span>
                  </div>
                  <p className={`text-xs mt-1 line-clamp-2 ${selected ? 'text-slate-200' : 'text-slate-300 dark:text-slate-400'}`}>
                    {task.shortDesc}
                  </p>
                </button>
              );
            })}

            {/* Upcoming Facebook Account Creation Card (Coming Soon Preview Only) */}
            <button
              type="button"
              onClick={() => setUpcomingSelected(true)}
              className={`w-full text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                upcomingSelected
                  ? 'bg-indigo-950/60 border-indigo-400 text-white'
                  : 'bg-[#071126] border-indigo-400/35 text-slate-100 hover:border-amber-400/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-indigo-300 font-bold">{UPCOMING_FACEBOOK_TASK.badge}</span>
                <span className="font-mono-nums font-bold text-amber-300">₹5 – ₹9 / Account</span>
              </div>
              <div className="flex items-center justify-between gap-2 mt-1">
                <p className="font-display font-bold text-sm truncate">{UPCOMING_FACEBOOK_TASK.title}</p>
                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-[10px] font-bold text-amber-200 shrink-0">
                  ⏳ COMING SOON
                </span>
              </div>
              <p className="text-xs mt-1 text-slate-300 line-clamp-2">
                {UPCOMING_FACEBOOK_TASK.description}
              </p>
            </button>
          </div>

          {/* Active Task Workspace */}
          <div className="xl:col-span-8 oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-5 sm:p-6">
            {upcomingSelected ? (
              <div className="rounded-xl border border-indigo-400/35 bg-indigo-950/25 p-6 text-center space-y-4">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/45 text-amber-200 text-xs font-extrabold">
                  <Clock className="w-4 h-4" /> UPCOMING WORK — COMING SOON
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-black text-white">
                  {UPCOMING_FACEBOOK_TASK.title}
                </h2>
                <p className="text-sm font-bold text-emerald-300">
                  {UPCOMING_FACEBOOK_TASK.rewardText}
                </p>
                <p className="text-xs text-slate-300 max-w-lg mx-auto leading-relaxed">
                  {UPCOMING_FACEBOOK_TASK.description} Currently this card is only an upcoming preview — once launched by Admin, guided credentials and submission controls will open automatically.
                </p>
              </div>
            ) : (
            <>
            {activeTask === 'smart_gmail' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-sky-400/20 dark:border-sky-400/20 pb-4">
                  <div>
                    <p className="text-xs font-semibold text-[#2563EB] dark:text-sky-400">
                      Auto-Guided Details · Copy-Gate Enabled ({copiedCount}/4 Copied)
                    </p>
                    <h2 className="font-display text-xl font-bold text-white dark:text-white mt-0.5">
                      Fresh Gmail Account Creation
                    </h2>
                    <p className="text-xs text-slate-300 dark:text-slate-300 mt-1">
                      Copy all 4 fields into Google sign-up to unlock the submit button. Active details stay saved on reload.
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400 dark:text-slate-400">Reward Tier</p>
                    <p className="font-mono-nums text-lg font-bold text-[#059669] dark:text-emerald-400">
                      ₹{PORTAL_CONFIG.smartTaskMinReward} – ₹{PORTAL_CONFIG.smartTaskMaxReward}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-white dark:text-white">
                    Step 1: Copy Unique 6-Digit Credentials
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyAllFour}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600/20 border border-emerald-400/40 text-xs font-semibold text-emerald-300 hover:bg-emerald-600/30 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Copy All 4
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegenerateIdentity(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-amber-400/35 text-xs font-semibold text-amber-300 hover:bg-amber-950/30 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Already Taken? Fresh 6-Digit
                    </button>
                    <a
                      href="https://accounts.google.com/signup"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Create Gmail
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { key: 'name', label: 'Indian Name', value: identity.fullName },
                    { key: 'dob', label: 'DOB (Fixed 2000)', value: identity.dob },
                    { key: 'email', label: 'Suggested Gmail', value: identity.suggestedEmail },
                    { key: 'password', label: 'Strong Password', value: identity.password },
                  ].map((field) => {
                    const done = !!copiedSteps[field.key];
                    return (
                      <div
                        key={field.key}
                        className={`p-3.5 rounded-md border flex items-center justify-between gap-3 transition-colors ${
                          done
                            ? 'bg-emerald-950/40/70 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-500/40'
                            : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/20 dark:border-sky-400/20'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-slate-400 dark:text-slate-400 flex items-center gap-1.5">
                            <span>{field.label}</span>
                            <span aria-hidden="true">·</span>
                            <span className={done ? 'text-[#059669] dark:text-emerald-400 font-semibold' : ''}>
                              {done ? 'Copied' : 'Pending'}
                            </span>
                          </p>
                          <p className="font-mono-nums text-sm font-semibold text-white dark:text-white truncate mt-0.5">
                            {field.value}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(field.key, field.value, field.label)}
                          className={`shrink-0 h-8 px-2.5 rounded text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                            done
                              ? 'bg-emerald-600 text-white'
                              : 'bg-[#0F172A] dark:bg-sky-600 text-white hover:opacity-90'
                          }`}
                        >
                          {done ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {done ? 'Done' : 'Copy'}
                        </button>
                      </div>
                    );
                  })}
                </div>

                {gmailVerifyError && (
                  <div className="flex items-start gap-2 p-3 rounded-md bg-rose-950/55 border border-rose-500/50 text-xs text-rose-200 whitespace-pre-line font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                    <span>{gmailVerifyError}</span>
                  </div>
                )}

                {isCandidateDuplicate && (
                  <div className="flex items-center gap-2 p-3 rounded-md bg-rose-950/40 dark:bg-rose-950/40 border border-rose-500/40 dark:border-rose-500/40 text-xs text-rose-200 dark:text-rose-200">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>This Gmail address is already present in portal submissions. Generate new details or enter a fresh address.</span>
                  </div>
                )}

                <form onSubmit={handleSubmitGmail} className="pt-4 border-t border-sky-400/20 dark:border-sky-400/20 space-y-3">
                  {firstCopyAtMs !== null && (
                    <div
                      className={`flex items-center gap-2 p-2.5 rounded-md border text-xs font-semibold ${
                        firstCopyWaitSec > 0
                          ? 'bg-amber-950/40 border-amber-400/35 text-amber-300'
                          : 'bg-emerald-950/40 border-emerald-400/35 text-emerald-300'
                      }`}
                    >
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>
                        {firstCopyWaitSec > 0
                          ? `60s First-Copy Account Creation Timer: ${firstCopyWaitSec}s remaining before submit unlocks`
                          : '60s Creation Verification Timer Passed — Ready to Secure Submit'}
                      </span>
                    </div>
                  )}
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                      Step 2: Confirm Created Gmail Address
                    </span>
                    <input
                      type="email"
                      value={gmailProof}
                      onChange={(e) => setGmailProof(e.target.value)}
                      placeholder={identity.suggestedEmail}
                      className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={!allCopied || firstCopyWaitSec > 0 || isCandidateDuplicate || submitCooldownSec > 0 || isSecureSubmitting}
                    className="px-5 py-2.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {isSecureSubmitting
                      ? 'Secure Submitting...'
                      : submitCooldownSec > 0
                      ? `Security Cooldown: Wait ${submitCooldownSec}s`
                      : !allCopied
                      ? `Copy All 4 Fields to Unlock (${copiedCount}/4)`
                      : firstCopyWaitSec > 0
                      ? `Wait ${firstCopyWaitSec}s Creation Timer...`
                      : 'Secure Submit Gmail for Verification'}
                  </button>
                </form>
              </div>
            )}

            {activeTask === 'special_login' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-sky-400/20 dark:border-sky-400/20 pb-4">
                  <div>
                    <p className="text-xs font-semibold text-[#D97706] dark:text-amber-400">
                      100-Box Daily Number Desk
                    </p>
                    <h2 className="font-display text-xl font-bold text-white dark:text-white mt-0.5">
                      Special Login Task
                    </h2>
                    <p className="text-xs text-slate-300 dark:text-slate-300 mt-1">
                      Tap any number box below to mark your daily check-in slot completed (₹2.00 value per verified box).
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400 dark:text-slate-400">Daily Progress</p>
                    <p className="font-mono-nums text-lg font-bold text-[#D97706] dark:text-amber-400">
                      {boxCount} / 100
                    </p>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs text-slate-300 dark:text-slate-300 mb-1.5">
                    <span>Estimated Value: ₹{(boxCount * 2).toFixed(2)}</span>
                    <span className="font-mono-nums">{boxCount}% complete</span>
                  </div>
                  <div className="h-2.5 rounded-full bg-slate-800 dark:bg-[#030a17] overflow-hidden">
                    <div
                      className="h-full bg-[#D97706] dark:bg-amber-400 transition-all"
                      style={{ width: `${boxCount}%` }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-5 sm:grid-cols-10 gap-1.5">
                  {Array.from({ length: 100 }, (_, i) => i + 1).map((num) => {
                    const active = user.specialLoginBoxes.includes(num);
                    return (
                      <button
                        key={num}
                        type="button"
                        onClick={() => onToggleSpecialBox(num)}
                        className={`h-9 rounded text-xs font-mono-nums font-semibold border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#0D9488] border-[#0D9488] text-white'
                            : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/20 dark:border-sky-400/20 text-slate-200 dark:text-slate-300 hover:border-[#0D9488]'
                        }`}
                      >
                        {num}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTask === 'whatsapp_share' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-sky-400/20 dark:border-sky-400/20 pb-4">
                  <div>
                    <p className="text-xs font-semibold text-[#059669] dark:text-emerald-400">
                      100 Friends / Groups · +5 Batch with 6s Anti-Spam Cooldown
                    </p>
                    <h2 className="font-display text-xl font-bold text-white dark:text-white mt-0.5">
                      WhatsApp Viral Share &amp; Earn
                    </h2>
                    <p className="text-xs text-slate-300 dark:text-slate-300 mt-1">
                      Share 1-by-1 or use the +5 Friends Batch button. Attach screenshot proof after hitting a milestone.
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400 dark:text-slate-400">Max Reward</p>
                    <p className="font-mono-nums text-lg font-bold text-[#059669] dark:text-emerald-400">
                      ₹100.00
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-white dark:text-white font-mono-nums">
                      Progress: {user.whatsappShares} / 100
                    </span>
                    <button
                      type="button"
                      onClick={onResetShares}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-white dark:text-slate-400 dark:hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Reset
                    </button>
                  </div>
                  <div className="h-3 rounded-full bg-slate-800 dark:bg-[#030a17] overflow-hidden">
                    <div
                      className="h-full bg-[#059669] dark:bg-emerald-500 transition-all"
                      style={{ width: `${sharePct}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2.5 pt-1">
                    {[
                      { target: 25, label: '25 Shares', reward: '₹25 Reward' },
                      { target: 50, label: '50 Shares', reward: '₹50 Reward' },
                      { target: 100, label: '100 Shares', reward: '₹100 Reward' },
                    ].map((ms) => {
                      const reached = user.whatsappShares >= ms.target;
                      return (
                        <div
                          key={ms.target}
                          className={`p-3 rounded-md border text-center ${
                            reached
                              ? 'bg-emerald-950/40 dark:bg-emerald-900/30 border-emerald-300 dark:border-emerald-600/60'
                              : 'bg-[#030a17] dark:bg-[#030a17] border-sky-400/20 dark:border-sky-400/20'
                          }`}
                        >
                          <p className="text-xs font-bold text-white dark:text-white">{ms.label}</p>
                          <p className="font-mono-nums text-xs text-[#059669] dark:text-emerald-400 mt-0.5">
                            {reached ? 'Unlocked' : ms.reward}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => handleWhatsAppShareClick(1)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#059669] hover:bg-emerald-700 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" /> Log Share (+1)
                  </button>
                  <button
                    type="button"
                    disabled={waCooldown > 0 || user.whatsappShares >= 100}
                    onClick={() => handleWhatsAppShareClick(5)}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#0F172A] hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    {waCooldown > 0 ? `Cooldown (${waCooldown}s)` : 'Share Batch (+5 Friends)'}
                  </button>
                </div>

                <form onSubmit={handleWhatsAppClaim} className="pt-4 border-t border-sky-400/20 dark:border-sky-400/20 space-y-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                      Attach Screenshot Proof
                    </span>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-sky-400/25 dark:border-sky-400/30 bg-[#030a17] dark:bg-[#030a17] text-xs font-semibold text-slate-200 dark:text-slate-200 cursor-pointer hover:bg-[#030a17] dark:hover:bg-[#092646]">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Choose Image</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          onChange={(e) =>
                            handleImagePick(
                              e.target.files?.[0],
                              setWaScreenshotName,
                              setWaScreenshotPreview
                            )
                          }
                        />
                      </label>
                      <span className="text-xs text-slate-400 dark:text-slate-400 truncate">
                        {waScreenshotName || 'No screenshot selected yet'}
                      </span>
                    </div>
                  </label>
                  {waScreenshotPreview && (
                    <img
                      src={waScreenshotPreview}
                      alt="Screenshot preview"
                      className="max-h-36 rounded-md border border-sky-400/25 dark:border-sky-400/25 object-contain"
                    />
                  )}
                  <button
                    type="submit"
                    disabled={submitCooldownSec > 0}
                    className="px-5 py-2.5 rounded-md bg-[#0F172A] hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {submitCooldownSec > 0 ? `Security Cooldown (${submitCooldownSec}s)` : 'Claim Milestone Reward'}
                  </button>
                </form>
              </div>
            )}

            {selectedDef &&
              (activeTask === 'telegram_join' ||
                activeTask === 'survey_link' ||
                activeTask === 'image_task' ||
                activeTask === 'instagram_video') && (
              <form onSubmit={handleGenericSubmit(selectedDef)} className="space-y-5">
                <div className="border-b border-sky-400/20 dark:border-sky-400/20 pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#0D9488] dark:text-teal-400">
                      {selectedDef.category} · {selectedDef.rewardLabel}
                    </p>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-bold text-emerald-300 uppercase">
                      Active Task
                    </span>
                  </div>
                  <h2 className="font-display text-xl font-bold text-white dark:text-white mt-0.5">
                    {selectedDef.title}
                  </h2>
                  <p className="text-xs text-slate-300 dark:text-slate-300 mt-1">
                    {selectedDef.shortDesc}
                  </p>
                </div>

                {selectedDef.instructions && (
                  <div className="rounded-lg border border-sky-400/25 bg-sky-950/25 p-3.5 text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300 mb-1">
                      Task Instructions
                    </p>
                    {selectedDef.instructions}
                  </div>
                )}

                {(activeTask === 'telegram_join' || selectedDef.actionUrl) && (
                  <div className="flex flex-wrap gap-2">
                    {selectedDef.actionUrl && (
                      <a
                        href={selectedDef.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-gradient-to-r from-sky-600 to-indigo-600 hover:opacity-95 text-white text-xs font-bold shadow"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Open Survey / Task Link
                      </a>
                    )}
                    {activeTask === 'telegram_join' && (
                      <>
                        <a
                          href={PORTAL_CONFIG.tgChannel}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Join Official Channel
                        </a>
                        <a
                          href={PORTAL_CONFIG.tgSupport}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-sky-400/25 dark:border-sky-400/30 text-xs font-semibold text-white dark:text-white"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Open Support Group
                        </a>
                      </>
                    )}
                  </div>
                )}

                <ol className="space-y-2 text-sm text-slate-200 dark:text-slate-200 list-decimal list-inside">
                  {selectedDef.steps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">
                    {selectedDef.proofLabel?.trim() ||
                      (activeTask === 'telegram_join'
                        ? 'Your Telegram Username'
                        : activeTask === 'image_task' || activeTask === 'instagram_video'
                        ? 'Image Caption / Handle / Reference'
                        : 'Registered Number / Completion Code')}
                  </span>
                  <input
                    required
                    type="text"
                    value={genericProof}
                    onChange={(e) => setGenericProof(e.target.value)}
                    placeholder={
                      activeTask === 'telegram_join'
                        ? '@yourusername'
                        : activeTask === 'image_task' || activeTask === 'instagram_video'
                        ? 'Describe screenshot or enter @handle / campaign code'
                        : 'e.g. 9876543210 / CONF-94821'
                    }
                    className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm font-mono-nums text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
                  />
                </label>

                <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-md border border-sky-400/25 dark:border-sky-400/30 bg-[#030a17] dark:bg-[#030a17] text-xs font-semibold text-slate-200 dark:text-slate-200 cursor-pointer hover:bg-[#030a17] dark:hover:bg-[#092646]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {selectedDef.requiresScreenshot || activeTask === 'image_task' || activeTask === 'instagram_video'
                      ? 'Upload Required Task Image / Screenshot *'
                      : 'Optional Screenshot Preview'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) =>
                      handleImagePick(e.target.files?.[0], () => {}, setGenericScreenshot)
                    }
                  />
                </label>
                {genericScreenshot && (
                  <img
                    src={genericScreenshot}
                    alt="Task screenshot preview"
                    className="max-h-44 rounded-md border border-sky-400/25 dark:border-sky-400/25 object-contain"
                  />
                )}

                <div>
                  <button
                    type="submit"
                    disabled={submitCooldownSec > 0}
                    className="px-5 py-2.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    {submitCooldownSec > 0
                      ? `Security Cooldown (${submitCooldownSec}s)`
                      : activeTask === 'image_task'
                        ? 'Secure Submit Image Proof'
                        : 'Submit Proof for Review'}
                  </button>
                </div>
              </form>
            )}
            </>
            )}
          </div>
        </div>
        )
      )}

      {subView === 'tutorial' && (
        <div className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 space-y-5 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-sky-400/20 dark:border-sky-400/20 pb-4">
            <h2 className="font-display text-xl font-bold text-white dark:text-white">
              {lang === 'hi' ? 'टास्क कैसे पूरा करें (7 आसान चरण)' : 'How to Complete Tasks (7 Easy Steps)'}
            </h2>
            <div className="inline-flex p-1 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/20">
              <button
                type="button"
                onClick={() => setLang('hi')}
                className={`px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                  lang === 'hi' ? 'bg-[#060d1b] dark:bg-sky-600 text-white dark:text-white' : 'text-slate-300 dark:text-slate-300'
                }`}
              >
                हिंदी
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-3 py-1 text-xs font-semibold rounded cursor-pointer ${
                  lang === 'en' ? 'bg-[#060d1b] dark:bg-sky-600 text-white dark:text-white' : 'text-slate-300 dark:text-slate-300'
                }`}
              >
                English
              </button>
            </div>
          </div>

          <ol className="space-y-3 text-sm text-slate-200 dark:text-slate-200 leading-relaxed list-decimal list-inside">
            {lang === 'hi' ? (
              <>
                <li><strong>Fresh Gmail Task kholen:</strong> Available Tasks me se Smart Gmail Creator select karein.</li>
                <li><strong>Chrome Incognito me banayein:</strong> Ek fresh Gmail banane ke liye Incognito tab use karein taaki duplicate error na aaye.</li>
                <li><strong>4 Fields Copy karein:</strong> Indian Name, DOB (Fixed 2000), Suggested Gmail aur Password charo Copy buttons dabaye bina submit unlock nahi hoga.</li>
                <li><strong>2-Step Verification off rakhein:</strong> Verification ke liye account par 2FA ya apna personal recovery phone attach na karein.</li>
                <li><strong>Gmail ID submit karein:</strong> Exact banaya hua `@gmail.com` address paste karke Submit karein.</li>
                <li><strong>WhatsApp +5 Batch:</strong> Har 6 second cooldown ke baad +5 Friends batch log karein; 25/50/100 milestones par screenshot attach karke claim karein.</li>
                <li><strong>Wallet Withdrawal:</strong> Verified balance ₹{PORTAL_CONFIG.minWithdrawal}+ (Bank ₹112 box, Voucher ₹100 box) hone par Wallet se payout request daalein.</li>
              </>
            ) : (
              <>
                <li><strong>Open Fresh Gmail Task:</strong> Select Smart Gmail Creator from Available Tasks.</li>
                <li><strong>Use Chrome Incognito:</strong> Create each fresh account in a clean incognito window to avoid duplicates.</li>
                <li><strong>Copy all 4 fields:</strong> Name, DOB (Fixed 2000), Suggested Gmail, and Strong Password must all be copied to unlock submission.</li>
                <li><strong>Keep 2-Step Verification off:</strong> Do not attach personal 2FA or phone recovery before review completes.</li>
                <li><strong>Submit exact Gmail:</strong> Paste the freshly created `@gmail.com` address and submit for admin verification.</li>
                <li><strong>WhatsApp +5 Batch:</strong> Use the batch share button (6-second cooldown) and attach screenshot proof at 25, 50, or 100 shares.</li>
                <li><strong>Withdraw to Wallet:</strong> Once verified balance hits the enabled method preset (Bank ₹112, Voucher ₹100), submit a payout request.</li>
              </>
            )}
          </ol>
        </div>
      )}

      {subView === 'history' && (
        <div className="oe-theme-card bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#030a17] dark:bg-[#030a17] text-xs font-semibold text-slate-300 dark:text-slate-400 border-b border-sky-400/20 dark:border-sky-400/20">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Proof</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
                {mySubmissions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-400 dark:text-slate-400">
                      No task submissions yet. Pick a task from Available Tasks to submit your first proof.
                    </td>
                  </tr>
                ) : (
                  mySubmissions.map((s) => (
                    <tr key={s.id} className="hover:bg-[#030a17] dark:hover:bg-[#092646]/40">
                      <td className="px-4 py-3 font-mono-nums text-xs text-slate-400 dark:text-slate-400 whitespace-nowrap">{s.id}</td>
                      <td className="px-4 py-3 font-medium text-white dark:text-white whitespace-nowrap">{s.taskTitle}</td>
                      <td className="px-4 py-3 font-mono-nums text-xs text-slate-200 dark:text-slate-300 max-w-[220px] truncate">{s.proofSummary}</td>
                      <td className="px-4 py-3 text-right font-mono-nums font-semibold text-white dark:text-white">₹{s.amount.toFixed(2)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            s.status === 'Approved'
                              ? 'text-[#059669] dark:text-emerald-400'
                              : s.status === 'Rejected'
                              ? 'text-[#DC2626] dark:text-rose-400'
                              : 'text-[#D97706] dark:text-amber-400'
                          }`}
                        >
                          {s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs font-mono-nums text-slate-400 dark:text-slate-400 whitespace-nowrap">{s.submittedAt}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
