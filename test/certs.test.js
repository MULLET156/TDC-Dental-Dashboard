'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { selfSigned, csr, newKey } = require('../lib/x509');
const acme = require('../lib/acme');

test('self-signed test certificate parses and works for an HTTPS server', async () => {
  const k = newKey();
  const certPem = selfSigned({ names: ['localhost', '127.0.0.1', '::1'], ...k });
  const c = new crypto.X509Certificate(certPem);
  assert.equal(c.subjectAltName, 'DNS:localhost, IP Address:127.0.0.1, IP Address:0:0:0:0:0:0:0:1');
  assert.ok(c.verify(c.publicKey));
  assert.ok(c.checkHost('localhost'));
  assert.ok(c.checkIP('127.0.0.1'));
  const server = https.createServer({ cert: certPem, key: k.privateKey.export({ type: 'pkcs8', format: 'pem' }) }, (q, s) => s.end('ok'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const body = await new Promise((resolve, reject) => {
    https.get({ host: '127.0.0.1', port: server.address().port, path: '/', ca: certPem }, (res) => {
      let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve(t));
    }).on('error', reject);
  });
  server.close();
  assert.equal(body, 'ok');
});

test('certificate request (CSR) is a valid PKCS#10 DER structure', () => {
  const k = newKey();
  const der = csr({ names: ['office.toledodentalcare.com'], ...k });
  assert.equal(der[0], 0x30);
  assert.ok(der.includes(Buffer.from('office.toledodentalcare.com')));
});

test('DNS-01 TXT value follows RFC 8555 (sha256 of token.thumbprint)', () => {
  const jwk = { crv: 'P-256', kty: 'EC', x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU', y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0' };
  const tp = acme.thumbprint(jwk);
  assert.equal(tp, crypto.createHash('sha256').update('{"crv":"P-256","kty":"EC","x":"f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU","y":"x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0"}').digest('base64url'));
  assert.equal(acme.dnsTxtValue('tok', jwk), crypto.createHash('sha256').update(`tok.${tp}`).digest('base64url'));
});

// A pretend Let's Encrypt that checks every signature and nonce, so the
// whole order → DNS challenge → finalize → download flow is exercised.
function fakeAcmeServer() {
  const nonces = new Set();
  const accounts = new Map();
  const state = { txt: null, txts: {}, expectTxt: null, badNonceOnce: true, csrSeen: false, domain: null, domains: [], challenged: {} };
  let base;
  const newNonce = () => { const n = crypto.randomBytes(12).toString('base64url'); nonces.add(n); return n; };

  const server = http.createServer((req, res) => {
    const send = (status, obj, headers = {}) => {
      res.writeHead(status, { 'Replay-Nonce': newNonce(), 'Content-Type': typeof obj === 'string' ? 'application/pem-certificate-chain' : 'application/json', ...headers });
      res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
    };
    if (req.url === '/dir') { send(200, { newNonce: `${base}/nonce`, newAccount: `${base}/acct`, newOrder: `${base}/order` }); return; }
    if (req.url === '/nonce') { res.writeHead(200, { 'Replay-Nonce': newNonce() }); res.end(); return; }
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const jws = JSON.parse(raw);
      const prot = JSON.parse(Buffer.from(jws.protected, 'base64url'));
      assert.equal(prot.alg, 'ES256');
      assert.equal(prot.url, base + req.url);
      if (state.badNonceOnce && req.url === '/order') {
        state.badNonceOnce = false; nonces.delete(prot.nonce);
        send(400, { type: 'urn:ietf:params:acme:error:badNonce', detail: 'try again' }); return;
      }
      assert.ok(nonces.delete(prot.nonce), 'nonce used once');
      const key = prot.jwk ? crypto.createPublicKey({ key: prot.jwk, format: 'jwk' }) : accounts.get(prot.kid);
      assert.ok(key, 'known account');
      const ok = crypto.verify('sha256', Buffer.from(`${jws.protected}.${jws.payload}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(jws.signature, 'base64url'));
      assert.ok(ok, 'JWS signature valid');
      const payload = jws.payload ? JSON.parse(Buffer.from(jws.payload, 'base64url')) : '';

      if (req.url === '/acct') {
        assert.equal(payload.termsOfServiceAgreed, true);
        const kid = `${base}/acct/1`; accounts.set(kid, key);
        state.jwk = prot.jwk;
        send(201, { status: 'valid' }, { Location: kid }); return;
      }
      if (req.url === '/order') {
        state.domains = payload.identifiers.map((i) => i.value);
        state.domain = state.domains[0];
        send(201, { status: 'pending', authorizations: state.domains.map((_, i) => `${base}/authz/${i + 1}`), finalize: `${base}/finalize/1` }, { Location: `${base}/order/1` }); return;
      }
      const az = /^\/authz\/(\d+)$/.exec(req.url);
      if (az) {
        const n = Number(az[1]); const d = state.domains[n - 1];
        const want = acme.dnsTxtValue(`token-${n}23`, state.jwk);
        const seen = state.domains.length > 1 ? state.txts[`_acme-challenge.${d}`] : state.txt;
        const status = state.challenged[n] && seen === want ? 'valid' : 'pending';
        send(200, { status, identifier: { type: 'dns', value: d }, challenges: [{ type: 'http-01', url: `${base}/chall/0`, token: 'x' }, { type: 'dns-01', url: `${base}/chall/${n}`, token: `token-${n}23` }] }); return;
      }
      const ch = /^\/chall\/(\d+)$/.exec(req.url);
      if (ch && ch[1] !== '0') { state.challenged[Number(ch[1])] = true; send(200, { status: 'processing' }); return; }
      if (req.url === '/finalize/1') {
        const der = Buffer.from(payload.csr, 'base64url');
        assert.equal(der[0], 0x30); state.csrSeen = true;
        send(200, { status: 'processing' }); return;
      }
      if (req.url === '/order/1') { send(200, { status: state.csrSeen ? 'valid' : 'processing', certificate: `${base}/cert/1` }); return; }
      if (req.url === '/cert/1') {
        const k = newKey();
        send(200, selfSigned({ names: state.domains, ...k })); return;
      }
      send(404, { detail: 'no' });
    });
  });
  return {
    state,
    start: () => new Promise((r) => server.listen(0, '127.0.0.1', () => { base = `http://127.0.0.1:${server.address().port}`; r(`${base}/dir`); })),
    stop: () => server.close(),
  };
}

test('ACME client: full DNS-01 flow against a pretend Let\'s Encrypt', async (t) => {
  const fake = fakeAcmeServer();
  const dir = await fake.start();
  t.after(() => fake.stop());
  const { privateKey } = newKey();
  const client = new acme.AcmeClient({ directoryUrl: dir, accountKey: privateKey });
  const published = [];
  const { certPem, keyPem } = await client.issue({
    domain: 'office.toledodentalcare.com', email: 'test@example.com',
    dnsProvider: { set: async (name, value) => { published.push(name); fake.state.txt = value; } },
    waitForDns: async () => {},
    pollWaitMs: 10,
  });
  assert.deepEqual(published, ['_acme-challenge.office.toledodentalcare.com']);
  const c = new crypto.X509Certificate(certPem);
  assert.ok(c.checkHost('office.toledodentalcare.com'));
  assert.match(keyPem, /BEGIN PRIVATE KEY/);
});

test('ACME client: a wrong DNS value is refused', async (t) => {
  const fake = fakeAcmeServer();
  const dir = await fake.start();
  t.after(() => fake.stop());
  const { privateKey } = newKey();
  const client = new acme.AcmeClient({ directoryUrl: dir, accountKey: privateKey });
  await assert.rejects(client.issue({
    domain: 'office.toledodentalcare.com',
    dnsProvider: { set: async () => { fake.state.txt = 'wrong'; } },
    waitForDns: async () => {}, pollWaitMs: 1,
  }), /too long/);
});

// ---------- Settings → Office address: Cloudflare DNS + Let's Encrypt (lib/publiccert.js) ----------
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const publicCert = require('../lib/publiccert');

const GOOD_TOKEN = 'good-token-abcdefghijklmnop';
function fakeCloudflare(fakeAcme) {
  const recs = []; let id = 0; const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    if (!String(url).startsWith('https://api.cloudflare.com')) return fetch(url, opts);
    const u = new URL(url);
    calls.push(`${opts.method} ${u.pathname}`);
    const reply = (status, result, success = true) => new Response(JSON.stringify({ success, result, errors: success ? [] : [{ message: 'nope' }] }), { status });
    if (opts.headers.Authorization !== `Bearer ${GOOD_TOKEN}`) return reply(403, null, false);
    if (u.pathname === '/client/v4/zones') return reply(200, u.searchParams.get('name') === 'example.com' ? [{ id: 'z1', name: 'example.com' }] : []);
    const m = u.pathname.match(/^\/client\/v4\/zones\/z1\/dns_records(?:\/(\w+))?$/);
    if (!m) return reply(404, null, false);
    if (opts.method === 'GET') return reply(200, recs.filter((r) => r.type === u.searchParams.get('type') && r.name === u.searchParams.get('name')));
    if (opts.method === 'POST') { const b = JSON.parse(opts.body); const r = { ...b, id: `r${++id}` }; recs.push(r); if (b.type === 'TXT') { fakeAcme.state.txt = b.content; if (fakeAcme.state.txts) fakeAcme.state.txts[b.name] = b.content; } return reply(200, r); }
    if (opts.method === 'PUT') { const i = recs.findIndex((r) => r.id === m[1]); recs[i] = { ...JSON.parse(opts.body), id: m[1] }; return reply(200, recs[i]); }
    if (opts.method === 'DELETE') { const i = recs.findIndex((r) => r.id === m[1]); recs.splice(i, 1); return reply(200, { id: m[1] }); }
    return reply(405, null, false);
  };
  return { recs, calls, fetchImpl };
}

test('office address: Cloudflare record + Let\'s Encrypt certificate, token never in the state file', async (t) => {
  const fake = fakeAcmeServer();
  const dir = await fake.start();
  t.after(() => fake.stop());
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-addr-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data'); const certsDir = path.join(root, 'certs');
  const cf = fakeCloudflare(fake);
  const opts = { dataDir, certsDir, fetchImpl: cf.fetchImpl, directoryUrl: dir, waitForDns: async () => {}, pollWaitMs: 5 };

  assert.throws(() => publicCert.saveSettings(dataDir, { name: 'office', ip: '192.168.1.200', token: GOOD_TOKEN }), /full name/);
  assert.throws(() => publicCert.saveSettings(dataDir, { name: 'office.example.com', ip: 'server', token: GOOD_TOKEN }), /office-network address/);
  assert.throws(() => publicCert.saveSettings(dataDir, { name: 'office.example.com', ip: '192.168.1.200', token: '' }), /Paste the Cloudflare token/);
  publicCert.saveSettings(dataDir, { name: 'Office.Example.com', ip: '192.168.1.200', email: '', token: GOOD_TOKEN });
  assert.equal(publicCert.activeFiles(dataDir, certsDir), null, 'no certificate yet: the office certificate stays in use');

  const r = await publicCert.run({ ...opts, force: true });
  assert.equal(r.ok, true, r.message);
  const a = cf.recs.find((x) => x.type === 'A');
  assert.deepEqual([a.name, a.content, a.proxied], ['office.example.com', '192.168.1.200', false]);
  assert.equal(cf.recs.filter((x) => x.type === 'TXT').length, 0, 'the check record is removed afterwards');
  const act = publicCert.activeFiles(dataDir, certsDir);
  assert.equal(act.name, 'office.example.com');
  assert.ok(new crypto.X509Certificate(fs.readFileSync(act.certFile)).checkHost('office.example.com'));

  const stateText = fs.readFileSync(path.join(dataDir, 'acme', 'public.json'), 'utf8');
  assert.ok(!stateText.includes(GOOD_TOKEN), 'the token is not in public.json');
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dataDir, 'acme', 'cloudflare.token')).mode & 0o777, 0o600);
  const st = publicCert.status(dataDir, certsDir);
  assert.equal(st.tokenSet, true); assert.equal(st.last.ok, true);
  assert.ok(!JSON.stringify(st).includes(GOOD_TOKEN), 'Settings never sees the token');

  // Next day: nothing to do (the fake would issue a new one if asked).
  const again = await publicCert.run(opts);
  assert.match(again.message, /good for \d+ more days/);

  // A new address moves the record; an empty token keeps the saved one.
  publicCert.saveSettings(dataDir, { name: 'office.example.com', ip: '192.168.1.50', token: '' });
  await publicCert.run(opts);
  assert.equal(cf.recs.filter((x) => x.type === 'A').length, 1);
  assert.equal(cf.recs.find((x) => x.type === 'A').content, '192.168.1.50');

  // A token Cloudflare refuses: a plain message, nothing thrown, the certificate stays.
  publicCert.saveSettings(dataDir, { name: 'office.example.com', ip: '192.168.1.50', token: 'bad-token-abcdefghijklmnopq' });
  const bad = await publicCert.run({ ...opts, force: true });
  assert.equal(bad.ok, false); assert.match(bad.message, /did not accept the token/);
  assert.ok(publicCert.activeFiles(dataDir, certsDir), 'the good certificate keeps being served');

  publicCert.clear(dataDir, certsDir);
  assert.equal(publicCert.activeFiles(dataDir, certsDir), null);
  assert.equal(publicCert.status(dataDir, certsDir).tokenSet, false);
});

test('office address: a name in a domain the token can\'t edit says so', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-addr-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cf = fakeCloudflare({ state: {} });
  publicCert.saveSettings(root, { name: 'office.other.org', ip: '10.0.0.5', token: GOOD_TOKEN });
  const r = await publicCert.run({ dataDir: root, certsDir: root, fetchImpl: cf.fetchImpl, directoryUrl: 'http://127.0.0.1:9/none' });
  assert.equal(r.ok, false);
  assert.match(r.message, /None of the domains this token can edit hold office\.other\.org/);
});

test('office address + away address (Tailscale): two A records, one certificate for both names', async (t) => {
  const fake = fakeAcmeServer();
  const dir = await fake.start();
  t.after(() => fake.stop());
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-addr-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dataDir = path.join(root, 'data'); const certsDir = path.join(root, 'certs');
  const cf = fakeCloudflare(fake);
  const opts = { dataDir, certsDir, fetchImpl: cf.fetchImpl, directoryUrl: dir, waitForDns: async () => {}, pollWaitMs: 5 };
  const base = { name: 'office.example.com', ip: '192.168.1.200', token: GOOD_TOKEN };
  assert.throws(() => publicCert.saveSettings(dataDir, { ...base, remote: 'remote.example.com', remoteIp: '192.168.1.200' }), /Tailscale address: it starts with 100\./);
  assert.throws(() => publicCert.saveSettings(dataDir, { ...base, remote: 'office.example.com', remoteIp: '100.120.223.8' }), /different name/);
  assert.throws(() => publicCert.saveSettings(dataDir, { ...base, remote: 'remote', remoteIp: '100.120.223.8' }), /full name, for example remote/);
  assert.throws(() => publicCert.saveSettings(dataDir, { ...base, remote: 'remote.example.com', remoteIp: '100.200.1.1' }), /starts with 100\./, '100.128+ is not Tailscale');
  publicCert.saveSettings(dataDir, { ...base, remote: 'Remote.Example.com', remoteIp: '100.120.223.8' });

  const r = await publicCert.run({ ...opts, force: true });
  assert.equal(r.ok, true, r.message);
  assert.match(r.message, /office\.example\.com and remote\.example\.com/);
  const a = Object.fromEntries(cf.recs.filter((x) => x.type === 'A').map((x) => [x.name, [x.content, x.proxied]]));
  assert.deepEqual(a, { 'office.example.com': ['192.168.1.200', false], 'remote.example.com': ['100.120.223.8', false] });
  assert.equal(cf.recs.filter((x) => x.type === 'TXT').length, 0, 'both check records removed');
  const act = publicCert.activeFiles(dataDir, certsDir);
  const c = new crypto.X509Certificate(fs.readFileSync(act.certFile));
  assert.ok(c.checkHost('office.example.com') && c.checkHost('remote.example.com'), 'one certificate, both names');
  assert.equal(publicCert.status(dataDir, certsDir).remoteActive, true);

  // Adding the away name later gets a new certificate even with days left.
  publicCert.saveSettings(dataDir, { ...base, token: '' });
  assert.match((await publicCert.run(opts)).message, /good for \d+ more days/, 'dropping the away name keeps the certificate');
  assert.equal(publicCert.status(dataDir, certsDir).remoteActive, false);
});
