import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, MailSearch, ShieldAlert, X, XCircle } from 'lucide-react';
import {
  exportDiagnosticsCsv,
  runEmailDiagnostic,
  type EmailDiagnosticResult,
} from '../data/diagnostics';
import type { TaskSubmission } from '../types';

interface EmailTesterModalProps {
  open: boolean;
  onClose: () => void;
  submissions: TaskSubmission[];
  initialEmail?: string;
}

export const EmailTesterModal: React.FC<EmailTesterModalProps> = ({
  open,
  onClose,
  submissions,
  initialEmail = '',
}) => {
  const [tab, setTab] = useState<'single' | 'bulk'>('single');
  const [singleEmail, setSingleEmail] = useState(initialEmail);
  const [singlePass, setSinglePass] = useState('');
  const [singleResult, setSingleResult] = useState<EmailDiagnosticResult | null>(null);

  const [bulkInput, setBulkInput] = useState('');
  const [bulkResults, setBulkResults] = useState<EmailDiagnosticResult[]>([]);
  const [checkMx, setCheckMx] = useState(true);
  const [running, setRunning] = useState(false);

  const existingEmails = useMemo(() => {
    const s = new Set<string>();
    submissions.forEach((sub) => {
      const m = sub.proofSummary.trim().toLowerCase();
      if (m.includes('@')) s.add(m.split(/\s+/)[0]);
    });
    return s;
  }, [submissions]);

  if (!open) return null;

  const runSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleEmail.trim()) return;
    setRunning(true);
    const res = await runEmailDiagnostic(singleEmail, singlePass, existingEmails, checkMx);
    setSingleResult(res);
    setRunning(false);
  };

  const runBulk = async () => {
    const lines = bulkInput
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 50);
    if (lines.length === 0) return;
    setRunning(true);
    const out: EmailDiagnosticResult[] = [];
    for (const line of lines) {
      const [em, pw = ''] = line.split(/[,:|\s]+/);
      const res = await runEmailDiagnostic(em || '', pw, existingEmails, checkMx);
      out.push(res);
    }
    setBulkResults(out);
    setRunning(false);
  };

  const loadFromSubmissions = () => {
    const emails = Array.from(existingEmails).slice(0, 50);
    setBulkInput(emails.join('\n'));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="oe-theme-card max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
              <MailSearch className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              <span>Advance Email Testing &amp; Diagnostic System</span>
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Checks RFC syntax, Gmail naming rules, 30 disposable domains, portal duplicates, and live Google DoH MX records.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-500 hover:bg-[#030a17] dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Close Email Tester"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-md border border-slate-200 bg-[#030a17] p-1 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setTab('single')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === 'single' ? 'bg-white text-slate-900 shadow-sm dark:bg-sky-600 dark:text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Single Email Test
            </button>
            <button
              type="button"
              onClick={() => setTab('bulk')}
              className={`rounded px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                tab === 'bulk' ? 'bg-white text-slate-900 shadow-sm dark:bg-sky-600 dark:text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Bulk Batch Test (Max 50)
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={checkMx}
              onChange={(e) => setCheckMx(e.target.checked)}
              className="rounded"
            />
            Live Google DoH MX Lookup
          </label>
        </div>

        {tab === 'single' && (
          <div className="mt-5 space-y-4">
            <form onSubmit={runSingle} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <input
                type="text"
                value={singleEmail}
                onChange={(e) => setSingleEmail(e.target.value)}
                placeholder="example@gmail.com (or username only)"
                className="sm:col-span-6 h-10 rounded-md border border-slate-300 bg-[#030a17] px-3 text-sm font-mono-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <input
                type="text"
                value={singlePass}
                onChange={(e) => setSinglePass(e.target.value)}
                placeholder="Optional password check"
                className="sm:col-span-3 h-10 rounded-md border border-slate-300 bg-[#030a17] px-3 text-sm font-mono-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
              <button
                type="submit"
                disabled={running}
                className="sm:col-span-3 h-10 rounded-md bg-sky-600 px-4 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 cursor-pointer"
              >
                {running ? 'Running...' : 'Run Diagnostic'}
              </button>
            </form>

            {singleResult && (
              <div className="rounded-lg border border-slate-200 bg-[#030a17] p-4 dark:border-slate-700 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <div>
                    <p className="font-mono-nums text-sm font-bold text-slate-900 dark:text-white">
                      {singleResult.email}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Diagnostic Score: {singleResult.score}/100
                    </p>
                  </div>
                  <span
                    className={`rounded px-2.5 py-1 text-xs font-bold ${
                      singleResult.verdict === 'PASS'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : singleResult.verdict === 'WARN'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                    }`}
                  >
                    {singleResult.verdict}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  {singleResult.checks.map((c) => (
                    <div key={c.label} className="flex items-start justify-between gap-3 text-xs">
                      <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                        {c.ok ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 text-rose-500" />
                        )}
                        {c.label}
                      </span>
                      <span className="text-right text-slate-600 dark:text-slate-400">{c.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'bulk' && (
          <div className="mt-5 space-y-4">
            <textarea
              rows={5}
              value={bulkInput}
              onChange={(e) => setBulkInput(e.target.value)}
              placeholder="Paste one email per line (optionally email,password)..."
              className="w-full rounded-md border border-slate-300 bg-[#030a17] p-3 text-xs font-mono-nums text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={running}
                onClick={runBulk}
                className="rounded-md bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50 cursor-pointer"
              >
                {running ? 'Scanning Batch...' : 'Run Bulk Test'}
              </button>
              <button
                type="button"
                onClick={loadFromSubmissions}
                className="rounded-md border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-[#030a17] dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              >
                Load From Submissions ({existingEmails.size})
              </button>
              {bulkResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => exportDiagnosticsCsv(bulkResults)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV ({bulkResults.length})
                </button>
              )}
            </div>

            {bulkResults.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#030a17] text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2">Email</th>
                      <th className="px-3 py-2">Verdict</th>
                      <th className="px-3 py-2 text-right">Score</th>
                      <th className="px-3 py-2">Dup / Disp</th>
                      <th className="px-3 py-2">MX</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {bulkResults.map((r, i) => (
                      <tr key={`${r.email}-${i}`}>
                        <td className="px-3 py-2 font-mono-nums">{r.email}</td>
                        <td className="px-3 py-2 font-bold">
                          <span
                            className={
                              r.verdict === 'PASS'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : r.verdict === 'WARN'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {r.verdict}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right font-mono-nums">{r.score}</td>
                        <td className="px-3 py-2">
                          {r.isDisposable ? (
                            <span className="inline-flex items-center gap-1 text-rose-600">
                              <ShieldAlert className="h-3 w-3" /> Disposable
                            </span>
                          ) : r.isDuplicate ? (
                            <span className="text-amber-600">Duplicate</span>
                          ) : (
                            <span className="text-emerald-600">Clean</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono-nums">
                          {r.mxVerified === true ? 'OK' : r.mxVerified === false ? 'FAIL' : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
