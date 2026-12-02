'use strict';
// The office's own HTTPS certificate, for the Dashboard on the TrueNAS box
// until toledodentalcare.com's DNS is at Cloudflare and Let's Encrypt can be
// used (docs/CERTIFICATE.md). Turn on with OFFICE_CERT=on.
//
// It makes two things in the certs folder:
//   local-ca.pem / local-ca-key.pem  "Office local CA" (older installs: "TDC Office local CA"), valid 10 years.
//       Each office PC, tablet and phone trusts this once (TDC-Office-Installer INSTALL.md, "Trust the office certificate on each device").
//       Download: https://<NAS>:3443/office-ca.crt (no login; it's public).
//   local-cert.pem / local-key.pem      the NAS's own certificate, signed by
//       that CA, valid 397 days. Remade by itself 30 days before it ends, or
//       when the NAS's address changes; devices don't need touching again.
//
// The CA's private key never leaves the certs folder.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const { issue, newKey } = require('./x509');

const CA_CN = 'Office local CA'; // #40: neutral; an existing CA keeps its name
const ORG = 'Dental Office Suite';
const CA_DAYS = 3650;
const LEAF_DAYS = 397;
const RENEW_BEFORE_MS = 30 * 86400000;

const files = (dir) => ({
  caFile: path.join(dir, 'local-ca.pem'),
  caKeyFile: path.join(dir, 'local-ca-key.pem'),
  certFile: path.join(dir, 'local-cert.pem'),
  keyFile: path.join(dir, 'local-key.pem'),
});

// The names staff may type: the NAS's office-network IPv4 addresses, its
// hostname and hostname.local, plus anything in OFFICE_NAMES (comma list).
function detectNames(extra = '', { interfaces = os.networkInterfaces(), hostname = os.hostname() } = {}) {
  const names = [];
  const add = (n) => { n = String(n || '').trim().toLowerCase(); if (n && !names.includes(n)) names.push(n); };
  for (const n of String(extra).split(',')) add(n);
  for (const list of Object.values(interfaces)) {
    for (const a of list || []) {
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4)) continue;
      // Skip link-local and Docker's own bridge networks (172.16-31.x). An office
      // network in that range can still be listed in OFFICE_NAMES (added above).
      if (/^(169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) continue;
      add(a.address);
    }
  }
  if (hostname && /^[a-z0-9-]+$/i.test(hostname)) { add(hostname); add(`${hostname}.local`); }
  add('localhost'); add('127.0.0.1');
  return names.filter((n) => net.isIP(n) || /^[a-z0-9.-]+$/.test(n));
}

const writeKey = (file, key) => fs.writeFileSync(file, key.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });

function sanNames(cert) {
  return String(cert.subjectAltName || '').split(',').map((s) => s.trim().replace(/^(DNS|IP Address):/, '').toLowerCase()).filter(Boolean);
}

// Makes or renews what's missing. Returns { certFile, keyFile, caFile, made: [...] }.
function ensureOfficeCert({ dir, names, now = Date.now() }) {
  const f = files(dir);
  const made = [];
  fs.mkdirSync(dir, { recursive: true });

  let ca = null;
  try {
    const cert = new crypto.X509Certificate(fs.readFileSync(f.caFile));
    const privateKey = crypto.createPrivateKey(fs.readFileSync(f.caKeyFile));
    if (cert.ca && Date.parse(cert.validTo) - now > RENEW_BEFORE_MS && cert.checkPrivateKey(privateKey)) {
      ca = { cn: CA_CN, org: ORG, privateKey, publicKey: cert.publicKey, cert };
    }
  } catch { /* make one */ }
  if (!ca) {
    const k = newKey();
    writeKey(f.caKeyFile, k.privateKey);
    fs.writeFileSync(f.caFile, issue({ cn: CA_CN, org: ORG, days: CA_DAYS, ca: true, ...k }));
    ca = { cn: CA_CN, org: ORG, ...k, cert: new crypto.X509Certificate(fs.readFileSync(f.caFile)) };
    made.push('ca');
  }

  let needLeaf = made.includes('ca');
  if (!needLeaf) {
    try {
      const leaf = new crypto.X509Certificate(fs.readFileSync(f.certFile));
      const key = crypto.createPrivateKey(fs.readFileSync(f.keyFile));
      const have = sanNames(leaf);
      needLeaf = Date.parse(leaf.validTo) - now < RENEW_BEFORE_MS
        || !leaf.checkIssued(ca.cert) || !leaf.verify(ca.publicKey) || !leaf.checkPrivateKey(key)
        || names.some((n) => !have.includes(n));
    } catch { needLeaf = true; }
  }
  if (needLeaf) {
    const k = newKey();
    writeKey(f.keyFile, k.privateKey);
    fs.writeFileSync(f.certFile, issue({ cn: names[0], org: ORG, names, days: LEAF_DAYS, ...k, issuer: ca }) + fs.readFileSync(f.caFile, 'utf8'));
    made.push('cert');
  }
  return { certFile: f.certFile, keyFile: f.keyFile, caFile: f.caFile, made };
}

module.exports = { ensureOfficeCert, detectNames, CA_CN, files };
