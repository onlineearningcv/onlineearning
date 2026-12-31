import crypto from 'node:crypto';
import { readDb, writeDb } from './store.mjs';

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

export function recordTelegramTester(db, fromUser) {
  if (!fromUser || !fromUser.id) return null;
  if (!Array.isArray(db.telegramTesters)) db.telegramTesters = [];
  const userId = String(fromUser.id);
  const entry = {
    userId,
    username: fromUser.username ? String(fromUser.username) : '',
    firstName: fromUser.first_name ? String(fromUser.first_name) : '',
    lastName: fromUser.last_name ? String(fromUser.last_name) : '',
    lastSeenAt: new Date().toISOString(),
  };
  const idx = db.telegramTesters.findIndex((t) => String(t.userId) === userId);
  if (idx >= 0) {
    db.telegramTesters[idx] = { ...db.telegramTesters[idx], ...entry };
  } else {
    db.telegramTesters.unshift(entry);
  }
  if (db.telegramTesters.length > 100) {
    db.telegramTesters = db.telegramTesters.slice(0, 100);
  }
  return entry;
}

function buildJoinButtons({ channelUrl, groupUrl }) {
  const row1 = [];
  if (channelUrl) row1.push({ text: '📢 Join Channel', url: channelUrl });
  if (groupUrl) row1.push({ text: '👥 Join Group', url: groupUrl });
  return {
    inline_keyboard: [
      ...(row1.length > 0 ? [row1] : []),
      [{ text: '✅ Verify Joined (Channel + Group)', callback_data: 'verify_both' }],
    ],
  };
}

function formatBotVerifyText(res, fromUser) {
  const name = fromUser?.first_name || 'Tester';
  const handle = fromUser?.username ? `@${fromUser.username}` : 'No username';
  const chLine = res.channel?.joined
    ? `✅ Channel (${res.channel?.title || 'Official'}): Joined (${res.channel?.memberStatus})`
    : res.channel?.botNeedsAdmin
      ? `⚠️ Channel: ${res.channel?.error}`
      : `❌ Channel (${res.channel?.title || 'Official'}): Not Joined (${res.channel?.memberStatus})`;
  const gpLine = res.group?.joined
    ? `✅ Group (${res.group?.title || 'Support'}): Joined (${res.group?.memberStatus})`
    : res.group?.botNeedsAdmin
      ? `⚠️ Group: ${res.group?.error}`
      : `❌ Group (${res.group?.title || 'Support'}): Not Joined (${res.group?.memberStatus})`;

  const banner = res.bothJoined
    ? '🎉 VERIFIED! Aapne Channel aur Group DONO join kar liye hain.'
    : '⏳ INCOMPLETE! Dono (Channel + Group) join karke dubara Verify dabaiye.';

  return [
    `OnlineEarning Join Verification (Admin Test)`,
    `Tester: ${name} (${handle})`,
    `Telegram User ID: ${res.telegramUserId}`,
    '',
    chLine,
    gpLine,
    '',
    banner,
  ].join('\n');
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
  const keyboard = buildJoinButtons({
    channelUrl: chTarget.joinUrl || DEFAULT_CHANNEL_URL,
    groupUrl: gpTarget.joinUrl || DEFAULT_GROUP_URL,
  });

  if (update.message) {
    const msg = update.message;
    const fromUser = msg.from;
    const chatId = msg.chat?.id;
    const isPrivateChat = msg.chat?.type === 'private';
    const text = String(msg.text || '').trim();
    // Never post verification prompts/receipts inside groups/channels or respond to service events (e.g. new_chat_members)
    if (!chatId || !fromUser || fromUser.is_bot || !isPrivateChat || !text) {
      return { ok: true, ignored: true, reason: isPrivateChat ? 'non_text_or_bot' : 'non_private_chat' };
    }

    recordTelegramTester(activeDb, fromUser);

    if (text.startsWith('/verify') || text.startsWith('/check')) {
      const verifyRes = await verifyUserJoinedBoth({
        db: activeDb,
        token: activeToken,
        telegramUserId: String(fromUser.id),
        channelInput: cfg.channelUrl,
        groupInput: cfg.groupUrl,
        fetchImpl,
      });
      if (!db) writeDb(activeDb);
      const replyText = verifyRes.ok ? formatBotVerifyText(verifyRes, fromUser) : `Error: ${verifyRes.error}`;
      await callTelegramApi(
        activeToken,
        'sendMessage',
        { chat_id: chatId, text: replyText, reply_markup: keyboard },
        fetchImpl
      );
      return { ok: true, handled: 'verify_command', verifyRes };
    }

    if (text.startsWith('/id')) {
      if (!db) writeDb(activeDb);
      await callTelegramApi(
        activeToken,
        'sendMessage',
        {
          chat_id: chatId,
          text: `Your Telegram User ID: ${fromUser.id}\nUsername: ${fromUser.username ? '@' + fromUser.username : 'Not set'}\n\nIs ID ko Admin Portal -> Telegram Hub me daal kar ya niche Verify button se test karein.`,
          reply_markup: keyboard,
        },
        fetchImpl
      );
      return { ok: true, handled: 'id_command' };
    }

    if (!db) writeDb(activeDb);
    const welcomeText = [
      `👋 OnlineEarning Join Verification Bot (Admin Testing)`,
      `Your Telegram ID: ${fromUser.id}${fromUser.username ? ` (@${fromUser.username})` : ''}`,
      '',
      `1️⃣ Niche "Join Channel" par click karke Channel join karein`,
      `2️⃣ Niche "Join Group" par click karke Group join karein`,
      `3️⃣ Fir "✅ Verify Joined (Channel + Group)" button dabaiye!`,
    ].join('\n');

    await callTelegramApi(
      activeToken,
      'sendMessage',
      { chat_id: chatId, text: welcomeText, reply_markup: keyboard },
      fetchImpl
    );
    return { ok: true, handled: 'start_or_message' };
  }

  if (update.callback_query) {
    const cq = update.callback_query;
    const fromUser = cq.from;
    const data = String(cq.data || '').trim();
    const isPrivateMsg = cq.message?.chat?.type === 'private';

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
          text: verifyRes.ok
            ? verifyRes.bothJoined
              ? '✅ Both Channel & Group Joined!'
              : needsAdminAlert
                ? '⚠️ Bot ko Channel/Group me Admin banana baaki hai!'
                : '❌ Channel ya Group abhi join nahi hai!'
            : verifyRes.error || 'Error',
          show_alert: Boolean(verifyRes.ok && !verifyRes.bothJoined),
        },
        fetchImpl
      );

      // Strictly deliver verification messages ONLY in Private DM (fromUser.id), never into a group
      if (isPrivateMsg && fromUser.id) {
        const replyText = verifyRes.ok ? formatBotVerifyText(verifyRes, fromUser) : `Error: ${verifyRes.error}`;
        await callTelegramApi(
          activeToken,
          'sendMessage',
          { chat_id: fromUser.id, text: replyText, reply_markup: keyboard },
          fetchImpl
        );
      }
      return { ok: true, handled: 'callback_verify_both', verifyRes };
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
  };
}

export function getExpectedWebhookSecret() {
  if (botRuntime.webhookSecret) return botRuntime.webhookSecret;
  const cfg = resolveTelegramRuntimeConfig();
  return cfg.botToken ? deriveWebhookSecret(cfg.botToken) : '';
}
