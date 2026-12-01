'use strict';
// The TrueNAS side: office certificate, server.js with a config folder,
// --check, the release download and the self-updating runner. Fake staff only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const https = require('node:https');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const { ensureOfficeCert, detectNames } = require('../lib/officecert');
const { createRunner, compareVersions } = require('../lib/runner');
const { tar, untar } = require('../lib/tar');
const { buildTar } = require('../scripts/build-release');
const { startAll } = require('./helpers');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'server.js');
const DAY = 86400000;

const tmp = (t) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-nas-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const freePort = () => new Promise((r) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); });
});
// Only the variables we set: a developer's own .env or shell settings must not leak in.
const cleanEnv = (extra) => ({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...extra });

function httpsGet(port, p, ca) {
  return new Promise((resolve, reject) => {
    const req = https.get({ host: '127.0.0.1', port, path: p, ca, timeout: 5000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
  });
}

async function waitFor(fn, ms = 15000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { const v = await fn(); if (v) return v; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('timed out');
}

// ---------- Office certificate ----------

test('office certificate: a CA and a NAS certificate it signs, for the NAS names', (t) => {
  const dir = tmp(t);
  const names = ['192.168.50.10', 'truenas', 'truenas.local'];
  const r = ensureOfficeCert({ dir, names });
  assert.deepEqual(r.made, ['ca', 'cert']);
  const ca = new crypto.X509Certificate(fs.readFileSync(r.caFile));
  const leaf = new crypto.X509Certificate(fs.readFileSync(r.certFile));
  assert.equal(ca.ca, true);
  assert.match(ca.subject, /CN=Office local CA/);
  assert.ok(!/Toledo|TDC/.test(ca.subject), '#40: nothing practice-specific in a new install');
  assert.equal(leaf.ca, false);
  assert.ok(leaf.checkIssued(ca) && leaf.verify(ca.publicKey));
  assert.match(leaf.subjectAltName, /IP Address:192\.168\.50\.10/);
  assert.match(leaf.subjectAltName, /DNS:truenas\.local/);
  assert.ok(Date.parse(leaf.validTo) - Date.now() < 400 * DAY, 'NAS certificate under 398 days (Apple limit)');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(dir, 'local-ca-key.pem')).mode & 0o077, 0, 'CA key private');
    assert.equal(fs.statSync(r.keyFile).mode & 0o077, 0, 'NAS key private');
  }
  // Nothing to do the next time.
  assert.deepEqual(ensureOfficeCert({ dir, names }).made, []);
});

test('office certificate: a new NAS address or 30 days left remakes only the NAS certificate', (t) => {
  const dir = tmp(t);
  ensureOfficeCert({ dir, names: ['192.168.50.10'] });
  const caBefore = fs.readFileSync(path.join(dir, 'local-ca.pem'), 'utf8');
  assert.deepEqual(ensureOfficeCert({ dir, names: ['192.168.50.11'] }).made, ['cert']);
  assert.deepEqual(ensureOfficeCert({ dir, names: ['192.168.50.11'], now: Date.now() + 370 * DAY }).made, ['cert']);
  assert.equal(fs.readFileSync(path.join(dir, 'local-ca.pem'), 'utf8'), caBefore, 'devices keep trusting the same CA');
});

test('office names: the NAS addresses, not Docker bridges or loopback interfaces', () => {
  const interfaces = {
    lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    enp1s0: [{ address: '192.168.1.20', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
    docker0: [{ address: '172.17.0.1', family: 'IPv4', internal: false }],
    linklocal: [{ address: '169.254.3.4', family: 'IPv4', internal: false }],
  };
  const names = detectNames('Office.TDC.local, 10.0.0.9', { interfaces, hostname: 'truenas' });
  assert.deepEqual(names, ['office.tdc.local', '10.0.0.9', '192.168.1.20', 'truenas', 'truenas.local', 'localhost', '127.0.0.1']);
});

test('/office-ca.crt downloads the CA (no login) only when OFFICE_CERT is on; /health has no stage any more', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  assert.equal((await ctx.req('GET', '/office-ca.crt')).status === 200, false);
  const h = (await ctx.req('GET', '/health')).json;
  assert.equal(h.ok, true);
  assert.ok(!('stage' in h), 'TDC_STAGE is retired (CONTRACT §1)');
});

// ---------- server.js on the NAS (config folder, office HTTPS, --check) ----------

test('server.js with a config folder: office HTTPS that verifies against the office CA', async (t) => {
  const config = tmp(t);
  const port = await freePort();
  const env = cleanEnv({ TDC_CONFIG_DIR: config, TDC_STAGE: 'live', TLS: 'on', OFFICE_CERT: 'on', HOST: '127.0.0.1', PORT: String(port), DEMO_HELLO: '0' });
  const child = spawn(process.execPath, [SERVER], { env, stdio: 'ignore' });
  t.after(() => child.kill());
  const caFile = path.join(config, 'certs', 'local-ca.pem');
  await waitFor(() => fs.existsSync(caFile));
  const ca = fs.readFileSync(caFile);
  const health = await waitFor(() => httpsGet(port, '/health', ca));
  assert.equal(health.status, 200, 'the NAS certificate is trusted through the office CA');
  assert.equal(JSON.parse(health.body).ok, true);
  const dl = await httpsGet(port, '/office-ca.crt', ca);
  assert.equal(dl.status, 200);
  assert.match(dl.headers['content-disposition'], /Office-CA\.crt/);
  assert.equal(dl.body, ca.toString());
  assert.ok(!dl.body.includes('PRIVATE KEY'));
  assert.ok(fs.existsSync(path.join(config, 'data', 'SETUP-CODE.txt')), 'data/ lives in the config folder');
});

test('server.js --check: OK for good settings, refuses a broken data file', (t) => {
  const config = tmp(t);
  const env = cleanEnv({ TDC_CONFIG_DIR: config, TLS: 'off' });
  let r = spawnSync(process.execPath, [SERVER, '--check'], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  fs.mkdirSync(path.join(config, 'data'));
  fs.writeFileSync(path.join(config, 'data', 'users.json'), '{broken');
  r = spawnSync(process.execPath, [SERVER, '--check'], { env, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /users\.json/);
});

// ---------- Release download ----------

test('release download: the app without tests, settings or secrets', () => {
  const { names } = buildTar();
  for (const n of ['package.json', 'server.js', 'runner.js', 'lib/runner.js', 'lib/officecert.js', 'public/shared/tdc.css', 'public/shared/tdc-shared.js', 'examples/hello-module/server.js', 'scripts/healthcheck.js']) {
    assert.ok(names.includes(n), n);
  }
  assert.ok(!names.some((n) => /^test\/|^docs\/|(^|\/)\.env|^data\/|^certs\/|^dist\/|^\.git/.test(n)), names.join(' '));
  const back = untar(zlib.gunzipSync(buildTar().data));
  assert.equal(back.length, names.length);
});

// ---------- Self-updating runner ----------

test('versions compare numerically; test builds never count as newer', () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('0.9.0-test.1', '0.1.0'), -1);
});

// A pretend release: a tiny server.js that answers /health with its version
// (or, when broken, exits at once), packed like a real download.
function fakeRelease(version, { broken = false } = {}) {
  const server = broken
    ? "if (process.argv.includes('--check')) process.exit(0); process.exit(3);"
    : `const http = require('node:http');
if (process.argv.includes('--check')) { console.log('ok'); process.exit(0); }
http.createServer((q, s) => { s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ ok: true, version: '${version}' })); })
  .listen(Number(process.env.PORT), '127.0.0.1');`;
  const data = zlib.gzipSync(tar([
    { name: 'package.json', data: Buffer.from(JSON.stringify({ version })) },
    { name: 'server.js', data: Buffer.from(server) },
  ]));
  const name = `tdc-dental-dashboard-${version}.tar.gz`;
  const sums = `${crypto.createHash('sha256').update(data).digest('hex')}  ${name}\n`;
  const files = { [`/dl/${name}`]: data, '/dl/SHA256SUMS': Buffer.from(sums) };
  const fetchImpl = async (url) => {
    const u = new URL(url);
    if (u.pathname.endsWith('/releases/latest')) {
      return new Response(JSON.stringify({ tag_name: `v${version}`, prerelease: false, assets: [
        { name, browser_download_url: `https://example.test/dl/${name}` },
        { name: 'SHA256SUMS', browser_download_url: 'https://example.test/dl/SHA256SUMS' },
      ] }), { status: 200 });
    }
    return files[u.pathname] ? new Response(files[u.pathname], { status: 200 }) : new Response('no', { status: 404 });
  };
  return { fetchImpl, files, name };
}

async function runnerFor(t, release) {
  const configDir = tmp(t);
  const port = await freePort();
  const env = cleanEnv({ TLS: 'off', PORT: String(port), HOST: '127.0.0.1', DEMO_HELLO: '0', AUTO_UPDATE: 'on' });
  const r = createRunner({ configDir, env, fetchImpl: release.fetchImpl, startupMs: 8000, quiet: true });
  t.after(() => r.stop());
  return { r, configDir, env };
}

test('runner: starts the built-in version, installs a newer checked release, keeps it', async (t) => {
  const { r, configDir } = await runnerFor(t, fakeRelease('99.0.0'));
  const baked = require('../package.json').version;
  r.start();
  assert.equal(r.activeDir().version, baked);
  assert.equal(await r.checkForUpdate(), 'updated:99.0.0');
  assert.equal(r.activeDir().version, '99.0.0');
  assert.equal(r.readState().current, '99.0.0');
  assert.ok(fs.existsSync(path.join(configDir, 'code', '99.0.0', 'server.js')));
  assert.equal(await r.checkForUpdate(), 'current');
});

test('runner: a release that will not start is rolled back and never tried again', async (t) => {
  const { r } = await runnerFor(t, fakeRelease('99.0.1', { broken: true }));
  const baked = require('../package.json').version;
  r.start();
  assert.equal(await r.checkForUpdate(), 'rolled-back:99.0.1');
  assert.equal(r.activeDir().version, baked);
  assert.ok(r.readState().bad.includes('99.0.1'));
  assert.equal(await r.checkForUpdate(), 'current', 'a bad version is skipped');
});

test('runner: a download that does not match SHA256SUMS is refused', async (t) => {
  const rel = fakeRelease('99.0.2');
  rel.files[`/dl/${rel.name}`] = Buffer.from('tampered');
  const { r } = await runnerFor(t, rel);
  await assert.rejects(r.checkForUpdate(), /Checksum mismatch/);
  assert.equal(r.readState().current, null);
});

test('runner: AUTO_UPDATE=off never looks for updates', async (t) => {
  const configDir = tmp(t);
  let asked = false;
  const r = createRunner({ configDir, env: { AUTO_UPDATE: 'off' }, fetchImpl: async () => { asked = true; return new Response('{}'); }, quiet: true });
  assert.equal(await r.checkForUpdate(), 'off (AUTO_UPDATE=off in the YAML)');
  assert.equal(asked, false);
});

test('certificates always parse (serial numbers never start with a zero byte)', () => {
  const { issue, newKey } = require('../lib/x509');
  const ca = { cn: 'TDC Office local CA', ...newKey() };
  for (let i = 0; i < 300; i++) {
    const k = newKey();
    const leaf = new crypto.X509Certificate(issue({ cn: 'nas', names: ['192.168.1.20'], days: 30, ...k, issuer: ca }));
    assert.match(leaf.serialNumber, /^[4-7]/);
  }
});

// ---------- Updates page requests (CONTRACT §10 update.json / version.json) ----------

test('runner: "Update now" works with auto-update off; "Roll back" goes back and never reinstalls', async (t) => {
  const { r, configDir } = await runnerFor(t, fakeRelease('99.1.0'));
  const baked = require('../package.json').version;
  r.start();
  const write = (o) => fs.writeFileSync(path.join(configDir, 'update.json'), JSON.stringify(o));
  const version = () => JSON.parse(fs.readFileSync(path.join(configDir, 'version.json'), 'utf8'));
  const control = () => JSON.parse(fs.readFileSync(path.join(configDir, 'update.json'), 'utf8'));

  write({ autoUpdate: false, pin: null, request: null });
  assert.equal(await r.checkForUpdate(), 'off', 'the nightly check obeys the switch');

  write({ autoUpdate: false, pin: null, request: 'update-now' });
  assert.equal(await r.handleRequest(), 'updated:99.1.0');
  assert.equal(control().request, null, 'the request is cleared');
  assert.equal(control().autoUpdate, false, 'the switch is kept');
  assert.equal(version().running, '99.1.0');
  assert.equal(version().previous, baked);
  assert.equal(version().result, 'updated:99.1.0');

  write({ autoUpdate: true, pin: null, request: 'roll-back' });
  assert.equal(await r.handleRequest(), 'rolled-back:99.1.0');
  assert.equal(r.activeDir().version, baked);
  assert.equal(version().running, baked);
  assert.equal(await r.checkForUpdate(), 'current', 'the rolled-back version is not installed again');
  assert.equal(await r.handleRequest(), null, 'nothing to do without a request');
});

test('runner: a pin holds back other versions; AUTO_UPDATE=off in the YAML wins', async (t) => {
  const { r, configDir } = await runnerFor(t, fakeRelease('99.2.0'));
  fs.writeFileSync(path.join(configDir, 'update.json'), JSON.stringify({ autoUpdate: true, pin: '99.0.0', request: 'update-now' }));
  assert.equal(await r.handleRequest(), 'pinned:99.0.0');
  const configDir2 = tmp(t);
  const off = createRunner({ configDir: configDir2, env: { AUTO_UPDATE: 'off' }, fetchImpl: fakeRelease('99.2.0').fetchImpl, quiet: true });
  fs.writeFileSync(path.join(configDir2, 'update.json'), JSON.stringify({ request: 'update-now' }));
  assert.equal(await off.handleRequest(), 'off (AUTO_UPDATE=off in the YAML)');
});

// ---------- the setup code in the log (#28) ----------

const { chooseSetupCode } = require('../lib/setupcode');

test('SETUP_CODE: trimmed, and ignored when shorter than 8 characters', () => {
  assert.deepEqual(chooseSetupCode(''), { code: '', warning: '' });
  assert.deepEqual(chooseSetupCode('   '), { code: '', warning: '' });
  assert.deepEqual(chooseSetupCode('  long-enough-code \n'), { code: 'long-enough-code', warning: '' });
  const short = chooseSetupCode(' 1234 ');
  assert.equal(short.code, '');
  assert.match(short.warning, /shorter than 8/);
  assert.ok(!short.warning.includes('1234'), 'the warning never shows the value');
});

function startAndRead(t, extra) {
  return (async () => {
    const config = tmp(t);
    const port = await freePort();
    const env = cleanEnv({ TDC_CONFIG_DIR: config, TLS: 'off', HOST: '127.0.0.1', PORT: String(port), DEMO_HELLO: '0', ...extra });
    const child = spawn(process.execPath, [SERVER], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => child.kill());
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    await waitFor(() => (/First run/.test(out) ? true : null));
    return { out, config };
  })();
}

test('blank SETUP_CODE: the made-up code is printed in the log', async (t) => {
  const { out, config } = await startAndRead(t, { SETUP_CODE: '' });
  const code = fs.readFileSync(path.join(config, 'data', 'SETUP-CODE.txt'), 'utf8').trim();
  assert.ok(out.includes(`The setup code is ${code} `), 'the code itself is in the log');
});

test('too-short SETUP_CODE: a warning, and a made-up code in the log', async (t) => {
  const { out, config } = await startAndRead(t, { SETUP_CODE: ' abc ' });
  assert.match(out, /Warning: SETUP_CODE is shorter than 8/);
  const code = fs.readFileSync(path.join(config, 'data', 'SETUP-CODE.txt'), 'utf8').trim();
  assert.ok(out.includes(`The setup code is ${code} `));
});

test('chosen SETUP_CODE: never printed', async (t) => {
  const { out } = await startAndRead(t, { SETUP_CODE: '  chosen-by-office  ' });
  assert.ok(!out.includes('chosen-by-office'));
  assert.match(out, /You will need the SETUP_CODE/);
});
