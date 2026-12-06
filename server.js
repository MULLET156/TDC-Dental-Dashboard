'use strict';
// TDC Office — Dental Dashboard. Start with `npm start` (or start.cmd on Windows).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');

const ROOT = __dirname;
// TDC_CONFIG_DIR: the folder with .env, data/ and certs/ (on TrueNAS: /config,
// set by runner.js). Without it, they live next to this file.
const CONFIG = process.env.TDC_CONFIG_DIR ? path.resolve(process.env.TDC_CONFIG_DIR) : ROOT;
require('./lib/env').loadEnv(path.join(CONFIG, '.env'));
const { createApp } = require('./lib/app');
const pkg = require('./package.json');

const env = process.env;
// TDC_STAGE is retired (CONTRACT §1, 2026-11-30). Still accepted, and ignored.
const oldStage = env.TDC_STAGE ? ' TDC_STAGE is no longer used and is ignored; you can remove it.' : '';

const tls = (env.TLS || 'on').toLowerCase() !== 'off';
const port = Number(env.PORT || (tls ? 8443 : 3000));
const host = env.HOST || (port === 443 ? '0.0.0.0' : '127.0.0.1');
// "~/" means the home folder. On Hostinger, DATA_DIR must be outside the app
// folder, because every deploy replaces the app folder (docs/HOSTINGER.md).
const expandHome = (p) => (p && /^~[\\/]/.test(p) ? path.join(require('node:os').homedir(), p.slice(2)) : p);
const dataDir = path.resolve(CONFIG, expandHome(env.DATA_DIR) || 'data');
// OFFICE_CERT=on: the office's own certificate authority (lib/officecert.js),
// until Let's Encrypt works (DNS at Cloudflare). TLS_CERT/TLS_KEY are then ignored.
const officeCert = (env.OFFICE_CERT || 'off').toLowerCase() === 'on';
const certsDir = path.join(CONFIG, 'certs');
let certFile = path.resolve(CONFIG, env.TLS_CERT || 'certs/dev-cert.pem');
let keyFile = path.resolve(CONFIG, env.TLS_KEY || 'certs/dev-key.pem');
let officeCaFile = '';
if (officeCert && tls) {
  const { ensureOfficeCert, detectNames } = require('./lib/officecert');
  const ensure = () => {
    const r = ensureOfficeCert({ dir: certsDir, names: detectNames(env.OFFICE_NAMES || '') });
    if (r.made.length) console.log(JSON.stringify({ time: new Date().toISOString(), event: 'office-certificate', made: r.made }));
    return r;
  };
  try {
    ({ certFile, keyFile, caFile: officeCaFile } = ensure());
  } catch (e) { fail(`could not make the office certificate in ${certsDir}: ${e.message}`); }
  // Renew 30 days before it ends (the hourly reload below picks up the new file).
  setInterval(() => { try { ensure(); } catch (e) { console.error('Office certificate renewal failed:', e.message); } }, 24 * 3600000).unref();
}

// CONTRACT §8/§10: the shared folder for module settings. MODULE_SETTINGS_DIR (or the
// older name MODULES_DIR) when set; otherwise, in the container (config in /config),
// /module-settings when that folder is mounted (Installer, TDC-Office-Plan #77).
const modulesDirSetting = env.MODULE_SETTINGS_DIR || env.MODULES_DIR || '';
const modulesDir = modulesDirSetting
  ? path.resolve(CONFIG, expandHome(modulesDirSetting))
  : (CONFIG === '/config' && fs.existsSync('/module-settings') ? '/module-settings' : '');

// `node server.js --check`: are the settings usable? Used by runner.js before
// switching to a downloaded version. Prints nothing secret.
if (process.argv.includes('--check')) {
  const problems = [];
  if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('PORT must be a number from 1 to 65535');
  for (const f of ['users.json', 'config.json', 'sessions.json']) {
    try { JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') problems.push(`${f} can't be read: ${e.message}`); }
  }
  if (tls) { try { fs.readFileSync(certFile); fs.readFileSync(keyFile); } catch { problems.push('the HTTPS certificate files are missing'); } }
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  console.log(`Settings OK (port ${port}).${oldStage}`);
  process.exit(0);
}

// Started by runner.js: stop if the runner goes away, so a leftover Dashboard
// can never hold the port.
if (env.TDC_PARENT_PID) {
  const parent = Number(env.TDC_PARENT_PID);
  setInterval(() => { try { process.kill(parent, 0); } catch { process.exit(0); } }, 5000).unref();
}

function fail(text) {
  console.error(`\nCannot start the Dashboard: ${text}\n`);
  process.exit(1);
}

// Settings → Office address (lib/publiccert.js): once there is a good Let's Encrypt
// certificate for the practice's own name, serve it instead of the files above.
const publicCert = require('./lib/publiccert');
const baseCert = () => ({ certFile, keyFile });
function servedCert() { return (tls && publicCert.activeFiles(dataDir, certsDir)) || baseCert(); }

function readTls() {
  const { certFile, keyFile } = servedCert();
  try { return { cert: fs.readFileSync(certFile), key: fs.readFileSync(keyFile) }; } catch {
    fail(`the HTTPS certificate files were not found:\n  ${certFile}\n  ${keyFile}\n` +
      'For testing on this computer, run:  node scripts/make-dev-cert.js\n' +
      'For the office server, set OFFICE_CERT=on or see docs/CERTIFICATE.md. (On Hostinger, set TLS=off; Hostinger provides HTTPS.)');
  }
}

const { chooseSetupCode } = require('./lib/setupcode');
const setup = chooseSetupCode(env.SETUP_CODE);

const app = createApp({
  dataDir, tls,
  trustProxy: env.TRUST_PROXY === '1',
  publicUrl: env.PUBLIC_URL || '',
  setupCode: setup.code,
  version: pkg.version,
  officeCaFile,
  certsDir, // the office CA goes in the settings backup (#13)
  // For Settings → Status: where HTTPS comes from and when the certificate ends.
  certInfo: () => {
    if (!tls) return { kind: env.TRUST_PROXY === '1' ? 'Provided by the hosting company' : 'Off (HTTP only)', validTo: null };
    try {
      const served = servedCert();
      const c = new (require('node:crypto').X509Certificate)(fs.readFileSync(served.certFile));
      const kind = served.name ? `Let's Encrypt (${served.name})` : officeCert ? 'Office certificate (trusted once per device)' : env.ACME_DOMAIN ? "Let's Encrypt" : 'Certificate';
      return { kind, validTo: new Date(c.validTo).toISOString() };
    } catch { return { kind: 'Certificate missing', validTo: null }; }
  },
  // The Dashboard's own update.json / version.json live in its config folder;
  // the Updates page offers its buttons only when runner.js started it.
  selfUpdateDir: env.TDC_PARENT_PID ? CONFIG : '',
  modulesDir,
});

let server;
if (tls) {
  server = https.createServer({ ...readTls(), minVersion: 'TLSv1.2' }, app.handler);
  // Pick up a renewed certificate (or the office address's first one) without a restart.
  const stampNow = () => { const f = servedCert().certFile; return `${f}|${fileStamp(f)}`; };
  let stamp = stampNow();
  app.onCertificate = () => { const s = stampNow(); if (s !== stamp) { try { server.setSecureContext({ ...readTls(), minVersion: 'TLSv1.2' }); stamp = s; console.log(JSON.stringify({ time: new Date().toISOString(), event: 'certificate-reloaded' })); } catch (e) { console.error('Certificate reload failed:', e.message); } } };
  setInterval(() => {
    const s = stampNow();
    if (s && s !== stamp) {
      try { server.setSecureContext({ ...readTls(), minVersion: 'TLSv1.2' }); stamp = s; console.log(JSON.stringify({ time: new Date().toISOString(), event: 'certificate-reloaded' })); } catch (e) { console.error('Certificate reload failed:', e.message); }
    }
  }, 60 * 60 * 1000).unref();
  if (env.ACME_DOMAIN) require('./lib/renew').scheduleRenewal({ root: ROOT, env, certFile, keyFile });
  publicCert.scheduleRenewal({ dataDir, certsDir, log: (m) => { console.log(JSON.stringify({ time: new Date().toISOString(), event: 'office-address', message: m })); app.onCertificate(); } });
} else {
  server = http.createServer(app.handler);
}
server.requestTimeout = 10 * 60 * 1000; // big audio uploads on slow Wi-Fi
server.headersTimeout = 60 * 1000;

function fileStamp(f) { try { return String(fs.statSync(f).mtimeMs); } catch { return null; } }

// Optional built-in sample module (DEMO_HELLO=1), so there's something to
// see on a fresh install. It runs inside this process and never listens on a
// port of its own: Hostinger allows only one listening server per app.
async function startDemo() {
  if (env.DEMO_HELLO !== '1') return;
  const { createHelloServer } = require('./examples/hello-module/server');
  const secret = crypto.randomBytes(32).toString('hex');
  const hello = createHelloServer({ secret, log: () => {} });
  app.config.extraModules.push({
    id: 'hello', name: 'Hello (sample)', baseUrl: 'http://in-process', secret, enabled: true, builtIn: true, inProcess: hello,
  });
}

// The Dashboard is the only server that listens on a port.
server.listen(port, host, () => {
  const shown = host === '0.0.0.0' ? 'this server\'s address' : host;
  console.log(`TDC Dashboard ${pkg.version} is running: ${tls ? 'https' : 'http'}://${shown}:${port}/`);
  if (oldStage) console.log(oldStage.trim());
  if (app.users.count() === 0) {
    if (setup.warning) console.log(`Warning: ${setup.warning}`);
    if (setup.code) {
      console.log('First run: open the address above and create the owner account. You will need the SETUP_CODE from your settings.');
    } else {
      // Printed on every start until the owner exists, so nobody needs a
      // terminal (#28). It's single-use and stops working with the owner account.
      console.log(`First run: open the address above and create the owner account. The setup code is ${app.firstRunCode()} (it stops working once the owner account is made). It is also in ${path.join(dataDir, 'SETUP-CODE.txt')}`);
    }
  }
  startDemo().catch((err) => console.error(`The sample module did not start: ${err.message}`));
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') fail(`port ${port} is already in use. Is the Dashboard already running?`);
  if (err.code === 'EACCES') fail(`not allowed to use port ${port}. Ports below 1024 need extra rights; on TrueNAS use PORT=3443 (docs/truenas.md).`);
  fail(err.message);
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); app.close(); process.exit(0); });
