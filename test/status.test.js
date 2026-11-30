'use strict';
// Settings → Status: a light for each part of the suite.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login } = require('./helpers');

test('status: Dashboard, built-in module and a module that is down', async (t) => {
  const ctx = await startAll();
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'daysheet', baseUrl: 'https://daysheet-down.invalid' }, { cookie });
  const page = await ctx.req('GET', '/settings/status', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Dental Dashboard/);
  assert.match(page.text, /v0\.1\.0-test/);
  assert.match(page.text, /data-status="alert"[^]*?Not responding/, 'the down module is red');
  assert.match(page.text, /Hello/);
});

test('status in the one-file install: gateway status, update results, a switched-off module', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'finder' }, { cookie });
  await ctx.post('/settings/modules/finder', { name: 'Treatment Finder', baseUrl: 'http://127.0.0.1:3102' }, { cookie }); // switched off
  fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'status.json'), JSON.stringify({ opendental: 'unreachable', stage: 'live', version: '0.18.0' }));
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'version.json'), JSON.stringify({ running: '0.18.0', previous: '0.17.0', lastCheck: '2026-11-30T11:00:00Z', result: 'updated' }));
  const page = await ctx.req('GET', '/settings/status', { cookie });
  assert.match(page.text, /Open Dental not reachable/);
  assert.match(page.text, /previous v0\.17\.0/);
  assert.match(page.text, /Switched off in Modules/);
});

test('status is for owners and admins only', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'nopin', roles: ['front'] });
  const { cookie } = await login(ctx, 'nopin', 'staff-password-1');
  assert.equal((await ctx.req('GET', '/settings/status', { cookie })).status, 403);
});
