'use strict';
// Test Claude (Dashboard #52, Ryan 2026-12-01): one tiny request with the practice's
// Anthropic key, so Settings → Connections can say whether Claude works and, if not,
// Anthropic's own reason (a billing problem shows as "credit balance is too low").
// No patient data: the request is "Reply with OK." and one token back.
// The key is never stored here, logged or put in the result.

const API = 'https://api.anthropic.com/v1';
const VERSION = '2023-06-01';

const clean = (s, key) => String(s || '')
  .split(key || '\u0000').join('[key]')
  .replace(/sk-ant-[A-Za-z0-9_-]+/g, '[key]')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 300);

async function testClaude(key, { fetchImpl = globalThis.fetch, timeoutMs = 20000 } = {}) {
  if (!key) return { ok: false, reason: 'No Anthropic key is set.' };
  const headers = { 'x-api-key': key, 'anthropic-version': VERSION, 'content-type': 'application/json' };
  const call = async (url, init) => {
    const res = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(timeoutMs) });
    let body = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    return { status: res.status, body };
  };
  const why = (r) => clean(r.body?.error?.message || `Anthropic answered ${r.status}.`, key);
  try {
    // 1. The key: list the models it can use (free).
    const list = await call(`${API}/models?limit=50`, { method: 'GET' });
    if (list.status !== 200) return { ok: false, status: list.status, reason: why(list) };
    const ids = (list.body?.data || []).map((m) => String(m.id || '')).filter(Boolean);
    if (!ids.length) return { ok: false, status: 200, reason: 'This key can\'t use any Claude model.' };
    const model = ids.find((id) => /haiku/i.test(id)) || ids[0];
    // 2. Billing and limits: the smallest real request.
    const msg = await call(`${API}/messages`, {
      method: 'POST',
      body: JSON.stringify({ model, max_tokens: 1, messages: [{ role: 'user', content: 'Reply with OK.' }] }),
    });
    if (msg.status !== 200) return { ok: false, status: msg.status, reason: why(msg), model };
    return { ok: true, status: 200, model };
  } catch (err) {
    const timedOut = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    return { ok: false, reason: timedOut ? 'Anthropic didn\'t answer in time. Check this server\'s internet connection.' : `Couldn't reach Anthropic (${clean(err && (err.cause?.code || err.code || err.message), key) || 'network error'}). Check this server's internet connection.` };
  }
}

module.exports = { testClaude };
