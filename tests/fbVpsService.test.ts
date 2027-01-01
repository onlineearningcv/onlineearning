import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oe-fb-vps-test-'));
process.env.FB_VPS_DATA_DIR = tmpDir;
process.env.OE_NO_LISTEN = '1';
process.env.VPS_API_KEY = 'test-vps-secret-key';

const {
  computeProofHashes,
  generateStrongFbPassword,
  hammingDistanceHex64,
  normalizeFacebookProfileUrl,
} = await import('../vps-fb-service/fbEngine.mjs');
const { fbVpsApp } = await import('../vps-fb-service/server.mjs');

test('normalizeFacebookProfileUrl canonicalizes desktop, mobile & numeric profile IDs and blocks invalid links', () => {
  const desk = normalizeFacebookProfileUrl('https://www.facebook.com/Rahul.Sharma.998/?mibextid=ZbWKwL');
  const mob = normalizeFacebookProfileUrl('https://m.facebook.com/rahul.sharma.998/');
  assert.equal(desk.valid, true);
  assert.equal(mob.valid, true);
  assert.equal(desk.canonicalKey, mob.canonicalKey);
  assert.equal(desk.canonicalUrl, 'https://www.facebook.com/rahul.sharma.998');

  const idUrl = normalizeFacebookProfileUrl('https://m.facebook.com/profile.php?id=100088776655443&ref=bookmarks');
  assert.equal(idUrl.valid, true);
  assert.equal(idUrl.profileType, 'id');
  assert.equal(idUrl.canonicalKey, 'fb:id:100088776655443');

  const badDomain = normalizeFacebookProfileUrl('https://instagram.com/rahul99');
  assert.equal(badDomain.valid, false);
  const badLogin = normalizeFacebookProfileUrl('https://www.facebook.com/login');
  assert.equal(badLogin.valid, false);
});

test('generateStrongFbPassword produces high-entropy 18-char passwords & hammingDistanceHex64 detects similarity', () => {
  const p1 = generateStrongFbPassword(18);
  const p2 = generateStrongFbPassword(18);
  assert.equal(p1.length, 18);
  assert.notEqual(p1, p2);
  assert.match(p1, /[A-Z]/);
  assert.match(p1, /[a-z]/);
  assert.match(p1, /\d/);
  assert.match(p1, /[^A-Za-z0-9]/);

  assert.equal(hammingDistanceHex64('0000000000000000', '0000000000000003'), 2);
});

test('VPS API enforces x-api-key, checks profile duplicates, applies 4-try pause, and catches duplicate screenshots', async () => {
  const server = http.createServer(fbVpsApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const hdrs = { 'Content-Type': 'application/json', 'x-api-key': 'test-vps-secret-key' };

  try {
    const health = await fetch(`${base}/health`).then((r) => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.service, 'oe-fb-vps-service');

    const unauth = await fetch(`${base}/api/fb-task/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: 'u1' }),
    });
    assert.equal(unauth.status, 401);

    const sesRes = await fetch(`${base}/api/fb-task/session`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ uid: 'u1' }),
    });
    assert.equal(sesRes.status, 201);
    const sesJson = (await sesRes.json()) as Record<string, any>;
    assert.ok(sesJson.session?.password.length === 18);

    const okChk = await fetch(`${base}/api/fb-task/check-profile`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({
        uid: 'u1',
        profileUrl: 'https://www.facebook.com/Ananya.Devi.55',
        email: 'ananyadevi112233@gmail.com',
        commit: true,
      }),
    });
    assert.equal(okChk.status, 200);

    const dupChk = await fetch(`${base}/api/fb-task/check-profile`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({
        uid: 'u2',
        profileUrl: 'https://m.facebook.com/ananya.devi.55?ref=share',
      }),
    });
    assert.equal(dupChk.status, 409);

    for (let i = 0; i < 4; i += 1) {
      await fetch(`${base}/api/fb-task/check-profile`, {
        method: 'POST',
        headers: hdrs,
        body: JSON.stringify({ uid: 'u3', profileUrl: 'https://badsite.com/user' }),
      });
    }
    const pausedRes = await fetch(`${base}/api/fb-task/check-profile`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ uid: 'u3', profileUrl: 'https://facebook.com/valid.user99' }),
    });
    assert.equal(pausedRes.status, 429);

    const fakePngB64 = Buffer.from('fake-png-proof-bytes-1234567890').toString('base64');
    const dataUrl = `data:image/png;base64,${fakePngB64}`;
    const p1 = await fetch(`${base}/api/fb-task/verify-proof`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ uid: 'u1', imageDataUrl: dataUrl }),
    });
    assert.equal(p1.status, 200);

    const p2 = await fetch(`${base}/api/fb-task/verify-proof`, {
      method: 'POST',
      headers: hdrs,
      body: JSON.stringify({ uid: 'u2', imageDataUrl: dataUrl }),
    });
    assert.equal(p2.status, 409);

    const hashes = await computeProofHashes(Buffer.from('fake-png-proof-bytes-1234567890'));
    assert.equal(hashes.sha256.length, 64);
  } finally {
    server.close();
  }
});
