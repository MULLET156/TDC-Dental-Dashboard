'use strict';
// Provider colours (DESIGN.md §2, CONTRACT §3/§8, issue #87). Fake providers only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login } = require('./helpers');
const { nearest, effective } = require('../lib/providers');

test('nearest colour: Open Dental colours map to the six; greys to slate', () => {
  assert.equal(nearest('#0000FF'), 'blue');
  assert.equal(nearest('#008080'), 'teal');
  assert.equal(nearest('#6A0DAD'), 'purple');
  assert.equal(nearest('#00FF00'), 'teal');
  assert.equal(nearest('#FF0000'), 'brown');
  assert.equal(nearest('#FF00FF'), 'magenta');
  assert.equal(nearest('#8B4513'), 'brown');
  assert.equal(nearest('#C0C0C0'), 'slate');
  assert.equal(nearest('#000000'), 'slate');
  assert.equal(nearest('not a colour'), null);
});

test('effective list: chosen wins, then nearest, then in order; hidden providers left out', () => {
  const list = effective({
    fromGateway: [
      { provNum: 1, abbr: 'DOC1', name: 'Dr. One', odColor: '#0000FF', hidden: false },
      { provNum: 2, abbr: 'HYG1', name: 'Hygienist One', odColor: '#008080', hidden: false },
      { provNum: 3, abbr: 'OLD', name: 'Gone', odColor: '#FF0000', hidden: true },
      { provNum: 4, abbr: 'X', name: 'No colour', odColor: null, hidden: false },
    ],
    manual: [], chosen: { 2: 'magenta' },
  });
  assert.deepEqual(list.map((p) => [p.provNum, p.colour, p.chosen]), [[1, 'blue', false], [2, 'magenta', true], [4, 'purple', false]]);
});

function writeProviders(ctx, providers) {
  fs.mkdirSync(path.join(ctx.modulesDir, 'gateway'), { recursive: true });
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'providers.json'), JSON.stringify({ updatedAt: '2026-11-30T05:00:00Z', providers }));
}

test('Settings → Providers from the gateway list: suggested, then saved; sent to modules as prov=; OD colour never shown', async (t) => {
  const ctx = await startAll({ shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  writeProviders(ctx, [
    { provNum: 1, abbr: 'DOC1', name: 'Dr. Example', odColor: '#1234FF', hidden: false, hygienist: false },
    { provNum: 2, abbr: 'HYG1', name: 'Hygienist Example', odColor: '#108070', hidden: false, hygienist: true },
  ]);
  let page = await ctx.req('GET', '/settings/providers', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Dr\. Example/);
  assert.match(page.text, />Suggested</);
  assert.ok(!page.text.includes('#1234FF') && !page.text.includes('1234FF'), 'Open Dental\'s colour is never shown');
  assert.doesNotMatch(page.text, /Add a provider/, 'no hand entry when the gateway lists them');
  // Sent even before saving (suggested colours).
  let echo = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.equal(echo.json.headers['x-tdc-office'], 'prov=1:blue,2:teal;names=0');
  // Save a change.
  await ctx.post('/settings/providers', { c_1: 'blue', c_2: 'purple', c_99: 'teal', c_1x: 'blue' }, { cookie });
  page = await ctx.req('GET', '/settings/providers', { cookie });
  assert.doesNotMatch(page.text, />Suggested</);
  echo = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.equal(echo.json.headers['x-tdc-office'], 'prov=1:blue,2:purple;names=0');
  // With office settings too.
  await ctx.post('/settings/office', { tz: 'America/Los_Angeles', days: ['1'] }, { cookie });
  echo = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.match(echo.json.headers['x-tdc-office'], /^tz=America\/Los_Angeles;days=1;closed=;prov=1:blue,2:purple;names=0$/);
});

test('without the gateway list, providers are added and removed by hand', async (t) => {
  const ctx = await startAll();
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  assert.match((await ctx.req('GET', '/settings/providers', { cookie })).text, /Add a provider/);
  await ctx.post('/settings/providers/add', { provNum: '7', abbr: 'DOC2', name: 'Dr. Seven' }, { cookie });
  await ctx.post('/settings/providers/add', { provNum: 'abc', abbr: 'BAD' }, { cookie });
  assert.match((await ctx.req('GET', '/settings/providers', { cookie })).text, /whole number/);
  let echo = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.equal(echo.json.headers['x-tdc-office'], 'prov=7:blue;names=0');
  await ctx.post('/settings/providers/7/delete', {}, { cookie });
  echo = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.equal(echo.json.headers['x-tdc-office'], 'names=0');
});

test('providers page is for owners and admins only', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'nopin', roles: ['doctor'] });
  const { cookie } = await login(ctx, 'nopin', 'staff-password-1');
  assert.equal((await ctx.req('GET', '/settings/providers', { cookie })).status, 403);
});
