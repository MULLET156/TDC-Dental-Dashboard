'use strict';
// The suite's settings backup (TDC-Office-Plan #77, BACKUP.md; TDC-Dental-Dashboard #13).
// One passphrase-encrypted file, made in Settings → Backup and restored on the
// first-run screen of an empty Dashboard. Node built-ins only.
//
//   passphrase + salt --scrypt(N 2^17, r 8, p 1)--> master key (32 bytes)
//   master --HKDF-SHA256(salt, "tdc-backup/<part>")--> one key per part
//   each part: gzip(JSON) sealed with AES-256-GCM, additional data
//              "tdc-office-backup/1/<part>", so parts can't be swapped.
//
// Parts: "dashboard" and "modules" are made here; "gateway" is made by the gateway
// with the key the Dashboard hands it, and the Dashboard never opens it. The outside
// of the file holds only dates, versions and the stage. Nothing here logs.
const fs = require('node:fs');
const { Connections } = require('./connections');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const FORMAT = 'tdc-office-backup';
const FORMAT_VERSION = 1;
const KDF = { name: 'scrypt', N: 131072, r: 8, p: 1 };
const MAXMEM = 256 * 1024 * 1024;
const MIN_PASSPHRASE = 12;
const MAX_FILE = 4 * 1024 * 1024;
const aadFor = (id) => `tdc-office-backup/${FORMAT_VERSION}/${id}`;

class BackupError extends Error {}

function masterKey(passphrase, salt, kdf = KDF) {
  if (kdf.name !== 'scrypt') return Promise.reject(new BackupError('This backup uses a key method this version doesn\'t know.'));
  const N = Number(kdf.N); const r = Number(kdf.r); const p = Number(kdf.p);
  if (![N, r, p].every(Number.isInteger) || N < 2 || N > 2 ** 20 || r < 1 || r > 16 || p < 1 || p > 4) {
    return Promise.reject(new BackupError('This backup\'s key settings aren\'t valid.'));
  }
  return new Promise((resolve, reject) => {
    crypto.scrypt(Buffer.from(String(passphrase), 'utf8'), salt, 32, { N, r, p, maxmem: MAXMEM }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

const partKey = (master, salt, id) => Buffer.from(crypto.hkdfSync('sha256', master, salt, `tdc-backup/${id}`, 32));

function seal(obj, key, id, iv = crypto.randomBytes(12)) {
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from(aadFor(id), 'utf8'));
  const data = Buffer.concat([c.update(zlib.gzipSync(Buffer.from(JSON.stringify(obj), 'utf8'))), c.final()]);
  return { id, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

// Throws BackupError on a wrong passphrase (the tag doesn't match) or a damaged part.
function open(part, key) {
  const iv = Buffer.from(String(part.iv || ''), 'base64');
  const tag = Buffer.from(String(part.tag || ''), 'base64');
  if (iv.length !== 12 || tag.length !== 16) throw new BackupError('This backup file is damaged.');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAAD(Buffer.from(aadFor(part.id), 'utf8'));
    d.setAuthTag(tag);
    const plain = Buffer.concat([d.update(Buffer.from(String(part.data || ''), 'base64')), d.final()]);
    return JSON.parse(zlib.gunzipSync(plain).toString('utf8'));
  } catch {
    throw new BackupError('That passphrase doesn\'t open this backup.');
  }
}

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
const readJson = (file) => { const t = readText(file); try { return t == null ? null : JSON.parse(t); } catch { return null; } };

// ---- What the Dashboard's two parts hold (BACKUP.md table) ----

// dataDir: the Dashboard's data/ ; certsDir: its certs/ (office CA).
function dashboardContents({ dataDir, certsDir, version }) {
  return {
    part: 'dashboard', formatVersion: FORMAT_VERSION, version,
    users: readJson(path.join(dataDir, 'users.json')), // password and PIN hashes only
    config: readJson(path.join(dataDir, 'config.json')),
    history: readText(path.join(dataDir, 'settings-history.jsonl')),
    officeCa: certsDir ? { cert: readText(path.join(certsDir, 'local-ca.pem')), key: readText(path.join(certsDir, 'local-ca-key.pem')) } : null,
    acme: { accountKey: readText(path.join(dataDir, 'acme', 'account-key.pem')), dns: readJson(path.join(dataDir, 'acme', 'acme-dns.json')) },
  };
}

// shared: ModuleFiles. Not: module.env secrets or gateway keys, version.json, status.json, the inbox.
function modulesContents(shared) {
  const dir = shared.dir;
  const updates = {};
  let ids = [];
  try { ids = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && /^[a-z][a-z0-9-]{1,30}$/.test(d.name)).map((d) => d.name); } catch { /* none */ }
  for (const id of ids) {
    const u = readJson(path.join(dir, id, 'update.json'));
    if (u) updates[id] = u;
  }
  return {
    part: 'modules', formatVersion: FORMAT_VERSION,
    enabled: readJson(path.join(dir, 'enabled.json')),
    updates,
    // #273: AI and web page service keys, BAA ticks and Use-first order (sealed with this part).
    connections: new Connections(dir).contents(),
    tunnelToken: (readText(path.join(dir, 'tunnel', 'token')) || '').trim() || null,
  };
}

// ---- The file ----

function compareVersions(a, b) {
  const p = (v) => (/^\d+\.\d+\.\d+/.test(String(v)) ? String(v).split(/[.-]/).slice(0, 3).map(Number) : [-1, -1, -1]);
  const x = p(a); const y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

// Keys for a new backup: { salt, master, keys: { dashboard, modules, gateway } }.
async function newKeys(passphrase, { salt = crypto.randomBytes(16), kdf = KDF } = {}) {
  const master = await masterKey(passphrase, salt, kdf);
  const keys = {};
  for (const id of ['dashboard', 'modules', 'gateway']) keys[id] = partKey(master, salt, id);
  return { salt, kdf, keys };
}

// parts: { dashboard: obj, modules: obj | null }, gatewayPart: { iv, tag, data } | null (sealed by the gateway).
function makeFile({ keys, salt, kdf = KDF, parts, gatewayPart = null, versions, stage, opendental, createdAt = new Date().toISOString(), ivs = {} }) {
  const out = [];
  for (const id of ['dashboard', 'modules']) if (parts[id]) out.push(seal(parts[id], keys[id], id, ivs[id]));
  if (gatewayPart) out.push({ id: 'gateway', iv: gatewayPart.iv, tag: gatewayPart.tag, data: gatewayPart.data });
  return {
    format: FORMAT, formatVersion: FORMAT_VERSION, createdAt, versions, stage,
    ...(opendental ? { opendental } : {}), // #77 after #140: which Open Dental the gateway was on
    kdf: { ...kdf, salt: salt.toString('base64') },
    parts: out,
  };
}

// Which Open Dental a backup was made against: 'demo' | 'real' | 'not-set' | null.
// Older files only have "stage" ("design" = demo).
function backupOpenDental(file) {
  if (['demo', 'real', 'not-set'].includes(file?.opendental)) return file.opendental;
  return file?.stage === 'design' ? 'demo' : null;
}

// Reads a backup file's text. Returns { file, salt, kdf }; throws BackupError with plain words.
function parseFile(text, { dashboardVersion }) {
  if (!text || text.length > MAX_FILE) throw new BackupError('That isn\'t a settings backup file from this suite.');
  let file;
  try { file = JSON.parse(text); } catch { throw new BackupError('That isn\'t a settings backup file from this suite.'); }
  if (!file || file.format !== FORMAT || !Array.isArray(file.parts)) throw new BackupError('That isn\'t a settings backup file from this suite.');
  if (file.formatVersion !== FORMAT_VERSION) throw new BackupError('This backup was made by a newer version of the suite. Update first, then restore.');
  if (file.versions?.dashboard && compareVersions(file.versions.dashboard, dashboardVersion) > 0) {
    throw new BackupError(`This backup was made by Dashboard v${String(file.versions.dashboard).slice(0, 20)}, newer than this one (v${dashboardVersion}). Update first, then restore.`);
  }
  const salt = Buffer.from(String(file.kdf?.salt || ''), 'base64');
  if (salt.length < 16) throw new BackupError('This backup file is damaged.');
  if (!file.parts.some((p) => p.id === 'dashboard')) throw new BackupError('This backup file is damaged.');
  return { file, salt, kdf: file.kdf };
}

// Opens the Dashboard's parts. Returns { dashboard, modules, gatewayPart, gatewayKey }.
async function openFile(parsed, passphrase) {
  const master = await masterKey(passphrase, parsed.salt, parsed.kdf);
  const k = (id) => partKey(master, parsed.salt, id);
  const get = (id) => parsed.file.parts.find((p) => p.id === id) || null;
  const dashboard = open(get('dashboard'), k('dashboard'));
  if (dashboard.part !== 'dashboard') throw new BackupError('This backup file is damaged.');
  const m = get('modules');
  const modules = m ? open(m, k('modules')) : null;
  const g = get('gateway');
  return { dashboard, modules, gatewayPart: g ? { iv: g.iv, tag: g.tag, data: g.data } : null, gatewayKey: k('gateway') };
}

const writePrivate = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
};

// Writes the Dashboard's part back. Sessions are not in a backup: everyone logs in again.
function restoreDashboard(d, { dataDir, certsDir }) {
  if (d.users) writePrivate(path.join(dataDir, 'users.json'), JSON.stringify(d.users, null, 2));
  if (d.config) writePrivate(path.join(dataDir, 'config.json'), JSON.stringify(d.config, null, 2));
  if (typeof d.history === 'string') writePrivate(path.join(dataDir, 'settings-history.jsonl'), d.history);
  if (certsDir && d.officeCa?.cert && d.officeCa?.key) {
    writePrivate(path.join(certsDir, 'local-ca.pem'), d.officeCa.cert);
    writePrivate(path.join(certsDir, 'local-ca-key.pem'), d.officeCa.key);
    // The NAS certificate is re-made from the restored CA at the next start.
    for (const f of ['local-cert.pem', 'local-key.pem']) { try { fs.rmSync(path.join(certsDir, f)); } catch { /* none */ } }
  }
  if (d.acme?.accountKey) writePrivate(path.join(dataDir, 'acme', 'account-key.pem'), d.acme.accountKey);
  if (d.acme?.dns) writePrivate(path.join(dataDir, 'acme', 'acme-dns.json'), JSON.stringify(d.acme.dns, null, 2));
}

function restoreModules(m, shared) {
  if (!m) return;
  if (m.enabled && typeof m.enabled === 'object') writePrivate(path.join(shared.dir, 'enabled.json'), JSON.stringify(m.enabled, null, 2) + '\n');
  for (const [id, u] of Object.entries(m.updates || {})) {
    if (/^[a-z][a-z0-9-]{1,30}$/.test(id) && u && typeof u === 'object') {
      writePrivate(path.join(shared.dir, id, 'update.json'), JSON.stringify({ autoUpdate: u.autoUpdate !== false, pin: u.pin || null, request: null }, null, 2) + '\n');
    }
  }
  const conns = new Connections(shared.dir);
  if (m.connections && typeof m.connections === 'object') conns.restore(m.connections);
  else if (m.anthropicKey) { conns.setKey('claude', m.anthropicKey); conns.setBaa('claude', true); } // backups from before #273
  if (m.tunnelToken) writePrivate(path.join(shared.dir, 'tunnel', 'token'), m.tunnelToken);
}

// ---- The gateway's part, through its drop box ----

const newId = () => crypto.randomBytes(9).toString('base64url');

// Asks the gateway to seal its part; resolves { iv, tag, data } or null after `timeoutMs`.
async function gatewayBackup(shared, key, { timeoutMs = 30000, pollMs = 250 } = {}) {
  const id = newId();
  shared.drop(`backup-${id}.json`, JSON.stringify({ id, key: key.toString('base64'), aad: aadFor('gateway') }));
  const outFile = path.join(shared.dir, 'gateway', 'outbox', `backup-${id}.part`);
  const until = Date.now() + timeoutMs;
  try {
    while (Date.now() < until) {
      const part = readJson(outFile);
      if (part && part.iv && part.tag && part.data) return { iv: part.iv, tag: part.tag, data: part.data };
      const st = readJson(path.join(shared.dir, 'gateway', 'status.json'));
      if (st?.backup?.id === id && st.backup.result !== 'ok') return null;
      await new Promise((r) => setTimeout(r, pollMs));
    }
    return null;
  } finally {
    try { fs.rmSync(outFile, { force: true }); } catch { /* fine */ }
    try { fs.rmSync(shared.inboxFile(`backup-${id}.json`), { force: true }); } catch { /* fine */ }
  }
}

// Hands the gateway its part to restore (the .part first, then the .json, as the gateway expects).
function gatewayRestore(shared, gatewayPart, key) {
  const id = newId();
  shared.drop(`restore-${id}.part`, JSON.stringify(gatewayPart));
  shared.drop(`restore-${id}.json`, JSON.stringify({ id, key: key.toString('base64'), aad: aadFor('gateway') }));
  return id;
}

module.exports = { backupOpenDental,
  FORMAT, FORMAT_VERSION, KDF, MIN_PASSPHRASE, MAX_FILE, BackupError,
  masterKey, partKey, seal, open, newKeys, makeFile, parseFile, openFile,
  dashboardContents, modulesContents, restoreDashboard, restoreModules,
  gatewayBackup, gatewayRestore, compareVersions, aadFor,
};
