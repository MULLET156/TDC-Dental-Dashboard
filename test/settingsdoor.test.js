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
