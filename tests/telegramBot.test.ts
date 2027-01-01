import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-tg-test-'));
process.env.GATEWAY_DATA_DIR = tmpDir;
process.env.OE_NO_LISTEN = '1';
process.env.API_KEY = 'tg-test-key';
process.env.TELEGRAM_BOT_TOKEN = '';

const {
  deriveWebhookSecret,
  handleTelegramUpdate,
  isTelegramMemberStatusJoined,
  normalizeTelegramChatTarget,
  verifyUserJoinedBoth,
} = await import('../server/telegramBot.mjs');
const {
  cancelTelegramEmailTaskSession,
  createBindCodeForUser,
  createMiniAppAccessToken,
  normalizeBindCodeInput,
  performTelegramDailyCheckIn,
  purgeCompletedEmailDetails,
  redeemBindCodeInBot,
  restoreTelegramBindingForUser,
  startTelegramEmailTaskSession,
  submitTelegramEmailTask,
  unbindTelegramAccount,
  validateAndSubmitTelegramEmailTask,
  verifyCreatedEmailWithGuard,
  verifyTelegramWebAppInitData,
} = await import('../server/telegramSecurity.mjs');
const {
  canonicalizeGmailAddress,
  generateUniqueDotlessGmailIdentity,
  isValidGmailFormat,
} = await import('../shared/gmailIdentity.mjs');
const { gatewayApp } = await import('../server/index.mjs');
const { readDb: readStoreDb, writeDb: writeStoreDb } = await import('../server/store.mjs');
// Isolate unit tests from developer local `.env` credentials loaded by dotenv
process.env.TELEGRAM_BOT_TOKEN = '';
process.env.EMAILVALIDATION_KEY = '';
process.env.EMAIL_VERIFY_API_KEY = '';
process.env.EMAIL_VERIFY_API_URL = '';
process.env.EMAIL_VERIFY_REQUIRED = '';

interface SentCall {
  method: string;
  body: Record<string, any>;
}

interface MockDb {
  telegramTesters: Array<Record<string, any>>;
  telegramVerifyLogs: Array<Record<string, any>>;
  telegramConfig: Record<string, any>;
}

test('normalizeTelegramChatTarget handles t.me URLs, @handles, numeric IDs, and private invite links', () => {
  assert.deepEqual(normalizeTelegramChatTarget('https://t.me/onlineearningdesk'), {
    chatId: '@onlineearningdesk',
    joinUrl: 'https://t.me/onlineearningdesk',
    isInviteLink: false,
    isValid: true,
  });
  assert.deepEqual(normalizeTelegramChatTarget('@onlineearningcv'), {
    chatId: '@onlineearningcv',
    joinUrl: 'https://t.me/onlineearningcv',
    isInviteLink: false,
    isValid: true,
  });
  assert.equal(normalizeTelegramChatTarget('-1003904760461').chatId, '-1003904760461');
  assert.equal(normalizeTelegramChatTarget('https://t.me/+SecretInviteHash123').isInviteLink, true);
  assert.equal(normalizeTelegramChatTarget('https://t.me/+SecretInviteHash123').isValid, false);
});

test('isTelegramMemberStatusJoined accurately classifies member vs left/kicked/restricted', () => {
  assert.equal(isTelegramMemberStatusJoined({ status: 'member' }), true);
  assert.equal(isTelegramMemberStatusJoined({ status: 'administrator' }), true);
  assert.equal(isTelegramMemberStatusJoined({ status: 'creator' }), true);
  assert.equal(isTelegramMemberStatusJoined({ status: 'restricted', is_member: true }), true);
  assert.equal(isTelegramMemberStatusJoined({ status: 'restricted', is_member: false }), false);
  assert.equal(isTelegramMemberStatusJoined({ status: 'left' }), false);
  assert.equal(isTelegramMemberStatusJoined({ status: 'kicked' }), false);
});

function makeMockTelegramFetch({
  channelUserStatus = 'member',
  groupUserStatus = 'member',
  botChannelAdmin = true,
  channelInaccessible = false,
  sentCalls = [] as SentCall[],
} = {}): typeof fetch {
  return async (url: string | URL | Request, init: RequestInit = {}) => {
    const parsedUrl = new URL(typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url);
    const method = parsedUrl.pathname.split('/').pop() || '';
    let body: Record<string, any> = {};
    if (init.body) {
      if (typeof init.body === 'string') {
        body = JSON.parse(init.body);
      } else if (init.body instanceof FormData) {
        for (const [k, v] of init.body.entries()) {
          if (k === 'reply_markup' && typeof v === 'string') {
            try {
              body[k] = JSON.parse(v);
            } catch {
              body[k] = v;
            }
          } else {
            body[k] = v;
          }
        }
      }
    }
    sentCalls.push({ method, body });

    const reply = (payload: unknown, status = 200) =>
      new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (method === 'getMe') {
      return reply({
        ok: true,
        result: {
          id: 1112223334,
          is_bot: true,
          username: 'oe_test_demo_bot',
          first_name: 'OE Test Bot',
        },
      });
    }
    if (method === 'getChat') {
      const cid = String(body.chat_id || '');
      if (cid.includes('onlineearningdesk') || cid === '-1003904760461') {
        return reply({
          ok: true,
          result: { id: -1003904760461, title: 'onlineearning', username: 'onlineearningdesk', type: 'channel' },
        });
      }
      return reply({
        ok: true,
        result: { id: -1004425841532, title: 'OnlineEarning', username: 'onlineearningcv', type: 'supergroup' },
      });
    }
    if (method === 'getChatMember') {
      const cid = String(body.chat_id || '');
      const uid = Number(body.user_id || 0);
      const isChannel = cid === '-1003904760461' || cid.includes('onlineearningdesk');
      if (uid === 1112223334) {
        if (isChannel && !botChannelAdmin) {
          return reply({ ok: false, error_code: 400, description: 'Bad Request: member list is inaccessible' }, 400);
        }
        return reply({ ok: true, result: { status: 'administrator', user: { id: uid, is_bot: true } } });
      }
      if (isChannel && channelInaccessible) {
        return reply({ ok: false, error_code: 400, description: 'Bad Request: member list is inaccessible' }, 400);
      }
      const st = isChannel ? channelUserStatus : groupUserStatus;
      return reply({ ok: true, result: { status: st, user: { id: uid, is_bot: false } } });
    }
    return reply({ ok: true, result: { message_id: 101 } });
  };
}

test('verifyUserJoinedBoth requires BOTH channel and group joined and flags missing admin rights clearly', async () => {
  const db: MockDb = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };

  // Case 1: Both joined -> true
  const okBoth = await verifyUserJoinedBoth({
    db,
    token: '999:TEST_TOKEN',
    telegramUserId: '5550001',
    fetchImpl: makeMockTelegramFetch({ channelUserStatus: 'member', groupUserStatus: 'member' }),
  });
  assert.equal(okBoth.ok, true);
  assert.equal(okBoth.bothJoined, true);
  assert.equal(okBoth.channel?.joined, true);
  assert.equal(okBoth.group?.joined, true);

  // Case 2: Channel joined, Group left -> false
  const partial = await verifyUserJoinedBoth({
    db,
    token: '999:TEST_TOKEN',
    telegramUserId: '5550001',
    fetchImpl: makeMockTelegramFetch({ channelUserStatus: 'member', groupUserStatus: 'left' }),
  });
  assert.equal(partial.ok, true);
  assert.equal(partial.bothJoined, false);
  assert.equal(partial.channel?.joined, true);
  assert.equal(partial.group?.joined, false);

  // Case 3: Channel bot missing Admin rights -> helpful admin setup hint
  const noAdmin = await verifyUserJoinedBoth({
    db,
    token: '999:TEST_TOKEN',
    telegramUserId: '5550001',
    fetchImpl: makeMockTelegramFetch({ botChannelAdmin: false, channelInaccessible: true, groupUserStatus: 'member' }),
  });
  assert.equal(noAdmin.ok, true);
  assert.equal(noAdmin.bothJoined, false);
  assert.equal(noAdmin.channel?.botNeedsAdmin, true);
  assert.match(String(noAdmin.channel?.error), /Admin/i);
});

test('handleTelegramUpdate processes /start and verify_both callback for Admin testing', async () => {
  const sentCalls: SentCall[] = [];
  const fetchImpl = makeMockTelegramFetch({ channelUserStatus: 'member', groupUserStatus: 'left', sentCalls });
  const db: MockDb = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };

  // /start captures tester & replies with Channel + Group + Verify inline buttons
  const startRes = await handleTelegramUpdate(
    {
      update_id: 1,
      message: {
        message_id: 10,
        chat: { id: 777001, type: 'private' },
        from: { id: 777001, username: 'admin_sunny', first_name: 'Sunny' },
        text: '/start',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(startRes.handled, 'start_or_message');
  assert.equal(db.telegramTesters.length, 1);
  assert.equal(db.telegramTesters[0].username, 'admin_sunny');

  const sendMsg = sentCalls.find((c) => c.method === 'sendMessage');
  assert.ok(sendMsg);
  const buttons = (sendMsg.body.reply_markup.inline_keyboard as Array<Array<{ url?: string; callback_data?: string }>>).flat();
  assert.ok(buttons.some((b) => String(b.url || '').includes('onlineearningdesk')));
  assert.ok(buttons.some((b) => String(b.url || '').includes('onlineearningcv')));
  assert.ok(buttons.some((b) => b.callback_data === 'verify_both'));

  // Resolve tester by @username captured during /start
  const byUsername = await verifyUserJoinedBoth({
    db,
    token: '999:TEST_TOKEN',
    telegramUserId: '@admin_sunny',
    fetchImpl,
  });
  assert.equal(byUsername.ok, true);
  assert.equal(byUsername.telegramUserId, '777001');
  assert.equal(byUsername.bothJoined, false);

  // Callback query verify_both answers callback & sends status receipt
  const cbRes = await handleTelegramUpdate(
    {
      update_id: 2,
      callback_query: {
        id: 'cb_123',
        from: { id: 777001, username: 'admin_sunny', first_name: 'Sunny' },
        message: { chat: { id: 777001, type: 'private' } },
        data: 'verify_both',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(cbRes.handled, 'callback_verify_both');
  assert.ok(sentCalls.some((c) => c.method === 'answerCallbackQuery'));

  // Group / supergroup messages and group callbacks must NEVER spam the group chat
  const groupCallsBefore = sentCalls.filter((c) => c.method === 'sendMessage').length;
  const grpMsgRes = await handleTelegramUpdate(
    {
      update_id: 3,
      message: {
        message_id: 50,
        chat: { id: -1004425841532, type: 'supergroup' },
        from: { id: 777001, username: 'admin_sunny', first_name: 'Sunny' },
        text: '/start',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(grpMsgRes.ignored, true);

  const grpServiceRes = await handleTelegramUpdate(
    {
      update_id: 4,
      message: {
        message_id: 51,
        chat: { id: -1004425841532, type: 'supergroup' },
        from: { id: 777001, username: 'admin_sunny', first_name: 'Sunny' },
        new_chat_members: [{ id: 1112223334, is_bot: true, username: 'oe_test_demo_bot' }],
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(grpServiceRes.ignored, true);

  await handleTelegramUpdate(
    {
      update_id: 5,
      callback_query: {
        id: 'cb_grp_999',
        from: { id: 777001, username: 'admin_sunny', first_name: 'Sunny' },
        message: { chat: { id: -1004425841532, type: 'supergroup' } },
        data: 'verify_both',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  const groupCallsAfter = sentCalls.filter((c) => c.method === 'sendMessage').length;
  assert.equal(groupCallsAfter, groupCallsBefore);
});

test('Telegram gateway HTTP endpoints enforce admin API key and webhook secret', async () => {
  const server = http.createServer(gatewayApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const unauth = await fetch(`${baseUrl}/api/telegram/status`);
    assert.equal(unauth.status, 401);

    const authStatus = await fetch(`${baseUrl}/api/telegram/status?refresh=0`, {
      headers: { 'x-api-key': 'tg-test-key' },
    });
    assert.equal(authStatus.status, 200);
    const json = (await authStatus.json()) as Record<string, any>;
    assert.equal(json.ok, true);
    assert.equal(json.channelUrl, 'https://t.me/onlineearningdesk');
    assert.equal(json.groupUrl, 'https://t.me/onlineearningcv');

    process.env.TELEGRAM_BOT_TOKEN = '999:SECRET_TOKEN';
    const expectedHookSecret = deriveWebhookSecret('999:SECRET_TOKEN', 'tg-test-key');

    const badHook = await fetch(`${baseUrl}/api/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-telegram-bot-api-secret-token': 'wrong' },
      body: JSON.stringify({ update_id: 99 }),
    });
    assert.equal(badHook.status, 403);

    const okHook = await fetch(`${baseUrl}/api/telegram/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-telegram-bot-api-secret-token': expectedHookSecret,
      },
      body: JSON.stringify({ update_id: 100 }),
    });
    assert.equal(okHook.status, 200);

    const badBindReq = await fetch(`${baseUrl}/api/telegram/bind/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken: '' }),
    });
    assert.equal(badBindReq.status, 401);
  } finally {
    process.env.TELEGRAM_BOT_TOKEN = '';
    server.close();
  }
});

test('Already Verified removes join buttons and 1-time permanent bind enforces 1:1 security + brute-force lock', async () => {
  const sentCalls: SentCall[] = [];
  const fetchImpl = makeMockTelegramFetch({ channelUserStatus: 'member', groupUserStatus: 'member', sentCalls });
  const db: MockDb = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };
  const tgUser = { id: 9178739143, username: 'nayak_test', first_name: 'Nayak' };

  // First verify -> joins confirmed & marks verifiedBoth without stale Join buttons in reply
  const firstCb = await handleTelegramUpdate(
    {
      update_id: 10,
      callback_query: {
        id: 'cb_v1',
        from: tgUser,
        message: { chat: { id: 9178739143, type: 'private' }, message_id: 500 },
        data: 'verify_both',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(firstCb.wasAlreadyVerified, false);
  assert.ok(sentCalls.some((c) => c.method === 'editMessageReplyMarkup'));
  const firstMsg = sentCalls.filter((c) => c.method === 'sendMessage').pop();
  const firstButtons = (firstMsg!.body.reply_markup.inline_keyboard as Array<Array<{ url?: string; callback_data?: string }>>).flat();
  assert.ok(!firstButtons.some((b) => String(b.url || '').includes('onlineearningdesk')));
  assert.ok(firstButtons.some((b) => b.callback_data === 'tg_my_status'));
  assert.ok(firstButtons.some((b) => String(b.url || '').includes('onlineearning.cv/dashboard')));

  // Second /start -> responds Already Verified with no Join buttons
  sentCalls.length = 0;
  const secondStart = await handleTelegramUpdate(
    {
      update_id: 11,
      message: {
        message_id: 501,
        chat: { id: 9178739143, type: 'private' },
        from: tgUser,
        text: '/start',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(secondStart.handled, 'start_already_verified');
  assert.equal(secondStart.wasAlreadyVerified, true);
  const startMsg = sentCalls.find((c) => c.method === 'sendMessage');
  assert.match(String(startMsg!.body.text), /Already Verified/i);

  // Brute force guard: 5 invalid codes lock out caller
  for (let i = 0; i < 5; i++) {
    const fail = redeemBindCodeInBot(db, { rawCode: `OEBIND-BAD${i}-9999`, fromUser: tgUser, bothJoined: true });
    assert.equal(fail.ok, false);
  }
  const lockedRes = redeemBindCodeInBot(db, { rawCode: 'OEBIND-BADX-0000', fromUser: tgUser, bothJoined: true });
  assert.equal(lockedRes.code, 429);

  // Generate real bind code for fresh verified TG user & bind 1-to-1
  const cleanTgUser = { id: 888000111, username: 'clean_tester', first_name: 'Clean' };
  const codeRes = createBindCodeForUser(db, {
    uid: 'uid_user_1',
    email: 'user1@onlineearning.cv',
    name: 'User One',
    appId: 'OE-100001',
  });
  assert.equal(codeRes.ok, true);

  // Cannot bind without Channel+Group verification
  const needVerify = redeemBindCodeInBot(db, {
    rawCode: codeRes.bindCode,
    fromUser: cleanTgUser,
    bothJoined: false,
  });
  assert.equal(needVerify.ok, false);
  assert.equal(needVerify.code, 403);

  // Valid bind locks UID <-> TG ID permanently
  const bindOk = redeemBindCodeInBot(db, {
    rawCode: codeRes.bindCode,
    fromUser: cleanTgUser,
    bothJoined: true,
  });
  assert.equal(bindOk.ok, true);
  assert.equal(bindOk.binding?.uid, 'uid_user_1');

  // Re-generating code for same UID blocked (1 user = 1 bind only)
  const secondCodeSameUid = createBindCodeForUser(db, {
    uid: 'uid_user_1',
    email: 'user1@onlineearning.cv',
    name: 'User One',
    appId: 'OE-100001',
  });
  assert.equal(secondCodeSameUid.ok, false);
  assert.equal(secondCodeSameUid.code, 409);

  // Same TG ID attempting to bind a second Website account blocked
  const codeUser2 = createBindCodeForUser(db, {
    uid: 'uid_user_2',
    email: 'user2@onlineearning.cv',
    name: 'User Two',
    appId: 'OE-100002',
  });
  assert.equal(codeUser2.ok, true);
  const rebindSameTg = redeemBindCodeInBot(db, {
    rawCode: codeUser2.bindCode,
    fromUser: cleanTgUser,
    bothJoined: true,
  });
  assert.equal(rebindSameTg.ok, false);
  assert.equal(rebindSameTg.code, 409);
});

test('Bound Telegram Bot permits ONLY Daily Check-In and Email Task with 60s creation timer + duplicate protection', async () => {
  const sentCalls: SentCall[] = [];
  const fetchImpl = makeMockTelegramFetch({ channelUserStatus: 'member', groupUserStatus: 'member', sentCalls });
  const db: MockDb = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };
  const tgUser = { id: 777666555, username: 'bound_worker', first_name: 'Worker' };

  const c = createBindCodeForUser(db, { uid: 'uid_worker_9', email: 'w9@onlineearning.cv', name: 'Worker Nine', appId: 'OE-9' });
  const b = redeemBindCodeInBot(db, { rawCode: c.bindCode, fromUser: tgUser, bothJoined: true });
  assert.equal(b.ok, true);

  // Disallowed tasks like /spin or /withdraw are blocked in bot
  const spinAttempt = await handleTelegramUpdate(
    {
      update_id: 21,
      message: { message_id: 600, chat: { id: tgUser.id, type: 'private' }, from: tgUser, text: '/spin' },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(spinAttempt.handled, 'disallowed_task_blocked');

  // Daily Check-In works once per day
  const chk1 = performTelegramDailyCheckIn(db, {
    telegramUserId: tgUser.id,
    binding: b.binding,
    dateKey: '2026-12-31',
  });
  assert.equal(chk1.ok, true);
  assert.equal(chk1.alreadyCheckedToday, false);
  assert.equal(chk1.streak?.currentStreak, 1);

  const chk2 = performTelegramDailyCheckIn(db, {
    telegramUserId: tgUser.id,
    binding: b.binding,
    dateKey: '2026-12-31',
  });
  assert.equal(chk2.alreadyCheckedToday, true);

  // Guided Email (Gmail) Task enforces 60s creation timer + duplicate protection
  const sesNow = 1_700_000_000_000;
  const ses = startTelegramEmailTaskSession(db, { telegramUserId: tgUser.id, binding: b.binding }, sesNow);
  assert.equal(ses.ok, true);

  // Immediate submit (< 60s) is rejected
  const tooFast = submitTelegramEmailTask(db, { telegramUserId: tgUser.id, binding: b.binding }, sesNow + 15_000) as Record<string, any>;
  assert.equal(tooFast.ok, false);
  assert.equal(tooFast.code, 429);

  // Submit after 65s succeeds cleanly
  const validSub = submitTelegramEmailTask(db, { telegramUserId: tgUser.id, binding: b.binding }, sesNow + 65_000) as Record<string, any>;
  assert.equal(validSub.ok, true);
  assert.match(validSub.submission!.id, /^BOTSUB-/);

  // Attempting duplicate email after cooldown triggers duplicate block (409)
  const ses2 = startTelegramEmailTaskSession(db, { telegramUserId: tgUser.id, binding: b.binding, forceNew: true }, sesNow + 130_000);
  assert.equal(ses2.ok, true);
  const dupSub = submitTelegramEmailTask(
    db,
    { telegramUserId: tgUser.id, binding: b.binding, customEmail: validSub.submission!.submittedEmail },
    sesNow + 200_000
  ) as Record<string, any>;
  assert.equal(dupSub.ok, false);
  assert.equal(dupSub.code, 409);
});

test('Join Bot auto-bind reserves pending code when unverified, auto-collects ₹5 on verify, and supports Admin unbind', async () => {
  let channelStatus = 'left';
  let groupStatus = 'left';
  const sentCalls: SentCall[] = [];
  const fetchImpl = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const u = String(url);
    if (u.endsWith('/getChatMember')) {
      const b = JSON.parse(String(init.body || '{}'));
      const cid = String(b.chat_id || '');
      const uid = Number(b.user_id || 0);
      if (uid === 1112223334) {
        return new Response(JSON.stringify({ ok: true, result: { status: 'administrator' } }), { status: 200 });
      }
      const st = cid.includes('desk') || cid === '-1003904760461' ? channelStatus : groupStatus;
      return new Response(JSON.stringify({ ok: true, result: { status: st } }), { status: 200 });
    }
    return makeMockTelegramFetch({ sentCalls })(url, init);
  }) as typeof fetch;

  const db: MockDb = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };
  const tgUser = { id: 999888777, username: 'auto_joiner', first_name: 'AutoUser' };
  const code = createBindCodeForUser(db, {
    uid: 'uid_auto_5',
    email: 'auto5@onlineearning.cv',
    name: 'Auto Five',
    appId: 'OE-555555',
  });
  assert.equal(code.ok, true);

  // 1. User clicks Join Bot (/start CODE) BEFORE joining Channel+Group -> saves pendingBindCode
  const preJoinStart = await handleTelegramUpdate(
    {
      update_id: 30,
      message: {
        message_id: 700,
        chat: { id: tgUser.id, type: 'private' },
        from: tgUser,
        text: `/start ${code.bindCode}`,
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(preJoinStart.handled, 'bind_needs_verify');
  assert.equal(db.telegramTesters[0].pendingBindCode, code.bindCode);

  // 2. User joins both Channel & Group, then taps Verify button -> Auto-Binds & unlocks ₹5!
  channelStatus = 'member';
  groupStatus = 'member';
  const autoVerifyCb = await handleTelegramUpdate(
    {
      update_id: 31,
      callback_query: {
        id: 'cb_auto_5',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 701 },
        data: 'verify_both',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(autoVerifyCb.handled, 'callback_verify_auto_bind');
  assert.equal(autoVerifyCb.binding?.uid, 'uid_auto_5');
  assert.equal(autoVerifyCb.binding?.bonusAmount, 5);
  assert.equal(autoVerifyCb.binding?.bonusStatus, 'PendingSync');

  // 3. Admin unbind cleanly removes the binding and lets user test again
  const unbindRes = unbindTelegramAccount(db, { uid: 'uid_auto_5' });
  assert.equal(unbindRes.removedCount, 1);
  assert.equal((db as Record<string, any>).telegramBindings.length, 0);
});

test('verifyTelegramWebAppInitData enforces HMAC-SHA256 signature and /api/tg-app endpoints enforce auth', async () => {
  const token = '9171:SAMPLE_BOT_SECRET';
  const authDate = Math.floor(Date.now() / 1000);
  const userJson = JSON.stringify({ id: 7368123191, username: 'sunny_test', first_name: 'Sunny' });
  const rawParams = new URLSearchParams({ auth_date: String(authDate), query_id: 'AAHx', user: userJson });
  const pairs: string[] = [];
  for (const [k, v] of rawParams.entries()) pairs.push(`${k}=${v}`);
  pairs.sort();
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const validHash = crypto.createHmac('sha256', secretKey).update(pairs.join('\n')).digest('hex');
  rawParams.set('hash', validHash);

  const okInit = verifyTelegramWebAppInitData(rawParams.toString(), token, authDate + 10);
  assert.equal(okInit.ok, true);
  assert.equal(okInit.tgUser?.id, 7368123191);

  rawParams.set('hash', '0'.repeat(64));
  const badHash = verifyTelegramWebAppInitData(rawParams.toString(), token, authDate + 10);
  assert.equal(badHash.ok, false);
  assert.equal(badHash.code, 403);

  const db: MockDb = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };
  const ses = {
    sessionId: 'TGEM-1',
    telegramUserId: '7368123191',
    uid: 'u1',
    submitted: false,
  };
  (db as Record<string, any>).telegramEmailSessions = [ses];
  const cancelRes = cancelTelegramEmailTaskSession(db, { telegramUserId: '7368123191', uid: 'u1' });
  assert.equal(cancelRes.cancelledCount, 1);
  assert.equal(ses.submitted, true);

  const server = http.createServer(gatewayApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const bootUnauth = await fetch(`http://127.0.0.1:${port}/api/tg-app/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(bootUnauth.status, 401);
  } finally {
    server.close();
  }
});

test('Telegram Bot keeps main menu, FAQ, referrals, rewards, buyer, and payment receive in Bot Chat while launching Withdraw-only Mini App ONLY from Balance', async () => {
  const sentCalls: SentCall[] = [];
  const fetchImpl = makeMockTelegramFetch({
    channelUserStatus: 'member',
    groupUserStatus: 'member',
    sentCalls,
  });

  const db: Record<string, any> = {
    telegramTesters: [],
    telegramVerifyLogs: [],
    telegramConfig: { publicUrl: 'https://onlineearning-portal.onrender.com' },
    orders: [],
    transactions: [],
  };
  const tgUser = { id: 7368123191, username: 'sunny_bot_chat', first_name: 'Sunny' };
  const code = createBindCodeForUser(db, {
    uid: 'uid_bot_split',
    email: 'split@onlineearning.cv',
    name: 'Split Tester',
    appId: 'OE-777777',
  });
  assert.equal(code.ok, true);
  const redeem = redeemBindCodeInBot(db, { rawCode: code.bindCode, fromUser: tgUser, bothJoined: true });
  assert.equal(redeem.ok, true);

  // 1. /menu renders colorful Bot Chat keyboard with ZERO web_app Mini App buttons
  await handleTelegramUpdate(
    {
      update_id: 50,
      message: { message_id: 800, chat: { id: tgUser.id, type: 'private' }, from: tgUser, text: '/menu' },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  const menuMsg = sentCalls.filter((c) => c.method === 'sendMessage').at(-1);
  const menuButtons = (menuMsg?.body?.reply_markup?.inline_keyboard || []).flat();
  assert.equal(menuButtons.some((b: any) => Boolean(b.web_app)), false);
  assert.equal(menuButtons.some((b: any) => b.callback_data === 'tg_balance'), true);
  assert.equal(menuButtons.some((b: any) => b.callback_data === 'tg_buyer_store'), false, 'Buyer button hidden from Bot menu when paused');
  assert.equal(menuButtons.some((b: any) => b.callback_data === 'tg_payment_receive'), true);

  // 2. Balance callback exposes ONLY Withdraw web_app Mini App button (/tg-app)
  await handleTelegramUpdate(
    {
      update_id: 51,
      callback_query: {
        id: 'cb_bal_only',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 801 },
        data: 'tg_balance',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  const balMsg = sentCalls.filter((c) => c.method === 'sendMessage').at(-1);
  const balButtons = (balMsg?.body?.reply_markup?.inline_keyboard || []).flat();
  const webAppButtons = balButtons.filter((b: any) => Boolean(b.web_app));
  assert.equal(webAppButtons.length, 1);
  assert.ok(
    String(webAppButtons[0].web_app.url).startsWith('https://onlineearning-portal.onrender.com/tg-app?')
  );
  assert.ok(String(webAppButtons[0].web_app.url).includes('tg_uid=7368123191'));
  assert.ok(String(webAppButtons[0].web_app.url).includes('tg_sig='));

  // 3. Help, Referrals, Rewards stayed pure Bot Chat (no web_app)
  for (const cb of ['tg_referrals', 'tg_rewards', 'tg_help', 'tg_settings']) {
    await handleTelegramUpdate(
      {
        update_id: 52,
        callback_query: {
          id: `cb_${cb}`,
          from: tgUser,
          message: { chat: { id: tgUser.id, type: 'private' }, message_id: 802 },
          data: cb,
        },
      },
      { db, token: '999:TEST_TOKEN', fetchImpl }
    );
    const m = sentCalls.filter((c) => c.method === 'sendMessage').at(-1);
    const btns = (m?.body?.reply_markup?.inline_keyboard || []).flat();
    assert.equal(btns.some((b: any) => Boolean(b.web_app)), false, `${cb} should not open Mini App`);
  }

  // 4. /receive 25 creates live FamPay UPI order in Bot Chat and Check Status button detects Paid state
  const recRes = await handleTelegramUpdate(
    {
      update_id: 53,
      message: { message_id: 803, chat: { id: tgUser.id, type: 'private' }, from: tgUser, text: '/receive 25' },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(recRes.handled, 'receive_order_created');
  assert.ok(recRes.order?.orderId);
  assert.equal(db.orders.length, 1);

  const recMsg = sentCalls.filter((c) => c.method === 'sendPhoto').at(-1);
  assert.ok(recMsg, '/receive must send QR image directly via sendPhoto in Telegram chat');
  assert.ok(recMsg.body?.photo instanceof Blob, 'QR PNG photo attachment must be uploaded');
  const recButtons = (recMsg?.body?.reply_markup?.inline_keyboard || []).flat();
  assert.equal(recButtons.some((b: any) => Boolean(b.web_app)), false);
  assert.equal(recButtons.some((b: any) => Boolean(b.url)), false, 'No external browser link button for QR');
  assert.equal(recButtons.some((b: any) => b.callback_data === `tg_pay_check_${recRes.order.orderId}`), true);

  // Mark order paid via incoming transaction and verify /utr or Check callback catches it in Bot Chat
  db.transactions.push({
    txId: 'TX_BOT_1',
    amount: recRes.order.amount,
    utr: '612345678901',
    raw: `Received ₹${recRes.order.amount} via FamApp UTR 612345678901`,
    receivedAt: new Date().toISOString(),
  });
  const chkRes = await handleTelegramUpdate(
    {
      update_id: 54,
      callback_query: {
        id: 'cb_pay_chk',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 804 },
        data: `tg_pay_check_${recRes.order.orderId}`,
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl }
  );
  assert.equal(chkRes.handled, 'callback_payment_check');
  assert.equal(chkRes.paid, true);
  assert.equal(db.orders[0].status, 'PAID');
});

test('Dotless 6-digit Gmail generator produces unique stems, CSPRNG strong passwords, and canonical dot-alias deduplication', () => {
  const seenEmails = new Set<string>();
  const seenPasswords = new Set<string>();

  for (let i = 0; i < 20; i++) {
    const id = generateUniqueDotlessGmailIdentity({ excludeEmails: seenEmails });
    assert.equal(isValidGmailFormat(id.suggestedEmail, { forbidDots: true }), true, 'must be dotless @gmail.com');
    assert.match(id.suggestedEmail, /^[a-z]{8,14}[0-9]{6}@gmail\.com$/, 'must append 6-digit random suffix');
    assert.equal(id.password.length >= 16, true, 'strong password >= 16 chars');
    assert.match(id.password, /[A-Z]/);
    assert.match(id.password, /[a-z]/);
    assert.match(id.password, /[0-9]/);
    assert.match(id.password, /[!@#$%*\-_]/);
    assert.equal(seenEmails.has(id.canonicalEmail), false);
    assert.equal(seenPasswords.has(id.password), false);
    seenEmails.add(id.canonicalEmail);
    seenPasswords.add(id.password);
  }

  assert.equal(canonicalizeGmailAddress('R.o.h.a.n+tag123@gmail.com'), 'rohan@gmail.com');
  assert.equal(isValidGmailFormat('with.dot123456@gmail.com', { forbidDots: true }), false);
});

test('Pre-submit API check enforces 4 attempts max, 15-min pause, Checking toast, encrypted storage & post-submit cleanup', async () => {
  let apiShouldExist = false;
  let apiHitCount = 0;
  const sentCalls: SentCall[] = [];
  const baseFetch = makeMockTelegramFetch({
    channelUserStatus: 'member',
    groupUserStatus: 'member',
    sentCalls,
  });

  const combinedFetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const sUrl = String(url);
    if (sUrl.startsWith('https://verify.test/check')) {
      apiHitCount += 1;
      return new Response(JSON.stringify({ exists: apiShouldExist }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return baseFetch(url, init);
  }) as typeof fetch;

  const db: Record<string, any> = {
    telegramTesters: [],
    telegramVerifyLogs: [],
    telegramConfig: {},
    emailVerifyConfig: {
      apiUrl: 'https://verify.test/check',
      apiKey: 'demo-api-key-123',
      strictRequired: true,
    },
  };
  const tgUser = { id: 665544332, username: 'verify_tester', first_name: 'Verifier' };
  const c = createBindCodeForUser(db, { uid: 'uid_ver_4', email: 'v4@onlineearning.cv', name: 'V4', appId: 'OE-444' });
  const b = redeemBindCodeInBot(db, { rawCode: c.bindCode, fromUser: tgUser, bothJoined: true });
  assert.equal(b.ok, true);

  const now0 = 1_700_000_000_000;
  const ses = startTelegramEmailTaskSession(db, { telegramUserId: tgUser.id, binding: b.binding }, now0);
  assert.equal(ses.ok, true);
  ses.session.promptMessageId = 9001;
  // Backdate startedAtMs by 75s so 60s creation timer is satisfied cleanly
  ses.session.startedAtMs = now0 - 75_000;

  // Attempt 1..3 fail -> 3, 2, 1 tries left; Attempt 4 triggers 15-min pause
  for (let i = 1; i <= 4; i++) {
    const failRes = (await validateAndSubmitTelegramEmailTask(
      db,
      { telegramUserId: tgUser.id, binding: b.binding, fetchImpl: combinedFetch },
      now0 + i * 1000
    )) as Record<string, any>;
    assert.equal(failRes.ok, false);
    assert.equal(failRes.accountNotCreated, true);
    assert.equal(failRes.attemptsLeft, 4 - i);
    assert.match(failRes.error || '', /This account isn't created yet/);
    assert.equal(failRes.paused, i === 4);
  }
  assert.equal(apiHitCount, 4);

  // Attempt 5 (during 15-min pause) is rejected locally WITHOUT hitting external API quota
  const blockedRes = (await validateAndSubmitTelegramEmailTask(
    db,
    { telegramUserId: tgUser.id, binding: b.binding, fetchImpl: combinedFetch },
    now0 + 60_000
  )) as Record<string, any>;
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.paused, true);
  assert.equal(apiHitCount, 4, 'API must NOT be called during 15-minute pause');

  // After 15-minute pause elapses + account is created on Google -> API returns exists: true via Bot callback!
  apiShouldExist = true;
  // Re-start active session cleanly for live callback test after pause window passes
  const futureNow = Date.now();
  db.telegramEmailVerifyGuards[0].pauseUntilMs = futureNow - 1000;
  ses.session!.startedAtMs = futureNow - 90_000;
  ses.session!.expiresAtMs = futureNow + 20 * 60 * 1000;
  ses.session!.promptMessageId = 9099;

  const botDoneRes = (await handleTelegramUpdate(
    {
      update_id: 99,
      callback_query: {
        id: 'cb_done_verify',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 9100 },
        data: 'tg_email_submit',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: combinedFetch }
  )) as Record<string, any>;
  assert.equal(botDoneRes.handled, 'callback_email_submit');
  assert.equal(botDoneRes.subRes.ok, true);
  assert.equal(apiHitCount, 5);

  // Floating toast must say "🔄 Checking..." first, and deleteMessage must delete temporary credential prompt
  const ackCall = sentCalls.find((c) => c.method === 'answerCallbackQuery' && c.body.callback_query_id === 'cb_done_verify');
  assert.equal(ackCall?.body?.text, '🔄 Checking...');
  const delCall = sentCalls.find((c) => c.method === 'deleteMessage' && c.body.message_id === 9099);
  assert.ok(delCall, 'temporary credentials prompt must be deleted from chat after creation');

  // Session temporary PII & password wiped; DB stores AES-encrypted password (not plaintext), purge removes it cleanly
  assert.equal('password' in ses.session, false);
  assert.equal('fullName' in ses.session, false);
  assert.equal('dob' in ses.session, false);
  const storedRaw = db.telegramEmailSubmissions[0];
  assert.equal('submittedPassword' in storedRaw, false);
  assert.ok(storedRaw.encryptedPassword);
  assert.ok(storedRaw.canonicalEmailHash);

  const purgeRes = purgeCompletedEmailDetails(db, [storedRaw.id]);
  assert.equal(purgeRes.purgedCount, 1);
  assert.equal('encryptedPassword' in storedRaw, false);
  assert.ok(storedRaw.canonicalEmailHash, 'compliance & duplicate hash retained after purge');
});

test('emailvalidation.io preset auto-configures /v1/info with apikey header and parses state/smtp_check responses', async () => {
  const { interpretEmailVerifyPayload, resolveEmailVerifyConfig, verifyEmailExistsViaApi } = await import(
    '../server/emailVerifier.mjs'
  );

  const cfg = resolveEmailVerifyConfig({ emailVerifyConfig: { apiKey: 'ema_demo_test_key_123' } });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.provider, 'emailvalidation.io');
  assert.equal(cfg.apiUrl, 'https://api.emailvalidation.io/v1/info');
  assert.equal(cfg.keyHeader, 'apikey');

  assert.equal(interpretEmailVerifyPayload({ state: 'deliverable', smtp_check: true }).exists, true);
  assert.equal(interpretEmailVerifyPayload({ state: 'undeliverable', smtp_check: false }).exists, false);

  let seenHeader = '';
  let seenUrl = '';
  const mockEvFetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    seenUrl = String(url);
    seenHeader = String((init.headers as Record<string, string>)?.apikey || '');
    return new Response(
      JSON.stringify({ email: 'kovenati123456@gmail.com', state: 'deliverable', smtp_check: true, reason: 'valid_mailbox' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  const res = await verifyEmailExistsViaApi('kovenati123456@gmail.com', { config: cfg, fetchImpl: mockEvFetch });
  assert.equal(res.ok, true);
  assert.equal(res.exists, true);
  assert.equal(seenHeader, 'ema_demo_test_key_123');
  assert.match(seenUrl, /^https:\/\/api\.emailvalidation\.io\/v1\/info\?email=/);
});

test('Telegram Bot supports shorthand /bind 67A9-EA72, direct /login permanent auto-bind, unbindAll & restore', async () => {
  process.env.FIREBASE_WEB_API_KEY = 'AIzaTestFirebaseMockKey';
  const sentCalls: SentCall[] = [];
  const baseFetch = makeMockTelegramFetch({ channelUserStatus: 'member', groupUserStatus: 'member', sentCalls });
  const mockAuthFetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const s = String(url);
    if (s.includes('identitytoolkit.googleapis.com/v1/accounts:signInWithPassword')) {
      const b = JSON.parse(String(init.body || '{}'));
      if (b.email === 'member@onlineearning.cv' && b.password === 'Secret#99') {
        return new Response(
          JSON.stringify({ localId: 'uid_direct_login', email: 'member@onlineearning.cv', displayName: 'Sunny Member' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ error: { message: 'INVALID_PASSWORD' } }), { status: 400 });
    }
    return baseFetch(url, init);
  }) as typeof fetch;

  // 1. Shorthand bind code 67A9-EA72 normalizes cleanly to OEBIND-67A9-EA72
  assert.equal(normalizeBindCodeInput('67A9-EA72'), 'OEBIND-67A9-EA72');
  assert.equal(normalizeBindCodeInput('67a9ea72'), 'OEBIND-67A9-EA72');
  const db: Record<string, any> = { telegramTesters: [], telegramVerifyLogs: [], telegramConfig: {} };
  const c = createBindCodeForUser(db, { uid: 'uid_short', email: 's@onlineearning.cv', name: 'S', appId: 'OE-SHORT' });
  const shortSuffix = String(c.bindCode).replace(/^OEBIND-/, '');
  const shortTg = { id: 444333222, username: 'short_binder', first_name: 'Short' };
  const shortRedeem = redeemBindCodeInBot(db, { rawCode: shortSuffix, fromUser: shortTg, bothJoined: true });
  assert.equal(shortRedeem.ok, true);
  assert.equal(shortRedeem.binding?.uid, 'uid_short');

  // 2. unbindAll wipes all bindings cleanly
  const unbindAllRes = unbindTelegramAccount(db, { unbindAll: true });
  assert.equal(unbindAllRes.removedCount, 1);
  assert.equal(db.telegramBindings.length, 0);

  // 3. Direct /login inside Telegram Bot verifies Firebase login, deletes password msg, permanently binds & never logs out
  const tgLoginUser = { id: 555666777, username: 'tg_login_user', first_name: 'LoginUser' };
  const loginRes = (await handleTelegramUpdate(
    {
      update_id: 201,
      message: {
        message_id: 3001,
        chat: { id: tgLoginUser.id, type: 'private' },
        from: tgLoginUser,
        text: '/login member@onlineearning.cv Secret#99',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: mockAuthFetch }
  )) as Record<string, any>;
  assert.equal(loginRes.handled, 'login_bind_success');
  assert.equal(loginRes.binding?.uid, 'uid_direct_login');
  assert.equal(loginRes.binding?.boundVia, 'tg_login');
  assert.equal(loginRes.binding?.permanentAccess, true);

  const deletedPwd = sentCalls.find((c) => c.method === 'deleteMessage' && c.body.message_id === 3001);
  assert.ok(deletedPwd, 'password message must be deleted immediately from Telegram chat');

  // Attempting to switch to a different account on this permanently bound TG ID is blocked
  const switchAttempt = (await handleTelegramUpdate(
    {
      update_id: 202,
      message: {
        message_id: 3002,
        chat: { id: tgLoginUser.id, type: 'private' },
        from: tgLoginUser,
        text: '/login other@onlineearning.cv Pass123',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: mockAuthFetch }
  )) as Record<string, any>;
  assert.equal(switchAttempt.handled, 'login_bind_failed');

  // 4. Stale pre-reset Firestore binding is refused; valid post-reset binding restores seamlessly
  const staleRes = restoreTelegramBindingForUser(db, {
    uid: 'uid_stale',
    telegramUserId: '111222333',
    boundAt: '2026-12-31T15:43:38.000Z',
  });
  assert.equal(staleRes.ok, false);
  assert.equal(staleRes.ignoredStale, true);

  const freshDb: Record<string, any> = {};
  const validRestore = restoreTelegramBindingForUser(freshDb, {
    uid: 'uid_direct_login',
    email: 'member@onlineearning.cv',
    telegramUserId: '555666777',
    boundAt: '2027-01-01T01:30:00.000Z',
    lockSignature: loginRes.binding.lockSignature,
  });
  assert.equal(validRestore.ok, true);
  assert.equal(validRestore.restored, true);
  assert.equal(freshDb.telegramBindings.length, 1);
});

test('Shared Web & APK verifyCreatedEmailWithGuard and /api/email-verify/check enforce auth, dotless rule, and 4-try pause', async () => {
  const db: Record<string, any> = {
    emailVerifyConfig: { apiUrl: 'https://verify.test/check', apiKey: 'ema_test_shared', strictRequired: true },
  };
  const mockApi = (async () =>
    new Response(JSON.stringify({ state: 'undeliverable', smtp_check: false }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  // Rejects dotted email before wasting API call
  const dotFail = await verifyCreatedEmailWithGuard(db, { uid: 'uid_web_1', email: 'a.b123456@gmail.com', fetchImpl: mockApi });
  assert.equal(dotFail.ok, false);
  assert.equal(dotFail.code, 400);

  // Enforces 4 attempts max across Website & Android APK per UID
  for (let i = 1; i <= 4; i++) {
    const r = (await verifyCreatedEmailWithGuard(db, {
      uid: 'uid_web_1',
      email: 'kovenati123456@gmail.com',
      fetchImpl: mockApi,
    })) as Record<string, any>;
    assert.equal(r.ok, false);
    assert.equal(r.attemptsLeft, 4 - i);
  }
  const locked = (await verifyCreatedEmailWithGuard(db, {
    uid: 'uid_web_1',
    email: 'kovenati123456@gmail.com',
    fetchImpl: mockApi,
  })) as Record<string, any>;
  assert.equal(locked.paused, true);
  assert.equal(locked.code, 429);

  // HTTP /api/email-verify/check requires Firebase idToken (401 when missing)
  const server = http.createServer(gatewayApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const unauth = await fetch(`http://127.0.0.1:${port}/api/email-verify/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'kovenati123456@gmail.com' }),
    });
    assert.equal(unauth.status, 401);
  } finally {
    server.close();
  }
});

test('Telegram QR deletes automatically when Expired/Cancelled, Check credits Paid deposits to Bot Balance, and parser handles FamPay footer words', async () => {
  const { parseFamEvent } = await import('../server/parser.mjs');
  const { creditPaidTelegramOrder, getTelegramBotWalletSummary } = await import('../server/telegramSecurity.mjs');

  // 1. Parser must NOT drop real FamPay incoming credits even if disclaimer text mentions "not debited" or "paid to"
  const creditWithFooter = parseFamEvent({
    title: 'You received ₹15.0 in your FamX account',
    text: 'Hey Sunny Kumar, You have successfully received ₹15.0 from Sunny Kumar. UTR: 621237323344. Note: your account was not debited; report if paid to wrong person.',
  });
  assert.ok(creditWithFooter);
  assert.equal(creditWithFooter.eventType, 'CREDIT');
  assert.equal(creditWithFooter.amount, 15);
  assert.equal(creditWithFooter.utr, '621237323344');

  // Outgoing transfers still return null cleanly
  assert.equal(
    parseFamEvent({ title: 'You sent ₹50.0', text: 'You sent ₹50.0 from your account via UPI.' }),
    null
  );

  // 2. Full Telegram payment check + QR auto-delete + balance crediting + concise UI check
  const sentCalls: SentCall[] = [];
  let nextPhotoId = 1000;
  const baseFetch = makeMockTelegramFetch({
    channelUserStatus: 'member',
    groupUserStatus: 'member',
    sentCalls,
  });
  const qrFetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    const sUrl = String(url);
    if (sUrl.endsWith('/sendPhoto')) {
      nextPhotoId += 1;
      await baseFetch(url, init);
      return new Response(JSON.stringify({ ok: true, result: { message_id: nextPhotoId } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return baseFetch(url, init);
  }) as typeof fetch;

  const db: Record<string, any> = {
    telegramTesters: [],
    telegramVerifyLogs: [],
    telegramConfig: { publicUrl: 'https://onlineearning-portal.onrender.com' },
    orders: [],
    transactions: [],
  };
  const tgUser = { id: 7368123199, username: 'pay_tester', first_name: 'PayTest' };
  const code = createBindCodeForUser(db, {
    uid: 'uid_pay_add',
    email: 'payadd@onlineearning.cv',
    name: 'Pay Add',
    appId: 'OE-888888',
  });
  const bound = redeemBindCodeInBot(db, { rawCode: code.bindCode, fromUser: tgUser, bothJoined: true });
  assert.equal(bound.ok, true);

  // Create expired QR order -> Check Payment immediately deletes expired QR image and offers New QR
  const qr1 = (await handleTelegramUpdate(
    {
      update_id: 301,
      callback_query: {
        id: 'cb_amt_15_exp',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 900 },
        data: 'tg_pay_amt_15',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: qrFetch }
  )) as Record<string, any>;
  assert.equal(qr1.handled, 'callback_receive_order');
  assert.equal(qr1.order.telegramQrMessageId, 1001);

  const qrPhotoCall = sentCalls.find((c) => c.method === 'sendPhoto');
  assert.equal(String(qrPhotoCall?.body?.caption || '').includes('<blockquote>'), false, 'QR caption must be concise without blockquote bloat');

  // Force order past 2-minute expiry
  qr1.order.createdAt = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  qr1.order.expiresAt = new Date(Date.now() - 60 * 1000).toISOString();

  const expChk = (await handleTelegramUpdate(
    {
      update_id: 302,
      callback_query: {
        id: 'cb_chk_exp',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 1001 },
        data: `tg_pay_check_${qr1.order.orderId}`,
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: qrFetch }
  )) as Record<string, any>;
  assert.equal(expChk.status, 'EXPIRED');
  assert.equal(expChk.qrDeleted, true);
  assert.ok(
    sentCalls.some((c) => c.method === 'deleteMessage' && c.body.message_id === 1001),
    'Expired QR photo must be deleted immediately on check'
  );

  // Create fresh active order -> incoming transaction arrives -> Check Payment adds ₹25 to Bot Balance & deletes QR
  const qr2 = (await handleTelegramUpdate(
    {
      update_id: 303,
      callback_query: {
        id: 'cb_amt_25_ok',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 901 },
        data: 'tg_pay_amt_25',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: qrFetch }
  )) as Record<string, any>;
  assert.equal(qr2.order.telegramQrMessageId, 1002);

  db.transactions.push({
    txId: 'TX_PAY_25',
    amount: qr2.order.amount,
    utr: '912345678902',
    raw: `You received ₹${qr2.order.amount} via FamX UTR 912345678902`,
    receivedAt: new Date().toISOString(),
  });

  const paidChk = (await handleTelegramUpdate(
    {
      update_id: 304,
      callback_query: {
        id: 'cb_chk_paid',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 1002 },
        data: `tg_pay_check_${qr2.order.orderId}`,
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: qrFetch }
  )) as Record<string, any>;
  assert.equal(paidChk.paid, true);
  assert.equal(paidChk.credited, true);
  assert.ok(sentCalls.some((c) => c.method === 'deleteMessage' && c.body.message_id === 1002));

  // Idempotent re-credit never duplicates wallet balance
  const dupCredit = creditPaidTelegramOrder(db, qr2.order);
  assert.equal(dupCredit.alreadyCredited, true);
  const wallet = getTelegramBotWalletSummary(db, { uid: 'uid_pay_add', telegramUserId: String(tgUser.id) });
  assert.equal(wallet.addedBalance, qr2.order.baseAmount);

  // Verify tg_balance displays added UPI amount cleanly
  const balRes = (await handleTelegramUpdate(
    {
      update_id: 305,
      callback_query: {
        id: 'cb_bal_after_pay',
        from: tgUser,
        message: { chat: { id: tgUser.id, type: 'private' }, message_id: 1003 },
        data: 'tg_balance',
      },
    },
    { db, token: '999:TEST_TOKEN', fetchImpl: qrFetch }
  )) as Record<string, any>;
  assert.equal(balRes.wallet?.addedBalance, qr2.order.baseAmount);
  const balText = String(sentCalls.filter((c) => c.method === 'sendMessage').at(-1)?.body?.text || '');
  assert.match(balText, /Added \(UPI\):.*25/);
  assert.equal(balText.includes('<blockquote>'), false, 'Balance message must be concise');
});

test('Permanent Telegram login persists via Firestore idToken, /api/telegram/admin/restore-bindings bulk-hydrates Render, and mark-bonus-credited succeeds cleanly', async () => {
  const { restoreAllBindingsFromFirestore } = await import('../server/telegramSecurity.mjs');
  const db: Record<string, any> = {};

  // Bulk restore skips pre-reset binds and restores valid post-reset binds safely
  const bulkRes = restoreAllBindingsFromFirestore(db, [
    {
      uid: 'uid_pre',
      telegramUserId: '111000111',
      boundAt: '2026-12-31T15:00:00.000Z',
    },
    {
      uid: 'uid_post_1',
      email: 'post1@onlineearning.cv',
      telegramUserId: '7368123191',
      boundAt: '2027-01-01T01:30:00.000Z',
      bonusCredited: true,
      lockSignature: 'a'.repeat(64),
    },
  ]);
  assert.equal(bulkRes.restoredCount, 1);
  assert.equal(db.telegramBindings.length, 1);
  assert.equal(db.telegramBindings[0].telegramUserId, '7368123191');

  // HTTP /api/telegram/admin/restore-bindings and /mark-bonus-credited both succeed with 200 OK
  const server = http.createServer(gatewayApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/telegram/admin/restore-bindings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'tg-test-key' },
      body: JSON.stringify({
        bindings: [
          {
            uid: 'uid_http_restored',
            email: 'http@onlineearning.cv',
            telegramUserId: '888999000',
            boundAt: '2027-01-01T02:00:00.000Z',
            lockSignature: 'b'.repeat(64),
          },
        ],
      }),
    });
    assert.equal(r.status, 200);
    const rJson = (await r.json()) as Record<string, any>;
    assert.equal(rJson.ok, true);
    assert.equal(rJson.restoredCount >= 1, true);

    const markRes = await fetch(`http://127.0.0.1:${port}/api/telegram/admin/mark-bonus-credited`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': 'tg-test-key' },
      body: JSON.stringify({ uid: 'uid_http_restored' }),
    });
    assert.equal(markRes.status, 200);
    const markJson = (await markRes.json()) as Record<string, any>;
    assert.equal(markJson.ok, true);
    assert.equal(markJson.binding?.bonusStatus, 'Credited');

    // Webhook must return 503 (so Telegram retries) if bot token is missing after container reboot
    const prevEnvTok = process.env.TELEGRAM_BOT_TOKEN;
    const savedDb = readStoreDb();
    const prevDbTok = savedDb.telegramConfig?.botToken;
    process.env.TELEGRAM_BOT_TOKEN = '';
    if (savedDb.telegramConfig) {
      savedDb.telegramConfig.botToken = '';
      writeStoreDb(savedDb);
    }
    const unconfHook = await fetch(`http://127.0.0.1:${port}/api/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ update_id: 9999 }),
    });
    assert.equal(unconfHook.status, 503);
    if (savedDb.telegramConfig && prevDbTok !== undefined) {
      savedDb.telegramConfig.botToken = prevDbTok;
      writeStoreDb(savedDb);
    }
    process.env.TELEGRAM_BOT_TOKEN = prevEnvTok || '';
  } finally {
    server.close();
  }
});

test('Standalone TG Mini App authenticates solely by Telegram ID token, syncs ₹5+ balance & withdraws cleanly without website login', async () => {
  const botToken = '99887766:TEST_TOKEN_TG_MINI_APP';
  const prevTok = process.env.TELEGRAM_BOT_TOKEN;
  process.env.TELEGRAM_BOT_TOKEN = botToken;

  const tgUser = { id: 912345678, username: 'tg_only_user', first_name: 'Riya' };
  const signedTok = createMiniAppAccessToken({ tgUser, botToken });
  assert.ok(signedTok?.tgSig);

  const db = readStoreDb();
  // Credit a UPI deposit + ₹5 bind bonus strictly keyed by Telegram ID (even with zero Website session)
  db.telegramBindings.unshift({
    uid: 'uid_tg_standalone_1',
    name: 'Riya',
    email: '',
    appId: 'OE-TG1',
    telegramUserId: String(tgUser.id),
    telegramUsername: tgUser.username,
    bonusAmount: 5,
    bonusStatus: 'Credited',
    boundAt: new Date().toISOString(),
  });
  db.telegramWalletCredits.unshift({
    id: 'TGPAY_STANDALONE_1',
    orderId: 'FAM_STANDALONE_1',
    uid: 'uid_tg_standalone_1',
    telegramUserId: String(tgUser.id),
    amount: 40,
    paidAmount: 40,
    status: 'Credited',
    createdAtMs: Date.now(),
    createdAt: new Date().toISOString(),
  });
  writeStoreDb(db);

  const server = http.createServer(gatewayApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const bootRes = await fetch(`http://127.0.0.1:${port}/api/tg-app/bootstrap`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tgToken: signedTok }),
    });
    assert.equal(bootRes.status, 200);
    const bootJson = (await bootRes.json()) as Record<string, any>;
    assert.equal(bootJson.ok, true);
    assert.equal(bootJson.botWallet?.bindBonusAmt, 5);
    assert.equal(bootJson.botWallet?.availableBalance, 45); // ₹40 deposit + ₹5 bind bonus

    // Save Bank + Withdraw ₹25 (₹25 + ₹6.25 tax = ₹31.25 deducted -> ₹13.75 left) purely with TG token
    const wdRes = await fetch(`http://127.0.0.1:${port}/api/tg-app/withdraw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tgToken: signedTok,
        bankName: 'State Bank of India',
        bankHolder: 'Riya Kumari',
        bankAccount: '31234567890',
        bankIfsc: 'SBIN0001234',
        amount: 25,
      }),
    });
    assert.equal(wdRes.status, 200);
    const wdJson = (await wdRes.json()) as Record<string, any>;
    assert.equal(wdJson.ok, true);
    assert.equal(wdJson.withdrawal?.amount, 25);
    assert.equal(wdJson.withdrawal?.totalDeducted, 31.25);
    assert.equal(wdJson.botWallet?.availableBalance, 13.75);
    assert.equal(wdJson.bankAccount?.bankIfsc, 'SBIN0001234');
  } finally {
    process.env.TELEGRAM_BOT_TOKEN = prevTok || '';
    server.close();
  }
});
