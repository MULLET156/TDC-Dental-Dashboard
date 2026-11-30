'use strict';
// CONTRACT §8/§10: module settings written to the shared folder. Fake keys only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner } = require('./helpers');
const { ModuleFiles, parse } = require('../lib/modulefiles');

const FAKE_GATEWAY_KEY = 'gk_test_' + 'a1'.repeat(20);
const envOf = (ctx, id) => parse(fs.readFileSync(path.join(ctx.modulesDir, id, 'module.env'), 'utf8'));
const enabled = (ctx) => JSON.parse(fs.readFileSync(path.join(ctx.modulesDir, 'enabled.json'), 'utf8'));

test('adding a known module in the live stage: address filled in, secret written, never shown', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const r = await ctx.post('/settings/modules/add', { id: 'daysheet' }, { cookie });
  assert.equal(r.status, 303);
  const cfg = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'config.json'), 'utf8'));
  const m = cfg.modules.find((x) => x.id === 'daysheet');
  assert.equal(m.baseUrl, 'http://127.0.0.1:3101');
  assert.equal(m.name, 'Dental Daysheet');
  assert.equal(envOf(ctx, 'daysheet').get('MODULE_SECRET'), m.secret);
  assert.deepEqual(enabled(ctx), { daysheet: true });
  const page = await ctx.req('GET', '/settings/modules', { cookie });
  assert.ok(!page.text.includes(m.secret), 'the secret is never shown');
  assert.match(page.text, /Secret set/);
  assert.match(page.text, /Nothing to copy/);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(path.join(ctx.modulesDir, 'daysheet', 'module.env')).mode & 0o077, 0, 'file is private');
  }
});

test('gateway key: saved write-only, kept when the gateway or a new secret rewrites the file', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'numbers' }, { cookie });
  // The gateway adds its own line (one-file install).
  fs.appendFileSync(path.join(ctx.modulesDir, 'numbers', 'module.env'), 'GATEWAY_URL=http://127.0.0.1:8787\n');
  await ctx.post('/settings/modules/numbers/gateway-key', { gatewayKey: FAKE_GATEWAY_KEY }, { cookie });
  const before = envOf(ctx, 'numbers');
  assert.equal(before.get('GATEWAY_KEY'), FAKE_GATEWAY_KEY);
  await ctx.post('/settings/modules/numbers/secret', {}, { cookie });
  const after = envOf(ctx, 'numbers');
  assert.notEqual(after.get('MODULE_SECRET'), before.get('MODULE_SECRET'), 'new secret');
  assert.equal(after.get('GATEWAY_KEY'), FAKE_GATEWAY_KEY, 'gateway key kept');
  assert.equal(after.get('GATEWAY_URL'), 'http://127.0.0.1:8787', 'lines the Dashboard does not own are kept');
  const page = await ctx.req('GET', '/settings/modules', { cookie });
  assert.ok(!page.text.includes(FAKE_GATEWAY_KEY));
  assert.match(page.text, /Gateway key set/);
  const hist = fs.readFileSync(path.join(ctx.dataDir, 'settings-history.jsonl'), 'utf8');
  assert.ok(!hist.includes(FAKE_GATEWAY_KEY) && !hist.includes(after.get('MODULE_SECRET')));
  await ctx.post('/settings/modules/numbers/gateway-key', { gatewayKey: 'has spaces in it' }, { cookie });
  assert.equal(envOf(ctx, 'numbers').get('GATEWAY_KEY'), FAKE_GATEWAY_KEY, 'bad key refused');
  await ctx.post('/settings/modules/numbers/gateway-key-clear', {}, { cookie });
  assert.equal(envOf(ctx, 'numbers').has('GATEWAY_KEY'), false);
});

test('on/off switch goes to enabled.json; removing a module removes its secret', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'daysheet' }, { cookie });
  await ctx.post('/settings/modules/add', { id: 'finder' }, { cookie });
  await ctx.post('/settings/modules/finder', { name: 'Treatment Finder', baseUrl: 'http://127.0.0.1:3102' }, { cookie });
  assert.deepEqual(enabled(ctx), { daysheet: true, finder: false });
  await ctx.post('/settings/modules/daysheet/delete', {}, { cookie });
  assert.deepEqual(enabled(ctx), { finder: false });
  assert.equal(envOf(ctx, 'daysheet').has('MODULE_SECRET'), false);
});

test('a restart rewrites a missing settings file from the Dashboard settings', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'voice' }, { cookie });
  const secret = envOf(ctx, 'voice').get('MODULE_SECRET');
  fs.rmSync(path.join(ctx.modulesDir, 'voice'), { recursive: true });
  ctx.restart();
  assert.equal(envOf(ctx, 'voice').get('MODULE_SECRET'), secret);
});

test('without a shared folder, the old flow stays: the secret is shown once to copy', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'daysheet', baseUrl: 'https://daysheet-dev.example.com' }, { cookie });
  const page = await ctx.req('GET', '/settings/modules', { cookie });
  assert.match(page.text, /shown only this once/);
});

test('ModuleFiles: writes only when something changes', (t) => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'tdc-mf-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mf = new ModuleFiles(dir);
  assert.equal(mf.setSecret('daysheet', 'ab'.repeat(32)), true);
  assert.equal(mf.setSecret('daysheet', 'ab'.repeat(32)), false);
  assert.throws(() => mf.fileOf('../etc'));
  assert.deepEqual(mf.state('daysheet'), { file: true, secret: true, gatewayKey: false });
});
