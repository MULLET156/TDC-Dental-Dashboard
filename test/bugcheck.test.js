'use strict';
// The overnight bug check (#39, #40; TDC-Office-Plan PLAN "Seven improvements").
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, OWNER } = require('./helpers');

// Only these suite modules are "installed" in these tests.
const installed = (ids) => ({ moduleProbe: async (id) => ids.includes(id) });

test('Coming soon: the wizard greys out modules that aren\'t installed, and won\'t switch them on', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, appOptions: installed(['daysheet', 'voice', 'numbers']) });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const page = (await ctx.req('GET', '/settings/wizard/modules', { cookie })).text;
  for (const id of ['finder', 'lab', 'supply', 'maintenance']) {
    assert.match(page, new RegExp(`data-module="${id}"><input type="checkbox" name="on" value="${id}" disabled[^>]*>[^<]*(<span[^>]*>[^<]*</span>)? <span class="tdc-badge" id="soon-${id}">Coming soon`), id);
  }
  for (const id of ['daysheet', 'voice', 'numbers']) assert.ok(!new RegExp(`value="${id}"[^>]* disabled`).test(page), id);
  // A hand-made POST can't switch one on either.
  await ctx.post('/settings/wizard/modules', { on: ['daysheet', 'lab'] }, { cookie });
  assert.equal(ctx.app.config.module('daysheet').enabled, true);
  assert.ok(!ctx.app.config.module('lab'));
  const after = (await ctx.req('GET', '/settings/wizard/staff', { cookie })).text;
  assert.match(after, /Not installed yet, so left off: Lab Tracker/);
});

test('Settings → Modules: on/off on the row, suite modules to add, Coming soon can\'t be added', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, appOptions: installed(['daysheet']) });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  let page = (await ctx.req('GET', '/settings/modules', { cookie })).text;
  assert.match(page, /<h2>Suite modules<\/h2>/);
  assert.match(page, /data-module="daysheet">[\s\S]*?aria-label="Add Dental Daysheet">Add<\/button>/);
  assert.match(page, /tdc-soon" data-module="lab">[\s\S]*?Coming soon/);
  assert.ok(!/aria-label="Add Lab Tracker"/.test(page));
  // Refused for a module that isn't installed…
  await ctx.post('/settings/modules/add', { id: 'lab' }, { cookie });
  assert.ok(!ctx.app.config.module('lab'));
  assert.match((await ctx.req('GET', '/settings/modules', { cookie })).text, /Lab Tracker is coming soon/);
  // …but a module elsewhere, with its own address, is still the owner's call.
  await ctx.post('/settings/modules/add', { id: 'lab', baseUrl: 'https://lab.example.com' }, { cookie });
  assert.ok(ctx.app.config.module('lab'));
  // Add the installed one; its switch is on the row, outside the folded settings.
  await ctx.post('/settings/modules/add', { id: 'daysheet' }, { cookie });
  page = (await ctx.req('GET', '/settings/modules', { cookie })).text;
  const row = page.slice(page.indexOf('<strong>Dental Daysheet</strong>'));
  assert.ok(row.indexOf('action="/settings/modules/daysheet/switch"') < row.indexOf('<details>'), 'switch before the details');
  assert.match(row, /aria-label="Turn off Dental Daysheet">Turn off</);
  await ctx.post('/settings/modules/daysheet/switch', { on: '0' }, { cookie });
  assert.equal(ctx.app.config.module('daysheet').enabled, false);
  assert.match((await ctx.req('GET', '/settings/history', { cookie })).text, /Dental Daysheet turned off/);
  await ctx.post('/settings/modules/daysheet/switch', { on: '1' }, { cookie });
  assert.equal(ctx.app.config.module('daysheet').enabled, true);
});

test('a module that was on and stopped answering is "Not responding", never greyed out or blocked', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, appOptions: installed([]) });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'finder', baseUrl: 'http://127.0.0.1:9' }, { cookie });
  await ctx.post('/settings/modules/finder/switch', { on: '0' }, { cookie });
  // Switching off then on again of a known module that isn't answering: refused, with the reason.
  await ctx.post('/settings/modules/finder/switch', { on: '1' }, { cookie });
  assert.equal(ctx.app.config.module('finder').enabled, false);
  ctx.app.config.saveModule({ ...ctx.app.config.module('finder'), secret: undefined, enabled: true }, { isNew: false });
  const page = (await ctx.req('GET', '/settings/wizard/modules', { cookie })).text;
  assert.ok(!/value="finder" disabled/.test(page), 'already on: not greyed');
});

test('wizard Practice step: day names work, and a bad value stays on the step with a message', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const bad = await ctx.post('/settings/wizard/practice', { practiceName: 'Example Dental', tz: 'America/Los_Angeles', days: 'mon,someday' }, { cookie });
  assert.equal(bad.headers.location, '/settings/wizard/practice', 'stays on the step');
  assert.match((await ctx.req('GET', '/settings/wizard/practice', { cookie })).text, /&quot;someday&quot; isn(&#39;|')t a clinic day/);
  assert.ok(!ctx.app.config.data.wizard?.finished?.includes('practice'));
  const ok = await ctx.post('/settings/wizard/practice', { practiceName: 'Example Dental', tz: 'America/Los_Angeles', days: 'mon,tue,wed,thu' }, { cookie });
  assert.equal(ok.headers.location, '/settings/wizard/opendental');
  assert.deepEqual(ctx.app.config.data.office.days, [1, 2, 3, 4]);
  assert.ok(ctx.app.config.data.wizard.finished.includes('practice'));
});

test('neutral defaults: "Dental Office Suite" until the practice is named, then the practice', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const login = (await ctx.req('GET', '/setup')).text;
  assert.match(login, /Dental Office Suite/);
  assert.ok(!/Toledo|TDC Office/.test(login), 'nothing of TDC on a fresh install');
  const cookie = await setupOwner(ctx);
  const wiz = (await ctx.req('GET', '/settings/wizard/practice', { cookie })).text;
  assert.match(wiz, /Set up Dental Office Suite/);
  assert.equal((await ctx.req('GET', '/api/nav', { cookie })).json.practice, 'Dental Office Suite');
  assert.equal((await ctx.req('GET', '/manifest.webmanifest')).json.name, 'Dental Office Suite');
  ctx.app.config.setPracticeName('Example Dental');
  assert.match((await ctx.req('GET', '/settings/wizard/practice', { cookie })).text, /Set up Example Dental/);
  assert.match((await ctx.req('GET', '/login')).text, /<title>[^<]*Example Dental/);
  // No practice-specific word in the shell's defaults.
  const shell = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'shell.js'), 'utf8');
  assert.ok(!/Toledo Dental Care/.test(shell));
});

test('contrast: muted text in the light logo preview is a fixed dark colour (#39)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'tdc.css'), 'utf8');
  assert.match(css, /\.tdc-logo-preview \.tdc-muted \{ color: #5B6660; \}/);
  assert.match(css, /\.tdc-tile-name \{[^}]*-webkit-line-clamp: 2/);
  assert.ok(!/\.tdc-soon[^{]*\{[^}]*opacity/.test(css), 'greyed by colour, not opacity');
  void OWNER;
});
