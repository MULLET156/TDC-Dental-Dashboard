'use strict';
// Settings backup and restore (TDC-Office-Plan #77, BACKUP.md; #13). Fake staff and keys only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { startAll, setupOwner, addUser, login, OWNER, SETUP_CODE } = require('./helpers');
const b = require('../lib/backup');

const VECTOR = require('./fixtures/backup-vector.json');
const PASS = 'a long fake passphrase';

test('test vector: keys, additional data and sealed parts match (shared with the gateway)', async () => {
  const salt = Buffer.from(VECTOR.salt, 'base64');
  const master = await b.masterKey(VECTOR.passphrase, salt, VECTOR.kdf);
  assert.equal(master.toString('base64'), VECTOR.masterKey);
  for (const id of ['dashboard', 'modules', 'gateway']) {
    const key = b.partKey(master, salt, id);
    assert.equal(key.toString('base64'), VECTOR.partKeys[id], `${id} key`);
    assert.equal(b.aadFor(id), VECTOR.aad[id]);
    // The cipher step on the given gzip bytes gives exactly the stored part.
    const c = crypto.createCipheriv('aes-256-gcm', key, Buffer.from(VECTOR.ivs[id], 'base64'));
    c.setAAD(Buffer.from(VECTOR.aad[id]));
    const data = Buffer.concat([c.update(Buffer.from(VECTOR.plaintextGzipBase64[id], 'base64')), c.final()]);
    assert.equal(data.toString('base64'), VECTOR.parts[id].data, `${id} data`);
    assert.equal(c.getAuthTag().toString('base64'), VECTOR.parts[id].tag, `${id} tag`);
    assert.deepEqual(b.open(VECTOR.parts[id], key), VECTOR.contents[id]);
  }
  // A part can't be opened as another part (additional data differs).
  const dKey = b.partKey(master, salt, 'dashboard');
  assert.throws(() => b.open({ ...VECTOR.parts.dashboard, id: 'modules' }, dKey), /passphrase/);
});

// A stand-in for the gateway's side of the drop box (opendental-claude gateway/backup.js).
function fakeGateway(ctx, { contents = { part: 'gateway', formatVersion: 1, stage: 'design', keys: { OD_DEVELOPER_KEY: 'FakeDevKey12345' } } } = {}) {
  const inbox = path.join(ctx.modulesDir, 'gateway', 'inbox');
  const seen = [];
  const timer = setInterval(() => {
    let names = [];
    try { names = fs.readdirSync(inbox); } catch { return; }
    for (const n of names) {
      const m = /^backup-(.+)\.json$/.exec(n);
      if (m) {
        const req = JSON.parse(fs.readFileSync(path.join(inbox, n), 'utf8'));
        fs.rmSync(path.join(inbox, n));
        const part = b.seal(contents, Buffer.from(req.key, 'base64'), 'gateway');
        fs.mkdirSync(path.join(ctx.modulesDir, 'gateway', 'outbox'), { recursive: true });
        fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'outbox', `backup-${m[1]}.part`), JSON.stringify({ iv: part.iv, tag: part.tag, data: part.data }));
        seen.push({ type: 'backup', aad: req.aad });
      }
      const r = /^restore-(.+)\.json$/.exec(n);
      if (r) {
        const req = JSON.parse(fs.readFileSync(path.join(inbox, n), 'utf8'));
        const part = JSON.parse(fs.readFileSync(path.join(inbox, `restore-${r[1]}.part`), 'utf8'));
        const opened = b.open({ ...part, id: 'gateway' }, Buffer.from(req.key, 'base64'));
        fs.rmSync(path.join(inbox, n)); fs.rmSync(path.join(inbox, `restore-${r[1]}.part`));
        fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'status.json'), JSON.stringify({ opendental: 'ok', restore: { id: r[1], result: 'ok', at: new Date().toISOString() } }));
        seen.push({ type: 'restore', contents: opened });
      }
    }
  }, 50);
  return { seen, stop: () => clearInterval(timer) };
}

function multipart(fields, file) {
  const boundary = '----tdctest' + crypto.randomBytes(6).toString('hex');
  const parts = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (file) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="backup"; filename="x.tdcbak"\r\nContent-Type: application/octet-stream\r\n\r\n`), Buffer.from(file), Buffer.from('\r\n'));
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${boundary}` };
}

const restorePost = (ctx, fields, file) => {
  const m = multipart(fields, file);
  return ctx.req('POST', '/setup/restore', { body: m.body, headers: { 'content-type': m.type, origin: ctx.origin } });
};

test('backup on one install, restore on a fresh one: staff, settings, switches, keys and the gateway part', async (t) => {
  // --- the office that makes the backup
  const a = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => a.close());
  const gwA = fakeGateway(a);
  t.after(() => gwA.stop());
  const cookie = await setupOwner(a);
  await addUser(a, cookie, { username: 'front1', roles: ['front'] });
  await a.post('/settings/office', { tz: 'America/Los_Angeles', days: ['1', '2', '3', '4'] }, { cookie });
  await a.post('/settings/modules/add', { id: 'daysheet' }, { cookie });
  await a.post('/settings/modules/add', { id: 'voice' }, { cookie }); // the key goes only to modules that are on
  await a.post('/settings/connections/anthropic', { anthropicKey: 'sk-ant-api03-' + 'f'.repeat(40), password: OWNER.password }, { cookie });
  await a.post('/settings/connections/baa-claude', { baa: 'yes', password: OWNER.password }, { cookie });
  // #273: a web page service key and the Use-first order travel in the backup too.
  await a.post('/settings/connections/key-apify', { key: 'apify_api_' + 'A'.repeat(36), password: OWNER.password }, { cookie });
  await a.post('/settings/connections/order-ai', { first: 'gemini', password: OWNER.password }, { cookie });
  await a.post('/settings/updates/daysheet/auto', { autoUpdate: '0' }, { cookie });
  a.app.config.setPracticeName('Example Dental');
  const oldSecret = a.app.config.module('daysheet').secret;

  // Refusals: short or different passphrase, wrong password.
  await a.post('/settings/backup/make', { passphrase: 'short', passphrase2: 'short', password: OWNER.password }, { cookie });
  assert.match((await a.req('GET', '/settings/backup', { cookie })).text, /at least 12 characters/);
  await a.post('/settings/backup/make', { passphrase: PASS, passphrase2: PASS + 'x', password: OWNER.password }, { cookie });
  assert.match((await a.req('GET', '/settings/backup', { cookie })).text, /passphrases are different/);

  const r = await a.post('/settings/backup/make', { passphrase: PASS, passphrase2: PASS, password: OWNER.password }, { cookie });
  assert.equal(r.status, 200);
  assert.match(r.headers['content-disposition'], /attachment; filename="office-backup-example-dental-\d{4}-\d{2}-\d{2}\.tdcbak"/);
  const fileText = r.text;
  const file = JSON.parse(fileText);
  assert.deepEqual(file.parts.map((p) => p.id), ['dashboard', 'modules', 'gateway']);
  assert.equal(gwA.seen[0].aad, 'tdc-office-backup/1/gateway');
  // Nothing private on the outside of the file.
  for (const secret of ['Example Dental', OWNER.username, 'front1', 'FakeDevKey12345', PASS, 'sk-ant-', 'apify_api_']) assert.ok(!fileText.includes(secret), `outside shows ${secret}`);
  assert.ok(!a.logs.join('\n').includes(PASS), 'passphrase never logged');
  assert.ok(!fs.readFileSync(path.join(a.dataDir, 'settings-history.jsonl'), 'utf8').includes(PASS));
  assert.match((await a.req('GET', '/settings/history', { cookie })).text, /Backup made/);
  assert.match((await a.req('GET', '/settings/status', { cookie })).text, /Settings backup/);
  assert.equal(fs.readdirSync(path.join(a.modulesDir, 'gateway', 'outbox')).length, 0, 'outbox file deleted');

  // --- a new, empty install restores it
  const c = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => c.close());
  const gwC = fakeGateway(c);
  t.after(() => gwC.stop());
  assert.match((await c.req('GET', '/setup')).text, /Restore from a backup/);
  // Wrong code, wrong passphrase: nothing restored.
  assert.match((await restorePost(c, { code: 'WRONG-CODE-0', passphrase: PASS }, fileText)).text, /setup code is not right/);
  assert.match((await restorePost(c, { code: SETUP_CODE, passphrase: 'not the passphrase' }, fileText)).text, /passphrase doesn.+t open this backup/);
  assert.equal(c.app.users.count(), 0);
  // Right ones.
  const done = await restorePost(c, { code: SETUP_CODE, passphrase: PASS }, fileText);
  assert.equal(done.status, 200);
  assert.match(done.text, /Restored from the backup/);
  assert.equal(c.app.users.count(), 2);
  const again = await login(c, OWNER.username, OWNER.password);
  assert.ok(again.cookie, 'the owner logs in with the old password');
  assert.equal(c.app.config.data.practiceName, 'Example Dental');
  assert.deepEqual(c.app.config.data.office.days, [1, 2, 3, 4]);
  assert.notEqual(c.app.config.module('daysheet').secret, oldSecret, 'module secrets are made fresh');
  const env = fs.readFileSync(path.join(c.modulesDir, 'daysheet', 'module.env'), 'utf8');
  assert.match(env, new RegExp(`MODULE_SECRET=${c.app.config.module('daysheet').secret}`));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(c.modulesDir, 'enabled.json'), 'utf8')), { daysheet: true, voice: true });
  assert.equal(JSON.parse(fs.readFileSync(path.join(c.modulesDir, 'daysheet', 'update.json'), 'utf8')).autoUpdate, false);
  assert.match(fs.readFileSync(path.join(c.modulesDir, 'voice', 'module.env'), 'utf8'), /ANTHROPIC_API_KEY=sk-ant-/);
  const vault = fs.readFileSync(path.join(c.modulesDir, '.dashboard', 'connections.env'), 'utf8');
  assert.match(vault, /APIFY_TOKEN=apify_api_A{36}/);
  assert.match(vault, /BAA=claude/);
  assert.match(vault, /AI_ORDER=gemini,claude,openai/);
  // The gateway got its part, opened it with the derived key, and reported back.
  for (let i = 0; i < 40 && !gwC.seen.some((x) => x.type === 'restore'); i++) await new Promise((res) => setTimeout(res, 50));
  assert.equal(gwC.seen.find((x) => x.type === 'restore').contents.keys.OD_DEVELOPER_KEY, 'FakeDevKey12345');
  const status = (await c.req('GET', '/settings/status', { cookie: again.cookie })).text;
  assert.match(status, /Gateway restored/);
  assert.match((await c.req('GET', '/settings/history', { cookie: again.cookie })).text, /Restored from a backup/);
  // A running office can't be restored over.
  const over = await restorePost(c, { code: SETUP_CODE, passphrase: PASS }, fileText);
  assert.notEqual(over.status, 200);
});

test('no file when the gateway doesn\'t answer; a newer backup is refused; owner only', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live', appOptions: { backupGatewayWaitMs: 300 } });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  const r = await ctx.post('/settings/backup/make', { passphrase: PASS, passphrase2: PASS, password: OWNER.password }, { cookie: owner });
  assert.equal(r.status, 303);
  assert.match((await ctx.req('GET', '/settings/backup', { cookie: owner })).text, /gateway didn.+t answer/);
  assert.equal(fs.readdirSync(path.join(ctx.modulesDir, 'gateway', 'inbox')).length, 0, 'the request is cleaned up');
  await addUser(ctx, owner, { username: 'adm', roles: ['admin'] });
  const { cookie } = await login(ctx, 'adm', 'staff-password-1');
  assert.match((await ctx.req('GET', '/settings/backup', { cookie })).text, /Only an owner can make a backup/);

  const fresh = await startAll({ hello: false });
  t.after(() => fresh.close());
  const newer = JSON.stringify({ format: 'tdc-office-backup', formatVersion: 1, versions: { dashboard: '99.0.0' }, kdf: { name: 'scrypt', N: 1024, r: 8, p: 1, salt: Buffer.alloc(16).toString('base64') }, parts: [{ id: 'dashboard' }] });
  assert.match((await restorePost(fresh, { code: SETUP_CODE, passphrase: PASS }, newer)).text, /newer than this one/);
  assert.match((await restorePost(fresh, { code: SETUP_CODE, passphrase: PASS }, 'not a backup')).text, /isn.+t a settings backup file/);
});

test('a Dashboard without a gateway backs up its own part; the reminder shows when it\'s due', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  assert.match((await ctx.req('GET', '/settings/backup', { cookie })).text, /No settings backup yet/);
  // #40: owners and admins see it on the home page too; other staff don't.
  assert.match((await ctx.req('GET', '/', { cookie })).text, /data-status="warn"[^>]*data-backup-warn[\s\S]*There is no settings backup yet/);
  await addUser(ctx, cookie, { username: 'hyg1', roles: ['hygienist'] });
  const hyg = (await login(ctx, 'hyg1', 'staff-password-1')).cookie;
  assert.ok(!/data-backup-warn/.test((await ctx.req('GET', '/', { cookie: hyg })).text));
  ctx.clock.t += 1000; // the test clock stands still; the backup comes after that staff change
  const r = await ctx.post('/settings/backup/make', { passphrase: PASS, passphrase2: PASS, password: OWNER.password }, { cookie });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.text).parts.map((p) => p.id), ['dashboard']);
  assert.match((await ctx.req('GET', '/settings/backup', { cookie })).text, /Up to date/);
  assert.match((await ctx.req('GET', '/settings/backup', { cookie })).text, /Last backup: <strong>today<\/strong>/);
  assert.ok(!/data-backup-warn/.test((await ctx.req('GET', '/', { cookie })).text), 'no warning right after a backup');
  await addUser(ctx, cookie, { username: 'front1', roles: ['front'] });
  assert.match((await ctx.req('GET', '/settings/backup', { cookie })).text, /changed since the last settings backup/);
  ctx.clock.t += 7 * 86400000;
  let later = (await login(ctx, OWNER.username, OWNER.password)).cookie; // 7 days later: not yet
  assert.ok(!/data-backup-warn/.test((await ctx.req('GET', '/', { cookie: later })).text), '7 days is still fine');
  ctx.clock.t += 1 * 86400000;
  later = (await login(ctx, OWNER.username, OWNER.password)).cookie; // 8 days: warn
  assert.match((await ctx.req('GET', '/settings/backup', { cookie: later })).text, /The last settings backup was 8 days ago/);
  assert.match((await ctx.req('GET', '/', { cookie: later })).text, /The last settings backup was 8 days ago[\s\S]*Make a backup/);
  // Only the date is kept: no file, no passphrase.
  const cfg = fs.readFileSync(path.join(ctx.dataDir, 'config.json'), 'utf8');
  assert.ok(!cfg.includes(PASS));
  assert.deepEqual(Object.keys(JSON.parse(cfg).lastBackup).sort(), ['at', 'by']);
});

test('#77 after #140: the file says which Open Dental it was made on; a restore on the other kind says so', async (t) => {
  const writeStatus = (ctx, o) => {
    fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
    fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'status.json'), JSON.stringify(o));
  };
  const a = await startAll({ hello: false, shared: true });
  t.after(() => a.close());
  const gwA = fakeGateway(a);
  t.after(() => gwA.stop());
  const cookie = await setupOwner(a);
  writeStatus(a, { opendental: 'demo', stage: 'design' });
  const r = await a.post('/settings/backup/make', { passphrase: PASS, passphrase2: PASS, password: OWNER.password }, { cookie });
  assert.equal(r.status, 200);
  const file = JSON.parse(r.text);
  assert.equal(file.opendental, 'demo');
  assert.equal(file.stage, 'design', 'kept for older readers');

  const c = await startAll({ hello: false, shared: true });
  t.after(() => c.close());
  const gwC = fakeGateway(c);
  t.after(() => gwC.stop());
  writeStatus(c, { opendental: 'ok', stage: 'live' });
  const done = await restorePost(c, { code: SETUP_CODE, passphrase: PASS }, r.text);
  assert.match(done.text, /Restored from the backup/);
  assert.match(done.text, /made while the suite used the demo database/);

  // Same kind: no note.
  const d = await startAll({ hello: false, shared: true });
  t.after(() => d.close());
  const gwD = fakeGateway(d);
  t.after(() => gwD.stop());
  writeStatus(d, { opendental: 'demo' });
  const same = await restorePost(d, { code: SETUP_CODE, passphrase: PASS }, r.text);
  assert.match(same.text, /Restored from the backup/);
  assert.ok(!/made while the suite/.test(same.text));
});
