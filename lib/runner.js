'use strict';
// Runs the Dashboard and keeps it up to date (used by the TrueNAS / Docker
// image). The same design as the gateway's runner (MULLET156/opendental-claude
// gateway/runner.js), so both apps on the NAS behave alike:
//
//   node runner.js /config
//
// /config holds .env, data/ and certs/. The runner starts server.js with
// TDC_CONFIG_DIR=/config, restarts it if it stops, and once a day
// (UPDATE_HOUR, local time) checks GitHub for a newer REGULAR release. A new
// version is downloaded into /config/code/<version>, checked against the
// release's SHA256SUMS, must accept these settings (`server.js --check`), and
// must answer /health within a minute of starting; otherwise the runner goes
// back to the version that was working and never tries that version again.
//
// Settings (environment, or /config/.env):
//   AUTO_UPDATE   on (default) or off
//   UPDATE_HOUR   0-23, default 3 (3 am)
//   UPDATE_REPO   default MULLET156/TDC-Dental-Dashboard
//   UPDATE_API    default https://api.github.com (tests point this elsewhere)
//
// From the Dashboard's Updates page (CONTRACT §10): <config>/update.json
//   { "autoUpdate": true, "pin": null, "request": null | "update-now" | "roll-back" }
// is checked every 15 seconds; a request is cleared once acted on. The result goes
// to <config>/version.json { running, previous, lastCheck, result }. AUTO_UPDATE=off
// in the YAML wins over update.json.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const https = require('node:https');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { untar, safeName } = require('./tar');

const BAKED = path.resolve(__dirname, '..');
// The result the Updates page shows as "Set in the install file" (#20).
const OFF_BY_YAML = 'off (AUTO_UPDATE=off in the YAML)';
const TAR_PREFIX = 'tdc-dental-dashboard';

function log(msg) { console.log(`[runner ${new Date().toISOString()}] ${msg}`); }

// 1 if a > b, -1 if a < b, 0 if equal (x.y.z; anything else counts as older).
function compareVersions(a, b) {
  const p = (v) => (/^\d+\.\d+\.\d+$/.test(String(v)) ? String(v).split('.').map(Number) : [-1, -1, -1]);
  const x = p(a); const y = p(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

const versionOf = (dir) => {
  try { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version; } catch { return null; }
};

// /health on the NAS itself. The office certificate is checked by the staff
// browsers; here we only need to know the Dashboard answers, so loopback
// with any certificate is fine.
function getHealth(env, timeoutMs = 3000) {
  const tls = String(env.TLS || 'on').toLowerCase() !== 'off';
  const port = Number(env.PORT || (tls ? 8443 : 3000));
  const lib = tls ? https : http;
  return new Promise((resolve) => {
    const req = lib.get({ host: '127.0.0.1', port, path: '/health', rejectUnauthorized: false, timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => { try { resolve(res.statusCode === 200 ? JSON.parse(Buffer.concat(chunks)) : null); } catch { resolve(null); } });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function createRunner({ configDir, env = process.env, fetchImpl = globalThis.fetch, nodeBin = process.execPath, startupMs = 60000, quiet = false, health = getHealth } = {}) {
  const say = quiet ? () => {} : log;
  const codeDir = path.join(configDir, 'code');
  const stateFile = path.join(codeDir, 'state.json');
  const repo = env.UPDATE_REPO || 'MULLET156/TDC-Dental-Dashboard';
  const api = (env.UPDATE_API || 'https://api.github.com').replace(/\/+$/, '');
  const childEnv = () => ({ ...env, TDC_CONFIG_DIR: configDir, TDC_PARENT_PID: String(process.pid) });
  const controlFile = path.join(configDir, 'update.json');
  const versionFile = path.join(configDir, 'version.json');
  const envOff = () => String(env.AUTO_UPDATE || 'on').toLowerCase() === 'off';

  function readControl() {
    try {
      const c = JSON.parse(fs.readFileSync(controlFile, 'utf8'));
      return {
        autoUpdate: c.autoUpdate !== false,
        pin: typeof c.pin === 'string' && /^\d+\.\d+\.\d+$/.test(c.pin) ? c.pin : null,
        request: ['update-now', 'roll-back'].includes(c.request) ? c.request : null,
      };
    } catch { return { autoUpdate: true, pin: null, request: null }; }
  }
  function writeJson(file, obj) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(obj, null, 2));
    fs.renameSync(file + '.tmp', file);
  }
  let lastCheck = null;
  function report(result) {
    if (result !== undefined) lastCheck = { at: new Date().toISOString(), result: String(result) };
    try {
      writeJson(versionFile, {
        running: activeDir().version, previous: readState().current ? (readState().previous || versionOf(BAKED)) : null,
        lastCheck: lastCheck ? lastCheck.at : null, result: lastCheck ? lastCheck.result : null,
      });
    } catch { /* reporting must never stop the Dashboard */ }
  }

  const readState = () => {
    try { return JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { return { current: null, previous: null, bad: [] }; }
  };
  const writeState = (s) => {
    fs.mkdirSync(codeDir, { recursive: true });
    fs.writeFileSync(stateFile + '.tmp', JSON.stringify(s, null, 2));
    fs.renameSync(stateFile + '.tmp', stateFile);
  };

  // The folder to run: a downloaded version if it's newer than the image's own, else the image's.
  function activeDir() {
    const s = readState();
    const baked = versionOf(BAKED);
    if (s.current) {
      const dir = path.join(codeDir, s.current);
      if (versionOf(dir) === s.current && compareVersions(s.current, baked) > 0) return { dir, version: s.current };
    }
    return { dir: BAKED, version: baked };
  }

  // Newest regular release, if it's newer than what's running and not marked bad.
  async function findUpdate(running) {
    const res = await fetchImpl(`${api}/repos/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'tdc-dashboard-runner' }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for the latest release`);
    const rel = await res.json();
    if (rel.prerelease || rel.draft) return null;
    const version = String(rel.tag_name || '').replace(/^v/, '');
    if (compareVersions(version, running) <= 0) return null;
    if ((readState().bad || []).includes(version)) return null;
    const asset = (n) => (rel.assets || []).find((a) => a.name === n);
    const tarName = `${TAR_PREFIX}-${version}.tar.gz`;
    const tarAsset = asset(tarName);
    const sums = asset('SHA256SUMS');
    if (!tarAsset || !sums) throw new Error(`Release v${version} has no Dashboard download or SHA256SUMS`);
    return { version, tarUrl: tarAsset.browser_download_url, sumsUrl: sums.browser_download_url, tarName };
  }

  async function download(url) {
    const res = await fetchImpl(url, { headers: { 'User-Agent': 'tdc-dashboard-runner' }, signal: AbortSignal.timeout(120000) });
    if (!res.ok) throw new Error(`Download failed (${res.status})`);
    return Buffer.from(await res.arrayBuffer());
  }

  // Download, verify and unpack a release; check it against these settings. Returns the folder.
  async function install(update) {
    const [tgz, sums] = await Promise.all([download(update.tarUrl), download(update.sumsUrl)]);
    const want = String(sums).split(/\r?\n/).map((l) => l.trim().split(/\s+/))
      .find((p) => p[1] === update.tarName || p[1] === `*${update.tarName}`);
    const got = crypto.createHash('sha256').update(tgz).digest('hex');
    if (!want || want[0].toLowerCase() !== got) throw new Error(`Checksum mismatch for ${update.tarName}`);
    const dest = path.join(codeDir, update.version);
    const tmp = dest + '.tmp';
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const f of untar(zlib.gunzipSync(tgz))) {
      const rel = safeName(f.name);
      if (!rel) throw new Error(`Unsafe file name in download: ${f.name}`);
      fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true });
      fs.writeFileSync(path.join(tmp, rel), f.data);
    }
    if (versionOf(tmp) !== update.version) throw new Error("The download's version doesn't match the release");
    const check = spawnSync(nodeBin, [path.join(tmp, 'server.js'), '--check'], { encoding: 'utf8', timeout: 30000, env: { ...env, TDC_CONFIG_DIR: configDir } });
    if (check.status !== 0) throw new Error(`v${update.version} doesn't accept these settings: ${(check.stderr || check.stdout).trim()}`);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(tmp, dest);
    return dest;
  }

  let child = null;
  let stopping = false;

  function start() {
    const { dir, version } = activeDir();
    say(`starting Dashboard v${version}${dir === BAKED ? '' : ' (downloaded)'}`);
    const started = Date.now();
    const c = spawn(nodeBin, [path.join(dir, 'server.js')], { env: childEnv(), stdio: quiet ? 'ignore' : 'inherit', windowsHide: true });
    child = { proc: c, version, started };
    c.on('exit', (code, signal) => {
      if (stopping || !child || child.proc !== c) return;
      const quick = Date.now() - started < startupMs;
      say(`Dashboard v${version} stopped (${signal || code})`);
      if (quick && rollBack(version)) return start();
      setTimeout(() => !stopping && start(), quick ? 10000 : 1000);
    });
    return c;
  }

  // Mark a version bad and go back to the previous one. True if it switched.
  function rollBack(version) {
    const s = readState();
    if (s.current !== version) return false;
    say(`v${version} didn't start properly; going back to ${s.previous ? `v${s.previous}` : 'the built-in version'}`);
    writeState({ current: s.previous, previous: null, bad: [...new Set([...(s.bad || []), version])] });
    return true;
  }

  // True once /health answers with this version (not an older one we fell back to).
  async function waitHealthy(ms, version) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const h = await health(env);
      if (h && h.version === version) return true;
      await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
  }

  function stopChild() {
    return new Promise((resolve) => {
      if (!child || child.proc.exitCode !== null) return resolve();
      const c = child.proc;
      child = null;
      c.once('exit', resolve);
      c.kill('SIGTERM');
      setTimeout(() => c.exitCode === null && c.kill('SIGKILL'), 10000);
    });
  }

  // One update check: install, switch, confirm health, or roll back. Returns what happened.
  // force: an "Update now" request (ignores the auto-update switch, not the YAML).
  async function checkForUpdate({ force = false } = {}) {
    if (envOff()) return OFF_BY_YAML;
    const control = readControl();
    if (!force && !control.autoUpdate) return 'off';
    const running = activeDir().version;
    const update = await findUpdate(running);
    if (!update) return 'current';
    if (control.pin && update.version !== control.pin) return `pinned:${control.pin}`;
    say(`installing v${update.version} (running v${running})`);
    await install(update);
    const s = readState();
    writeState({ current: update.version, previous: s.current, bad: s.bad || [] });
    await stopChild();
    start();
    if (await waitHealthy(startupMs, update.version)) {
      say(`v${update.version} is running`);
      const keep = new Set([update.version, s.current].filter(Boolean));
      for (const d of fs.readdirSync(codeDir)) if (/^\d+\.\d+\.\d+(\.tmp)?$/.test(d) && !keep.has(d)) fs.rmSync(path.join(codeDir, d), { recursive: true, force: true });
      return `updated:${update.version}`;
    }
    rollBack(update.version);
    await stopChild();
    start();
    return `rolled-back:${update.version}`;
  }

  // "Roll back" from the Updates page: back to the previous version (or the
  // image's own), and never install the one rolled back from again.
  async function rollBackNow() {
    const s = readState();
    if (!s.current) return 'nothing to roll back';
    const from = s.current;
    writeState({ current: s.previous, previous: null, bad: [...new Set([...(s.bad || []), from])] });
    await stopChild();
    start();
    return `rolled-back:${from}`;
  }

  let busy = false;
  // Runs one Updates-page request, if there is one. Returns what happened, or null.
  async function handleRequest() {
    if (busy) return null;
    const control = readControl();
    if (!control.request) return null;
    busy = true;
    try {
      writeJson(controlFile, { ...control, request: null }); // cleared first, so it runs once
      let result;
      try {
        result = control.request === 'roll-back' ? await rollBackNow() : await checkForUpdate({ force: true });
      } catch (e) { result = `failed: ${e.message}`; }
      say(`${control.request}: ${result}`);
      report(result);
      return result;
    } finally { busy = false; }
  }

  let timer = null;
  let watcher = null;
  let lastDay = null;
  function schedule() {
    const hour = Math.min(23, Math.max(0, Number(env.UPDATE_HOUR ?? 3) || 0));
    report(envOff() ? OFF_BY_YAML : undefined);
    timer = setInterval(() => {
      const d = new Date();
      const day = d.toDateString();
      if (d.getHours() === hour && lastDay !== day && !busy) {
        lastDay = day;
        busy = true;
        checkForUpdate().then((r) => { if (r !== 'current') say(`update check: ${r}`); report(r); }, (e) => { say(`update check failed: ${e.message}`); report(`failed: ${e.message}`); })
          .finally(() => { busy = false; });
      }
    }, 5 * 60000);
    timer.unref();
    watcher = setInterval(() => { handleRequest().catch(() => {}); }, 15000);
    watcher.unref();
  }

  async function stop() {
    stopping = true;
    if (timer) clearInterval(timer);
    if (watcher) clearInterval(watcher);
    await stopChild();
  }

  return { start, stop, schedule, checkForUpdate, rollBackNow, handleRequest, report, readControl, activeDir, readState, compareVersions };
}

module.exports = { createRunner, compareVersions, getHealth, TAR_PREFIX, OFF_BY_YAML };
