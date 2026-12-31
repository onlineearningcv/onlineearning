import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { createUniqueGatewayOrder, readDb, recheckOrderAgainstTransactions, writeDb } from './store.mjs';
import { pollGmailOnce } from './emailPoller.mjs';
import {
  BOT_BIND_BONUS_INR,
  cancelTelegramEmailTaskSession,
  getBindingByTelegramId,
  loginAndBindTelegramUser,
  normalizeBindCodeInput,
  performTelegramDailyCheckIn,
  redeemBindCodeInBot,
  sanitizeBotSubmissionForClient,
  startTelegramEmailTaskSession,
  validateAndSubmitTelegramEmailTask,
} from './telegramSecurity.mjs';

const TELEGRAM_API_BASE = 'https://api.telegram.org';

const DEFAULT_CHANNEL_URL = 'https://t.me/onlineearningdesk';
const DEFAULT_GROUP_URL = 'https://t.me/onlineearningcv';

const botRuntime = {
  mode: 'idle', // 'idle' | 'webhook' | 'polling'
  botInfo: null,
  webhookUrl: null,
  webhookSecret: null,
  lastError: null,
  lastSyncAt: null,
  pollingActive: false,
  pollingOffset: 0,
  pollingTimer: null,
};

/**
 * Normalize a t.me link, @username, or numeric -100... chat ID into a Telegram Bot API chat_id target.
 */
export function normalizeTelegramChatTarget(raw, fallback = DEFAULT_CHANNEL_URL) {
  const input = String(raw || fallback || '').trim();
  if (!input) return { chatId: '', joinUrl: '', isInviteLink: false, isValid: false };

  if (/^-?\d{5,20}$/.test(input)) {
    return {
      chatId: input,
      joinUrl: fallback && /^https?:\/\//i.test(fallback) ? fallback : '',
      isInviteLink: false,
      isValid: true,
    };
  }

  const cleanNoQuery = input.split(/[?#]/)[0].replace(/\/+$/, '');
  const tmeMatch = cleanNoQuery.match(/^(?:https?:\/\/)?(?:t\.me|telegram\.me|telegram\.dog)\/(.+)$/i);
  if (tmeMatch) {
    const slug = tmeMatch[1].trim();
    if (slug.startsWith('+') || slug.toLowerCase().startsWith('joinchat/')) {
      return {
        chatId: '',
        joinUrl: `https://t.me/${slug}`,
        isInviteLink: true,
        isValid: false,
      };
    }
    const handle = slug.split('/')[0].replace(/^@+/, '');
    if (!handle) return { chatId: '', joinUrl: '', isInviteLink: false, isValid: false };
    return {
      chatId: `@${handle}`,
      joinUrl: `https://t.me/${handle}`,
      isInviteLink: false,
      isValid: true,
    };
  }

  const handle = cleanNoQuery.replace(/^@+/, '');
  if (!handle) return { chatId: '', joinUrl: '', isInviteLink: false, isValid: false };
  return {
    chatId: `@${handle}`,
    joinUrl: `https://t.me/${handle}`,
    isInviteLink: false,
    isValid: true,
  };
}

export function isTelegramMemberStatusJoined(memberResult) {
  const status = String(memberResult?.status || '').toLowerCase();
  if (status === 'creator' || status === 'administrator' || status === 'member') {
    return true;
  }
  if (status === 'restricted') {
    return Boolean(memberResult?.is_member);
  }
  return false;
}

export function maskBotToken(token) {
  const clean = String(token || '').trim();
  if (!clean) return '';
  if (clean.length <= 12) return '***configured***';
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

export function deriveWebhookSecret(token, apiKey = process.env.API_KEY || 'oe-famapp-test-2026') {
  const envSecret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (envSecret) return envSecret.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (!token) return '';
  return crypto.createHash('sha256').update(`${apiKey}:${token}:oe-tg-hook`).digest('hex').slice(0, 32);
}

export function resolveTelegramRuntimeConfig(db = null) {
  const store = db || readDb();
  const saved = store.telegramConfig || {};
  const botToken = String(process.env.TELEGRAM_BOT_TOKEN || saved.botToken || '').trim();
  const channelUrl = String(
    saved.channelUrl || process.env.TELEGRAM_CHANNEL_ID || DEFAULT_CHANNEL_URL
  ).trim();
  const groupUrl = String(
    saved.groupUrl || process.env.TELEGRAM_GROUP_ID || DEFAULT_GROUP_URL
  ).trim();
  const requestedMode = String(saved.mode || process.env.TELEGRAM_BOT_MODE || 'auto').toLowerCase();
  const publicUrl = String(
    saved.publicUrl || process.env.PUBLIC_GATEWAY_URL || process.env.RENDER_EXTERNAL_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');
  return { botToken, channelUrl, groupUrl, requestedMode, publicUrl };
}

export async function callTelegramApi(token, method, payload = null, fetchImpl = globalThis.fetch) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return { ok: false, errorCode: 400, description: 'Telegram bot token not configured' };
  }
  const url = `${TELEGRAM_API_BASE}/bot${cleanToken}/${method}`;
  const options = payload
    ? {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    : { method: 'GET' };

  try {
    const res = await fetchImpl(url, {
      ...options,
      ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? { signal: AbortSignal.timeout(15000) }
        : {}),
    });
    const data = await res.json().catch(() => null);
    if (!data || !data.ok) {
      return {
        ok: false,
        errorCode: data?.error_code || res.status || 500,
        description: data?.description || `HTTP ${res.status}`,
      };
    }
    return { ok: true, result: data.result };
  } catch (err) {
    return {
      ok: false,
      errorCode: 503,
      description: err?.message || 'Telegram network request failed',
    };
  }
}

export async function inspectSingleChat({
  token,
  chatInput,
  fallbackUrl,
  label,
  botId = null,
  fetchImpl = globalThis.fetch,
}) {
  const target = normalizeTelegramChatTarget(chatInput, fallbackUrl);
  if (target.isInviteLink || !target.isValid) {
    return {
      label,
      chatId: null,
      joinUrl: target.joinUrl || fallbackUrl,
      reachable: false,
      botStatus: 'unknown',
      botIsAdmin: false,
      error:
        'Private +invite link ko direct verify nahi kiya ja sakta — numeric Chat ID (-100...) ya public @username use karein.',
    };
  }

  const chatRes = await callTelegramApi(token, 'getChat', { chat_id: target.chatId }, fetchImpl);
  if (!chatRes.ok) {
    return {
      label,
      chatId: target.chatId,
      joinUrl: target.joinUrl,
      reachable: false,
      botStatus: 'unknown',
      botIsAdmin: false,
      error: chatRes.description,
    };
  }

  const chat = chatRes.result;
  let botStatus = 'unknown';
  let botIsAdmin = false;
  let adminHint = null;

  if (botId) {
    const botMember = await callTelegramApi(
      token,
      'getChatMember',
      { chat_id: chat.id || target.chatId, user_id: Number(botId) },
      fetchImpl
    );
    if (botMember.ok) {
      botStatus = String(botMember.result?.status || 'unknown');
      botIsAdmin = botStatus === 'administrator' || botStatus === 'creator';
      if (!botIsAdmin) {
        adminHint =
          chat.type === 'channel'
            ? `Bot ko ${label} (@${chat.username || chat.id}) me Admin banana zaroori hai!`
            : `Bot abhi ${label} me "${botStatus}" hai — add karke Admin bana dein for 100% reliability.`;
      }
    } else {
      botStatus = 'not_admin_or_not_added';
      adminHint = `Bot ko ${label} me Add + Admin banayein (${botMember.description}).`;
    }
  }

  return {
    label,
    chatId: String(chat.id),
    username: chat.username || null,
    title: chat.title || label,
    type: chat.type || null,
    joinUrl: chat.username ? `https://t.me/${chat.username}` : target.joinUrl,
    reachable: true,
    botStatus,
    botIsAdmin,
    error: adminHint,
  };
}

export async function checkSingleMembership({
  token,
  chatInput,
  fallbackUrl,
  label,
  telegramUserId,
  botId = null,
  fetchImpl = globalThis.fetch,
}) {
  const chatDiag = await inspectSingleChat({
    token,
    chatInput,
    fallbackUrl,
    label,
    botId,
    fetchImpl,
  });

  if (!chatDiag.reachable || !chatDiag.chatId) {
    return {
      ...chatDiag,
      joined: false,
      memberStatus: 'unreachable',
      botNeedsAdmin: true,
    };
  }

  const memRes = await callTelegramApi(
    token,
    'getChatMember',
    { chat_id: chatDiag.chatId, user_id: Number(telegramUserId) },
    fetchImpl
  );

  if (!memRes.ok) {
    const desc = String(memRes.description || 'Verification failed');
    const needsAdmin =
      /member list is inaccessible|not enough rights|bot was kicked|chat not found|have no rights/i.test(desc) ||
      !chatDiag.botIsAdmin;
    const userInvalid = /user not found|USER_ID_INVALID/i.test(desc);
    return {
      ...chatDiag,
      joined: false,
      memberStatus: userInvalid ? 'not_started_or_invalid_id' : 'error',
      botNeedsAdmin: Boolean(needsAdmin && !userInvalid),
      error: userInvalid
        ? 'Telegram User ID galat hai ya user ne abhi bot par /start nahi kiya.'
        : needsAdmin
          ? `Bot ko ${label} me Admin banayein (${desc})`
          : desc,
    };
  }

  const memberStatus = String(memRes.result?.status || 'left');
  const joined = isTelegramMemberStatusJoined(memRes.result);
  return {
    ...chatDiag,
    joined,
    memberStatus,
    botNeedsAdmin: false,
    error: joined ? null : `User ne abhi ${label} join nahi kiya (status: ${memberStatus}).`,
  };
}

function resolveTelegramUserIdInput(db, rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return { userId: null, resolvedFrom: null };
  if (/^\d{4,15}$/.test(raw)) {
    return { userId: raw, resolvedFrom: 'numeric_id' };
  }
  const cleanHandle = raw.replace(/^@+/, '').toLowerCase();
  const match = (db.telegramTesters || []).find(
    (t) => String(t.username || '').replace(/^@+/, '').toLowerCase() === cleanHandle
  );
  if (match?.userId) {
    return { userId: String(match.userId), resolvedFrom: `username:@${cleanHandle}`, username: match.username };
  }
  return { userId: null, resolvedFrom: null };
}

export async function verifyUserJoinedBoth({
  db,
  token,
  telegramUserId,
  channelInput = '',
  groupInput = '',
  botId = null,
  fetchImpl = globalThis.fetch,
}) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    return { ok: false, code: 400, error: 'Telegram Bot Token configure nahi hai.' };
  }

  const resolved = resolveTelegramUserIdInput(db, telegramUserId);
  if (!resolved.userId) {
    return {
      ok: false,
      code: 400,
      error:
        'Numeric Telegram User ID daalein (jaise 123456789) ya user pehle Telegram Bot par /start bheje taaki @username lookup ho sake.',
    };
  }

  let effectiveBotId = botId || botRuntime.botInfo?.id || null;
  if (!effectiveBotId) {
    const me = await callTelegramApi(cleanToken, 'getMe', null, fetchImpl);
    if (me.ok && me.result?.id) {
      effectiveBotId = me.result.id;
      if (token === resolveTelegramRuntimeConfig(db).botToken) {
        botRuntime.botInfo = me.result;
      }
    }
  }

  const cfg = resolveTelegramRuntimeConfig(db);
  const [channel, group] = await Promise.all([
    checkSingleMembership({
      token: cleanToken,
      chatInput: channelInput || cfg.channelUrl,
      fallbackUrl: DEFAULT_CHANNEL_URL,
      label: 'Channel',
      telegramUserId: resolved.userId,
      botId: effectiveBotId,
      fetchImpl,
    }),
    checkSingleMembership({
      token: cleanToken,
      chatInput: groupInput || cfg.groupUrl,
      fallbackUrl: DEFAULT_GROUP_URL,
      label: 'Group',
      telegramUserId: resolved.userId,
      botId: effectiveBotId,
      fetchImpl,
    }),
  ]);

  const bothJoined = Boolean(channel.joined && group.joined);
  const checkedAt = new Date().toISOString();

  const knownTester = (db.telegramTesters || []).find((t) => String(t.userId) === resolved.userId);
  if (!Array.isArray(db.telegramVerifyLogs)) db.telegramVerifyLogs = [];
  db.telegramVerifyLogs.unshift({
    id: `TGV_${Date.now()}_${Math.floor(Math.random() * 900 + 100)}`,
    telegramUserId: resolved.userId,
    username: knownTester?.username || resolved.username || null,
    bothJoined,
    channelJoined: Boolean(channel.joined),
    channelStatus: channel.memberStatus,
    groupJoined: Boolean(group.joined),
    groupStatus: group.memberStatus,
    checkedAt,
  });
  if (db.telegramVerifyLogs.length > 50) {
    db.telegramVerifyLogs = db.telegramVerifyLogs.slice(0, 50);
  }

  return {
    ok: true,
    telegramUserId: resolved.userId,
    username: knownTester?.username || resolved.username || null,
    resolvedFrom: resolved.resolvedFrom,
    bothJoined,
    channel,
    group,
    bot: botRuntime.botInfo
      ? { id: botRuntime.botInfo.id, username: botRuntime.botInfo.username, firstName: botRuntime.botInfo.first_name }
      : null,
    checkedAt,
  };
}

export function recordTelegramTester(db, fromUser, verifyState = null) {
  if (!fromUser || !fromUser.id) return null;
  if (!Array.isArray(db.telegramTesters)) db.telegramTesters = [];
  const userId = String(fromUser.id);
  const idx = db.telegramTesters.findIndex((t) => String(t.userId) === userId);
  const prev = idx >= 0 ? db.telegramTesters[idx] : {};
  const nowIso = new Date().toISOString();
  const entry = {
    ...prev,
    userId,
    username: fromUser.username ? String(fromUser.username) : prev.username || '',
    firstName: fromUser.first_name ? String(fromUser.first_name) : prev.firstName || '',
    lastName: fromUser.last_name ? String(fromUser.last_name) : prev.lastName || '',
    lastSeenAt: nowIso,
    ...(verifyState && verifyState.bothJoined === true
      ? { verifiedBoth: true, verifiedAt: prev.verifiedAt || nowIso }
      : {}),
    ...(verifyState && verifyState.bothJoined === false ? { verifiedBoth: false } : {}),
    ...(verifyState && 'pendingBindCode' in verifyState
      ? {
          pendingBindCode: verifyState.pendingBindCode || null,
          pendingBindSetAtMs: verifyState.pendingBindCode ? Date.now() : null,
        }
      : {}),
    ...(verifyState && 'awaitingLogin' in verifyState
      ? { awaitingLogin: Boolean(verifyState.awaitingLogin) }
      : {}),
  };
  if (idx >= 0) {
    db.telegramTesters[idx] = entry;
  } else {
    db.telegramTesters.unshift(entry);
  }
  if (db.telegramTesters.length > 100) {
    db.telegramTesters = db.telegramTesters.slice(0, 100);
  }
  return entry;
}

function buildJoinButtons({ channelUrl, groupUrl, hasPendingCode = false }) {
  const row1 = [];
  if (channelUrl) row1.push({ text: '📢 Join Channel', url: channelUrl });
  if (groupUrl) row1.push({ text: '👥 Join Group', url: groupUrl });
  return {
    inline_keyboard: [
      ...(row1.length > 0 ? [row1] : []),
      [
        {
          text: hasPendingCode
            ? '✅ Verify & Auto-Claim ₹5 Bonus'
            : '✅ Verify Joined (Channel + Group)',
          callback_data: 'verify_both',
        },
      ],
    ],
  };
}

const DEFAULT_MINI_APP_BASE = 'https://onlineearning-portal.onrender.com';

function resolveMiniAppUrl(cfg = null) {
  const base = String(
    cfg?.publicUrl || process.env.PUBLIC_GATEWAY_URL || process.env.RENDER_EXTERNAL_URL || DEFAULT_MINI_APP_BASE
  )
    .trim()
    .replace(/\/+$/, '');
  return `${base}/tg-app`;
}

function buildPostVerifyKeyboard(binding, _cfg = null) {
  if (!binding) {
    return {
      inline_keyboard: [
        [{ text: '🔐 Login Website Account (Auto-Bind +₹5)', callback_data: 'tg_login_prompt' }],
        [{ text: '🚀 Join Bot from Website (Get /bind Code)', url: 'https://onlineearning.cv/dashboard' }],
        [{ text: '✅ My Verification Status', callback_data: 'tg_my_status' }],
      ],
    };
  }
  return {
    inline_keyboard: [
      [
        { text: '📧 Register an Account', callback_data: 'tg_email_task' },
        { text: '💳 My Accounts', callback_data: 'tg_my_accounts_0' },
      ],
      [
        { text: '💰 Balance', callback_data: 'tg_balance' },
        { text: '📣 Referrals', callback_data: 'tg_referrals' },
      ],
      [
        { text: '🎁 Rewards & Check-In (+₹5)', callback_data: 'tg_rewards' },
        { text: '📲 Receive Payment QR', callback_data: 'tg_payment_receive' },
      ],
      [
        { text: '⚙️ Settings', callback_data: 'tg_settings' },
        { text: '❓ Help', callback_data: 'tg_help' },
      ],
    ],
  };
}

function buildPaymentPresetKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '💳 ₹15', callback_data: 'tg_pay_amt_15' },
        { text: '💳 ₹25 (1 Gmail)', callback_data: 'tg_pay_amt_25' },
      ],
      [
        { text: '💳 ₹50 (2 Gmails)', callback_data: 'tg_pay_amt_50' },
        { text: '💳 ₹100 (4 Gmails)', callback_data: 'tg_pay_amt_100' },
      ],
      [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }],
    ],
  };
}

function buildBotOrderKeyboard(order) {
  return {
    inline_keyboard: [
      [{ text: '🔄 Check Payment Status', callback_data: `tg_pay_check_${order.orderId}` }],
      [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }],
    ],
  };
}

async function sendTelegramQrPhoto(token, { chatId, order, title = '📲 FamPay UPI Payment QR', fetchImpl = globalThis.fetch }) {
  const caption = formatBotOrderHtml(order, title);
  const replyMarkup = buildBotOrderKeyboard(order);
  try {
    const pngBuffer = await QRCode.toBuffer(order.upiLink, {
      width: 440,
      margin: 2,
      color: { dark: '#072654', light: '#ffffff' },
    });
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('parse_mode', 'HTML');
    form.append('caption', caption);
    form.append('reply_markup', JSON.stringify(replyMarkup));
    form.append('photo', new Blob([pngBuffer], { type: 'image/png' }), `${order.orderId}.png`);

    const cleanToken = String(token || '').trim();
    const res = await fetchImpl(`${TELEGRAM_API_BASE}/bot${cleanToken}/sendPhoto`, {
      method: 'POST',
      body: form,
      ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout
        ? { signal: AbortSignal.timeout(15000) }
        : {}),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      return { ok: true, result: data.result, method: 'sendPhoto' };
    }
  } catch {
    // Fallback to sendMessage below if image upload fails transiently
  }
  const msgRes = await callTelegramApi(
    token,
    'sendMessage',
    {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: caption,
      reply_markup: replyMarkup,
    },
    fetchImpl
  );
  return { ...msgRes, method: 'sendMessage' };
}

function formatBotOrderHtml(order, title = '📲 FamPay UPI Payment QR') {
  const upiId = process.env.UPI_ID || '8544253547@fam';
  const merchant = process.env.MERCHANT_NAME || 'Sunny121521';
  return [
    `<b>${escapeHtml(title)}</b>`,
    '',
    `💵 <b>Pay Exact Amount:</b> <code>₹${Number(order.amount || 0).toFixed(2)}</code>`,
    `💳 <b>FamPay UPI ID:</b> <code>${escapeHtml(upiId)}</code>`,
    `👤 <b>Payee:</b> ${escapeHtml(merchant)}`,
    `🧾 <b>Order ID:</b> <code>${escapeHtml(order.orderId)}</code>`,
    `⏳ <b>Valid Window:</b> 2 minutes (auto-verify + late re-check)`,
    '',
    `<blockquote>1. Upari UPI ID ya Scannable QR par exact <b>₹${Number(order.amount || 0).toFixed(2)}</b> pay karein.\n2. Pay karne ke baad niche <b>🔄 Check Payment Status</b> dabayein.\n3. Agar UTR verify karna ho to bhejein:\n<code>/utr ${escapeHtml(order.orderId)} 12DIGITUTR</code></blockquote>`,
  ].join('\n');
}

function buildStreakBar(days) {
  const total = 10;
  const filled = Math.min(total, Math.max(0, Math.round((Number(days || 0) / 30) * total)));
  return '🟦'.repeat(filled) + '⬜'.repeat(total - filled);
}

function formatBindSuccessHtml(binding) {
  const bonus = Number(binding?.bonusAmount || BOT_BIND_BONUS_INR);
  return [
    `🎊✨ <b>CONGRATULATIONS! ACCOUNT BOUND + ₹${bonus} UNLOCKED!</b> ✨🎊`,
    '',
    '<blockquote>💎 <b>Auto-Bind &amp; ₹5 Instant Collection Complete</b>\nWebsite Wallet me aapka <b>₹' +
      bonus +
      '.00</b> bonus automatic credit/sync ho jayega!</blockquote>',
    '',
    `👤 <b>Account:</b> <code>${escapeHtml(binding.email || binding.uid)}</code>`,
    `🆔 <b>App ID:</b> <code>${escapeHtml(binding.appId || 'OE')}</code>`,
    `🤖 <b>Telegram ID:</b> <code>${escapeHtml(binding.telegramUserId)}</code>`,
    `🛡️ <b>Security Lock:</b> Permanent 1-to-1 Lock (1 User = 1 Bind)`,
    '',
    '🔥 <b>Bot Menu Unlocked (2 Exclusive Tasks):</b>',
    '• 📅 <b>Daily Check-In</b> — 30-Day Streak badhayein',
    '• 📧 <b>Email (Gmail) Task</b> — Guided profile se ₹14+ earn karein',
  ].join('\n');
}

function formatBotVerifyText(res, fromUser, { wasAlreadyVerified = false, binding = null } = {}) {
  const name = escapeHtml(fromUser?.first_name || 'Member');
  const handle = fromUser?.username ? `@${escapeHtml(fromUser.username)}` : 'No username';
  const chLine = res.channel?.joined
    ? `✅ <b>Channel (${escapeHtml(res.channel?.title || 'Official')}):</b> Joined (${escapeHtml(res.channel?.memberStatus)})`
    : res.channel?.botNeedsAdmin
      ? `⚠️ <b>Channel:</b> ${escapeHtml(res.channel?.error)}`
      : `❌ <b>Channel (${escapeHtml(res.channel?.title || 'Official')}):</b> Not Joined (${escapeHtml(res.channel?.memberStatus)})`;
  const gpLine = res.group?.joined
    ? `✅ <b>Group (${escapeHtml(res.group?.title || 'Support')}):</b> Joined (${escapeHtml(res.group?.memberStatus)})`
    : res.group?.botNeedsAdmin
      ? `⚠️ <b>Group:</b> ${escapeHtml(res.group?.error)}`
      : `❌ <b>Group (${escapeHtml(res.group?.title || 'Support')}):</b> Not Joined (${escapeHtml(res.group?.memberStatus)})`;

  if (!res.bothJoined) {
    return [
      `🛡️ <b>OnlineEarning Join Verification</b>`,
      `👤 <b>Member:</b> ${name} (${handle})`,
      `🆔 <b>Telegram ID:</b> <code>${escapeHtml(res.telegramUserId)}</code>`,
      '',
      chLine,
      gpLine,
      '',
      '⏳ <b>INCOMPLETE!</b> Dono (Channel + Group) join karke dubara Verify dabaiye — <b>+₹5 Bonus</b> wait kar raha hai!',
    ].join('\n');
  }

  const head = wasAlreadyVerified
    ? '🌟 <b>✅ Already Verified!</b> Aap Channel aur Group dono pehle hi join &amp; verify kar chuke hain.'
    : '🎉 <b>VERIFIED!</b> Channel aur Group DONO join confirmed!';

  const nextStep = binding
    ? `<blockquote>🔒 <b>Bound Account:</b> <code>${escapeHtml(binding.email || binding.uid)}</code> (${escapeHtml(binding.appId || 'OE')})\n💰 <b>₹${Number(binding.bonusAmount || BOT_BIND_BONUS_INR)} Bind Bonus:</b> ${binding.bonusStatus === 'Credited' ? 'Credited to Wallet ✅' : 'Auto-Collecting to Wallet ⚡'}</blockquote>\nNiche buttons se <b>📅 Daily Check-In</b> ya <b>📧 Email Task</b> shuru karein!`
    : `<blockquote>🎁 <b>Get ₹${BOT_BIND_BONUS_INR} Instant Bonus!</b>\nOnlineEarning Website Dashboard par <b>"🚀 Join Bot &amp; Claim ₹5"</b> button dabaiye — automatic bind &amp; ₹${BOT_BIND_BONUS_INR} collect ho jayega!</blockquote>`;

  return [
    head,
    `🆔 <b>Telegram ID:</b> <code>${escapeHtml(res.telegramUserId)}</code> (${handle})`,
    chLine,
    gpLine,
    '',
    nextStep,
  ].join('\n');
}

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatEmailTaskHtml(session, justCreated = true) {
  const waitLeft = Math.max(0, 60 - Math.floor((Date.now() - Number(session.startedAtMs || 0)) / 1000));
  const waitNote =
    waitLeft > 0
      ? `⏳ <b>Security Timer (${waitLeft}s left):</b> Upar diya exact data use karke Gmail banayein, fir <b>✅ Done</b> dabayein.`
      : '✅ <b>Security Timer Complete!</b> Ab aap <b>✅ Done (Submit)</b> button daba sakte hain.';

  const parts = String(session.fullName || 'Member User').trim().split(/\s+/);
  const firstName = parts[0] || 'Member';
  const lastName = parts.slice(1).join(' ') || 'Kumar';

  return [
    `<b>📧 Register Account (Fresh Gmail Task)</b>`,
    `💰 <b>Get from ₹14 to ₹35</b> (Pending Admin Review)`,
    justCreated ? '<blockquote>Tap any field below to copy cleanly (Dotless Gmail + Strong Password):</blockquote>' : '<blockquote>Active Gmail profile:</blockquote>',
    '',
    `👤 First Name : <code>${escapeHtml(firstName)}</code>`,
    `👥 Last Name  : <code>${escapeHtml(lastName)}</code>`,
    `✉️ Gmail ID   : <code>${escapeHtml(session.suggestedEmail)}</code>`,
    `🎂 DOB (2000) : <code>${escapeHtml(session.dob)}</code>`,
    `🔑 Password   : <code>${escapeHtml(session.password)}</code>`,
    '',
    `⚠️ <b>Be sure to use the specified data, otherwise the account will not be paid.</b>`,
    waitNote,
    '<i>🛡️ Verified on Done (max 4 tries before 15-min pause). Temp credentials delete after submit.</i>',
  ].join('\n');
}

async function clearStaleJoinMarkupIfNeeded(token, cq, fetchImpl) {
  if (!cq?.message?.message_id || cq?.message?.chat?.type !== 'private') return;
  await callTelegramApi(
    token,
    'editMessageReplyMarkup',
    {
      chat_id: cq.message.chat.id,
      message_id: cq.message.message_id,
      reply_markup: { inline_keyboard: [] },
    },
    fetchImpl
  ).catch(() => {});
}

export async function handleTelegramUpdate(
  update,
  /** @type {{ db?: any, token?: string | null, fetchImpl?: typeof globalThis.fetch }} */
  { db = null, token = null, fetchImpl = globalThis.fetch } = {}
) {
  if (!update || typeof update !== 'object') return { ok: true, ignored: true };
  const activeDb = db || readDb();
  const cfg = resolveTelegramRuntimeConfig(activeDb);
  const activeToken = String(token || cfg.botToken || '').trim();
  if (!activeToken) return { ok: false, error: 'Missing bot token' };

  const chTarget = normalizeTelegramChatTarget(cfg.channelUrl, DEFAULT_CHANNEL_URL);
  const gpTarget = normalizeTelegramChatTarget(cfg.groupUrl, DEFAULT_GROUP_URL);
  const joinKeyboard = buildJoinButtons({
    channelUrl: chTarget.joinUrl || DEFAULT_CHANNEL_URL,
    groupUrl: gpTarget.joinUrl || DEFAULT_GROUP_URL,
  });

  if (update.message) {
    const msg = update.message;
    const fromUser = msg.from;
    const chatId = msg.chat?.id;
    const isPrivateChat = msg.chat?.type === 'private';
    const text = String(msg.text || '').trim();
    // Never post verification prompts/receipts inside groups/channels or respond to service events
    if (!chatId || !fromUser || fromUser.is_bot || !isPrivateChat || !text) {
      return { ok: true, ignored: true, reason: isPrivateChat ? 'non_text_or_bot' : 'non_private_chat' };
    }

    const prevTester = (activeDb.telegramTesters || []).find((t) => String(t.userId) === String(fromUser.id));
    const wasAlreadyVerified = Boolean(prevTester?.verifiedBoth);
    recordTelegramTester(activeDb, fromUser);

    const cmdToken = text.split(/\s+/)[0].split('@')[0].toLowerCase();
    const argStr = text.slice(text.split(/\s+/)[0].length).trim();

    if (cmdToken === '/id') {
      if (!db) writeDb(activeDb);
      const binding = getBindingByTelegramId(activeDb, fromUser.id);
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          text: `Your Telegram User ID: ${fromUser.id}\nUsername: ${fromUser.username ? '@' + fromUser.username : 'Not set'}\nStatus: ${wasAlreadyVerified ? '✅ Already Verified' : 'Pending Join Verification'}${binding ? `\n🔒 Bound Account: ${binding.email || binding.uid}` : ''}`,
          reply_markup: wasAlreadyVerified ? buildPostVerifyKeyboard(binding) : joinKeyboard,
        },
        fetchImpl
      );
      return { ok: true, handled: 'id_command' };
    }

    if (/^\/(spin|withdraw|special|whatsapp|image)/i.test(cmdToken)) {
      if (!db) writeDb(activeDb);
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          text: '⚠️ Security Policy: Telegram Bot par Daily Check-In, Register Gmail, My Accounts, Balance/Withdraw, Referrals, Buyer Upgrade, aur Payment Receive tools available hain. Web extras ke liye OnlineEarning Website open karein.',
          reply_markup: wasAlreadyVerified
            ? buildPostVerifyKeyboard(getBindingByTelegramId(activeDb, fromUser.id))
            : joinKeyboard,
        },
        fetchImpl
      );
      return { ok: true, handled: 'disallowed_task_blocked' };
    }

    // Re-check live membership cleanly on interactive commands
    const verifyRes = await verifyUserJoinedBoth({
      db: activeDb,
      token: activeToken,
      telegramUserId: String(fromUser.id),
      channelInput: cfg.channelUrl,
      groupInput: cfg.groupUrl,
      fetchImpl,
    });
    recordTelegramTester(activeDb, fromUser, { bothJoined: Boolean(verifyRes.ok && verifyRes.bothJoined) });
    const binding = getBindingByTelegramId(activeDb, fromUser.id);

    // Direct First-Time Login (/login email password OR reply after clicking Login button) -> Permanent Auto-Bind!
    const isInteractiveLoginReply =
      !text.startsWith('/') && Boolean(prevTester?.awaitingLogin) && text.includes('@');
    if (cmdToken === '/login' || isInteractiveLoginReply) {
      const loginPayload = cmdToken === '/login' ? argStr : text;
      const loginTokens = loginPayload.trim().split(/[\s\r\n]+/).filter(Boolean);
      const hasCreds = loginTokens.length >= 2 && loginTokens[0].includes('@');

      if (hasCreds && msg.message_id) {
        void callTelegramApi(
          activeToken,
          'deleteMessage',
          { chat_id: chatId, message_id: msg.message_id },
          fetchImpl
        ).catch(() => {});
      }

      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'login_needs_verify' };
      }

      if (binding && !hasCreds) {
        recordTelegramTester(activeDb, fromUser, { awaitingLogin: false });
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: chatId,
            parse_mode: 'HTML',
            text: `🔒 <b>Already Permanently Linked!</b>\n👤 <b>Account:</b> <code>${escapeHtml(binding.email || binding.uid)}</code>\n🛡️ Ek baar bind hone par Telegram Bot kabhi logout nahi hota — is TG ID par permanent access hai.`,
            reply_markup: buildPostVerifyKeyboard(binding, cfg),
          },
          fetchImpl
        );
        return { ok: true, handled: 'login_already_bound', binding };
      }

      if (!hasCreds) {
        recordTelegramTester(activeDb, fromUser, { awaitingLogin: true });
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: chatId,
            parse_mode: 'HTML',
            text: [
              `🔐 <b>First-Time Login = Permanent Auto-Bind (+₹${BOT_BIND_BONUS_INR} Bonus)</b>`,
              '',
              'Apna OnlineEarning Website <b>Email</b> aur <b>Password</b> ek message me bhejein:',
              `<code>/login your@gmail.com YourPassword</code>`,
              '<i>(Ya sirf email aur password space dekar bhejein)</i>',
              '',
              `<blockquote>🛡️ <b>Security:</b> Bhejte hi aapka password message chat se delete ho jayega aur ek baar bind hone ke baad kabhi logout nahi hoga!</blockquote>`,
            ].join('\n'),
          },
          fetchImpl
        );
        return { ok: true, handled: 'login_prompt' };
      }

      const [loginEmail, ...restPass] = loginTokens;
      const loginPass = restPass.join(' ');
      const loginRes = await loginAndBindTelegramUser(activeDb, {
        email: loginEmail,
        password: loginPass,
        fromUser,
        bothJoined: Boolean(verifyRes.ok && verifyRes.bothJoined),
        fetchImpl,
      });
      recordTelegramTester(activeDb, fromUser, { awaitingLogin: false, pendingBindCode: null });
      if (!db) writeDb(activeDb);

      if (loginRes.ok && loginRes.binding) {
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: chatId,
            parse_mode: 'HTML',
            text: loginRes.alreadyBound
              ? `🔒 <b>Welcome Back! Permanent Access Active</b>\n👤 <b>Account:</b> <code>${escapeHtml(loginRes.binding.email || loginRes.binding.uid)}</code>`
              : formatBindSuccessHtml(loginRes.binding),
            reply_markup: buildPostVerifyKeyboard(loginRes.binding, cfg),
          },
          fetchImpl
        );
        return { ok: true, handled: 'login_bind_success', binding: loginRes.binding };
      }

      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: loginRes.error || '❌ Login failed.',
          reply_markup: buildPostVerifyKeyboard(loginRes.binding || binding, cfg),
        },
        fetchImpl
      );
      return { ok: true, handled: 'login_bind_failed', error: loginRes.error };
    }

    // Handle /bind OEBIND-... or shorthand /bind 67A9-EA72 or deep-link /start OEBIND-...
    const startArgNorm = cmdToken === '/start' && argStr ? normalizeBindCodeInput(argStr) : '';
    const possibleCode =
      cmdToken === '/bind'
        ? normalizeBindCodeInput(argStr)
        : /^OEBIND-/i.test(startArgNorm)
          ? startArgNorm
          : '';
    if (cmdToken === '/bind' || possibleCode) {
      if (!verifyRes.bothJoined) {
        if (possibleCode && /^OEBIND-/i.test(possibleCode)) {
          recordTelegramTester(activeDb, fromUser, { pendingBindCode: possibleCode.trim().toUpperCase() });
        }
        if (!db) writeDb(activeDb);
        const pendingWelcome = [
          `🚀✨ <b>Welcome to OnlineEarning Bot (+₹${BOT_BIND_BONUS_INR} Bonus)!</b>`,
          '',
          possibleCode
            ? `🔐 <b>Auto-Bind Code Reserved:</b> <code>${escapeHtml(possibleCode.toUpperCase())}</code>`
            : '',
          `<blockquote>1️⃣ Niche <b>📢 Join Channel</b> dabakar Channel join karein\n2️⃣ Niche <b>👥 Join Group</b> dabakar Group join karein\n3️⃣ Fir <b>✅ Verify &amp; Auto-Claim ₹${BOT_BIND_BONUS_INR} Bonus</b> dabaiye!</blockquote>`,
          `🆔 Your Telegram ID: <code>${fromUser.id}</code>`,
        ]
          .filter(Boolean)
          .join('\n');
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: chatId,
            parse_mode: 'HTML',
            text: pendingWelcome,
            reply_markup: buildJoinButtons({
              channelUrl: chTarget.joinUrl || DEFAULT_CHANNEL_URL,
              groupUrl: gpTarget.joinUrl || DEFAULT_GROUP_URL,
              hasPendingCode: Boolean(possibleCode),
            }),
          },
          fetchImpl
        );
        return { ok: true, handled: 'bind_needs_verify' };
      }
      const bindRes = redeemBindCodeInBot(activeDb, {
        rawCode: possibleCode,
        fromUser,
        bothJoined: Boolean(verifyRes.ok && verifyRes.bothJoined),
      });
      if (bindRes.ok) {
        recordTelegramTester(activeDb, fromUser, { pendingBindCode: null });
      }
      if (!db) writeDb(activeDb);
      if (bindRes.ok) {
        const b = bindRes.binding;
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: chatId,
            parse_mode: 'HTML',
            text: formatBindSuccessHtml(b),
            reply_markup: buildPostVerifyKeyboard(b),
          },
          fetchImpl
        );
        return { ok: true, handled: 'bind_success', binding: b };
      }
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: escapeHtml(bindRes.error || 'Bind fail hua.'),
          reply_markup: verifyRes.bothJoined ? buildPostVerifyKeyboard(binding) : joinKeyboard,
        },
        fetchImpl
      );
      return { ok: true, handled: 'bind_rejected', bindError: bindRes.error };
    }

    if (cmdToken === '/checkin' || cmdToken === '/streak') {
      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'checkin_needs_verify' };
      }
      const chk = performTelegramDailyCheckIn(activeDb, { telegramUserId: fromUser.id, binding });
      if (!db) writeDb(activeDb);
      const replyTxt = !chk.ok
        ? escapeHtml(chk.error)
        : chk.alreadyCheckedToday
          ? `✅ <b>Aaj ka Daily Check-In pehle hi complete hai!</b>\n🔥 <b>Streak:</b> Day <b>${chk.streak.currentStreak}/30</b> (Best: ${chk.streak.longestStreak})\n${buildStreakBar(chk.streak.currentStreak)}`
          : `🎉🔥 <b>Daily Check-In Complete via Bot!</b>\n🔥 <b>Streak:</b> Day <b>${chk.streak.currentStreak}/30</b> (Best: ${chk.streak.longestStreak})\n${buildStreakBar(chk.streak.currentStreak)}\n<i>Website Dashboard par automatically sync ho gaya hai!</i>`;
      await callTelegramApi(
        activeToken,
        'sendMessage',
        { chat_id: chatId, parse_mode: 'HTML', text: replyTxt, reply_markup: buildPostVerifyKeyboard(binding) },
        fetchImpl
      );
      return { ok: true, handled: 'checkin_command', checkIn: chk };
    }

    if (cmdToken === '/gmail' || cmdToken === '/email') {
      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'gmail_needs_verify' };
      }
      const ses = startTelegramEmailTaskSession(activeDb, { telegramUserId: fromUser.id, binding });
      if (!db) writeDb(activeDb);
      if (!ses.ok) {
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: escapeHtml(ses.error), reply_markup: buildPostVerifyKeyboard(binding) },
          fetchImpl
        );
        return { ok: true, handled: 'gmail_needs_bind' };
      }
      const sentPrompt = await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: formatEmailTaskHtml(ses.session, !ses.reused),
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Done', callback_data: 'tg_email_submit' },
                { text: '🚫 Cancel', callback_data: 'tg_email_cancel' },
              ],
              [
                { text: '🔄 New Identity', callback_data: 'tg_email_new' },
                { text: '❓ How to create account?', callback_data: 'tg_faq_gmail' },
              ],
              [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }],
            ],
          },
        },
        fetchImpl
      );
      if (sentPrompt?.result?.message_id) {
        ses.session.promptMessageId = sentPrompt.result.message_id;
        if (!db) writeDb(activeDb);
      }
      return { ok: true, handled: 'gmail_command' };
    }

    if (cmdToken === '/submit_gmail' || cmdToken === '/submit') {
      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'submit_gmail_needs_verify' };
      }
      const subRes = await validateAndSubmitTelegramEmailTask(activeDb, {
        telegramUserId: fromUser.id,
        binding,
        customEmail: argStr,
        fetchImpl,
      });
      if (!db) writeDb(activeDb);
      if (subRes.ok && subRes.promptMessageId) {
        void callTelegramApi(
          activeToken,
          'deleteMessage',
          { chat_id: chatId, message_id: subRes.promptMessageId },
          fetchImpl
        ).catch(() => {});
      }
      const replyTxt = subRes.ok
        ? `✅ <b>Email Task Submitted Successfully!</b>\n🆔 <b>ID:</b> <code>${escapeHtml(subRes.submission.id)}</code>\n✉️ <b>Gmail:</b> <code>${escapeHtml(subRes.submission.submittedEmail)}</code>\n💰 <b>Reward:</b> ₹${subRes.submission.amount} (Pending Admin Verification)\n<i>🔒 Temporary credentials deleted from session &amp; chat for security.</i>`
        : escapeHtml(subRes.error);
      await callTelegramApi(
        activeToken,
        'sendMessage',
        { chat_id: chatId, parse_mode: 'HTML', text: replyTxt, reply_markup: buildPostVerifyKeyboard(binding, cfg) },
        fetchImpl
      );
      return { ok: true, handled: 'submit_gmail_command', subRes };
    }

    if (cmdToken === '/menu') {
      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'menu_needs_verify' };
      }
      if (!db) writeDb(activeDb);
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: binding
            ? `👇 <b>Choose an option from the menu below:</b>\n\n<blockquote>🆔 <b>App ID:</b> <code>${escapeHtml(binding.appId || 'OE')}</code> • 🔒 1-to-1 Lock Active</blockquote>`
            : formatBotVerifyText(verifyRes, fromUser, { wasAlreadyVerified, binding }),
          reply_markup: buildPostVerifyKeyboard(binding, cfg),
        },
        fetchImpl
      );
      return { ok: true, handled: 'menu_command' };
    }

    if (cmdToken === '/buyer') {
      if (!db) writeDb(activeDb);
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: '🛍️ <b>Buyer Option Paused</b>\nTelegram Bot par Buyer option abhi temporary band rakha gaya hai.',
          reply_markup: verifyRes.bothJoined ? buildPostVerifyKeyboard(binding, cfg) : joinKeyboard,
        },
        fetchImpl
      );
      return { ok: true, handled: 'buyer_paused' };
    }

    if (cmdToken === '/receive' || cmdToken === '/pay') {
      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'pay_needs_verify' };
      }
      if (!argStr) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: chatId,
            parse_mode: 'HTML',
            text: `📲 <b>Receive Payment QR (FamPay UPI)</b>\n\nKoi preset amount chunein ya custom amount ke liye bhejein: <code>/receive 150</code>`,
            reply_markup: buildPaymentPresetKeyboard(),
          },
          fetchImpl
        );
        return { ok: true, handled: 'receive_presets' };
      }
      const amt = Number(argStr);
      if (!Number.isFinite(amt) || amt < 1 || amt > 50000) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: '⚠️ Valid amount ₹1 se ₹50,000 ke beech bhejein. Example: <code>/receive 25</code>' },
          fetchImpl
        );
        return { ok: true, handled: 'receive_invalid_amount' };
      }
      const orderRes = createUniqueGatewayOrder(activeDb, {
        amount: amt,
        note: 'Telegram Bot Payment Receive',
        deviceId: `TG_${fromUser.id}`,
        metadata: {
          purpose: 'payment_receive',
          channel: 'telegram_bot',
          telegramUserId: String(fromUser.id),
          userId: binding?.uid || '',
        },
      });
      if (!orderRes.error && !db) writeDb(activeDb);
      if (orderRes.error) {
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: escapeHtml(orderRes.error), reply_markup: buildPostVerifyKeyboard(binding, cfg) },
          fetchImpl
        );
      } else {
        await sendTelegramQrPhoto(activeToken, {
          chatId,
          order: orderRes.order,
          title: `📲 Receive ₹${amt} FamPay UPI QR`,
          fetchImpl,
        });
      }
      return { ok: true, handled: 'receive_order_created', order: orderRes.order };
    }

    if (cmdToken === '/utr') {
      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'utr_needs_verify' };
      }
      const [rawOrderId, rawUtr] = argStr.split(/\s+/);
      if (!rawOrderId || !rawUtr) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: chatId, parse_mode: 'HTML', text: '⚠️ Format: <code>/utr FAM_XXXXXXXX 123456789012</code>' },
          fetchImpl
        );
        return { ok: true, handled: 'utr_bad_format' };
      }
      if (!db && process.env.GMAIL_APP_PASSWORD) {
        try {
          await pollGmailOnce({
            user: process.env.GMAIL_USER || 'sunnykumar121521@gmail.com',
            pass: String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim(),
            expiryMinutes: 2,
            forceRescan: false,
          });
        } catch {
          // continue cleanly
        }
      }
      const chkRes = recheckOrderAgainstTransactions(activeDb, {
        orderId: rawOrderId.trim().toUpperCase(),
        utrHint: rawUtr.trim(),
      });
      if (!db) writeDb(activeDb);
      const replyHtml = chkRes.paid
        ? `✅ <b>Payment Verified &amp; Confirmed!</b>\n🧾 <b>Order:</b> <code>${escapeHtml(chkRes.order.orderId)}</code>\n💰 <b>Amount:</b> ₹${Number(chkRes.order.amount).toFixed(2)}\n🔑 <b>UTR:</b> <code>${escapeHtml(chkRes.order.claimedUtr || rawUtr)}</code>`
        : chkRes.fraud
          ? `🚨 <b>UTR Verification Blocked:</b> ${escapeHtml(chkRes.error)}`
          : `⏳ <b>Status:</b> ${escapeHtml(chkRes.error || chkRes.order?.status || 'Abhi payment detect nahi hua. 10-15 sec me dubara check karein.')}`;
      await callTelegramApi(
        activeToken,
        'sendMessage',
        { chat_id: chatId, parse_mode: 'HTML', text: replyHtml, reply_markup: buildPostVerifyKeyboard(binding, cfg) },
        fetchImpl
      );
      return { ok: true, handled: 'utr_checked', paid: Boolean(chkRes.paid) };
    }

    if (cmdToken === '/verify' || cmdToken === '/check' || cmdToken === '/status') {
      // Auto-redeem reserved pending bind code if user just joined both chats!
      const freshTester = (activeDb.telegramTesters || []).find((t) => String(t.userId) === String(fromUser.id));
      if (verifyRes.ok && verifyRes.bothJoined && !binding && freshTester?.pendingBindCode) {
        const autoBind = redeemBindCodeInBot(activeDb, {
          rawCode: freshTester.pendingBindCode,
          fromUser,
          bothJoined: true,
        });
        if (autoBind.ok) {
          recordTelegramTester(activeDb, fromUser, { pendingBindCode: null });
          if (!db) writeDb(activeDb);
          await callTelegramApi(
            activeToken,
            'sendMessage',
            {
              chat_id: chatId,
              parse_mode: 'HTML',
              text: formatBindSuccessHtml(autoBind.binding),
              reply_markup: buildPostVerifyKeyboard(autoBind.binding),
            },
            fetchImpl
          );
          return { ok: true, handled: 'auto_bind_on_verify', binding: autoBind.binding };
        }
      }
      if (!db) writeDb(activeDb);
      const replyText = verifyRes.ok
        ? formatBotVerifyText(verifyRes, fromUser, { wasAlreadyVerified, binding })
        : `Error: ${escapeHtml(verifyRes.error)}`;
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: replyText,
          reply_markup: verifyRes.bothJoined ? buildPostVerifyKeyboard(binding) : joinKeyboard,
        },
        fetchImpl
      );
      return { ok: true, handled: 'verify_command', verifyRes };
    }

    // Default /start (or message) flow
    if (!db) writeDb(activeDb);
    if (verifyRes.ok && verifyRes.bothJoined) {
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          parse_mode: 'HTML',
          text: formatBotVerifyText(verifyRes, fromUser, { wasAlreadyVerified, binding }),
          reply_markup: buildPostVerifyKeyboard(binding),
        },
        fetchImpl
      );
      return { ok: true, handled: 'start_already_verified', wasAlreadyVerified };
    }

    const welcomeText = [
      `🚀 <b>OnlineEarning Official Bot (+₹${BOT_BIND_BONUS_INR} Instant Bonus)</b>`,
      `🆔 <b>Your Telegram ID:</b> <code>${fromUser.id}</code>${fromUser.username ? ` (@${escapeHtml(fromUser.username)})` : ''}`,
      '',
      `<blockquote>1️⃣ Niche <b>📢 Join Channel</b> par click karke Channel join karein\n2️⃣ Niche <b>👥 Join Group</b> par click karke Group join karein\n3️⃣ Fir <b>✅ Verify Joined (Channel + Group)</b> button dabaiye!</blockquote>`,
    ].join('\n');

    await callTelegramApi(
      activeToken,
      'sendMessage',
      { chat_id: chatId, parse_mode: 'HTML', text: welcomeText, reply_markup: joinKeyboard },
      fetchImpl
    );
    return { ok: true, handled: 'start_or_message' };
  }

  if (update.callback_query) {
    const cq = update.callback_query;
    const fromUser = cq.from;
    const data = String(cq.data || '').trim();
    const isPrivateMsg = cq.message?.chat?.type === 'private';

    const prevTester = fromUser
      ? (activeDb.telegramTesters || []).find((t) => String(t.userId) === String(fromUser.id))
      : null;
    const wasAlreadyVerified = Boolean(prevTester?.verifiedBoth);
    if (fromUser) recordTelegramTester(activeDb, fromUser);

    if (data === 'verify_both' && fromUser) {
      const verifyRes = await verifyUserJoinedBoth({
        db: activeDb,
        token: activeToken,
        telegramUserId: String(fromUser.id),
        channelInput: cfg.channelUrl,
        groupInput: cfg.groupUrl,
        fetchImpl,
      });
      recordTelegramTester(activeDb, fromUser, { bothJoined: Boolean(verifyRes.ok && verifyRes.bothJoined) });
      let binding = getBindingByTelegramId(activeDb, fromUser.id);

      // Auto-redeem reserved pending bind code from Join Bot deep link + unlock ₹5!
      let autoBoundRes = null;
      const testerAfter = (activeDb.telegramTesters || []).find((t) => String(t.userId) === String(fromUser.id));
      if (verifyRes.ok && verifyRes.bothJoined && !binding && testerAfter?.pendingBindCode) {
        autoBoundRes = redeemBindCodeInBot(activeDb, {
          rawCode: testerAfter.pendingBindCode,
          fromUser,
          bothJoined: true,
        });
        if (autoBoundRes.ok) {
          binding = autoBoundRes.binding;
          recordTelegramTester(activeDb, fromUser, { pendingBindCode: null });
        }
      }
      if (!db) writeDb(activeDb);

      const needsAdminAlert = Boolean(
        verifyRes.ok &&
          !verifyRes.bothJoined &&
          (verifyRes.channel?.botNeedsAdmin || verifyRes.group?.botNeedsAdmin)
      );

      await callTelegramApi(
        activeToken,
        'answerCallbackQuery',
        {
          callback_query_id: cq.id,
          text: autoBoundRes?.ok
            ? `🎉 Verified & Auto-Bound! +₹${BOT_BIND_BONUS_INR} Bonus Unlocked!`
            : verifyRes.ok
              ? verifyRes.bothJoined
                ? wasAlreadyVerified
                  ? '✅ Already Verified! Aap dono pehle hi join kar chuke hain.'
                  : '🎉 Verified! Channel & Group dono join confirmed!'
                : needsAdminAlert
                  ? '⚠️ Bot ko Channel/Group me Admin banana baaki hai!'
                  : '❌ Channel ya Group abhi join nahi hai!'
              : verifyRes.error || 'Error',
          show_alert: Boolean(verifyRes.ok && (!verifyRes.bothJoined || wasAlreadyVerified || autoBoundRes?.ok)),
        },
        fetchImpl
      );

      if (verifyRes.ok && verifyRes.bothJoined) {
        await clearStaleJoinMarkupIfNeeded(activeToken, cq, fetchImpl);
      }

      // Strictly deliver messages ONLY in Private DM (fromUser.id), never into a group
      if (isPrivateMsg && fromUser.id) {
        const replyText = autoBoundRes?.ok
          ? formatBindSuccessHtml(autoBoundRes.binding)
          : verifyRes.ok
            ? formatBotVerifyText(verifyRes, fromUser, { wasAlreadyVerified, binding })
            : `Error: ${escapeHtml(verifyRes.error)}`;
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: replyText,
            reply_markup: verifyRes.ok && verifyRes.bothJoined ? buildPostVerifyKeyboard(binding) : joinKeyboard,
          },
          fetchImpl
        );
      }
      return {
        ok: true,
        handled: autoBoundRes?.ok ? 'callback_verify_auto_bind' : 'callback_verify_both',
        verifyRes,
        wasAlreadyVerified,
        binding: autoBoundRes?.binding || binding,
      };
    }

    if (fromUser && isPrivateMsg) {
      const verifyRes = await verifyUserJoinedBoth({
        db: activeDb,
        token: activeToken,
        telegramUserId: String(fromUser.id),
        channelInput: cfg.channelUrl,
        groupInput: cfg.groupUrl,
        fetchImpl,
      });
      recordTelegramTester(activeDb, fromUser, { bothJoined: Boolean(verifyRes.ok && verifyRes.bothJoined) });
      const binding = getBindingByTelegramId(activeDb, fromUser.id);

      if (!verifyRes.bothJoined) {
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'answerCallbackQuery',
          { callback_query_id: cq.id, text: '❌ Pehle Channel aur Group dono join & verify karein!', show_alert: true },
          fetchImpl
        );
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: fromUser.id, parse_mode: 'HTML', text: formatBotVerifyText(verifyRes, fromUser), reply_markup: joinKeyboard },
          fetchImpl
        );
        return { ok: true, handled: 'callback_needs_verify' };
      }

      if (data === 'tg_login_prompt') {
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        if (binding) {
          recordTelegramTester(activeDb, fromUser, { awaitingLogin: false });
          if (!db) writeDb(activeDb);
          await callTelegramApi(
            activeToken,
            'sendMessage',
            {
              chat_id: fromUser.id,
              parse_mode: 'HTML',
              text: `🔒 <b>Already Permanently Connected!</b>\n👤 <code>${escapeHtml(binding.email || binding.uid)}</code>\nIs Telegram ID par permanent access hai — kabhi logout nahi hota.`,
              reply_markup: buildPostVerifyKeyboard(binding, cfg),
            },
            fetchImpl
          );
          return { ok: true, handled: 'callback_login_already_bound' };
        }
        recordTelegramTester(activeDb, fromUser, { awaitingLogin: true });
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `🔐 <b>Login with Website Email &amp; Password</b>`,
              '',
              'Apna Website <b>Email</b> aur <b>Password</b> niche reply me bhejein:',
              `<code>your@gmail.com YourPassword</code>`,
              '',
              `<blockquote>✨ Pehli baar login karte hi aapka Telegram +₹${BOT_BIND_BONUS_INR} Bonus ke saath permanent link ho jayega aur password message chat se automatic delete ho jayega!</blockquote>`,
            ].join('\n'),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_login_prompt' };
      }

      if (data === 'tg_bind_help') {
        if (!db) writeDb(activeDb);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: binding
              ? formatBindSuccessHtml(binding)
              : `🔗 <b>Auto-Bind + ₹${BOT_BIND_BONUS_INR} Bonus:</b>\n1. OnlineEarning Website Dashboard open karein\n2. <b>"🚀 Join Bot &amp; Claim ₹${BOT_BIND_BONUS_INR}"</b> button dabayein — automatic bind ho jayega!`,
            reply_markup: buildPostVerifyKeyboard(binding),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_bind_help' };
      }

      if (data === 'tg_my_status') {
        if (!db) writeDb(activeDb);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: formatBotVerifyText(verifyRes, fromUser, { wasAlreadyVerified: true, binding }),
            reply_markup: buildPostVerifyKeyboard(binding),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_my_status' };
      }

      if (data === 'tg_daily_checkin') {
        const chk = performTelegramDailyCheckIn(activeDb, { telegramUserId: fromUser.id, binding });
        if (!db) writeDb(activeDb);
        await callTelegramApi(
          activeToken,
          'answerCallbackQuery',
          {
            callback_query_id: cq.id,
            text: !chk.ok
              ? chk.error
              : chk.alreadyCheckedToday
                ? `Already checked in today (Day ${chk.streak.currentStreak})`
                : `🔥 Check-In Done! Day ${chk.streak.currentStreak}/30`,
            show_alert: !chk.ok || chk.alreadyCheckedToday,
          },
          fetchImpl
        );
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: !chk.ok
              ? escapeHtml(chk.error)
              : chk.alreadyCheckedToday
                ? `✅ <b>Aaj ka Daily Check-In pehle hi ho chuka hai!</b>\n🔥 <b>Streak:</b> Day <b>${chk.streak.currentStreak}/30</b>\n${buildStreakBar(chk.streak.currentStreak)}`
                : `🎉🔥 <b>Daily Check-In Complete via Bot!</b>\n🔥 <b>Current 30-Day Streak:</b> Day <b>${chk.streak.currentStreak}/30</b> (Best: ${chk.streak.longestStreak})\n${buildStreakBar(chk.streak.currentStreak)}`,
            reply_markup: buildPostVerifyKeyboard(binding),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_daily_checkin', checkIn: chk };
      }

      if (data === 'tg_email_task' || data === 'tg_email_new') {
        const ses = startTelegramEmailTaskSession(activeDb, {
          telegramUserId: fromUser.id,
          binding,
          forceNew: data === 'tg_email_new',
        });
        if (!db) writeDb(activeDb);
        if (!ses.ok) {
          await callTelegramApi(
            activeToken,
            'answerCallbackQuery',
            { callback_query_id: cq.id, text: ses.error, show_alert: true },
            fetchImpl
          );
          await callTelegramApi(
            activeToken,
            'sendMessage',
            { chat_id: fromUser.id, text: ses.error, reply_markup: buildPostVerifyKeyboard(binding) },
            fetchImpl
          );
          return { ok: true, handled: 'callback_email_needs_bind' };
        }
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        const sentPrompt = await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: formatEmailTaskHtml(ses.session, data === 'tg_email_new' || !ses.reused),
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ Done', callback_data: 'tg_email_submit' },
                  { text: '🚫 Cancel', callback_data: 'tg_email_cancel' },
                ],
                [
                  { text: '🔄 New Identity', callback_data: 'tg_email_new' },
                  { text: '❓ How to create account?', callback_data: 'tg_faq_gmail' },
                ],
                [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }],
              ],
            },
          },
          fetchImpl
        );
        if (sentPrompt?.result?.message_id) {
          ses.session.promptMessageId = sentPrompt.result.message_id;
          if (!db) writeDb(activeDb);
        }
        return { ok: true, handled: data };
      }

      if (data === 'tg_email_cancel') {
        if (binding?.uid) {
          const cancelRes = cancelTelegramEmailTaskSession(activeDb, { telegramUserId: fromUser.id, uid: binding.uid });
          if (!db) writeDb(activeDb);
          for (const msgId of cancelRes.deletedPromptIds || []) {
            void callTelegramApi(
              activeToken,
              'deleteMessage',
              { chat_id: fromUser.id, message_id: msgId },
              fetchImpl
            ).catch(() => {});
          }
        }
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id, text: 'Task cancelled.' }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: '🚫 <b>Gmail Task Cancelled.</b>\nNiche menu se koi aur option chunein:',
            reply_markup: buildPostVerifyKeyboard(binding, cfg),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_email_cancel' };
      }

      if (data.startsWith('tg_my_accounts_')) {
        const page = Math.max(0, Number(data.replace('tg_my_accounts_', '')) || 0);
        const allSubs = (activeDb.telegramEmailSubmissions || []).filter((s) =>
          binding?.uid ? String(s.uid) === String(binding.uid) : String(s.telegramUserId) === String(fromUser.id)
        );
        const perPage = 5;
        const totalPages = Math.max(1, Math.ceil(allSubs.length / perPage));
        const safePage = Math.min(page, totalPages - 1);
        const slice = allSubs.slice(safePage * perPage, safePage * perPage + perPage);
        const listLines =
          slice.length === 0
            ? ['<i>Abhi tak bot se koi Gmail account submit nahi hua hai.</i>']
            : slice.map((s) => {
                const dot = s.status === 'Approved' ? '🟢' : s.status === 'Rejected' ? '🔴' : '🟡';
                return `${dot} <code>${escapeHtml(s.submittedEmail)}</code>\n   <i>${escapeHtml(s.status)} • ₹${s.amount} • ${escapeHtml(String(s.createdAt || '').slice(0, 10))}</i>`;
              });

        const navRow = [];
        if (safePage > 0) navRow.push({ text: '⬅️ Prev', callback_data: `tg_my_accounts_${safePage - 1}` });
        navRow.push({ text: `${safePage + 1}/${totalPages}`, callback_data: 'tg_noop' });
        if (safePage + 1 < totalPages) navRow.push({ text: 'Next ➡️', callback_data: `tg_my_accounts_${safePage + 1}` });

        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [`👥 <b>My Accounts (Submitted Gmails)</b>`, `You have <b>${allSubs.length}</b> bot Gmail submissions:`, '', ...listLines].join('\n'),
            reply_markup: {
              inline_keyboard: [navRow, [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }]],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_my_accounts' };
      }

      if (data === 'tg_menu') {
        if (!db) writeDb(activeDb);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: binding
              ? `👇 <b>Choose an option from the menu below:</b>\n\n<blockquote>🆔 <b>App ID:</b> <code>${escapeHtml(binding.appId || 'OE')}</code> • 🔒 Verified 1-to-1 Lock</blockquote>`
              : formatBotVerifyText(verifyRes, fromUser, { wasAlreadyVerified, binding }),
            reply_markup: buildPostVerifyKeyboard(binding, cfg),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_menu' };
      }

      if (data === 'tg_rewards') {
        const streakProfile = binding?.uid
          ? (activeDb.streakProfiles || []).find((s) => String(s.uid) === String(binding.uid))
          : null;
        const streakDays = Number(streakProfile?.currentStreak || 0);
        const longestDays = Number(streakProfile?.longestStreak || streakDays);
        if (!db) writeDb(activeDb);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `🎁 <b>Rewards &amp; 30-Day Activity Streak</b>`,
              '',
              `• 🎉 <b>TG Bot Auto-Bind Bonus:</b> ₹${BOT_BIND_BONUS_INR} (${binding?.bonusStatus === 'Credited' ? 'Credited ✅' : 'Auto-Sync ⚡'})`,
              `• 🔥 <b>Current 30-Day Streak:</b> Day <b>${streakDays}/30</b> (Best: ${longestDays})`,
              `${buildStreakBar(streakDays)}`,
              `• 🎡 <b>Spin &amp; Win:</b> 3 Free Spins + 1 Spin per valid referral (20 referrals unlocks ₹100 Spin Rewards)`,
            ].join('\n'),
            reply_markup: {
              inline_keyboard: [
                [{ text: '📅 Daily Check-In Today', callback_data: 'tg_daily_checkin' }],
                [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }],
              ],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_rewards' };
      }

      if (data === 'tg_settings') {
        if (!db) writeDb(activeDb);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `⚙️ <b>Account Settings &amp; Security Status</b>`,
              '',
              `👤 <b>Email:</b> <code>${escapeHtml(binding?.email || 'Not bound')}</code>`,
              `🆔 <b>App ID:</b> <code>${escapeHtml(binding?.appId || 'N/A')}</code>`,
              `🤖 <b>Telegram ID:</b> <code>${escapeHtml(fromUser.id)}</code>`,
              `🛡️ <b>Security Lock:</b> ${binding ? 'Permanent 1-to-1 Lock Active' : 'Unbound'}`,
              `🏦 <b>Withdraw Method:</b> Verified Indian Bank Account Only (25% Tax Reserve)`,
            ].join('\n'),
            reply_markup: {
              inline_keyboard: [
                [{ text: '✅ Refresh Verification Status', callback_data: 'tg_my_status' }],
                [{ text: '⬅️ Back to Menu', callback_data: 'tg_menu' }],
              ],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_settings' };
      }

      if (data === 'tg_balance') {
        const mySubs = (activeDb.telegramEmailSubmissions || []).filter((s) =>
          binding?.uid ? String(s.uid) === String(binding.uid) : false
        );
        const approvedAmt = mySubs.filter((s) => s.status === 'Approved').reduce((a, b) => a + Number(b.amount || 0), 0);
        const pendingAmt = mySubs.filter((s) => s.status === 'Pending').reduce((a, b) => a + Number(b.amount || 0), 0);
        const miniUrl = resolveMiniAppUrl(cfg);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `💼 <b>Balance</b>`,
              '',
              `✅ <b>Bot Approved + Bind Bonus:</b> ₹${approvedAmt + (binding?.bonusStatus === 'Credited' ? BOT_BIND_BONUS_INR : 0)}`,
              `⏳ <b>On hold:</b> ₹${pendingAmt} (${mySubs.filter((s) => s.status === 'Pending').length} pending accounts)`,
              '',
              `<blockquote>ℹ️ Hold is temporary. After the Gmail resting period and moderation approval, it moves to your Available Wallet balance.</blockquote>`,
            ].join('\n'),
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '💸 Withdraw', web_app: { url: miniUrl } },
                  { text: '📜 Balance History', callback_data: 'tg_balance_history' },
                ],
                [{ text: '⬅️ Back', callback_data: 'tg_menu' }],
              ],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_balance' };
      }

      if (data === 'tg_balance_history') {
        const mySubs = (activeDb.telegramEmailSubmissions || []).filter((s) =>
          binding?.uid ? String(s.uid) === String(binding.uid) : String(s.telegramUserId) === String(fromUser.id)
        );
        const miniUrl = resolveMiniAppUrl(cfg);
        const lines = mySubs.slice(0, 8).map((s) => {
          const icon = s.status === 'Approved' ? '🟢' : s.status === 'Rejected' ? '🔴' : '🟡';
          return `${icon} <b>₹${s.amount}</b> · <code>${escapeHtml(s.submittedEmail)}</code> (${escapeHtml(s.status)})`;
        });
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `📜 <b>Balance History</b>`,
              `🎁 <b>+₹${BOT_BIND_BONUS_INR} Bind Bonus:</b> ${binding?.bonusStatus === 'Credited' ? 'Credited ✅' : 'Pending Sync ⚡'}`,
              '',
              ...(lines.length ? lines : ['<i>Abhi tak bot balance history empty hai.</i>']),
            ].join('\n'),
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '💸 Withdraw', web_app: { url: miniUrl } },
                  { text: '⬅️ Back', callback_data: 'tg_balance' },
                ],
              ],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_balance_history' };
      }

      if (data === 'tg_referrals') {
        const refLink = binding?.uid
          ? `https://onlineearning.cv/?ref=${encodeURIComponent(binding.uid)}`
          : 'https://onlineearning.cv';
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `👑 <b>My Referrals &amp; Spin Rewards</b>`,
              '',
              `<blockquote>📣 <b>How it works</b>\nShare your invite link below! Har verified friend joining par:\n• <b>₹2 Referral Bonus</b> (3-Level Admin Tree verify ke baad withdrawable)\n• <b>+1 Extra Spin</b> (20 valid referrals = <b>₹100 Spin Rewards</b> collection!)</blockquote>`,
              '',
              `🔗 <b>Your Invite Link:</b>\n<code>${escapeHtml(refLink)}</code>`,
            ].join('\n'),
            reply_markup: {
              inline_keyboard: [
                [{ text: '📤 Share Invite Link', switch_inline_query: `Join OnlineEarning & earn with me: ${refLink}` }],
                [{ text: '⬅️ Back', callback_data: 'tg_menu' }],
              ],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_referrals' };
      }

      if (data === 'tg_buyer_store' || data === 'tg_buyer_create_fee') {
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: '🛍️ <b>Buyer Option Paused</b>\nTelegram Bot par Buyer option abhi temporary band rakha gaya hai.',
            reply_markup: buildPostVerifyKeyboard(binding, cfg),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_buyer_paused' };
      }

      if (data.startsWith('tg_pay_amt_')) {
        const rawAmt = Number(data.replace('tg_pay_amt_', ''));
        const amt = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 25;
        const orderRes = createUniqueGatewayOrder(activeDb, {
          amount: amt,
          note: 'Telegram Bot Payment Receive',
          deviceId: `TG_${fromUser.id}`,
          metadata: {
            purpose: 'payment_receive',
            channel: 'telegram_bot',
            telegramUserId: String(fromUser.id),
            userId: binding?.uid || '',
          },
        });
        if (!orderRes.error && !db) writeDb(activeDb);
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        if (orderRes.error) {
          await callTelegramApi(
            activeToken,
            'sendMessage',
            { chat_id: fromUser.id, parse_mode: 'HTML', text: escapeHtml(orderRes.error), reply_markup: buildPostVerifyKeyboard(binding, cfg) },
            fetchImpl
          );
        } else {
          await sendTelegramQrPhoto(activeToken, {
            chatId: fromUser.id,
            order: orderRes.order,
            title: `📲 Receive ₹${amt} FamPay UPI QR`,
            fetchImpl,
          });
        }
        return { ok: true, handled: 'callback_receive_order', order: orderRes.order };
      }

      if (data === 'tg_payment_receive') {
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: [
              `💳 <b>Receive Payment (FamPay UPI QR)</b>`,
              '',
              `<blockquote>Live unique-paise UPI QR order banayein (2-minute auto-verify + late re-check).\nCustom amount ke liye type karein: <code>/receive 150</code></blockquote>`,
            ].join('\n'),
            reply_markup: buildPaymentPresetKeyboard(),
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_payment_receive' };
      }

      if (data.startsWith('tg_pay_check_')) {
        const orderId = data.replace('tg_pay_check_', '').trim().toUpperCase();
        if (!db && process.env.GMAIL_APP_PASSWORD) {
          try {
            await pollGmailOnce({
              user: process.env.GMAIL_USER || 'sunnykumar121521@gmail.com',
              pass: String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim(),
              expiryMinutes: 2,
              forceRescan: false,
            });
          } catch {
            // ignore IMAP transient error
          }
        }
        const checkDb = db || readDb();
        const chkRes = recheckOrderAgainstTransactions(checkDb, { orderId, utrHint: '' });
        if (!db) writeDb(checkDb);
        const orderStatus = chkRes.order?.status || 'UNKNOWN';
        const alertText = chkRes.paid
          ? `✅ PAID ₹${Number(chkRes.order?.amount || 0).toFixed(2)}!`
          : `Status: ${orderStatus} (Use /utr ${orderId} <UTR> if already paid)`;
        await callTelegramApi(
          activeToken,
          'answerCallbackQuery',
          { callback_query_id: cq.id, text: alertText.slice(0, 180), show_alert: true },
          fetchImpl
        );
        if (chkRes.paid) {
          await callTelegramApi(
            activeToken,
            'sendMessage',
            {
              chat_id: fromUser.id,
              parse_mode: 'HTML',
              text: `✅ <b>Payment Confirmed!</b>\n🧾 <b>Order ID:</b> <code>${escapeHtml(orderId)}</code>\n💰 <b>Amount:</b> ₹${Number(chkRes.order?.amount || 0).toFixed(2)}\n🔑 <b>UTR:</b> <code>${escapeHtml(chkRes.order?.claimedUtr || 'AUTO')}</code>`,
              reply_markup: buildPostVerifyKeyboard(binding, cfg),
            },
            fetchImpl
          );
        }
        return { ok: true, handled: 'callback_payment_check', paid: Boolean(chkRes.paid), status: orderStatus };
      }

      if (data === 'tg_help' || data.startsWith('tg_faq_')) {
        const faqAnswers = {
          tg_faq_hold: '⏳ <b>What is a hold?</b>\nNayi Gmail submission pehle Pending/Hold me rehti hai. Admin moderation verify hone par balance turant Available wallet me aa jata hai.',
          tg_faq_sms: '📱 <b>How to avoid SMS confirmation?</b>\nHar baar diya gaya fresh name, DOB (2000), aur strong password clean IP/network par (bina VPN ke) register karein.',
          tg_faq_unavail: '❗ <b>Why is my account unavailable?</b>\nDuplicate Gmail, VPN use, ya 60s security timer se pehle submit karne par account hold/review me jata hai.',
          tg_faq_gmail: '📧 <b>How can I avoid blocking my Gmail?</b>\nReal clean device/IP par register karein, diye gaye exact details copy karein, aur 60s wait ke baad Done dabayein.',
          tg_faq_max: '👥 <b>How many Gmail accounts can I register?</b>\nClean device & network par aap rozana naye guided Gmail tasks kar sakte hain bina duplicate submit kiye.',
          tg_faq_ref: '🎁 <b>How does the referral program work?</b>\nPer verified friend: ₹2 Referral Bonus + 1 Extra Spin! 20 valid referrals par ₹100 Spin Rewards collect kar sakte hain!',
        };
        const faqKey = data !== 'tg_help' ? data : '';
        await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
        await callTelegramApi(
          activeToken,
          'sendMessage',
          {
            chat_id: fromUser.id,
            parse_mode: 'HTML',
            text: faqAnswers[faqKey] || '❓ <b>Most Common Questions</b>\nNiche koi bhi sawaal chunein:',
            reply_markup: {
              inline_keyboard: [
                [{ text: '❓ What is a hold?', callback_data: 'tg_faq_hold' }],
                [{ text: '🛡️ How to avoid SMS confirmation?', callback_data: 'tg_faq_sms' }],
                [{ text: '❗ Why is my account unavailable?', callback_data: 'tg_faq_unavail' }],
                [{ text: '📧 How can I avoid blocking my Gmail?', callback_data: 'tg_faq_gmail' }],
                [{ text: '👥 How many Gmail accounts can I register?', callback_data: 'tg_faq_max' }],
                [{ text: '🎁 How does the referral program work?', callback_data: 'tg_faq_ref' }],
                [
                  { text: '🎧 Support', url: gpTarget.joinUrl || DEFAULT_GROUP_URL },
                  { text: '📢 Project news', url: chTarget.joinUrl || DEFAULT_CHANNEL_URL },
                ],
                [{ text: '⬅️ Back', callback_data: 'tg_menu' }],
              ],
            },
          },
          fetchImpl
        );
        return { ok: true, handled: 'callback_help_faq' };
      }

      if (data === 'tg_email_submit') {
        // Immediate "🔄 Checking..." floating toast matching Image 1 while verifying email existence via API
        await callTelegramApi(
          activeToken,
          'answerCallbackQuery',
          {
            callback_query_id: cq.id,
            text: '🔄 Checking...',
          },
          fetchImpl
        );

        const subRes = await validateAndSubmitTelegramEmailTask(activeDb, {
          telegramUserId: fromUser.id,
          binding,
          fetchImpl,
        });
        if (!db) writeDb(activeDb);

        if (subRes.ok) {
          if (subRes.promptMessageId) {
            void callTelegramApi(
              activeToken,
              'deleteMessage',
              { chat_id: fromUser.id, message_id: subRes.promptMessageId },
              fetchImpl
            ).catch(() => {});
          }
          await callTelegramApi(
            activeToken,
            'sendMessage',
            {
              chat_id: fromUser.id,
              parse_mode: 'HTML',
              text: `🎉 <b>Email Task Submitted Successfully!</b>\n🆔 <b>ID:</b> <code>${escapeHtml(subRes.submission.id)}</code>\n✉️ <b>Gmail:</b> <code>${escapeHtml(subRes.submission.submittedEmail)}</code>\n💰 <b>Reward:</b> ₹${subRes.submission.amount} (Pending Admin Verification)\n\n<i>🔒 Temporary password &amp; personal fields deleted automatically for security.</i>`,
              reply_markup: buildPostVerifyKeyboard(binding, cfg),
            },
            fetchImpl
          );
        } else {
          await callTelegramApi(
            activeToken,
            'sendMessage',
            {
              chat_id: fromUser.id,
              parse_mode: 'HTML',
              text: escapeHtml(subRes.error),
              ...(subRes.paused ? { reply_markup: buildPostVerifyKeyboard(binding, cfg) } : {}),
            },
            fetchImpl
          );
        }
        return { ok: true, handled: 'callback_email_submit', subRes };
      }
    }

    if (!db) writeDb(activeDb);
    await callTelegramApi(activeToken, 'answerCallbackQuery', { callback_query_id: cq.id }, fetchImpl);
    return { ok: true, handled: 'callback_other' };
  }

  return { ok: true, ignored: true };
}

export function stopTelegramPolling() {
  botRuntime.pollingActive = false;
  if (botRuntime.pollingTimer) {
    clearTimeout(botRuntime.pollingTimer);
    botRuntime.pollingTimer = null;
  }
}

export async function pollTelegramOnce({ token = null, fetchImpl = globalThis.fetch } = {}) {
  const db = readDb();
  const cfg = resolveTelegramRuntimeConfig(db);
  const activeToken = String(token || cfg.botToken || '').trim();
  if (!activeToken) return { ok: false, processed: 0, error: 'Bot token missing' };

  const res = await callTelegramApi(
    activeToken,
    'getUpdates',
    {
      offset: botRuntime.pollingOffset,
      timeout: 5,
      allowed_updates: ['message', 'callback_query'],
    },
    fetchImpl
  );
  if (!res.ok) {
    botRuntime.lastError = res.description;
    return { ok: false, processed: 0, error: res.description };
  }

  const updates = Array.isArray(res.result) ? res.result : [];
  for (const upd of updates) {
    botRuntime.pollingOffset = Math.max(botRuntime.pollingOffset, Number(upd.update_id || 0) + 1);
    await handleTelegramUpdate(upd, { token: activeToken, fetchImpl });
  }
  botRuntime.lastError = null;
  botRuntime.lastSyncAt = new Date().toISOString();
  return { ok: true, processed: updates.length };
}

function scheduleNextPoll(delayMs = 1500) {
  if (!botRuntime.pollingActive) return;
  botRuntime.pollingTimer = setTimeout(async () => {
    if (!botRuntime.pollingActive) return;
    try {
      const res = await pollTelegramOnce();
      scheduleNextPoll(res.ok ? 800 : 5000);
    } catch {
      scheduleNextPoll(5000);
    }
  }, delayMs);
}

export async function syncTelegramBotTransport({ fetchImpl = globalThis.fetch } = {}) {
  const db = readDb();
  const cfg = resolveTelegramRuntimeConfig(db);
  if (!cfg.botToken) {
    stopTelegramPolling();
    botRuntime.mode = 'idle';
    botRuntime.botInfo = null;
    botRuntime.webhookUrl = null;
    botRuntime.webhookSecret = null;
    return { ok: false, configured: false, error: 'TELEGRAM_BOT_TOKEN not set yet' };
  }

  const meRes = await callTelegramApi(cfg.botToken, 'getMe', null, fetchImpl);
  if (!meRes.ok) {
    stopTelegramPolling();
    botRuntime.mode = 'error';
    botRuntime.lastError = meRes.description;
    return { ok: false, configured: true, error: meRes.description };
  }

  botRuntime.botInfo = meRes.result;
  botRuntime.lastSyncAt = new Date().toISOString();
  botRuntime.lastError = null;

  // Register Telegram bottom-left command menu cleanly (Mini App opens ONLY from Balance -> Withdraw button)
  void callTelegramApi(
    cfg.botToken,
    'setMyCommands',
    {
      commands: [
        { command: 'start', description: '🚀 Start & Verification (+₹5 Bonus)' },
        { command: 'login', description: '🔐 Login Website Account (Auto-Bind)' },
        { command: 'bind', description: '🔗 Link Account with Website Bind Code' },
        { command: 'menu', description: '📋 Main Bot Menu' },
        { command: 'gmail', description: '📧 Register Gmail Task (₹14-₹35)' },
        { command: 'checkin', description: '📅 Daily Check-In (30-Day Streak)' },
        { command: 'receive', description: '📲 Receive Payment QR (FamPay UPI)' },
        { command: 'status', description: '🔒 Account Bind & ₹5 Bonus Status' },
        { command: 'id', description: '🆔 Check My Telegram Numeric ID' },
      ],
    },
    fetchImpl
  ).catch(() => {});

  void callTelegramApi(
    cfg.botToken,
    'setChatMenuButton',
    {
      menu_button: {
        type: 'commands',
      },
    },
    fetchImpl
  ).catch(() => {});

  const canUseWebhook =
    Boolean(cfg.publicUrl && cfg.publicUrl.startsWith('https://')) &&
    cfg.requestedMode !== 'polling';

  if (canUseWebhook) {
    stopTelegramPolling();
    const secret = deriveWebhookSecret(cfg.botToken);
    const webhookUrl = `${cfg.publicUrl}/api/telegram/webhook`;
    const hookRes = await callTelegramApi(
      cfg.botToken,
      'setWebhook',
      {
        url: webhookUrl,
        secret_token: secret,
        allowed_updates: ['message', 'callback_query'],
      },
      fetchImpl
    );
    if (hookRes.ok) {
      botRuntime.mode = 'webhook';
      botRuntime.webhookUrl = webhookUrl;
      botRuntime.webhookSecret = secret;
    } else {
      botRuntime.mode = 'error';
      botRuntime.lastError = `setWebhook failed: ${hookRes.description}`;
    }
  } else {
    await callTelegramApi(cfg.botToken, 'deleteWebhook', { drop_pending_updates: false }, fetchImpl);
    botRuntime.mode = 'polling';
    botRuntime.webhookUrl = null;
    botRuntime.webhookSecret = null;
    if (process.env.OE_NO_LISTEN !== '1') {
      stopTelegramPolling();
      botRuntime.pollingActive = true;
      scheduleNextPoll(250);
    }
  }

  const [channelDiag, groupDiag] = await Promise.all([
    inspectSingleChat({
      token: cfg.botToken,
      chatInput: cfg.channelUrl,
      fallbackUrl: DEFAULT_CHANNEL_URL,
      label: 'Channel',
      botId: meRes.result.id,
      fetchImpl,
    }),
    inspectSingleChat({
      token: cfg.botToken,
      chatInput: cfg.groupUrl,
      fallbackUrl: DEFAULT_GROUP_URL,
      label: 'Group',
      botId: meRes.result.id,
      fetchImpl,
    }),
  ]);

  return {
    ok: true,
    configured: true,
    mode: botRuntime.mode,
    webhookUrl: botRuntime.webhookUrl,
    tokenHint: maskBotToken(cfg.botToken),
    bot: {
      id: meRes.result.id,
      username: meRes.result.username,
      firstName: meRes.result.first_name,
    },
    diagnostics: {
      channel: channelDiag,
      group: groupDiag,
    },
    lastError: botRuntime.lastError,
    lastSyncAt: botRuntime.lastSyncAt,
  };
}

export async function getTelegramStatusSnapshot({ refreshChats = true, fetchImpl = globalThis.fetch } = {}) {
  const db = readDb();
  const cfg = resolveTelegramRuntimeConfig(db);
  const configured = Boolean(cfg.botToken);
  let botInfo = botRuntime.botInfo;
  let diagnostics = null;

  if (configured && refreshChats) {
    if (!botInfo) {
      const me = await callTelegramApi(cfg.botToken, 'getMe', null, fetchImpl);
      if (me.ok) {
        botInfo = me.result;
        botRuntime.botInfo = me.result;
      } else {
        botRuntime.lastError = me.description;
      }
    }
    const [channel, group] = await Promise.all([
      inspectSingleChat({
        token: cfg.botToken,
        chatInput: cfg.channelUrl,
        fallbackUrl: DEFAULT_CHANNEL_URL,
        label: 'Channel',
        botId: botInfo?.id || null,
        fetchImpl,
      }),
      inspectSingleChat({
        token: cfg.botToken,
        chatInput: cfg.groupUrl,
        fallbackUrl: DEFAULT_GROUP_URL,
        label: 'Group',
        botId: botInfo?.id || null,
        fetchImpl,
      }),
    ]);
    diagnostics = { channel, group };
  }

  return {
    ok: true,
    configured,
    tokenHint: maskBotToken(cfg.botToken),
    mode: configured ? botRuntime.mode : 'idle',
    channelUrl: cfg.channelUrl,
    groupUrl: cfg.groupUrl,
    publicUrl: cfg.publicUrl || null,
    webhookUrl: botRuntime.webhookUrl,
    lastError: botRuntime.lastError,
    lastSyncAt: botRuntime.lastSyncAt,
    bot: botInfo
      ? { id: botInfo.id, username: botInfo.username, firstName: botInfo.first_name }
      : null,
    diagnostics,
    testers: (db.telegramTesters || []).slice(0, 30),
    verifyLogs: (db.telegramVerifyLogs || []).slice(0, 30),
    bindings: (db.telegramBindings || []).slice(0, 50),
    botEmailSubmissions: (db.telegramEmailSubmissions || [])
      .slice(0, 50)
      .map((s) => sanitizeBotSubmissionForClient(s, { includeDecryptedPassword: false })),
    botDailyLogs: (db.telegramBotDailyLogs || []).slice(0, 50),
  };
}

export function getExpectedWebhookSecret() {
  if (botRuntime.webhookSecret) return botRuntime.webhookSecret;
  const cfg = resolveTelegramRuntimeConfig();
  return cfg.botToken ? deriveWebhookSecret(cfg.botToken) : '';
}
