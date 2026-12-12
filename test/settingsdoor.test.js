'use strict';
// One Settings door (Ryan, 2026-12-12; CONTRACT §4 manifest `settings`, DESIGN.md §5):
// each app's own settings page is a tile in the Apps group of Dashboard → Settings.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startAll, setupOwner, addUser, login, OWNER } = require('./helpers');

test('Settings → Apps lists the hello module\'s settings page, between Modules and System', async (t) => {
  const ctx = await startAll({ hello: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const page = (await ctx.req('GET', '/settings', { cookie })).text;
  assert.match(page, /id="sg-apps"/, 'the Apps group is there');
  assert.match(page, /<a class="tdc-settile" href="\/m\/hello\/settings" data-tile="app-hello" data-module="hello">/);
  assert.match(page, /A sample settings page\./);
  assert.ok(page.indexOf('sg-modules') < page.indexOf('sg-apps') && page.indexOf('sg-apps') < page.indexOf('sg-system'), 'Apps sits between Modules and System');
  const opened = await ctx.req('GET', '/m/hello/settings', { cookie });
  assert.equal(opened.status, 200);
  assert.match(opened.text, /href="\/settings">← Settings/);
});

test('cleanManifest: settings path must be a plain module path; roles default to owner and admin', () => {
  const { cleanManifest } = require('../lib/modules');
  const base = { contract: 1, id: 'x', name: 'X' };
  assert.deepEqual(cleanManifest('x', { ...base, settings: { path: '/settings', description: 'Words' } }).settings, { href: '/m/x/settings', description: 'Words', roles: ['owner', 'admin'] });
  assert.equal(cleanManifest('x', { ...base, settings: { path: 'https://evil.example/' } }).settings, null);
  assert.equal(cleanManifest('x', { ...base, settings: { path: '//evil.example/' } }).settings, null);
  assert.equal(cleanManifest('x', base).settings, null);
});

// Calm home (Ryan, 2026-12-12; DESIGN.md §5 "Home tiles").
test('Customize my home: saved with the login, only for that person; Reset clears it', async (t) => {
  const ctx = await startAll({ hello: true });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'fd', roles: ['front'] });
  const { cookie: fd } = await login(ctx, 'fd', 'staff-password-1');
  assert.deepEqual((await ctx.req('GET', '/api/tiles', { cookie: fd })).json.home, { order: [], hidden: [] });
  const r = await ctx.post('/account/home', { order: 'hello/greeting,bad key', hidden: 'hello/greeting' }, { cookie: fd });
  assert.equal(r.status, 200);
  assert.deepEqual((await ctx.req('GET', '/api/tiles', { cookie: fd })).json.home, { order: ['hello/greeting'], hidden: ['hello/greeting'] });
  assert.deepEqual((await ctx.req('GET', '/api/tiles', { cookie: owner })).json.home, { order: [], hidden: [] }, 'other people unchanged');
  await ctx.post('/account/home', { reset: '1' }, { cookie: fd });
  assert.deepEqual((await ctx.req('GET', '/api/tiles', { cookie: fd })).json.home, { order: [], hidden: [] });
});

test('Show patient names on Home: owner only, off by default, sent as names=0 until on', async (t) => {
  const ctx = await startAll({ hello: true });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  assert.match((await ctx.req('GET', '/settings/office', { cookie: owner })).text, /Show patient names on Home/);
  await ctx.post('/settings/office', { tz: 'America/Los_Angeles', days: ['1'], namesSeen: '1', homeNames: '1' }, { cookie: owner });
  const h = (await ctx.req('GET', '/m/hello/api/headers', { cookie: owner })).json.headers['x-tdc-office'];
  assert.ok(!h.includes('names=0'));
  await ctx.post('/settings/office', { tz: 'America/Los_Angeles', days: ['1'], namesSeen: '1' }, { cookie: owner });
  assert.match((await ctx.req('GET', '/m/hello/api/headers', { cookie: owner })).json.headers['x-tdc-office'], /;names=0$/);
});

test('tiles: label and headline kept, short; manifest headline flag', () => {
  const { cleanTile, cleanManifest } = require('../lib/modules');
  const t = cleanTile('x', { title: 'T', value: '4', label: 'tight spots', headline: 'Monday: 4 patients · $3,110', status: 'warn' });
  assert.equal(t.label, 'tight spots');
  assert.equal(t.headline, 'Monday: 4 patients · $3,110');
  assert.equal(cleanTile('x', { label: 'x'.repeat(99) }).label.length, 40);
  const m = cleanManifest('x', { contract: 1, id: 'x', tiles: [{ id: 'today', path: '/tiles/today', headline: true }, { id: 'b', path: '/tiles/b', headline: 'yes' }] });
  assert.deepEqual(m.tiles.map((x) => x.headline), [true, false]);
});
