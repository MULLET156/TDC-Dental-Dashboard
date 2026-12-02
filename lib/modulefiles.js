'use strict';
// CONTRACT §8 and §10: module settings through the shared folder, so nobody
// edits a module's .env in the office.
//
//   <modulesDir>/<id>/module.env    MODULE_SECRET=… (written here)
//                                   GATEWAY_KEY=…   (written by the gateway in the
//                                                    one-file install, or here when
//                                                    the gateway runs elsewhere)
//   <modulesDir>/enabled.json       { "daysheet": true, … } module on/off switches
//
// The Dashboard and the gateway both write module.env, so every write keeps the
// lines it doesn't own. Files are mode 600, folders 700. No value is ever
// logged or returned to a browser; callers only learn whether a key is set.
const fs = require('node:fs');
const path = require('node:path');

const ID_RE = /^[a-z][a-z0-9-]{1,30}$/;
const KEY_LINE_RE = /^([A-Z][A-Z0-9_]*)=(.*)$/;
const GATEWAY_KEY_RE = /^[\x21-\x7e]{16,512}$/; // printable, no spaces

function parse(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = KEY_LINE_RE.exec(line.trim());
    if (m) map.set(m[1], m[2]);
  }
  return map;
}

function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); break; } catch (err) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) { try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ } throw err; }
    }
  }
  try { fs.chmodSync(file, 0o600); } catch { /* Windows */ }
}

// Modules that use Claude and get the practice's Anthropic key (CONTRACT §8).
const AI_MODULES = ['voice', 'insurance'];

class ModuleFiles {
  constructor(dir) {
    this.dir = path.resolve(dir);
  }

  fileOf(id) {
    if (!ID_RE.test(id)) throw new Error('bad module id');
    return path.join(this.dir, id, 'module.env');
  }

  read(id) {
    try { return parse(fs.readFileSync(this.fileOf(id), 'utf8')); } catch { return new Map(); }
  }

  // Sets (or with value null, removes) some keys, keeping every other line.
  // Writes only when something changes, so modules don't reload for nothing.
  update(id, changes) {
    const file = this.fileOf(id);
    const before = this.read(id);
    const after = new Map(before);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === undefined || v === '') after.delete(k); else after.set(k, String(v));
    }
    const same = before.size === after.size && [...after].every(([k, v]) => before.get(k) === v);
    if (same && fs.existsSync(file)) return false;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const lines = ['# Dental Office Suite: written by the Dental Dashboard (and the gateway). Do not edit or share.'];
    for (const [k, v] of after) lines.push(`${k}=${v}`);
    writeAtomic(file, lines.join('\n') + '\n');
    return true;
  }

  // What the Settings page may show: never a value.
  state(id) {
    const m = this.read(id);
    return { file: fs.existsSync(this.fileOf(id)), secret: !!m.get('MODULE_SECRET'), gatewayKey: !!m.get('GATEWAY_KEY') };
  }

  setSecret(id, secret) { return this.update(id, { MODULE_SECRET: secret }); }
  setGatewayKey(id, key) {
    key = String(key || '').trim();
    if (!GATEWAY_KEY_RE.test(key)) throw new Error('bad gateway key');
    return this.update(id, { GATEWAY_KEY: key });
  }
  clearGatewayKey(id) { return this.update(id, { GATEWAY_KEY: null }); }

  // Module removed: its secret goes, so nothing signed by the old one is accepted.
  forget(id) { return this.update(id, { MODULE_SECRET: null }); }

  // modules = [{ id, enabled }]. The gateway reads this to switch keys on or off.
  writeEnabled(modules) {
    const file = path.join(this.dir, 'enabled.json');
    const want = Object.fromEntries(modules.map((m) => [m.id, m.enabled !== false]));
    let have = null;
    try { have = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* new */ }
    if (have && JSON.stringify(have) === JSON.stringify(want)) return false;
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeAtomic(file, JSON.stringify(want, null, 2) + '\n');
    return true;
  }

  // ---- The gateway's drop box and status (CONTRACT §8, issue #70) ----
  // The Dashboard writes Open Dental keys into gateway/inbox/ and keeps no copy;
  // the gateway moves them into its own /config and deletes the file.
  inboxFile(name) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,80}$/.test(name) || name.includes('..')) throw new Error('bad inbox name');
    return path.join(this.dir, 'gateway', 'inbox', name);
  }
  drop(name, text) {
    const file = this.inboxFile(name);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeAtomic(file, text);
  }
  // Adds lines to a drop file the gateway hasn't picked up yet, keeping what's there
  // (so the address sent after the keys doesn't wipe the keys, or the other way round).
  dropMerge(name, values) {
    let have = new Map();
    try { have = parse(fs.readFileSync(this.inboxFile(name), 'utf8')); } catch { /* none waiting */ }
    for (const [k, v] of Object.entries(values)) if (v) have.set(k, v);
    this.drop(name, [...have].map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  }
  // True while the gateway hasn't picked a file up yet.
  waiting(name) { return fs.existsSync(this.inboxFile(name)); }

  // gateway/status.json: { opendental, testedAt, keysSetAt, stage, version }. No key values.
  // "opendental": "demo" means connected to the shared demo Open Dental (CONTRACT §1,
  // §6). During the switch-over an older gateway saying "stage": "design" counts as demo too.
  gatewayStatus() {
    try {
      const st = JSON.parse(fs.readFileSync(path.join(this.dir, 'gateway', 'status.json'), 'utf8'));
      const pick = (v) => (typeof v === 'string' ? v.slice(0, 64) : null);
      const job = (j) => (j && typeof j === 'object' ? { id: pick(j.id), result: pick(j.result), at: pick(j.at) } : null);
      return {
        opendental: ['ok', 'demo', 'wrong-key', 'unreachable', 'not-set'].includes(st.opendental) ? st.opendental : 'unknown',
        demo: st.opendental === 'demo' || st.stage === 'design',
        testedAt: pick(st.testedAt), keysSetAt: pick(st.keysSetAt), stage: pick(st.stage), version: pick(st.version),
        backup: job(st.backup), restore: job(st.restore), // #77
        // CONTRACT §8 (#145): the last Reset demo data.
        demoReset: st.demoReset && typeof st.demoReset === 'object' ? { at: pick(st.demoReset.at), result: ['ok', 'failed', 'not-demo'].includes(st.demoReset.result) ? st.demoReset.result : null } : null,
      };
    } catch { return null; }
  }

  // gateway/providers.json (CONTRACT §8, #87): staff only. null when there's no file.
  providers() {
    const { cleanProvider } = require('./providers');
    try {
      const d = JSON.parse(fs.readFileSync(path.join(this.dir, 'gateway', 'providers.json'), 'utf8'));
      if (!Array.isArray(d.providers)) return null;
      const seen = new Set();
      return d.providers.slice(0, 200).map(cleanProvider).filter((p) => p && !seen.has(p.provNum) && seen.add(p.provNum));
    } catch { return null; }
  }

  // <id>/version.json from each part's runner (CONTRACT §10): { running, previous, lastCheck, result }.
  versionInfo(id) {
    try {
      const v = JSON.parse(fs.readFileSync(path.join(this.dir, id, 'version.json'), 'utf8'));
      const pick = (x) => (typeof x === 'string' ? x.slice(0, 80) : null);
      return { running: pick(v.running), previous: pick(v.previous), lastCheck: pick(v.lastCheck), result: pick(v.result) };
    } catch { return null; }
  }

  // Makes the folder match the Dashboard's settings (at startup and after each change).
  sync(modules) {
    for (const m of modules) if (m.secret) this.setSecret(m.id, m.secret);
    this.writeEnabled(modules);
    this.syncAnthropic(modules);
  }

  // CONTRACT §8 (Ryan, 2026-12-01, #52): after the gateway's Open Dental changes, an empty
  // <id>/recheck for every module that's on. The module clears its cache, re-checks demo/real
  // and deletes the file within 30 s, so nobody has to restart the app.
  recheckPath(id) {
    if (!ID_RE.test(id)) throw new Error('bad module id');
    return path.join(this.dir, id, 'recheck');
  }
  askRecheck(modules) {
    const ids = modules.filter((m) => m.enabled !== false && !m.builtIn).map((m) => m.id);
    for (const id of ids) {
      fs.mkdirSync(path.join(this.dir, id), { recursive: true, mode: 0o700 });
      fs.writeFileSync(this.recheckPath(id), '', { mode: 0o600 });
    }
    return ids;
  }
  // [{ id, done }] for those modules: done once the module has deleted its file.
  rechecks(ids) { return ids.map((id) => ({ id, done: !fs.existsSync(this.recheckPath(id)) })); }

  // CONTRACT §8: the Anthropic key goes to the modules that use Claude (Voice Charting,
  // Insurance), and only while they're switched on. With none on, the last copy stays
  // where it is, so turning a module off and on again doesn't lose the key.
  anthropicKey() {
    for (const id of AI_MODULES) { const k = this.read(id).get('ANTHROPIC_API_KEY'); if (k) return k; }
    return '';
  }
  aiModulesOn(modules) { return AI_MODULES.filter((id) => modules.some((m) => m.id === id && m.enabled !== false)); }
  setAnthropicKey(key, modules) {
    const on = this.aiModulesOn(modules);
    for (const id of AI_MODULES) {
      const there = this.read(id).has('ANTHROPIC_API_KEY') || fs.existsSync(this.fileOf(id));
      if (on.includes(id)) { if (key || there) this.update(id, { ANTHROPIC_API_KEY: key || null }); }
      else if (there) this.update(id, { ANTHROPIC_API_KEY: null });
    }
    return on;
  }
  syncAnthropic(modules) {
    const key = this.anthropicKey();
    if (key && this.aiModulesOn(modules).length) this.setAnthropicKey(key, modules);
  }
}

module.exports = { ModuleFiles, GATEWAY_KEY_RE, parse, AI_MODULES };
