'use strict';
// Demo or real Open Dental through the drop box, and Reset demo data (CONTRACT §8, #145).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login, OWNER } = require('./helpers');
const { parse } = require('../lib/modulefiles');

const FAKE_DEV = 'FakeDevKey12345';
const FAKE_CUST = 'FakeCustKey67890';
const DEMO = 'http://127.0.0.1:30223/api/v1';
const REAL = 'http://192.168.1.201:30223/api/v1';
const inbox = (ctx, n) => path.join(ctx.modulesDir, 'gateway', 'inbox', n);
const readDrop = (ctx) => parse(fs.readFileSync(inbox(ctx, 'opendental.env'), 'utf8'));
const status = (ctx, o) => {
  fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'status.json'), JSON.stringify(o));
};
const page = async (ctx, cookie) => (await ctx.req('GET', '/settings/connections', { cookie })).text;

test('use the demo: the address alone, no keys, replacing anything waiting', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  // Real keys still waiting in the drop box…
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  assert.equal(readDrop(ctx).get('OD_DEVELOPER_KEY'), FAKE_DEV);
  assert.match(await page(ctx, cookie), /<input type="radio" name="db" value="demo" required>/);

  // …password needed…
  await ctx.post('/settings/connections/use-demo', { password: 'wrong-one' }, { cookie });
  assert.equal(readDrop(ctx).get('OD_DEVELOPER_KEY'), FAKE_DEV);

  // …then switching to the demo leaves no key behind.
  await ctx.post('/settings/connections/use-demo', { password: OWNER.password }, { cookie });
  const d = readDrop(ctx);
  assert.equal(d.get('OD_BASE_URL'), DEMO);
  assert.equal(d.size, 1, 'address only');
  assert.ok(fs.existsSync(inbox(ctx, 'test-now')), 'and a test');
  assert.equal(ctx.app.config.data.odMode, 'demo');
  const p = await page(ctx, cookie);
  assert.match(p, /data-choice="demo"[\s\S]*?In use/);
  assert.match(p, /Reset demo data/);
  // History: the change, never a value.
  const hist = (await ctx.req('GET', '/settings/history', { cookie })).text;
  assert.match(hist, /Switched to the demo database/);
  assert.ok(!hist.includes(FAKE_DEV));
});

test('back to the real Open Dental: keys go with the office address, never the demo one', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  status(ctx, { opendental: 'demo' });
  // No office address known yet: asked for it first.
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  assert.match(await page(ctx, cookie), /Enter your Open Dental(&#39;|')s address too/);
  assert.ok(!fs.existsSync(inbox(ctx, 'opendental.env')));
  // The demo address isn't taken as the office's.
  await ctx.post('/settings/connections/od-address', { odAddress: DEMO, password: OWNER.password }, { cookie });
  assert.match(await page(ctx, cookie), /demo database(&#39;|')s address/);
  // Address, then keys: both in the drop file.
  await ctx.post('/settings/connections/use-demo', { password: OWNER.password }, { cookie });
  await ctx.post('/settings/connections/od-address', { odAddress: REAL, password: OWNER.password }, { cookie });
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  const d = readDrop(ctx);
  assert.equal(d.get('OD_BASE_URL'), REAL);
  assert.equal(d.get('OD_DEVELOPER_KEY'), FAKE_DEV);
  assert.equal(ctx.app.config.data.odMode, 'real');
  // Even with only the demo address waiting, keys bring the office address along.
  await ctx.post('/settings/connections/use-demo', { password: OWNER.password }, { cookie });
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  assert.equal(readDrop(ctx).get('OD_BASE_URL'), REAL);
});

test('Reset demo data: owner or admin, confirmed, and only while on the demo', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'adm', roles: ['admin'] });
  await addUser(ctx, owner, { username: 'fd', roles: ['front'] });
  const adm = (await login(ctx, 'adm', 'staff-password-1')).cookie;
  const fd = (await login(ctx, 'fd', 'staff-password-1')).cookie;

  // Not on the demo: refused, even if asked.
  status(ctx, { opendental: 'ok', stage: 'live' });
  await ctx.post('/settings/connections/demo-reset', { confirm: 'yes' }, { cookie: owner });
  assert.match(await page(ctx, owner), /nothing to reset/);
  assert.ok(!fs.existsSync(inbox(ctx, 'demo-reset')));

  status(ctx, { opendental: 'demo' });
  // Staff without Settings: refused.
  assert.equal((await ctx.post('/settings/connections/demo-reset', { confirm: 'yes' }, { cookie: fd })).status, 403);
  // Without the confirm: refused.
  await ctx.post('/settings/connections/demo-reset', {}, { cookie: adm });
  assert.match(await page(ctx, adm), /Tick the box/);
  assert.ok(!fs.existsSync(inbox(ctx, 'demo-reset')));
  // An admin, confirmed: the drop file is written.
  await ctx.post('/settings/connections/demo-reset', { confirm: 'yes' }, { cookie: adm });
  assert.ok(fs.existsSync(inbox(ctx, 'demo-reset')));
  assert.equal(fs.readFileSync(inbox(ctx, 'demo-reset'), 'utf8'), '');
  assert.match(await page(ctx, adm), /Reset running/);

  // The gateway reports back.
  fs.rmSync(inbox(ctx, 'demo-reset'));
  status(ctx, { opendental: 'demo', demoReset: { at: '2026-11-30T23:00:00Z', result: 'ok' } });
  assert.match(await page(ctx, adm), /Last reset .*: done/);
  status(ctx, { opendental: 'demo', demoReset: { at: '2026-11-30T23:05:00Z', result: 'failed' } });
  assert.match(await page(ctx, adm), /didn(&#39;|')t work/);
});

test('wizard: Option 1 (demo) or Option 2 (my Open Dental), one choice in one form (Ryan, 2026-12-02)', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const w = (await ctx.req('GET', '/settings/wizard/opendental', { cookie })).text;
  assert.match(w, /Option 1<\/span><b>Demo database/);
  assert.match(w, /Option 2<\/span><b>My Open Dental/);
  assert.equal((w.match(/class="tdc-form tdc-od-chooser"/g) || []).length, 1, 'one form, not one per option');
  assert.equal((w.match(/name="password"/g) || []).length, 1, 'password asked once');
  assert.match(w, /You can switch between the two any time/);
  await ctx.post('/settings/wizard/opendental', { password: OWNER.password }, { cookie });
  assert.match((await ctx.req('GET', '/settings/wizard/opendental', { cookie })).text, /Choose Option 1 \(demo database\) or Option 2/);
  await ctx.post('/settings/wizard/opendental', { mode: 'demo', password: 'wrong-one' }, { cookie });
  assert.ok(!fs.existsSync(inbox(ctx, 'opendental.env')));
  const r = await ctx.post('/settings/wizard/opendental', { mode: 'demo', password: OWNER.password }, { cookie });
  assert.equal(r.status, 303);
  assert.equal(readDrop(ctx).get('OD_BASE_URL'), DEMO);
  assert.equal(readDrop(ctx).size, 1);
  assert.ok(ctx.app.config.data.wizard.finished.includes('opendental'));

  // The real choice still works as before.
  await ctx.post('/settings/wizard/opendental', { mode: 'real', odAddress: REAL, developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  const d = readDrop(ctx);
  assert.equal(d.get('OD_BASE_URL'), REAL);
  assert.equal(d.get('OD_CUSTOMER_KEY'), FAKE_CUST);
});

test('"Which Open Dental?" radio cards switch both ways from one dialog (DESIGN.md §5, #52)', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/connections/which', { db: 'demo', password: 'wrong-one' }, { cookie });
  assert.match(await page(ctx, cookie), /<input type="radio" name="db" value="real" checked required>/, 'wrong password: nothing changes');
  await ctx.post('/settings/connections/which', { db: 'demo', password: OWNER.password }, { cookie });
  assert.match(await page(ctx, cookie), /<input type="radio" name="db" value="demo" checked required>/);
  assert.equal(readDrop(ctx).get('OD_DEVELOPER_KEY'), undefined);
  // Back to the real one: keys asked for, handed on, never shown.
  await ctx.post('/settings/connections/which', { db: 'real', odAddress: 'http://192.168.1.201:30223/api/v1', developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  assert.equal(readDrop(ctx).get('OD_DEVELOPER_KEY'), FAKE_DEV);
  const p = await page(ctx, cookie);
  assert.match(p, /<input type="radio" name="db" value="real" checked required>/);
  assert.ok(!p.includes(FAKE_DEV) && !p.includes(FAKE_CUST));
});
