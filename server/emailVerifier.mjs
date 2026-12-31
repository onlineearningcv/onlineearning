/**
 * Pluggable External Gmail Existence Verification Client.
 *
 * Designed so the user can drop in any external email-existence API
 * (ZeroBounce, Kickbox, Abstract, RapidAPI Gmail checker, or custom endpoint)
 * via Environment Variables or Admin `/api/email-verify/config`.
 */

function readDotPath(obj, dotPath) {
  if (!obj || typeof obj !== 'object' || !dotPath) return undefined;
  const parts = String(dotPath).split('.').map((p) => p.trim()).filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  return cur;
}

/**
 * @param {Record<string, any> | null} [db]
 */
export function resolveEmailVerifyConfig(db = null) {
  const saved = db?.emailVerifyConfig || {};
  const apiKey = String(
    process.env.EMAILVALIDATION_KEY || process.env.EMAIL_VERIFY_API_KEY || saved.apiKey || ''
  ).trim();
  const isEmailValidationIoKey = apiKey.startsWith('ema_');
  const rawApiUrl = String(process.env.EMAIL_VERIFY_API_URL || saved.apiUrl || '').trim();
  const apiUrl = rawApiUrl || (apiKey && isEmailValidationIoKey ? 'https://api.emailvalidation.io/v1/info' : '');
  const isEmailValidationIoUrl = /emailvalidation\.io/i.test(apiUrl);
  const method = String(process.env.EMAIL_VERIFY_METHOD || saved.method || 'GET').trim().toUpperCase() === 'POST'
    ? 'POST'
    : 'GET';
  const emailParam = String(process.env.EMAIL_VERIFY_PARAM || saved.emailParam || 'email').trim();
  const keyHeader = String(
    process.env.EMAIL_VERIFY_KEY_HEADER || saved.keyHeader || (isEmailValidationIoKey || isEmailValidationIoUrl ? 'apikey' : 'Authorization')
  ).trim();
  const keyQueryParam = String(process.env.EMAIL_VERIFY_KEY_PARAM || saved.keyQueryParam || '').trim();
  const rapidApiHost = String(process.env.EMAIL_VERIFY_RAPIDAPI_HOST || saved.rapidApiHost || '').trim();
  const existsField = String(process.env.EMAIL_VERIFY_EXISTS_FIELD || saved.existsField || '').trim();
  const strictRequired =
    String(process.env.EMAIL_VERIFY_REQUIRED || '').trim().toLowerCase() === 'true' ||
    Boolean(saved.strictRequired);

  return {
    configured: Boolean(apiUrl),
    provider: isEmailValidationIoUrl || isEmailValidationIoKey ? 'emailvalidation.io' : 'custom',
    apiUrl,
    apiKey,
    method,
    emailParam,
    keyHeader,
    keyQueryParam,
    rapidApiHost,
    existsField,
    strictRequired: strictRequired || Boolean(apiUrl),
  };
}

export function maskSecretValue(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

/**
 * Evaluate heterogeneous JSON responses from common email validation providers
 * into a deterministic `{ decided, exists, reason }`.
 * @param {any} payload
 * @param {string} [customExistsField]
 */
export function interpretEmailVerifyPayload(payload, customExistsField = '') {
  if (payload == null || typeof payload !== 'object') {
    return { decided: false, exists: false, reason: 'Invalid JSON response from verification API' };
  }

  if (customExistsField) {
    const customVal = readDotPath(payload, customExistsField);
    if (typeof customVal === 'boolean') {
      return { decided: true, exists: customVal, reason: customVal ? 'Valid account' : 'Not registered yet' };
    }
    if (typeof customVal === 'string') {
      const low = customVal.trim().toLowerCase();
      if (['true', 'valid', 'exists', 'deliverable', 'ok', 'registered', 'active', 'yes'].includes(low)) {
        return { decided: true, exists: true, reason: low };
      }
      if (['false', 'invalid', 'not_found', 'undeliverable', 'unregistered', 'no', 'does_not_exist'].includes(low)) {
        return { decided: true, exists: false, reason: low };
      }
    }
  }

  // Status & state string checks (emailvalidation.io `state`/`status`, ZeroBounce, Abstract, Kickbox)
  const stateVal = String(payload.state || payload.result?.state || payload.data?.state || '')
    .trim()
    .toLowerCase();
  if (stateVal === 'deliverable') {
    return { decided: true, exists: true, reason: payload.reason || 'deliverable' };
  }
  if (stateVal === 'undeliverable') {
    return { decided: true, exists: false, reason: payload.reason || 'undeliverable' };
  }

  // Explicit boolean checks common across verification APIs (including emailvalidation.io `smtp_check`)
  const boolCandidates = [
    payload.exists,
    payload.smtp_check,
    payload.is_valid,
    payload.valid,
    payload.registered,
    payload.deliverable,
    payload.smtp_valid,
    payload.is_smtp_valid?.value,
    payload.data?.exists,
    payload.data?.smtp_check,
    payload.data?.valid,
    payload.data?.deliverable,
    payload.result?.exists,
    payload.result?.valid,
  ];
  for (const cand of boolCandidates) {
    if (typeof cand === 'boolean') {
      return { decided: true, exists: cand, reason: cand ? 'exists_true' : 'exists_false' };
    }
  }

  const statusVal = String(
    payload.status || payload.deliverability || payload.result?.status || payload.data?.status || ''
  )
    .trim()
    .toLowerCase();
  if (['valid', 'deliverable', 'exists', 'registered', 'active'].includes(statusVal)) {
    return { decided: true, exists: true, reason: statusVal };
  }
  if (['invalid', 'undeliverable', 'not_found', 'does_not_exist', 'unregistered', 'mailbox_not_found'].includes(statusVal)) {
    return { decided: true, exists: false, reason: statusVal };
  }

  return { decided: false, exists: false, reason: 'Unrecognized verification payload schema' };
}

/**
 * Call the configured Email Verification API with strict timeout & header support.
 * @param {string} email
 * @param {{ db?: Record<string, any> | null, config?: Record<string, any> | null, fetchImpl?: typeof globalThis.fetch, timeoutMs?: number }} [opts]
 */
export async function verifyEmailExistsViaApi(
  email,
  { db = null, config = null, fetchImpl = globalThis.fetch, timeoutMs = 35000 } = {}
) {
  const cfg = config || resolveEmailVerifyConfig(db);
  if (!cfg.configured) {
    return {
      ok: !cfg.strictRequired,
      configured: false,
      exists: !cfg.strictRequired,
      notConfigured: true,
      error: cfg.strictRequired
        ? 'Email Verification API not configured yet. Supply API URL & credentials first.'
        : '',
    };
  }

  const targetEmail = String(email || '').trim().toLowerCase();
  const headers = { Accept: 'application/json' };
  if (cfg.apiKey) {
    if (cfg.keyHeader.toLowerCase() === 'authorization' && !/^bearer\s+/i.test(cfg.apiKey)) {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    } else if (cfg.keyHeader) {
      headers[cfg.keyHeader] = cfg.apiKey;
    }
  }
  if (cfg.rapidApiHost) {
    headers['x-rapidapi-host'] = cfg.rapidApiHost;
  }

  let requestUrl = cfg.apiUrl;
  const init = { method: cfg.method, headers };

  if (cfg.method === 'POST') {
    headers['Content-Type'] = 'application/json';
    const bodyObj = { [cfg.emailParam]: targetEmail };
    if (cfg.keyQueryParam && cfg.apiKey) {
      bodyObj[cfg.keyQueryParam] = cfg.apiKey;
    }
    init.body = JSON.stringify(bodyObj);
  } else {
    const parsed = new URL(cfg.apiUrl);
    if (!parsed.searchParams.has(cfg.emailParam)) {
      parsed.searchParams.set(cfg.emailParam, targetEmail);
    }
    if (cfg.keyQueryParam && cfg.apiKey) {
      parsed.searchParams.set(cfg.keyQueryParam, cfg.apiKey);
    }
    requestUrl = parsed.toString();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  init.signal = controller.signal;

  try {
    const res = await fetchImpl(requestUrl, init);
    const data = await res.json().catch(() => null);
    if (res.status === 429) {
      const apiErrCode = data?.error?.code || data?.code || 'rate_limit_exceeded';
      return {
        ok: false,
        configured: true,
        rateLimited: true,
        errorCode: apiErrCode,
        exists: false,
        status: 429,
        error:
          apiErrCode === 'quota_exceeded' || apiErrCode === 'overage_quota_exceeded'
            ? 'Monthly email validation quota exhausted (quota_exceeded). Upgrade plan or wait for reset.'
            : 'Email verification rate limit reached. Wait a few seconds and retry.',
      };
    }
    if (!res.ok) {
      const apiErrCode = data?.error?.code || data?.code || '';
      if (apiErrCode) console.warn('Email verify API error:', res.status, apiErrCode);
      return {
        ok: false,
        configured: true,
        errorCode: apiErrCode,
        exists: false,
        status: res.status,
        error: data?.error?.message || data?.message || data?.error || `Verification API HTTP ${res.status}`,
      };
    }
    const interpreted = interpretEmailVerifyPayload(data, cfg.existsField);
    if (!interpreted.decided) {
      return {
        ok: false,
        configured: true,
        exists: false,
        status: 502,
        error: interpreted.reason,
        raw: data,
      };
    }
    return {
      ok: true,
      configured: true,
      exists: interpreted.exists,
      reason: interpreted.reason,
      raw: data,
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      exists: false,
      status: 504,
      error: err?.name === 'AbortError' ? `Verification API timed out (${Math.round(timeoutMs / 1000)}s).` : err?.message || 'Verification network error',
    };
  } finally {
    clearTimeout(timer);
  }
}
