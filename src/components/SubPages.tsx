import React, { useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { FAQ_ITEMS } from '../store/portalStore';
import type { AppSettings, AuthMode, NoticeItem, TaskDefinition } from '../types';

interface ServicesPageProps {
  tasks: TaskDefinition[];
  onOpenAuth: (mode: AuthMode) => void;
  isAuthenticated: boolean;
  onOpenDashboard: () => void;
  onOpenServiceGuide?: (serviceId: string) => void;
}

const TASK_TO_SERVICE_ID: Record<string, string> = {
  smart_gmail: 'sell_gmail',
  image_task: 'image_task',
  whatsapp_share: 'whatsapp_share',
  special_login: 'special_login',
};

export const ServicesPage: React.FC<ServicesPageProps> = ({
  tasks,
  onOpenAuth,
  isAuthenticated,
  onOpenDashboard,
  onOpenServiceGuide,
}) => {
  const [filter, setFilter] = useState('All');
  const categories = ['All', ...Array.from(new Set(tasks.map((t) => t.category)))];
  const visible = filter === 'All' ? tasks : tasks.filter((t) => t.category === filter);

  return (
    <div className="max-w-[1240px] mx-auto px-4 py-12 space-y-8">
      <div className="space-y-2 max-w-2xl">
        <h1 className="font-display text-3xl font-extrabold text-white dark:text-white tracking-tight">
          Available Micro-Tasks
        </h1>
        <p className="text-sm text-slate-300 dark:text-slate-300 leading-relaxed">
          Browse verified earning tasks currently active on OnlineEarning. Sign in to submit proof and track approval status.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilter(cat)}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              filter === cat
                ? 'bg-[#0F172A] text-white dark:bg-sky-600'
                : 'bg-[#060d1b] dark:bg-[#060d1b] text-slate-300 dark:text-slate-300 border border-sky-400/25 dark:border-sky-400/25 hover:text-white dark:hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {visible.map((task) => (
          <div
            key={task.id}
            className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-400 dark:text-slate-400 mb-2">
                <span>{task.category}</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#059669] dark:text-emerald-400">
                  {task.active ? 'Active' : 'Paused'}
                </span>
              </div>
              <h2 className="font-display text-lg font-bold text-white dark:text-white">
                {task.title}
              </h2>
              <p className="text-sm text-slate-300 dark:text-slate-300 mt-2 leading-relaxed">
                {task.shortDesc}
              </p>
              <ol className="mt-4 space-y-1.5 text-xs text-slate-300 dark:text-slate-300 list-decimal list-inside">
                {task.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
            <div className="mt-5 pt-4 border-t border-sky-400/20 dark:border-sky-400/20 flex items-center justify-between gap-3">
              <span className="font-mono-nums text-sm font-bold text-[#0D9488] dark:text-teal-400">
                {task.rewardLabel}
              </span>
              <button
                type="button"
                onClick={() => {
                  const mappedId = TASK_TO_SERVICE_ID[task.code];
                  if (mappedId && onOpenServiceGuide) {
                    onOpenServiceGuide(mappedId);
                  } else if (isAuthenticated) {
                    onOpenDashboard();
                  } else {
                    onOpenAuth('signup');
                  }
                }}
                className="px-3.5 py-2 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
              >
                {isAuthenticated ? 'Open Task Directly' : 'Details & How It Works'}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface NoticesPageProps {
  notices: NoticeItem[];
  settings: AppSettings;
}

export const NoticesPage: React.FC<NoticesPageProps> = ({ notices, settings }) => {
  const [tab, setTab] = useState<'all' | 'whats_new' | 'notification' | 'app_update'>('all');
  const filtered = tab === 'all' ? notices : notices.filter((n) => n.category === tab);

  const labelFor = (c: NoticeItem['category']) =>
    c === 'whats_new' ? "What's New" : c === 'notification' ? 'Notification' : 'App Update';

  return (
    <div className="max-w-[1000px] mx-auto px-4 py-12 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-extrabold text-white dark:text-white tracking-tight">
          Official Notice Board &amp; App Updates
        </h1>
        <p className="text-sm text-slate-300 dark:text-slate-300 mt-1">
          Current release: {settings.appVersion} ({settings.versionDate}) · All announcements are updated directly by the portal desk.
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'all', label: 'All Notices' },
          { key: 'whats_new', label: "What's New" },
          { key: 'notification', label: 'Notifications' },
          { key: 'app_update', label: 'Version History' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
              tab === item.key
                ? 'bg-[#0F172A] text-white dark:bg-sky-600'
                : 'bg-[#060d1b] dark:bg-[#060d1b] text-slate-300 dark:text-slate-300 border border-sky-400/25 dark:border-sky-400/25'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
        {filtered.map((item) => (
          <article key={item.id} className="p-5 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 dark:text-slate-400">
              <span className="font-semibold text-white dark:text-white">
                {labelFor(item.category)}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-nums">{item.date}</span>
              {item.isNew && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#DC2626] dark:text-rose-400">New</span>
                </>
              )}
            </div>
            {item.title && (
              <h2 className="font-display text-base font-bold text-white dark:text-white">
                {item.title}
              </h2>
            )}
            <p className="text-sm text-slate-200 dark:text-slate-200 leading-relaxed">
              {item.message}
            </p>
          </article>
        ))}
      </div>
    </div>
  );
};

export const FaqPage: React.FC = () => {
  const [query, setQuery] = useState('');
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  const items = FAQ_ITEMS.filter(
    (item) =>
      item.q.toLowerCase().includes(query.toLowerCase()) ||
      item.a.toLowerCase().includes(query.toLowerCase()) ||
      item.category.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <div className="max-w-3xl mx-auto px-4 py-12 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-extrabold text-white dark:text-white tracking-tight">
          Frequently Asked Questions
        </h1>
        <p className="text-sm text-slate-300 dark:text-slate-300 mt-1">
          Quick answers about task approval, minimum withdrawal, referrals, and affiliate payouts.
        </p>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search questions (e.g. withdrawal, Gmail, affiliate)..."
          className="w-full h-11 pl-10 pr-4 rounded-md bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
        />
      </div>

      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg divide-y divide-[#E2E8F0] dark:divide-sky-400/15">
        {items.length === 0 ? (
          <p className="p-6 text-sm text-slate-400 dark:text-slate-400 text-center">
            No matching questions found.
          </p>
        ) : (
          items.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#030a17] dark:hover:bg-[#092646]/50 transition-colors"
                >
                  <div>
                    <span className="text-xs text-[#0D9488] dark:text-teal-400 font-semibold">
                      {item.category}
                    </span>
                    <p className="font-display text-sm sm:text-base font-bold text-white dark:text-white mt-0.5">
                      {item.q}
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>
                {isOpen && (
                  <p className="px-5 pb-4 text-sm text-slate-300 dark:text-slate-300 leading-relaxed">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

interface ContactPageProps {
  onSubmitMessage: (payload: { name: string; email: string; subject: string; message: string }) => void;
}

export const ContactPage: React.FC<ContactPageProps> = ({ onSubmitMessage }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;
    onSubmitMessage({
      name: name.trim(),
      email: email.trim(),
      subject: subject.trim() || 'General Inquiry',
      message: message.trim(),
    });
    setName('');
    setEmail('');
    setSubject('');
    setMessage('');
    setSubmitted(true);
  };

  return (
    <div className="max-w-4xl mx-auto px-4 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
      <div className="md:col-span-5 space-y-4">
        <h1 className="font-display text-3xl font-extrabold text-white dark:text-white tracking-tight">
          Contact Desk
        </h1>
        <p className="text-sm text-slate-300 dark:text-slate-300 leading-relaxed">
          Reach out for payout status queries, task verification questions, or account assistance.
        </p>
        <div className="pt-3 border-t border-sky-400/20 dark:border-sky-400/20 space-y-2 text-sm text-slate-200 dark:text-slate-200">
          <p>
            <strong className="text-white dark:text-white">Portal:</strong> OnlineEarning Official App
          </p>
          <p>
            <strong className="text-white dark:text-white">Email:</strong> onlineearning.cv@gmail.com
          </p>
          <p>
            <strong className="text-white dark:text-white">Response Time:</strong> Within 24 hours
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="md:col-span-7 bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-6 space-y-4"
      >
        {submitted && (
          <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-900/30 border border-emerald-200 dark:border-emerald-700/50 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            Your message has been logged with the OnlineEarning Contact Desk. We will reply within 24 hours.
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Full Name</span>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
              className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Email Address</span>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
            />
          </label>
        </div>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Subject</span>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Payout inquiry, task clarification..."
            className="w-full h-10 px-3 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-200 dark:text-slate-200">Message</span>
          <textarea
            required
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Describe your question clearly..."
            className="w-full px-3 py-2.5 rounded-md bg-[#030a17] dark:bg-[#030a17] border border-sky-400/25 dark:border-sky-400/25 text-sm text-white dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0D9488]"
          />
        </label>
        <button
          type="submit"
          className="px-5 py-2.5 rounded-md bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold transition-colors cursor-pointer"
        >
          Send Message
        </button>
      </form>
    </div>
  );
};

export const AboutPage: React.FC = () => (
  <div className="max-w-3xl mx-auto px-4 py-12 space-y-5">
    <h1 className="font-display text-3xl font-extrabold text-white dark:text-white tracking-tight">
      About OnlineEarning
    </h1>
    <p className="text-sm text-slate-200 dark:text-slate-200 leading-relaxed">
      OnlineEarning is a digital micro-task earning portal built for members who want clear task instructions, real-time submission tracking, and transparent payout rules.
    </p>
    <p className="text-sm text-slate-200 dark:text-slate-200 leading-relaxed">
      Members can participate in Fresh Gmail Account Creation, the Special Login 100-Box Daily Desk, WhatsApp viral sharing milestones, referral rewards, and the Creator Affiliate Program. Approved balances can be withdrawn starting at ₹100 via UPI, Bank Transfer, Amazon or Google Play vouchers, and prepaid Mobile Recharge.
    </p>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-4">
        <p className="font-mono-nums text-xl font-bold text-white dark:text-white">1,400+</p>
        <p className="text-xs text-slate-300 dark:text-slate-400 mt-0.5">Active members</p>
      </div>
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-4">
        <p className="font-mono-nums text-xl font-bold text-[#0D9488] dark:text-teal-400">4 Ways</p>
        <p className="text-xs text-slate-300 dark:text-slate-400 mt-0.5">UPI, Bank, Voucher, Recharge</p>
      </div>
      <div className="bg-[#060d1b] dark:bg-[#060d1b] border border-sky-400/25 dark:border-sky-400/25 rounded-lg p-4">
        <p className="font-mono-nums text-xl font-bold text-[#2563EB] dark:text-sky-400">24–48h</p>
        <p className="text-xs text-slate-300 dark:text-slate-400 mt-0.5">Typical verification cycle</p>
      </div>
    </div>
  </div>
);

export const LegalPage: React.FC<{ kind: 'privacy' | 'terms' }> = ({ kind }) => (
  <div className="max-w-3xl mx-auto px-4 py-12 space-y-5">
    <h1 className="font-display text-3xl font-extrabold text-white dark:text-white tracking-tight">
      {kind === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
    </h1>
    <p className="text-xs text-slate-400 dark:text-slate-400">Effective Date: 19 December 2026</p>
    <div className="space-y-4 text-sm text-slate-200 dark:text-slate-200 leading-relaxed">
      {kind === 'privacy' ? (
        <>
          <p>
            OnlineEarning respects member privacy and stores only the information required to track tasks, referral credits, support tickets, and withdrawal destinations securely in Firebase Cloud Firestore.
          </p>
          <p>
            Personal details such as email address, mobile number, UPI ID, and bank account info are isolated in restricted private profile documents accessible only to the account owner and verified portal administrators.
          </p>
          <p>
            Payment details such as UPI ID, bank account number, and IFSC code are never shared externally or sold to third parties.
          </p>
        </>
      ) : (
        <>
          <p>
            Members must submit accurate, original proof for every micro-task. Duplicate, edited, or fraudulent screenshots may lead to task rejection during verification.
          </p>
          <p>
            Minimum withdrawal threshold is ₹100 using fixed preset boxes (₹100, ₹200, ₹300, ₹500, ₹1,000). Manual amount entry is disabled to keep payout processing accurate.
          </p>
          <p>
            Referral bonuses are credited after the referred friend completes at least 2 verified tasks. Creator Affiliate access requires 6 verified Gmail tasks and 2 active referrals.
          </p>
        </>
      )}
    </div>
  </div>
);
