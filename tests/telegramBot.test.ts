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
const { gatewayApp } = await import('../server/index.mjs');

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
    const body: Record<string, any> = init.body ? JSON.parse(String(init.body)) : {};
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
  } finally {
    process.env.TELEGRAM_BOT_TOKEN = '';
    server.close();
  }
});
