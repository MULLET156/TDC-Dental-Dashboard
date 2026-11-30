'use strict';
// Writes test/fixtures/backup-vector.json: fixed passphrase, salt, IVs and fake
// contents, with the expected master key, part keys and sealed parts (#77, #13).
// Cheap scrypt settings (N 1024) in the vector only; real backups use N 2^17.
// The gateway's test uses the same numbers, so both sides agree.
// `node scripts/make-backup-vector.js`
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const b = require('../lib/backup');

(async () => {
  const passphrase = 'correct horse battery staple';
  const salt = Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex');
  const kdf = { name: 'scrypt', N: 1024, r: 8, p: 1 };
  const ivs = { dashboard: Buffer.from('a0a1a2a3a4a5a6a7a8a9aaab', 'hex'), modules: Buffer.from('b0b1b2b3b4b5b6b7b8b9babb', 'hex'), gateway: Buffer.from('c0c1c2c3c4c5c6c7c8c9cacb', 'hex') };
  const contents = {
    dashboard: { part: 'dashboard', formatVersion: 1, version: '0.11.0', users: { version: 1, users: [{ username: 'fakeowner', name: 'Fake Owner', roles: ['owner'], hash: 'scrypt$fake' }] }, config: { practiceName: 'Example Dental' }, history: '', officeCa: null, acme: { accountKey: null, dns: null } },
    modules: { part: 'modules', formatVersion: 1, enabled: { daysheet: true }, updates: { daysheet: { autoUpdate: true, pin: null, request: null } }, anthropicKey: null, tunnelToken: null },
    gateway: { part: 'gateway', formatVersion: 1, version: '0.21.0', stage: 'design', config: { stage: 'design', apps: [] }, keys: { OD_DEVELOPER_KEY: 'FakeDevKey12345', OD_CUSTOMER_KEY: 'FakeCustKey678' } },
  };
  const master = await b.masterKey(passphrase, salt, kdf);
  const keys = {}; const parts = {}; const gzip = {};
  for (const id of ['dashboard', 'modules', 'gateway']) {
    keys[id] = b.partKey(master, salt, id);
    parts[id] = b.seal(contents[id], keys[id], id, ivs[id]);
    gzip[id] = zlib.gzipSync(Buffer.from(JSON.stringify(contents[id]), 'utf8'));
  }
  const vector = {
    note: 'Made-up values only. Real backups use scrypt N 131072. Compare the cipher step on the gzip bytes (gzip output can differ between zlib versions); the AES-GCM step and the keys must match exactly.',
    passphrase, salt: salt.toString('base64'), kdf,
    masterKey: master.toString('base64'),
    partKeys: Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, v.toString('base64')])),
    aad: Object.fromEntries(['dashboard', 'modules', 'gateway'].map((id) => [id, b.aadFor(id)])),
    ivs: Object.fromEntries(Object.entries(ivs).map(([k, v]) => [k, v.toString('base64')])),
    plaintextGzipBase64: Object.fromEntries(Object.entries(gzip).map(([k, v]) => [k, v.toString('base64')])),
    parts, contents,
  };
  const out = path.join(__dirname, '..', 'test', 'fixtures', 'backup-vector.json');
  fs.writeFileSync(out, JSON.stringify(vector, null, 2) + '\n');
  console.log(`wrote ${path.relative(process.cwd(), out)}`);
})();
