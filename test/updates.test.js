'use strict';
// Settings → Updates (CONTRACT §10): update.json / version.json for each part.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login } = require('./helpers');

const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

test('Updates page: Dashboard, gateway and modules; owner switches auto-update, updates and rolls back', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live', selfUpdate: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'daysheet' }, { cookie });
  fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'version.json'), JSON.stringify({ running: '0.18.0', previous: '0.17.0', lastCheck: '2026-11-30T11:00:00Z', result: 'updated:0.18.0' }));
  let page = await ctx.req('GET', '/settings/updates', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Dental Dashboard/);
  assert.match(page.text, /Updated to v0\.18\.0/);
  assert.match(page.text, /Roll back to v0\.17\.0/);
  assert.match(page.text, /Updater not reporting/, 'the daysheet has no version.json yet');

  await ctx.post('/settings/updates/daysheet/auto', { autoUpdate: '0' }, { cookie });
  assert.equal(json(path.join(ctx.modulesDir, 'daysheet', 'update.json')).autoUpdate, false);
  await ctx.post('/settings/updates/gateway/roll-back', {}, { cookie });
  assert.equal(json(path.join(ctx.modulesDir, 'gateway', 'update.json')).request, 'roll-back');
  await ctx.post('/settings/updates/dashboard/update-now', {}, { cookie });
  assert.equal(json(path.join(ctx.selfUpdateDir, 'update.json')).request, 'update-now');
  page = await ctx.req('GET', '/settings/updates', { cookie });
  assert.match(page.text, /Going back/);
  assert.match(page.text, /Updating/);
  const hist = (await ctx.req('GET', '/settings/history', { cookie })).text;
  assert.match(hist, /Automatic updates off for Dental Daysheet/);
  assert.equal((await ctx.post('/settings/updates/nope/update-now', {}, { cookie })).status, 303);
  assert.match((await ctx.req('GET', '/settings/updates', { cookie })).text, /be updated from here/);
});

test('admins see the Updates page but only an owner can change it', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live', selfUpdate: true });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'adm', roles: ['admin'] });
  const { cookie } = await login(ctx, 'adm', 'staff-password-1');
  const page = await ctx.req('GET', '/settings/updates', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Only an owner can change these/);
  assert.doesNotMatch(page.text, /Update now<\/button>/);
  await ctx.post('/settings/updates/dashboard/update-now', {}, { cookie });
  assert.equal(fs.existsSync(path.join(ctx.selfUpdateDir, 'update.json')), false);
});

test('a Dashboard not started by the updater (Hostinger, laptops) explains instead', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  assert.match((await ctx.req('GET', '/settings/updates', { cookie })).text, /updates when its code is deployed/);
});
