'use strict';
// AI and web page service connections (CONTRACT §4 `uses`, §8; TDC-Office-Plan #273, approved
// by Ryan 2026-12-02). One key per service, entered once in Settings → Connections, kept in the
// Dashboard's own data folder (data/connections.env, mode 600; Dashboard #58: the gateway also
// mounts the shared folder, so the keys don't live there) and copied into the module.env of each switched-on module whose manifest
// `uses` the group. A module that uses Open Dental gets only the AI keys ticked
// "OK for patient information (BAA signed)". Web page services never see patient data: no tick.
// QuickBooks Online (#391, approved 2026-12-11): the owner's Intuit app (client ID + secret) for
// Practice Numbers; read-only books, no patient data, no tick. The sign-in itself happens in the
// module; there is no key-only check, so no Test button.
// Keys are write-only: never sent to a browser, logged, or put in history.

const fs = require('fs');
const path = require('path');
const { testClaude } = require('./claudetest');

const SERVICES = {
  claude: {
    group: 'ai', name: 'Claude (Anthropic)', short: 'Claude', env: 'ANTHROPIC_API_KEY',
    shape: /^sk-ant-[A-Za-z0-9_-]{20,300}$/, hint: 'Starts with sk-ant-', where: 'console.anthropic.com → API keys',
  },
  openai: {
    group: 'ai', name: 'OpenAI', short: 'OpenAI', env: 'OPENAI_API_KEY',
    shape: /^sk-[A-Za-z0-9_-]{20,300}$/, hint: 'Starts with sk-', where: 'platform.openai.com → API keys',
  },
  gemini: {
    group: 'ai', name: 'Google Gemini', short: 'Gemini', env: 'GEMINI_API_KEY',
    shape: /^[A-Za-z0-9_-]{30,100}$/, hint: 'Usually starts with AIza', where: 'aistudio.google.com → Get API key',
  },
  apify: {
    group: 'scrapers', name: 'Apify', short: 'Apify', env: 'APIFY_TOKEN',
    shape: /^apify_api_[A-Za-z0-9]{20,100}$/, hint: 'Starts with apify_api_', where: 'apify.com → Settings → API & Integrations',
    note: 'Needed for Amazon links and web searches; also opens pages that block servers.',
  },
  scrapingbee: {
    group: 'scrapers', name: 'ScrapingBee', short: 'ScrapingBee', env: 'SCRAPINGBEE_KEY',
    shape: /^[A-Za-z0-9]{30,120}$/, hint: 'Letters and numbers, from your ScrapingBee dashboard', where: 'scrapingbee.com → Dashboard',
  },
  brightdata: {
    group: 'scrapers', name: 'Bright Data', short: 'Bright Data', env: 'BRIGHTDATA_KEY', zoneEnv: 'BRIGHTDATA_ZONE',
    shape: /^[A-Za-z0-9_-]{20,120}$/, hint: 'A Web Unlocker API key', where: 'brightdata.com → Account settings → API keys',
    zoneShape: /^[a-z0-9_-]{1,64}$/,
    zoneLabel: 'Zone name', zoneHint: 'The Web Unlocker zone, for example web_unlocker1',
  },
  quickbooks: {
    group: 'quickbooks', name: 'QuickBooks Online', short: 'QuickBooks', env: 'QBO_CLIENT_ID', zoneEnv: 'QBO_CLIENT_SECRET',
    shape: /^[A-Za-z0-9]{20,100}$/, hint: 'From your app at developer.intuit.com → Keys & credentials', where: 'developer.intuit.com → My apps',
    keyLabel: 'Client ID', zoneLabel: 'Client secret', zoneHint: 'Same page, under the Client ID', zoneShape: /^[A-Za-z0-9]{20,100}$/, zoneSecret: true,
    noTest: true, note: 'Practice Numbers reads the monthly Profit & Loss for overhead and profit. Read-only books, never patient information, so no BAA is needed.',
  },
};
const GROUPS = {
  ai: { name: 'AI', orderEnv: 'AI_ORDER', ids: ['claude', 'openai', 'gemini'] },
  scrapers: { name: 'Web page services', orderEnv: 'SCRAPER_ORDER', ids: ['apify', 'scrapingbee', 'brightdata'] },
  quickbooks: { name: 'QuickBooks Online', orderEnv: null, ids: ['quickbooks'] },
};
// Every line the Dashboard manages in a module.env. Other lines are left alone.
const MANAGED = [...Object.values(SERVICES).flatMap((s) => [s.env, s.zoneEnv].filter(Boolean)), ...Object.values(GROUPS).map((g) => g.orderEnv).filter(Boolean)];

// What each known module uses, until its manifest says so itself (CONTRACT §4). The two are
// combined, so a module that hasn't added `uses` yet keeps getting its keys.
const DEFAULT_USES = { voice: ['ai'], insurance: ['ai'], supply: ['ai', 'scrapers'], numbers: ['quickbooks'] };

// Where #273 first kept the file; moved to the data folder on start (#58).
const legacyPath = (sharedDir) => path.join(sharedDir, '.dashboard', 'connections.env');

function parse(text) {
  const m = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0 && !line.startsWith('#')) m.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
  }
  return m;
}

class Connections {
  // file: data/connections.env. sharedDir: the shared folder, to bring in a file from before #58.
  constructor(file, { sharedDir } = {}) {
    this.file = file;
    if (sharedDir) this.moveIn(legacyPath(sharedDir));
  }

  moveIn(old) {
    let text;
    try { text = fs.readFileSync(old, 'utf8'); } catch { return false; }
    if (!fs.existsSync(this.file)) this.write(parse(text));
    fs.rmSync(old, { force: true });
    try { fs.rmdirSync(path.dirname(old)); } catch { /* not empty or gone */ }
    return true;
  }

  read() { try { return parse(fs.readFileSync(this.file, 'utf8')); } catch { return new Map(); } }
  write(map) {
    const p = this.file;
    fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 });
    const body = [...map].filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}=${v}`).join('\n');
    fs.writeFileSync(p + '.tmp', body ? body + '\n' : '', { mode: 0o600 });
    fs.renameSync(p + '.tmp', p);
  }

  key(id) { return this.read().get(SERVICES[id].env) || ''; }
  zone(id) { return SERVICES[id].zoneEnv ? this.read().get(SERVICES[id].zoneEnv) || '' : ''; }
  has(id) { return !!this.key(id) && (!SERVICES[id].zoneEnv || !!this.zone(id)); }
  baa() { return new Set((this.read().get('BAA') || '').split(',').filter((x) => SERVICES[x]?.group === 'ai')); }
  order(group) {
    const g = GROUPS[group];
    if (!g.orderEnv) return [...g.ids];
    const saved = (this.read().get(g.orderEnv) || '').split(',').filter((x) => g.ids.includes(x));
    return [...new Set([...saved, ...g.ids])];
  }

  // Values never checked here beyond their shape; the services check them (Test).
  setKey(id, key, zone) {
    const s = SERVICES[id]; const m = this.read();
    if (key) m.set(s.env, key); else m.delete(s.env);
    if (s.zoneEnv) { if (key && zone) m.set(s.zoneEnv, zone); else if (!key) m.delete(s.zoneEnv); }
    this.write(m);
  }
  setBaa(id, on) {
    const b = this.baa(); if (on) b.add(id); else b.delete(id);
    const m = this.read(); m.set('BAA', [...b].join(',')); this.write(m);
  }
  setFirst(group, id) {
    const g = GROUPS[group]; if (!g.orderEnv || !g.ids.includes(id)) return;
    const m = this.read(); m.set(g.orderEnv, [id, ...this.order(group).filter((x) => x !== id)].join(',')); this.write(m);
  }

  // What a module should hold. mod: { id, enabled, builtIn }, info: { uses: [], opendental }.
  wanted(mod, info) {
    const out = {};
    if (mod.enabled === false || mod.builtIn) return out;
    const uses = new Set(info.uses || []);
    const baa = this.baa();
    const patients = info.opendental !== 'none';
    for (const [group, g] of Object.entries(GROUPS)) {
      if (!uses.has(group)) continue;
      const given = this.order(group).filter((id) => this.has(id) && (group !== 'ai' || !patients || baa.has(id)));
      for (const id of given) {
        out[SERVICES[id].env] = this.key(id);
        if (SERVICES[id].zoneEnv) out[SERVICES[id].zoneEnv] = this.zone(id);
      }
      if (given.length && g.orderEnv) out[g.orderEnv] = given.join(',');
    }
    return out;
  }

  // Makes every module.env match: adds what's wanted, removes managed lines that aren't.
  // files: ModuleFiles. infoOf(id) → { uses, opendental }. Returns { id: [service ids] } given.
  sync(files, modules, infoOf) {
    const given = {};
    for (const mod of modules) {
      const want = this.wanted(mod, infoOf(mod.id));
      const have = files.read(mod.id);
      const changes = {};
      for (const k of MANAGED) {
        if (want[k] && have.get(k) !== want[k]) changes[k] = want[k];
        else if (!want[k] && have.has(k)) changes[k] = null;
      }
      if (Object.keys(changes).length) files.update(mod.id, changes);
      given[mod.id] = Object.keys(SERVICES).filter((id) => want[SERVICES[id].env]);
    }
    return given;
  }

  // First start after #273: the Anthropic key used to live only in Voice Charting's and
  // Insurance's module.env. Bring it in, ticked as BAA-covered (TDC has the BAA; Dashboard #54).
  migrate(files) {
    if (this.key('claude')) return false;
    for (const id of ['voice', 'insurance']) {
      const k = files.read(id).get('ANTHROPIC_API_KEY');
      if (k) { this.setKey('claude', k); this.setBaa('claude', true); return true; }
    }
    return false;
  }

  // For the settings backup's `modules` part (encrypted there, CONTRACT §8).
  contents() { return Object.fromEntries(this.read()); }
  restore(obj) {
    if (!obj || typeof obj !== 'object') return;
    const allowed = new Set([...MANAGED, 'BAA']);
    const m = new Map(Object.entries(obj).filter(([k, v]) => allowed.has(k) && typeof v === 'string' && !/[\r\n]/.test(v)));
    this.write(m);
  }
}

// ---- Tests: one small request that costs nothing (or a fraction of a cent), result kept, never the key ----

function clean(text, secrets) {
  let t = String(text || '').replace(/\s+/g, ' ').slice(0, 240);
  for (const s of secrets) if (s) t = t.split(s).join('…');
  return t;
}

async function testService(id, { key, zone }, { fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const s = SERVICES[id];
  if (!key) return { ok: false, reason: `No ${s.short} key is set.` };
  if (s.noTest) return { ok: false, reason: `${s.short} has no test here; it is checked when you connect it in the module.` };
  if (id === 'claude') return testClaude(key, { fetchImpl, timeoutMs });
  const secrets = [key, zone];
  const call = async (url, headers = {}) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(url, { headers, signal: ctl.signal });
      let body = null; try { body = await r.json(); } catch { /* not JSON */ }
      return { status: r.status, body };
    } finally { clearTimeout(timer); }
  };
  const why = (r) => {
    const b = r.body || {};
    const msg = typeof b.error === 'string' ? b.error : b.error?.message || b.message || b.detail || '';
    return clean(msg || `${s.short} answered ${r.status}.`, secrets);
  };
  try {
    if (id === 'openai') {
      const r = await call('https://api.openai.com/v1/models', { authorization: `Bearer ${key}` });
      return r.status === 200 ? { ok: true, status: 200 } : { ok: false, status: r.status, reason: why(r) };
    }
    if (id === 'gemini') {
      const r = await call('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { 'x-goog-api-key': key });
      return r.status === 200 ? { ok: true, status: 200 } : { ok: false, status: r.status, reason: why(r) };
    }
    if (id === 'apify') {
      const r = await call('https://api.apify.com/v2/users/me', { authorization: `Bearer ${key}` });
      return r.status === 200 ? { ok: true, status: 200 } : { ok: false, status: r.status, reason: why(r) };
    }
    if (id === 'scrapingbee') {
      const r = await call(`https://app.scrapingbee.com/api/v1/usage?api_key=${encodeURIComponent(key)}`);
      if (r.status !== 200) return { ok: false, status: r.status, reason: why(r) };
      const left = Number(r.body?.max_api_credit) - Number(r.body?.used_api_credit);
      if (Number.isFinite(left) && left <= 0) return { ok: false, status: 200, reason: 'The key works, but no credits are left this month.' };
      return { ok: true, status: 200, note: Number.isFinite(left) ? `${left.toLocaleString('en-US')} credits left` : '' };
    }
    if (id === 'brightdata') {
      const r = await call('https://api.brightdata.com/zone/get_active_zones', { authorization: `Bearer ${key}` });
      if (r.status !== 200) return { ok: false, status: r.status, reason: why(r) };
      const names = Array.isArray(r.body) ? r.body.map((z) => z && z.name) : [];
      if (zone && names.length && !names.includes(zone)) return { ok: false, status: 200, reason: 'The key works, but that zone isn\'t one of the account\'s active zones.' };
      return { ok: true, status: 200 };
    }
  } catch (err) {
    const timedOut = err && err.name === 'AbortError';
    return { ok: false, reason: timedOut ? `${s.short} didn't answer in time. Check this server's internet connection.` : `Couldn't reach ${s.short} (${clean(err && (err.cause?.code || err.message), secrets)}).` };
  }
  return { ok: false, reason: 'Unknown service.' };
}

module.exports = { Connections, SERVICES, GROUPS, MANAGED, DEFAULT_USES, testService, legacyPath };
