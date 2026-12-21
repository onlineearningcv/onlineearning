import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Lock,
  MapPin,
  PlayCircle,
  Send,
  Upload,
} from 'lucide-react';
import type { SpecialTaskConfig, SpecialTaskRequest, UserAccount } from '../types';
import { stripIndianPrefix } from './AuthPortal';

interface SpecialLoginUserViewProps {
  user: UserAccount;
  config: SpecialTaskConfig;
  request: SpecialTaskRequest | null;
  onSubmitRequest: (payload: Omit<SpecialTaskRequest, 'uid' | 'status' | 'assignedPassword' | 'assignedNumbers' | 'createdAt'>) => Promise<void>;
  onToggleSpecialBox: (boxNum: number) => void;
  onToast: (msg: string) => void;
}

function getDeviceId(): string {
  const key = 'oe_device_id_v1';
  try {
    let existing = localStorage.getItem(key);
    if (!existing) {
      existing = `DEV-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;
      localStorage.setItem(key, existing);
    }
    return existing;
  } catch {
    return 'DEV-BROWSER';
  }
}

export const SpecialLoginUserView: React.FC<SpecialLoginUserViewProps> = ({
  user,
  config,
  request,
  onSubmitRequest,
  onToggleSpecialBox,
  onToast,
}) => {
  const [name, setName] = useState(request?.name || user.name);
  const [mobile, setMobile] = useState(stripIndianPrefix(request?.mobile || user.phone));
  const [email, setEmail] = useState(request?.email || user.email);
  const [faceImage, setFaceImage] = useState(request?.faceImage || '');
  const [locationStr, setLocationStr] = useState(request?.location || '');
  const [locBusy, setLocBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const isApproved = request?.status === 'approved';
  const sharedPassword = request?.assignedPassword || config.adminPass;

  const boxRows = useMemo(() => {
    return Array.from({ length: 100 }, (_, i) => {
      const sr = i + 1;
      const assigned = request?.assignedNumbers?.[i] || '';
      const fallback = assigned || `Slot #${sr} (Assigned)`;
      return { sr, mobile: assigned || fallback, hasNumber: Boolean(assigned) };
    });
  }, [request]);

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      // ignore
    }
    onToast(`${label} copied`);
  };

  const handleFaceFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      // Keep thumbnail compact for Firestore doc safety
      setFaceImage(dataUrl.slice(0, 120000));
    };
    reader.readAsDataURL(file);
  };

  const handleCaptureLocation = () => {
    if (!navigator.geolocation) {
      setLocationStr('Geolocation unavailable');
      return;
    }
    setLocBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationStr(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
        setLocBusy(false);
        onToast('GPS location attached');
      },
      () => {
        setLocationStr('Location permission denied');
        setLocBusy(false);
      },
      { timeout: 8000 }
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = stripIndianPrefix(mobile);
    if (!name.trim() || cleanPhone.length !== 10 || !email.trim()) {
      onToast('Please enter Name, valid 10-digit Mobile, and Email.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitRequest({
        name: name.trim(),
        mobile: cleanPhone,
        email: email.trim(),
        faceImage: faceImage ? 'uploaded_face_verified' : '',
        ip: 'auto-captured',
        deviceId: getDeviceId(),
        location: locationStr || 'Not provided',
      });
      onToast('Special Login Task request submitted for admin approval.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="oe-special-banner rounded border border-amber-400/60 bg-gradient-to-r from-[#09090B] via-[#1c1917] to-[#451a03] p-6 text-white flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-amber-300">
            Official Daily Earning Desk · 100-Box System
          </p>
          <h2 className="font-display text-2xl font-extrabold tracking-tight">
            Special Login Task — Daily Earning ₹200
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl">
            Install the 2 official partner apps below, watch the tutorial video, and submit your verification request. Once approved by Admin, the 100-Box Table unlocks immediately.
          </p>
        </div>
        <div className="text-right font-mono-nums">
          <p className="text-xs text-amber-200">Status</p>
          <p className="text-lg font-bold capitalize text-amber-300">
            {request ? request.status : 'Not Requested'}
          </p>
        </div>
      </div>

      {/* Resource Links & Admin Shared Password */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        <a
          href={config.app1 || '#'}
          target="_blank"
          rel="noopener noreferrer"
          className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-4 hover:border-[#0D9488] transition-colors flex items-center gap-3"
        >
          <Download className="w-5 h-5 text-[#2563EB] dark:text-sky-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white dark:text-white truncate">Partner App 1</p>
            <p className="text-[11px] text-slate-400 dark:text-slate-400">Official Download Link</p>
          </div>
          <ExternalLink className="w-3.5 h-3.5 ml-auto text-slate-400 shrink-0" />
        </a>

        <a
          href={config.app2 || '#'}
          target="_blank"
          rel="noopener noreferrer"
          className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-4 hover:border-[#0D9488] transition-colors flex items-center gap-3"
        >
          <Download className="w-5 h-5 text-[#0D9488] dark:text-teal-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white dark:text-white truncate">Partner App 2</p>
            <p className="text-[11px] text-slate-400 dark:text-slate-400">Secondary App Link</p>
          </div>
          <ExternalLink className="w-3.5 h-3.5 ml-auto text-slate-400 shrink-0" />
        </a>

        <a
          href={config.tutorial || '#'}
          target="_blank"
          rel="noopener noreferrer"
          className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-4 hover:border-[#0D9488] transition-colors flex items-center gap-3"
        >
          <PlayCircle className="w-5 h-5 text-[#D97706] dark:text-amber-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white dark:text-white truncate">Tutorial Video</p>
            <p className="text-[11px] text-slate-400 dark:text-slate-400">Step-by-step guide</p>
          </div>
          <ExternalLink className="w-3.5 h-3.5 ml-auto text-slate-400 shrink-0" />
        </a>

        <a
          href={config.tgGroup || '#'}
          target="_blank"
          rel="noopener noreferrer"
          className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-4 hover:border-[#0D9488] transition-colors flex items-center gap-3"
        >
          <Send className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-white dark:text-white truncate">Help TG Group</p>
            <p className="text-[11px] text-slate-400 dark:text-slate-400">Official support</p>
          </div>
          <ExternalLink className="w-3.5 h-3.5 ml-auto text-slate-400 shrink-0" />
        </a>
      </div>

      {/* Admin Provided Shared Password Card */}
      <div className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <KeyRound className="w-5 h-5 text-[#D97706] dark:text-amber-400" />
          <div>
            <p className="text-xs font-medium text-slate-400 dark:text-slate-400">
              Admin Provided Shared Password
            </p>
            <p className="font-mono-nums text-base font-bold text-white dark:text-white">
              {isApproved ? sharedPassword || 'Contact Admin' : 'Unlocks after approval'}
            </p>
          </div>
        </div>
        {isApproved && sharedPassword && (
          <button
            type="button"
            onClick={() => copyText(sharedPassword, 'Shared password')}
            className="h-9 px-3.5 rounded bg-[#09090B] dark:bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Password
          </button>
        )}
      </div>

      {/* Request Form OR Approved 100-Box Table */}
      {!isApproved ? (
        <form
          onSubmit={handleSubmit}
          className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/20 dark:border-slate-700 pb-3">
            <div>
              <h3 className="font-display text-base font-bold text-white dark:text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#D97706]" />
                {request?.status === 'pending'
                  ? 'Request Pending Admin Approval'
                  : 'Submit Special Login Task Request'}
              </h3>
              <p className="text-xs text-slate-400 dark:text-slate-400 mt-0.5">
                Device ID and optional GPS location are captured to prevent duplicate registrations.
              </p>
            </div>
            {request?.status === 'pending' && (
              <span className="text-xs font-semibold text-[#D97706] dark:text-amber-400">
                Awaiting Review
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Full Name</span>
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">10-Digit Mobile</span>
              <input
                required
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(stripIndianPrefix(e.target.value))}
                placeholder="9876543210"
                className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm font-mono-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold">Email Address</span>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-sm"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{faceImage ? 'Face Image Selected' : 'Upload Face Verification Photo'}</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => handleFaceFile(e.target.files?.[0])}
              />
            </label>

            <button
              type="button"
              onClick={handleCaptureLocation}
              disabled={locBusy}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded border border-sky-400/25 dark:border-slate-700 bg-[#030a17] dark:bg-[#060d1b] text-xs font-semibold cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-[#0D9488]" />
              <span>{locBusy ? 'Capturing GPS...' : locationStr || 'Attach GPS Location'}</span>
            </button>
          </div>

          {faceImage && faceImage.startsWith('data:image') && (
            <img
              src={faceImage}
              alt="Face verification preview"
              className="w-24 h-24 rounded object-cover border border-sky-400/25 dark:border-slate-700"
            />
          )}

          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 rounded bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {submitting
              ? 'Submitting Request...'
              : request?.status === 'pending'
              ? 'Update Pending Request'
              : 'Submit Special Login Request'}
          </button>
        </form>
      ) : (
        <div className="oe-theme-card bg-[#060d1b] dark:bg-slate-900/80 border border-sky-400/25 dark:border-sky-400/25 rounded overflow-hidden">
          <div className="px-5 py-3.5 border-b border-sky-400/20 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-base font-bold text-white dark:text-white">
                Approved 100-Box Table (Sr. No #1 – #100)
              </h3>
              <p className="text-xs text-slate-400 dark:text-slate-400">
                Completed: {user.specialLoginBoxes.length} / 100 · Estimated ₹{(user.specialLoginBoxes.length * 2).toFixed(2)}
              </p>
            </div>
          </div>

          <div className="max-h-[520px] overflow-auto oe-scroll">
            <table className="w-full text-sm text-left">
              <thead className="sticky top-0 bg-[#030a17] dark:bg-[#060d1b] text-xs font-semibold text-slate-300 dark:text-slate-300 border-b border-sky-400/20 dark:border-slate-700">
                <tr>
                  <th className="px-4 py-2.5">Done</th>
                  <th className="px-4 py-2.5">Sr. No</th>
                  <th className="px-4 py-2.5">Mobile No</th>
                  <th className="px-4 py-2.5 text-right">Copy Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-slate-800">
                {boxRows.map((row) => {
                  const done = user.specialLoginBoxes.includes(row.sr);
                  return (
                    <tr
                      key={row.sr}
                      className={done ? 'bg-emerald-950/40/60 dark:bg-emerald-950/20' : ''}
                    >
                      <td className="px-4 py-2">
                        <button
                          type="button"
                          onClick={() => onToggleSpecialBox(row.sr)}
                          aria-label={`Mark box ${row.sr}`}
                          className={`w-6 h-6 rounded border inline-flex items-center justify-center cursor-pointer ${
                            done
                              ? 'bg-[#059669] border-[#059669] text-white'
                              : 'border-sky-400/25 dark:border-slate-600'
                          }`}
                        >
                          {done && <Check className="w-3.5 h-3.5" />}
                        </button>
                      </td>
                      <td className="px-4 py-2 font-mono-nums font-bold text-xs">#{row.sr}</td>
                      <td className="px-4 py-2 font-mono-nums text-xs">{row.mobile}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => copyText(row.mobile, `Mobile #${row.sr}`)}
                          className="px-2.5 py-1 rounded border border-sky-400/25 dark:border-slate-700 text-[11px] font-semibold hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Copy Mobile
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(sharedPassword, 'Shared password')}
                          className="px-2.5 py-1 rounded bg-[#09090B] dark:bg-sky-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Copy Pass
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
