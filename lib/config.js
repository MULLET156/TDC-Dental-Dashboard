'use strict';
// Dashboard settings (data/config.json, never committed): modules, links
// to other apps, hidden tiles, session timing. Module secrets live here.
const { JsonFile } = require('./store');
const { ROLES } = require('./users');
const { SECRET_RE } = require('./sign');
const { COLOURS: PROV_COLOURS } = require('./providers');

const MODULE_ID_RE = /^[a-z][a-z0-9-]{1,30}$/;

// CONTRACT §5b: tiles the standalone apps serve at /tdc/tiles/<id>.
const APP_TILES = {
  lab: [{ id: 'due-week', title: 'Due this week' }, { id: 'late', title: 'Late' }, { id: 'to-check', title: 'To check' }],
  supply: [{ id: 'to-order', title: 'To order' }, { id: 'waiting', title: 'Waiting to arrive' }],
  maintenance: [{ id: 'overdue', title: 'Overdue' }, { id: 'due-week', title: 'Due this week' }],
};
const TOKEN_RE = /^[0-9a-f]{64,256}$/;
// lab/supply/maintenance may be modules (CONTRACT §1, issue #72): a module with
// that id, switched on, takes over the standalone app's card and tiles.
const RESERVED_IDS = new Set(['api', 'shared', 'settings', 'login', 'logout', 'setup', 'lock', 'account', 'dashboard']);

function defaults() {
  return {
    version: 1,
    modules: [],
    links: [
      { id: 'lab', name: 'Lab Tracker', url: '', icon: 'tooth' },
      { id: 'supply', name: 'Supply Room', url: '', icon: 'box' },
      { id: 'maintenance', name: 'Maintenance Tracker', url: '', icon: 'wrench' },
    ],
    hiddenTiles: [],
    // Calm home (Ryan, 2026-12-12): which roles see each tile by default ("<module>/<tile>" →
    // roles; missing = the module's own roles), and whether Home may show patient names.
    tileRoles: {},
    homeNames: false,
    // Settings → Office (CONTRACT §3, X-TDC-Office). null until the owner saves it,
    // so modules keep their own defaults until then.
    office: null,
    // Settings → Providers (CONTRACT §8, #87): chosen colour per ProvNum, and providers
    // added by hand when the gateway doesn't list them (laptops, tests).
    providerColours: {},
    // The setup wizard: null for installs from before it existed (nothing to finish).
    wizard: null,
    practiceName: '',
    odAddress: '', // Open Dental API Service address, also handed to the gateway (#70)
    lastBackup: null, // { at, by } (#13)
    lastRestore: null, // { at, gatewayId, gatewayIncluded }
    manualProviders: [],
    sessions: {
      idleMinutes: Object.fromEntries(ROLES.map((r) => [r, 30])),
      lockMinutes: 5,
    },
  };
}

class ConfigError extends Error {}

function validTimeZone(tz) {
  if (!/^[A-Za-z][A-Za-z0-9_+\-]*(\/[A-Za-z0-9_+\-]+){0,2}$/.test(tz)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
}
function validDate(x) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(`${x}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}
// 'yyyy-MM-dd' for a moment in a time zone.
function dateIn(tz, t) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// This server, or an address that can only be inside the office network.
function insideAddress(host) {
  host = String(host || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.lan') || host.endsWith('.home.arpa') || /^[a-z0-9-]+$/.test(host)) return true;
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return /^f[cd][0-9a-f]{2}:/.test(host); // IPv6 private range
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}

function checkUrl(url, { allowEmpty = false, originOnly = false, anyHttp = false } = {}) {
  url = String(url || '').trim();
  if (!url && allowEmpty) return '';
  let u;
  try { u = new URL(url); } catch { throw new ConfigError('Please enter a full web address, starting with https:// or http://'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new ConfigError('Address must start with https:// or http://');
  if (u.username || u.password) throw new ConfigError('Address must not contain a user name or password.');
  if (u.protocol === 'http:' && !anyHttp && !insideAddress(u.hostname)) {
    throw new ConfigError('Addresses on the internet must use https:// (http:// is only for this server or the office network).');
  }
  if (originOnly) {
    if (u.pathname !== '/' || u.search || u.hash) throw new ConfigError('Module address must be just the site, with nothing after it (for example https://daysheet-dev.example.com or http://127.0.0.1:3101).');
    return u.origin;
  }
  return u.toString().replace(/\/+$/, '');
}

class Config {
  constructor(file) {
    this.store = new JsonFile(file, defaults());
    this.extraModules = []; // in-memory only (the built-in demo module)
  }

  get data() {
    const d = this.store.load();
    const def = defaults();
    for (const k of Object.keys(def)) if (d[k] === undefined) d[k] = def[k];
    for (const l of d.links) {
      if (!Array.isArray(l.roles)) l.roles = [...ROLES];
      if (typeof l.token !== 'string') l.token = '';
    }
    return d;
  }
  save() { this.store.save(); }

  modules() { return [...this.data.modules, ...this.extraModules]; }
  module(id) { return this.modules().find((m) => m.id === id) || null; }

  saveModule({ id, name, baseUrl, secret, enabled }, { isNew }) {
    id = String(id || '').trim().toLowerCase();
    if (!MODULE_ID_RE.test(id) || RESERVED_IDS.has(id)) throw new ConfigError('Module id must be 2–31 lowercase letters, numbers or dashes, starting with a letter (for example "daysheet").');
    const list = this.data.modules;
    let m = list.find((x) => x.id === id);
    if (isNew && (m || this.extraModules.some((x) => x.id === id))) throw new ConfigError('A module with that id already exists.');
    if (!isNew && !m) throw new ConfigError('No such module.');
    const url = checkUrl(baseUrl, { originOnly: true });
    const cleanName = String(name || '').trim().slice(0, 60) || id;
    if (secret !== undefined && secret !== '') {
      secret = String(secret).trim().toLowerCase();
      if (!SECRET_RE.test(secret)) throw new ConfigError('The secret must be at least 64 hex characters (0–9, a–f). Use "Make a new secret" if you don\'t have one.');
    }
    if (!m) { m = { id, secret: '' }; list.push(m); }
    m.name = cleanName;
    m.baseUrl = url;
    m.enabled = enabled !== false;
    if (secret) m.secret = secret;
    this.save();
    return m;
  }

  removeModule(id) {
    const list = this.data.modules;
    const i = list.findIndex((m) => m.id === id);
    if (i < 0) throw new ConfigError('No such module.');
    list.splice(i, 1);
    this.save();
  }

  saveLinks(entries) {
    for (const link of this.data.links) {
      if (entries[link.id] !== undefined) {
        link.url = checkUrl(entries[link.id], { allowEmpty: true, anyHttp: true });
        if (link.url && !link.url.startsWith('https://')) throw new ConfigError(`${link.name}: please use an https:// address.`);
      }
    }
    this.save();
  }

  link(id) { return this.data.links.find((l) => l.id === id) || null; }

  // Standalone apps still in use: those not replaced by a module that's switched on.
  activeLinks() {
    const on = new Set(this.modules().filter((m) => m.enabled !== false).map((m) => m.id));
    return this.data.links.filter((l) => !on.has(l.id));
  }

  // Who sees an app's tiles (CONTRACT §5b: the Dashboard decides).
  setLinkRoles(id, roles) {
    const l = this.link(id);
    if (!l) throw new ConfigError('No such app.');
    l.roles = ROLES.filter((r) => roles.includes(r));
    this.save();
  }

  // The app's TILE_TOKEN. Never shown again once saved; '' turns its tiles off.
  setLinkToken(id, token) {
    const l = this.link(id);
    if (!l) throw new ConfigError('No such app.');
    token = String(token || '').trim().toLowerCase();
    if (token && !TOKEN_RE.test(token)) throw new ConfigError('A tile token is at least 64 hex characters (0–9, a–f). Use "Make a new token" if you don\'t have one.');
    l.token = token;
    this.save();
  }

  // Settings → Office. days: 0 = Sunday … 6 = Saturday. closed: 'yyyy-MM-dd' dates.
  setOffice({ tz, days, closed }) {
    tz = String(tz || '').trim();
    if (!validTimeZone(tz)) throw new ConfigError('Please choose a time zone from the list (for example America/Los_Angeles).');
    // 0 = Sunday … 6 = Saturday (7 = Sunday too, as in ISO); day names (mon, Monday) work too (#39).
    const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const raw = [].concat(days || []).flatMap((v) => String(v).split(',')).map((v) => v.trim().toLowerCase()).filter(Boolean);
    const read = (v) => (/^[0-7]$/.test(v) ? Number(v) % 7 : NAMES.indexOf(v.slice(0, 3)) >= 0 && /^[a-z]+$/.test(v) && (v.length === 3 || ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].includes(v)) ? NAMES.indexOf(v.slice(0, 3)) : null);
    const badDay = raw.find((v) => read(v) === null);
    if (badDay) throw new ConfigError(`"${badDay.slice(0, 20)}" isn't a clinic day. Use day names (mon, tue …) or numbers 0–6 (0 or 7 = Sunday).`);
    const d = [...new Set(raw.map(read))].sort();
    if (!d.length) throw new ConfigError('Pick at least one clinic day.');
    const dates = String(closed || '').split(/[\s,;]+/).filter(Boolean);
    const bad = dates.find((x) => !validDate(x));
    if (bad) throw new ConfigError(`"${bad.slice(0, 20)}" isn't a date. Use the form 2026-12-25, one per line.`);
    this.data.office = { tz, days: d, closed: [...new Set(dates)].sort().slice(0, 200) };
    this.save();
  }

  // The X-TDC-Office header value: the office part when Settings → Office was saved,
  // plus prov= (provider colours) when given. '' when there's neither.
  // Closed dates: today (in the office time zone) through the next 12 months, at most 60.
  officeHeader(now = Date.now(), prov = '') {
    const o = this.data.office;
    const parts = [];
    if (o) {
      const today = dateIn(o.tz, now);
      const until = dateIn(o.tz, now + 366 * 86400000);
      const closed = o.closed.filter((x) => x >= today && x <= until).slice(0, 60);
      parts.push(`tz=${o.tz}`, `days=${o.days.join(',')}`, `closed=${closed.join(',')}`);
    }
    if (prov) parts.push(`prov=${prov}`);
    // CONTRACT §5 (2026-12-12): no patient names on Home tiles unless the owner turned them on.
    if (!this.data.homeNames) parts.push('names=0');
    return parts.join(';');
  }

  setWizard(w) {
    const steps = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && /^[a-z]{2,20}$/.test(x)))] : []);
    this.data.wizard = { done: w.done === true, finished: steps(w.finished), skipped: steps(w.skipped) };
    this.save();
  }

  // CONTRACT §8 (#145): which Open Dental the owner chose last, 'demo' or 'real'.
  // The gateway's status.json is what counts; this only fills the gap until it reports.
  // CONTRACT §8 (#52): when modules were last asked to re-check, and which.
  setRecheck(r) {
    this.data.recheck = r;
    this.save();
  }

  // DESIGN.md §5 (Ryan, 2026-12-02): the office-wide module order, which also fixes each module's
  // Alt + number (Home is always 1). Saved as one list of ids; anything not in it follows, in the
  // standard order. Switched-off modules keep their place.
  moduleOrder(ids) {
    const STANDARD = ['daysheet', 'finder', 'insurance', 'voice', 'numbers', 'lab', 'supply', 'maintenance'];
    const want = new Set(ids);
    const saved = (Array.isArray(this.data.moduleOrder) ? this.data.moduleOrder : []).filter((id) => want.has(id));
    const rest = [...STANDARD.filter((id) => want.has(id)), ...ids.filter((id) => !STANDARD.includes(id))];
    return [...new Set([...saved, ...rest])];
  }

  setModuleOrder(list) {
    if (list === null) delete this.data.moduleOrder;
    else this.data.moduleOrder = list.filter((id) => typeof id === 'string' && /^[a-z][a-z0-9-]{0,30}$/.test(id)).slice(0, 40);
    this.save();
  }

  // #55: the last "Update all": when, by whom, which parts, and whether the Dashboard (last) was asked.
  setUpdateAll(u) {
    this.data.updateAll = u;
    this.save();
  }

  // #52, #273: the last test of each connection: when, worked or not, the service's reason.
  // Never the key.
  setConnTest(id, t) {
    this.data.connTests = { ...(this.data.connTests || {}) };
    if (t) this.data.connTests[id] = t; else delete this.data.connTests[id];
    this.save();
  }
  setClaudeTest(t) {
    this.data.claudeTest = t;
    this.save();
  }

  setOdMode(mode) {
    this.data.odMode = mode === 'demo' ? 'demo' : 'real';
    this.save();
  }

  setOdAddress(url) { this.data.odAddress = String(url || ''); this.save(); }

  setPracticeName(name) {
    this.data.practiceName = String(name || '').replace(/[\r\n<>]/g, '').trim().slice(0, 80);
    this.save();
  }

  setProviderColours(map) {
    const out = {};
    for (const [k, v] of Object.entries(map)) if (/^\d{1,10}$/.test(k) && PROV_COLOURS.includes(v)) out[k] = v;
    this.data.providerColours = out;
    this.save();
  }

  addManualProvider({ provNum, abbr, name }) {
    const n = Number(provNum);
    if (!Number.isInteger(n) || n < 1 || n > 1e9) throw new ConfigError('ProvNum is the provider\'s number in Open Dental, a whole number like 3.');
    abbr = String(abbr || '').trim().slice(0, 12);
    name = String(name || '').trim().slice(0, 60);
    if (!abbr && !name) throw new ConfigError('Give the provider an abbreviation or a name.');
    if (this.data.manualProviders.some((p) => p.provNum === n)) throw new ConfigError('That ProvNum is already listed.');
    this.data.manualProviders.push({ provNum: n, abbr, name, odColor: null, hidden: false, hygienist: false });
    this.save();
  }

  removeManualProvider(provNum) {
    const n = Number(provNum);
    this.data.manualProviders = this.data.manualProviders.filter((p) => p.provNum !== n);
    delete this.data.providerColours[String(n)];
    this.save();
  }

  setTileRoles(map) {
    const out = {};
    for (const [k, v] of Object.entries(map || {})) {
      if (!/^[a-z0-9-]+\/[A-Za-z0-9_-]+$/.test(k) || !Array.isArray(v)) continue;
      out[k] = [...new Set(v.filter((r) => ROLES.includes(r)))];
    }
    this.data.tileRoles = out;
    this.save();
  }

  setHomeNames(on) { this.data.homeNames = !!on; this.save(); }

  setHiddenTiles(keys) {
    this.data.hiddenTiles = [...new Set(keys.filter((k) => /^[a-z0-9-]+\/[A-Za-z0-9_-]+$/.test(k)))];
    this.save();
  }

  setSessionTimes({ idleMinutes, lockMinutes }) {
    const s = this.data.sessions;
    for (const r of ROLES) {
      const v = Number(idleMinutes[r]);
      if (!Number.isInteger(v) || v < 5 || v > 720) throw new ConfigError('Idle times must be whole minutes between 5 and 720.');
      s.idleMinutes[r] = v;
    }
    const l = Number(lockMinutes);
    if (!Number.isInteger(l) || l < 0 || l > 120) throw new ConfigError('Lock time must be whole minutes between 0 and 120.');
    s.lockMinutes = l;
    this.save();
  }

  // The strictest (shortest) idle time among the user's roles.
  policyFor(user) {
    const s = this.data.sessions;
    const mins = (user?.roles || []).map((r) => s.idleMinutes[r] ?? 30);
    const idle = mins.length ? Math.min(...mins) : 30;
    const lock = user?.pinHash ? s.lockMinutes : 0;
    return { idleMs: idle * 60000, lockMs: Math.min(lock, idle) * 60000 };
  }
}

module.exports = { Config, ConfigError, MODULE_ID_RE, checkUrl, APP_TILES, validTimeZone, dateIn };
