'use strict';
// Settings → Connections (CONTRACT §8, issue #70). Fake keys only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login, OWNER } = require('./helpers');
const { parse } = require('../lib/modulefiles');

const FAKE_DEV = 'FakeDevKey12345';
const FAKE_CUST = 'FakeCustKey67890';
const FAKE_AI = 'sk-ant-api03-' + 'x'.repeat(40);
const inbox = (ctx, n) => path.join(ctx.modulesDir, 'gateway', 'inbox', n);

test('Open Dental keys: password again, handed to the gateway drop box, never shown or kept', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  // Wrong password: nothing saved.
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: 'not-my-password' }, { cookie });
  assert.equal(fs.existsSync(inbox(ctx, 'opendental.env')), false);
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /password was wrong/);
  // Right password.
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  const dropped = parse(fs.readFileSync(inbox(ctx, 'opendental.env'), 'utf8'));
  assert.equal(dropped.get('OD_DEVELOPER_KEY'), FAKE_DEV);
  assert.equal(dropped.get('OD_CUSTOMER_KEY'), FAKE_CUST);
  if (process.platform !== 'win32') assert.equal(fs.statSync(inbox(ctx, 'opendental.env')).mode & 0o077, 0);
  const page = await ctx.req('GET', '/settings/connections', { cookie });
  assert.match(page.text, /Waiting for the gateway/);
  assert.ok(!page.text.includes(FAKE_DEV) && !page.text.includes(FAKE_CUST));
  // The gateway takes them: the Dashboard has no copy anywhere in its data folder.
  fs.rmSync(inbox(ctx, 'opendental.env'));
  for (const f of fs.readdirSync(ctx.dataDir, { recursive: true })) {
    const full = path.join(ctx.dataDir, f);
    if (fs.statSync(full).isFile()) {
      const text = fs.readFileSync(full, 'utf8');
      assert.ok(!text.includes(FAKE_DEV) && !text.includes(FAKE_CUST), `no copy in ${f}`);
    }
  }
  assert.ok(!ctx.logs.join('\n').includes(FAKE_DEV));
});

test('gateway status and the Test button', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /Gateway not reporting/);
  fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'status.json'), JSON.stringify({ opendental: 'ok', testedAt: '2026-11-30T05:00:00Z', stage: 'live', version: '0.18.0', extra: 'ignored' }));
  const page = await ctx.req('GET', '/settings/connections', { cookie });
  assert.match(page.text, /Connected/);
  assert.match(page.text, /v0\.18\.0/);
  await ctx.post('/settings/connections/test', {}, { cookie });
  assert.ok(fs.existsSync(inbox(ctx, 'test-now')));
});

test('Anthropic key goes to Voice Charting\'s settings file, write-only', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'voice' }, { cookie });
  await ctx.post('/settings/connections/anthropic', { anthropicKey: FAKE_AI, password: OWNER.password }, { cookie });
  const env = parse(fs.readFileSync(path.join(ctx.modulesDir, 'voice', 'module.env'), 'utf8'));
  assert.equal(env.get('ANTHROPIC_API_KEY'), FAKE_AI);
  assert.ok(env.get('MODULE_SECRET'), 'the module secret is kept');
  const page = await ctx.req('GET', '/settings/connections', { cookie });
  assert.ok(!page.text.includes(FAKE_AI));
  assert.match(page.text, /Key set · not tested/);
  await ctx.post('/settings/modules/voice/secret', {}, { cookie });
  assert.equal(parse(fs.readFileSync(path.join(ctx.modulesDir, 'voice', 'module.env'), 'utf8')).get('ANTHROPIC_API_KEY'), FAKE_AI, 'a new module secret keeps the key');
  await ctx.post('/settings/connections/anthropic-clear', { password: OWNER.password }, { cookie });
  assert.equal(parse(fs.readFileSync(path.join(ctx.modulesDir, 'voice', 'module.env'), 'utf8')).has('ANTHROPIC_API_KEY'), false);
});

test('only an owner changes connections; wrong passwords lock it after five tries', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'adm', roles: ['admin'] });
  const { cookie } = await login(ctx, 'adm', 'staff-password-1');
  assert.equal((await ctx.req('GET', '/settings/connections', { cookie })).status, 200, 'admins can look');
  await ctx.post('/settings/connections/anthropic', { anthropicKey: FAKE_AI, password: 'staff-password-1' }, { cookie });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /Only an owner can change/);
  for (let i = 0; i < 5; i++) await ctx.post('/settings/connections/anthropic', { anthropicKey: FAKE_AI, password: 'wrong' }, { cookie: owner });
  await ctx.post('/settings/connections/anthropic', { anthropicKey: FAKE_AI, password: OWNER.password }, { cookie: owner });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie: owner })).text, /Too many wrong passwords/);
});

test('without the shared folder the page explains, and changes are refused', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /isn.t part of the one-file install/);
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /only in the one-file install/);
});

test('Open Dental address (#70): password again, shown back, merged with pending keys, office-only http', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/connections/opendental', { developerKey: FAKE_DEV, customerKey: FAKE_CUST, password: OWNER.password }, { cookie });
  await ctx.post('/settings/connections/od-address', { odAddress: 'http://192.168.1.201:30223/api/v1/', password: OWNER.password }, { cookie });
  const dropped = parse(fs.readFileSync(inbox(ctx, 'opendental.env'), 'utf8'));
  assert.equal(dropped.get('OD_BASE_URL'), 'http://192.168.1.201:30223/api/v1');
  assert.equal(dropped.get('OD_DEVELOPER_KEY'), FAKE_DEV, 'keys still waiting are kept');
  const page = await ctx.req('GET', '/settings/connections', { cookie });
  assert.match(page.text, /http:\/\/192\.168\.1\.201:30223\/api\/v1/, 'the address is shown back');
  assert.ok(!page.text.includes(FAKE_DEV));
  // Refused: plain http to the internet, a wrong password.
  fs.rmSync(inbox(ctx, 'opendental.env'));
  await ctx.post('/settings/connections/od-address', { odAddress: 'http://example.com/api/v1', password: OWNER.password }, { cookie });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /office network/);
  await ctx.post('/settings/connections/od-address', { odAddress: 'https://api.example.com/api/v1', password: 'wrong' }, { cookie });
  assert.equal(fs.existsSync(inbox(ctx, 'opendental.env')), false);
  await ctx.post('/settings/connections/od-address', { odAddress: 'https://api.example.com/api/v1', password: OWNER.password }, { cookie });
  assert.equal(parse(fs.readFileSync(inbox(ctx, 'opendental.env'), 'utf8')).get('OD_BASE_URL'), 'https://api.example.com/api/v1');
});

test('demo Open Dental: "Demo database" on Connections and Status, and the Demo data flag for the header (CONTRACT §1, §6)', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const status = (o) => {
    fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
    fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'status.json'), JSON.stringify(o));
  };
  // No gateway status: no badge.
  assert.equal((await ctx.req('GET', '/api/nav', { cookie })).json.demo, false);
  status({ opendental: 'demo', version: '0.25.0' });
  assert.equal((await ctx.req('GET', '/api/nav', { cookie })).json.demo, true);
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /Demo database/);
  assert.match((await ctx.req('GET', '/settings/status', { cookie })).text, /Demo database/);
  assert.match((await ctx.req('GET', '/settings', { cookie })).text, /data-tile="opendental"[\s\S]*?Demo database/);
  // An older gateway during the switch-over: "stage": "design" is demo too.
  status({ opendental: 'ok', stage: 'design' });
  assert.equal((await ctx.req('GET', '/api/nav', { cookie })).json.demo, true);
  // The real Open Dental: no badge.
  status({ opendental: 'ok', stage: 'live' });
  assert.equal((await ctx.req('GET', '/api/nav', { cookie })).json.demo, false);
  // Without the shared folder (a laptop): never a badge from the Dashboard.
  const lap = await startAll({ hello: false });
  t.after(() => lap.close());
  const c2 = await setupOwner(lap);
  assert.equal((await lap.req('GET', '/api/nav', { cookie: c2 })).json.demo, false);
});

test('shell.js draws the Demo data badge only when /api/nav says demo', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'shell.js'), 'utf8');
  assert.match(src, /nav && nav\.demo/);
  assert.match(src, /tdc-demo-badge tdc-compact/);
  assert.match(src, /tdc-title-row/, 'beside the title, so an ellipsis never hides it');
  assert.match(src, /Demo data</);
  assert.match(src, /Nothing here reaches a real chart/);
});

test('Anthropic key: only to Voice Charting and Insurance while they\'re on (CONTRACT §8, Insurance #193)', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const envOf = (id) => { try { return parse(fs.readFileSync(path.join(ctx.modulesDir, id, 'module.env'), 'utf8')); } catch { return null; } };
  // Neither on: refused, and nothing written.
  await ctx.post('/settings/connections/anthropic', { anthropicKey: FAKE_AI, password: OWNER.password }, { cookie });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /Turn on Voice Charting or Insurance/);
  assert.equal(envOf('insurance'), null);
  // Both on: both get it.
  await ctx.post('/settings/modules/add', { id: 'voice' }, { cookie });
  await ctx.post('/settings/modules/add', { id: 'insurance' }, { cookie });
  assert.equal(ctx.app.config.module('insurance').baseUrl, 'http://127.0.0.1:3108');
  await ctx.post('/settings/connections/anthropic', { anthropicKey: FAKE_AI, password: OWNER.password }, { cookie });
  assert.equal(envOf('voice').get('ANTHROPIC_API_KEY'), FAKE_AI);
  assert.equal(envOf('insurance').get('ANTHROPIC_API_KEY'), FAKE_AI);
  assert.match((await ctx.req('GET', '/settings/history', { cookie })).text, /Anthropic key saved for Voice Charting and Insurance/);
  // Insurance off: its copy goes; Voice keeps it. On again: it's back.
  await ctx.post('/settings/modules/insurance/switch', { on: '0' }, { cookie });
  assert.equal(envOf('insurance').get('ANTHROPIC_API_KEY'), undefined);
  assert.ok(envOf('insurance').get('MODULE_SECRET'), 'other lines kept');
  assert.equal(envOf('voice').get('ANTHROPIC_API_KEY'), FAKE_AI);
  await ctx.post('/settings/modules/insurance/switch', { on: '1' }, { cookie });
  assert.equal(envOf('insurance').get('ANTHROPIC_API_KEY'), FAKE_AI);
  // Both off: the key isn't lost.
  await ctx.post('/settings/modules/insurance/switch', { on: '0' }, { cookie });
  await ctx.post('/settings/modules/voice/switch', { on: '0' }, { cookie });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /Neither Voice Charting nor Insurance is on now/);
  await ctx.post('/settings/modules/insurance/switch', { on: '1' }, { cookie });
  assert.equal(envOf('insurance').get('ANTHROPIC_API_KEY'), FAKE_AI);
  // Remove: gone from both.
  await ctx.post('/settings/connections/anthropic-clear', { password: OWNER.password }, { cookie });
  assert.equal(envOf('insurance').get('ANTHROPIC_API_KEY'), undefined);
  assert.equal(envOf('voice').get('ANTHROPIC_API_KEY'), undefined);
  // The key never shows in a page or the history.
  assert.ok(!(await ctx.req('GET', '/settings/history', { cookie })).text.includes(FAKE_AI));
});
