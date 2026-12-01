'use strict';
// The setup wizard (PLAN.md "Setup in the Dashboard"; Ryan 2026-11-29: every step
// after the owner account can be skipped; restart from Settings).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login, OWNER } = require('./helpers');

test('a new install goes from the owner account into the wizard; home reminds until done', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live' });
  t.after(() => ctx.close());
  const { SETUP_CODE } = require('./helpers');
  const r = await ctx.post('/setup', { code: SETUP_CODE, name: OWNER.name, username: OWNER.username, password: OWNER.password, password2: OWNER.password });
  assert.equal(r.headers.location, '/settings/wizard/practice');
  const cookie = require('./helpers').cookieFrom(r);
  assert.match((await ctx.req('GET', '/', { cookie })).text, /Finish setting up Dental Office Suite:<\/strong> 5 steps left/);

  // 1. Practice
  await ctx.post('/settings/wizard/practice', { practiceName: 'Example Dental', tz: 'America/Los_Angeles', days: ['1', '2'], closed: '' }, { cookie });
  assert.equal(ctx.app.config.data.office.tz, 'America/Los_Angeles');
  assert.match((await ctx.req('GET', '/settings/wizard/opendental', { cookie })).text, /<title>Setup: Open Dental · Example Dental<\/title>/);
  // 2. Open Dental: wrong password stays; skip moves on.
  await ctx.post('/settings/wizard/opendental', { developerKey: 'FakeDevKey12345', customerKey: 'FakeCustKey678', password: 'wrong-one' }, { cookie });
  assert.equal(fs.existsSync(path.join(ctx.modulesDir, 'gateway', 'inbox', 'opendental.env')), false);
  await ctx.post('/settings/wizard/opendental', { developerKey: 'FakeDevKey12345', customerKey: 'FakeCustKey678', password: OWNER.password }, { cookie });
  assert.ok(fs.existsSync(path.join(ctx.modulesDir, 'gateway', 'inbox', 'opendental.env')));
  assert.ok(fs.existsSync(path.join(ctx.modulesDir, 'gateway', 'inbox', 'test-now')), 'the gateway is asked to test');
  // 3. Modules: ticked ones are added with their office addresses and switched on.
  await ctx.post('/settings/wizard/modules', { on: ['daysheet', 'supply'] }, { cookie });
  const mods = ctx.app.config.data.modules;
  assert.deepEqual(mods.map((m) => [m.id, m.baseUrl, m.enabled]), [['daysheet', 'http://127.0.0.1:3101', true], ['supply', 'http://127.0.0.1:3106', true]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(ctx.modulesDir, 'enabled.json'), 'utf8')), { daysheet: true, supply: true });
  // 4. Staff: add one, then skip the rest.
  await ctx.post('/settings/wizard/staff', { action: 'add', name: 'Front Desk', username: 'front1', roles: 'front', password: 'staff-password-1' }, { cookie });
  assert.ok(ctx.app.users.get('front1'));
  await ctx.post('/settings/wizard/staff', { action: 'next' }, { cookie });
  // 5. HTTPS: skipped.
  const s5 = await ctx.post('/settings/wizard/https', { action: 'skip' }, { cookie });
  assert.equal(s5.headers.location, '/settings/wizard/done');
  const done = await ctx.req('GET', '/settings/wizard/done', { cookie });
  assert.match(done.text, /These steps were skipped/);
  assert.match(done.text, /HTTPS/);
  assert.doesNotMatch((await ctx.req('GET', '/', { cookie })).text, /Finish setting up/, 'no reminder once done');
});

test('every step can be skipped; restart from Settings brings the reminder back', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  for (const s of ['practice', 'opendental', 'modules', 'staff', 'https']) {
    const r = await ctx.post(`/settings/wizard/${s}`, { action: 'skip' }, { cookie });
    assert.equal(r.status, 303);
  }
  await ctx.req('GET', '/settings/wizard/done', { cookie });
  assert.doesNotMatch((await ctx.req('GET', '/', { cookie })).text, /Finish setting up/);
  assert.match((await ctx.req('GET', '/settings/status', { cookie })).text, /Restart the setup wizard/);
  const r = await ctx.post('/settings/wizard/restart', {}, { cookie });
  assert.equal(r.headers.location, '/settings/wizard/practice');
  assert.match((await ctx.req('GET', '/', { cookie })).text, /5 steps left/);
});

test('only an owner runs the wizard; older installs get no reminder', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'adm', roles: ['admin'] });
  const { cookie } = await login(ctx, 'adm', 'staff-password-1');
  assert.equal((await ctx.req('GET', '/settings/wizard/practice', { cookie })).status, 403);
  assert.doesNotMatch((await ctx.req('GET', '/', { cookie })).text, /Finish setting up/, 'admins don\'t get the reminder');
  ctx.app.config.data.wizard = null; // an install from before the wizard
  assert.doesNotMatch((await ctx.req('GET', '/', { cookie: owner })).text, /Finish setting up/);
});
