'use strict';
// The office address (Settings → Office address): your own name for the Dashboard,
// e.g. office.example.com, with a free Let's Encrypt certificate that every browser
// already trusts, so no device has to trust the office certificate.
//
// - The domain's DNS is at Cloudflare. The owner pastes a Cloudflare token that can
//   only edit that one domain's DNS (lib/cloudflare.js).
// - The Dashboard keeps an A record (name → this server's office-network address,
//   DNS only), so the name works inside the office and nowhere else.
// - Let's Encrypt checks a TXT record (DNS-01), so the server never has to be
//   reachable from the internet. Renewed daily when 30 days or fewer are left.
//
// Files: data/acme/public.json (name, address, e-mail, zone and the last result;
// never the token), data/acme/cloudflare.token (0600), certs/public-cert.pem and
// certs/public-key.pem. The token is never logged, shown or put in a message.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const acme = require('./acme');
const cloudflare = require('./cloudflare');

class AddressError extends Error {}

const NAME_RE = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

function paths(dataDir, certsDir) {
  const acmeDir = path.join(dataDir, 'acme');
  return {
    acmeDir,
    state: path.join(acmeDir, 'public.json'),
    token: path.join(acmeDir, 'cloudflare.token'),
    cert: path.join(certsDir, 'public-cert.pem'),
    key: path.join(certsDir, 'public-key.pem'),
  };
}

function load(dataDir) {
  try { return JSON.parse(fs.readFileSync(path.join(dataDir, 'acme', 'public.json'), 'utf8')); } catch { return {}; }
}

function saveState(dataDir, state) {
  const dir = path.join(dataDir, 'acme');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'public.json');
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(`${f}.tmp`, f);
}

function hasToken(dataDir) {
  try { return fs.statSync(path.join(dataDir, 'acme', 'cloudflare.token')).size > 0; } catch { return false; }
}

function readToken(dataDir) {
  try { return fs.readFileSync(path.join(dataDir, 'acme', 'cloudflare.token'), 'utf8').trim(); } catch { return ''; }
}

/** The certificate's names, or [] when it can't be read. */
function certNames(certFile) {
  try {
    const c = new crypto.X509Certificate(fs.readFileSync(certFile));
    return String(c.subjectAltName || '').split(/,\s*/).map((s) => s.replace(/^DNS:/, '').toLowerCase()).filter(Boolean);
  } catch { return []; }
}

/**
 * The Let's Encrypt certificate to serve, when there is a good one for the saved
 * name: { certFile, keyFile, name, validTo }. Otherwise null (the office certificate
 * stays in use).
 */
function activeFiles(dataDir, certsDir) {
  const st = load(dataDir);
  if (!st.name) return null;
  const p = paths(dataDir, certsDir);
  if (acme.daysLeft(p.cert) <= 0 || !fs.existsSync(p.key)) return null;
  if (!certNames(p.cert).includes(st.name)) return null;
  const c = new crypto.X509Certificate(fs.readFileSync(p.cert));
  return { certFile: p.cert, keyFile: p.key, name: st.name, validTo: new Date(c.validTo).toISOString() };
}

/** What Settings shows. Never the token. */
function status(dataDir, certsDir) {
  const st = load(dataDir);
  const active = activeFiles(dataDir, certsDir);
  return {
    name: st.name || '', ip: st.ip || '', email: st.email || '',
    tokenSet: hasToken(dataDir),
    last: st.last || null, // { ok, message, time }
    active,
    running: !!running,
  };
}

/** Save the settings from the form. An empty token keeps the saved one. */
function saveSettings(dataDir, { name, ip, email, token }) {
  const n = String(name || '').trim().toLowerCase().replace(/\.$/, '');
  const a = String(ip || '').trim();
  const e = String(email || '').trim();
  const t = String(token || '').trim();
  if (!NAME_RE.test(n)) throw new AddressError('Enter the address as a full name, for example office.example.com.');
  if (!net.isIPv4(a) || a.startsWith('127.') || a === '0.0.0.0') throw new AddressError("Enter this server's office-network address, for example 192.168.1.200.");
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new AddressError("That e-mail address doesn't look right.");
  if (t && !/^[A-Za-z0-9_-]{20,200}$/.test(t)) throw new AddressError("That doesn't look like a Cloudflare API token. Copy the token itself (letters, numbers, - and _).");
  if (!t && !hasToken(dataDir)) throw new AddressError('Paste the Cloudflare token.');
  const old = load(dataDir);
  fs.mkdirSync(path.join(dataDir, 'acme'), { recursive: true });
  if (t) {
    const f = path.join(dataDir, 'acme', 'cloudflare.token');
    fs.writeFileSync(`${f}.tmp`, t, { mode: 0o600 });
    fs.renameSync(`${f}.tmp`, f);
  }
  saveState(dataDir, { ...old, name: n, ip: a, email: e, zone: old.name === n ? old.zone : null });
}

/** Forget the office address (the office certificate is used again). Keeps nothing. */
function clear(dataDir, certsDir) {
  const p = paths(dataDir, certsDir);
  for (const f of [p.state, p.token, p.cert, p.key]) { try { fs.unlinkSync(f); } catch { /* fine */ } }
}

let running = null;

/**
 * Make sure the A record is right and the certificate is good, getting a new one when
 * `force`, when the name changed, or when 30 days or fewer are left. Records the result.
 */
function run({ dataDir, certsDir, force = false, fetchImpl = fetch, directoryUrl, waitForDns, pollWaitMs, log = () => {} }) {
  if (running) return running;
  running = (async () => {
    const st = load(dataDir);
    const now = new Date().toISOString();
    const done = (ok, message, extra = {}) => { saveState(dataDir, { ...load(dataDir), ...extra, last: { ok, message, time: now } }); return { ok, message }; };
    try {
      if (!st.name || !st.ip) throw new AddressError('Save the office address first.');
      const token = readToken(dataDir);
      if (!token) throw new AddressError('Paste the Cloudflare token.');
      const cf = cloudflare.client({ token, fetchImpl });
      const zone = st.zone || await cf.findZone(st.name);
      const a = await cf.setA(zone.id, st.name, st.ip);
      if (a.changed) log(`Office address ${st.name} now points to ${st.ip}.`);
      const p = paths(dataDir, certsDir);
      const left = acme.daysLeft(p.cert);
      const needs = force || left <= 30 || !certNames(p.cert).includes(st.name);
      if (!needs) return done(true, `Certificate good for ${Math.floor(left)} more days.`, { zone });
      const client = new acme.AcmeClient({
        directoryUrl: directoryUrl || process.env.ACME_DIRECTORY || acme.DIRECTORIES.production,
        accountKey: acme.loadOrMakeAccountKey(p.acmeDir), fetchImpl, log,
      });
      const { certPem, keyPem } = await client.issue({
        domain: st.name, email: st.email || undefined,
        dnsProvider: cloudflare.cloudflareProvider({ cf, zoneId: zone.id }),
        ...(waitForDns ? { waitForDns } : {}), ...(pollWaitMs !== undefined ? { pollWaitMs } : {}),
      });
      acme.writeCert({ certFile: p.cert, keyFile: p.key, certPem, keyPem });
      return done(true, `New certificate for ${st.name}, good for ${Math.floor(acme.daysLeft(p.cert))} days.`, { zone });
    } catch (err) {
      const msg = err instanceof AddressError || err instanceof cloudflare.CloudflareError || err instanceof acme.AcmeError
        ? err.message : `Something went wrong: ${String(err && err.message || err).slice(0, 160)}`;
      return done(false, msg);
    }
  })().finally(() => { running = null; });
  return running;
}

/** Once a day (and shortly after start): keep the record and certificate up to date. */
function scheduleRenewal({ dataDir, certsDir, log = () => {} }) {
  const tick = () => { if (load(dataDir).name && hasToken(dataDir)) run({ dataDir, certsDir, log }).then((r) => log(r.ok ? r.message : `Office address: ${r.message}`)); };
  setTimeout(tick, 2 * 60 * 1000).unref();
  setInterval(tick, 24 * 60 * 60 * 1000).unref();
}

module.exports = { activeFiles, status, saveSettings, clear, run, scheduleRenewal, AddressError, NAME_RE, paths };
