import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';

interface RazorpayCheckoutModalProps {
  open: boolean;
  title: string;
  subtitle: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  upiId: string;
  payeeName: string;
  orderId: string;
  amount: number;
  upiLink: string;
  qrDataUrl: string;
  countdown: string;
  status: string;
  transactionId?: string | null;
  utr?: string | null;
  utrInput: string;
  onChangeUtrInput: (v: string) => void;
  utrBusy: boolean;
  utrError?: string | null;
  onVerifyUtr: () => void;
  onManualCheckNow?: () => void;
  onHideBackground: () => void;
  onNewQr: () => void;
  onMarkFailedComplaint?: () => void;
  onToast: (msg: string) => void;
}

export const RazorpayCheckoutModal: React.FC<RazorpayCheckoutModalProps> = ({
  open,
  title,
  subtitle,
  customerName,
  customerEmail,
  customerPhone,
  upiId,
  payeeName,
  orderId,
  amount,
  upiLink,
  qrDataUrl,
  countdown,
  status,
  transactionId,
  utr,
  utrInput,
  onChangeUtrInput,
  utrBusy,
  utrError,
  onVerifyUtr,
  onManualCheckNow,
  onHideBackground,
  onNewQr,
  onMarkFailedComplaint,
  onToast,
}) => {
  const [showUtrDrawer, setShowUtrDrawer] = useState(false);

  if (!open) return null;

  const isPaid = status === 'PAID';
  const upiApps = [
    { label: 'PhonePe', badge: 'Pe', color: 'bg-[#5f259f] text-white' },
    { label: 'Google Pay', badge: 'G', color: 'bg-[#1a73e8] text-white' },
    { label: 'Paytm', badge: 'P', color: 'bg-[#00baf2] text-slate-950' },
    { label: 'FamApp', badge: 'F', color: 'bg-[#f59e0b] text-slate-950' },
  ];

  return (
    <div
      className="fixed inset-0 z-[85] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onHideBackground}
    >
      <div
        className="oe-light-surface w-full max-w-[440px] rounded-2xl overflow-hidden bg-white text-slate-900 shadow-[0_24px_80px_rgba(2,6,23,0.75)] border border-slate-300 animate-in fade-in zoom-in-95 duration-150 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Authentic Two-Tone Merchant Header */}
        <div className="bg-gradient-to-br from-[#072654] via-[#0c3572] to-[#1a56b8] text-white px-5 py-4 relative">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white text-[#072654] font-black text-base flex items-center justify-center shadow-md shrink-0">
                OE
              </div>
              <div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-extrabold text-sm tracking-tight">{title}</span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-400/20 border border-emerald-300/35 text-emerald-100 text-[9.5px] font-bold">
                    <ShieldCheck className="w-3 h-3 text-emerald-300" /> Trusted Checkout
                  </span>
                </div>
                <div className="text-[11px] text-sky-200 mt-0.5">{subtitle}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={onHideBackground}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              title="Close (Background verify chalta rahega)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-4 pt-3 border-t border-white/15 flex items-end justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-sky-200 font-semibold">
                Payable Amount
              </div>
              <div className="text-2xl font-black tracking-tight text-white">
                ₹{Number(amount || 0).toFixed(2)}
              </div>
            </div>
            <div className="text-right space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/25 border border-white/20 text-[11px] font-mono font-bold text-white">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isPaid ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                  }`}
                />
                {isPaid ? 'PAID ✓' : `Expires ${countdown}`}
              </div>
              <div className="text-[10px] font-mono text-sky-200">{orderId}</div>
            </div>
          </div>
        </div>

        {/* Customer Contact Strip */}
        <div className="bg-slate-100 border-b border-slate-200 px-5 py-2.5 flex items-center justify-between gap-2 text-[11px] text-slate-700">
          <div className="truncate font-semibold">
            {customerName}
            {customerPhone ? ` • +91 ${customerPhone}` : ''}
          </div>
          {customerEmail && (
            <div className="truncate font-mono text-[10px] text-slate-500 max-w-[165px]">
              {customerEmail}
            </div>
          )}
        </div>

        {/* Main Checkout Body */}
        <div className="p-5 space-y-4 bg-white">
          {isPaid ? (
            <div className="py-6 px-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-3">
              <div className="w-16 h-16 mx-auto rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div className="text-lg font-black text-emerald-900">Payment Verified ✅</div>
              <p className="text-xs text-emerald-800 font-medium leading-relaxed">
                ₹{Number(amount || 0).toFixed(2)} bank statement se verify ho gaya hai. Request Admin review queue me submit ho chuki hai!
              </p>
              <div className="rounded-xl bg-white border border-emerald-200 px-3 py-2 font-mono text-[11px] text-slate-800 space-y-0.5">
                <div>Order: {orderId}</div>
                <div>UTR / TX: {utr || transactionId || 'Verified'}</div>
              </div>
              <button
                type="button"
                onClick={onHideBackground}
                className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer shadow"
              >
                Continue to Dashboard →
              </button>
            </div>
          ) : (
            <>
              {/* Merchant UPI ID Row */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    UPI ID • {payeeName}
                  </div>
                  <div className="font-mono font-bold text-xs text-slate-900">{upiId}</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(upiId);
                    onToast(`Copied Merchant UPI: ${upiId}`);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shadow-2xs"
                >
                  <Copy className="w-3 h-3" /> Copy
                </button>
              </div>

              {/* Scan & Pay QR Frame */}
              <div className="rounded-2xl border border-slate-200 bg-gradient-to-b from-slate-50 to-white p-4 text-center space-y-3">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#072654]">
                  Scan &amp; Pay with any UPI App
                </div>

                <div className="relative inline-block p-3 rounded-2xl bg-white border-2 border-[#1d4ed8]/25 shadow-md">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="UPI Secure Checkout QR"
                      className="w-44 h-44 mx-auto"
                      style={{ imageRendering: 'pixelated' }}
                    />
                  ) : (
                    <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-500 font-semibold">
                      Generating Secure QR...
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5 pt-1">
                  {upiApps.map((app) => (
                    <a
                      key={app.label}
                      href={upiLink}
                      className="flex flex-col items-center gap-1 p-1.5 rounded-xl border border-slate-200 bg-white hover:border-[#1d4ed8] transition-colors"
                    >
                      <span
                        className={`w-7 h-7 rounded-full font-black text-xs flex items-center justify-center shadow-2xs ${app.color}`}
                      >
                        {app.badge}
                      </span>
                      <span className="text-[9.5px] font-bold text-slate-700 truncate max-w-full">
                        {app.label}
                      </span>
                    </a>
                  ))}
                </div>

                <a
                  href={upiLink}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-[#2b84ea] to-[#1d6cf5] hover:from-[#1d6cf5] hover:to-[#1558d6] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-md"
                >
                  <Smartphone className="w-4 h-4" />
                  Pay ₹{Number(amount || 0).toFixed(2)} Using UPI App
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {/* Live Auto-Verification Status Pulse */}
              <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11px] text-[#072654] font-bold">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-[#1d6cf5] animate-spin shrink-0" />
                  <span>Auto-Checking FamApp &amp; Bank Statement every 4s...</span>
                </div>
                {onManualCheckNow && (
                  <button
                    type="button"
                    onClick={onManualCheckNow}
                    className="px-2 py-1 rounded bg-[#072654] text-white text-[10px] font-extrabold cursor-pointer shrink-0"
                  >
                    Check Now
                  </button>
                )}
              </div>

              {/* Secondary Controls + Collapsible UTR Recovery */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setShowUtrDrawer((v) => !v)}
                  className="w-full px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100/70 text-amber-900 text-[11px] font-extrabold flex items-center justify-between cursor-pointer"
                >
                  <span>Already Paid? Verify Instantly with 12-Digit UTR</span>
                  {showUtrDrawer ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>

                {showUtrDrawer && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                    <div className="text-[10.5px] font-semibold text-slate-600">
                      1 UTR = 1 Use Anti-Fraud Lock: Duplicate UTRs automatically block ho jate hain.
                    </div>
                    {utrError && (
                      <div className="p-2 rounded bg-rose-50 border border-rose-300 text-rose-700 font-bold text-[11px]">
                        {utrError}
                      </div>
                    )}
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={utrInput}
                        onChange={(e) => onChangeUtrInput(e.target.value)}
                        placeholder="Enter 12-Digit UTR / TXN ID"
                        className="flex-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={utrBusy}
                        onClick={onVerifyUtr}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold cursor-pointer"
                      >
                        {utrBusy ? 'Verifying...' : 'Verify UTR'}
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onHideBackground}
                    className="flex-1 py-2 px-3 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-bold cursor-pointer"
                  >
                    Hide &amp; Verify in Background
                  </button>
                  <button
                    type="button"
                    onClick={onNewQr}
                    className="py-2 px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-bold cursor-pointer"
                    title="Generate a fresh QR session (only if you have not paid yet)"
                  >
                    New QR
                  </button>
                  {onMarkFailedComplaint && (
                    <button
                      type="button"
                      onClick={onMarkFailedComplaint}
                      className="py-2 px-3 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold cursor-pointer"
                    >
                      Failed?
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Authentic Security Shield Footer */}
        <div className="bg-slate-100 border-t border-slate-200 px-5 py-2.5 flex items-center justify-between text-[10.5px] text-slate-600 font-semibold">
          <span className="inline-flex items-center gap-1">
            <Lock className="w-3 h-3 text-emerald-700" />
            256-Bit SSL • Anti-Fraud UTR Lock
          </span>
          <span className="font-extrabold text-[#072654]">OnlineEarning Pay</span>
        </div>
      </div>
    </div>
  );
};
