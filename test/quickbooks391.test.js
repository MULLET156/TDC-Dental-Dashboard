'use strict';
// QuickBooks Online keys in Settings → Connections (CONTRACT §4/§8, TDC-Office-Plan #391,
// Dashboard #78), and the one-step reload for pages reached from another site. Fake keys only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, OWNER } = require('./helpers');
const { parse } = require('../lib/modulefiles');
const { cleanManifest } = require('../lib/modules');

const ID = 'AB' + 'q'.repeat(48);
const SECRET = 'S'.repeat(40);
const pw = { password: OWNER.password };

test('QuickBooks: client ID and secret go only to Practice Numbers, write-only, no Test, no BAA', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const envOf = (id) => { try { return parse(fs.readFileSync(path.join(ctx.modulesDir, id, 'module.env'), 'utf8')); } catch { return new Map(); } };
  for (const id of ['numbers', 'supply']) await ctx.post('/settings/modules/add', { id }, { cookie });

  // Missing secret or a wrong shape: nothing saved.
  await ctx.post('/settings/connections/key-quickbooks', { do: 'save', key: ID, ...pw }, { cookie });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie })).text, /Paste the client secret too/);
  await ctx.post('/settings/connections/key-quickbooks', { do: 'save', key: 'not a key', zone: SECRET, ...pw }, { cookie });
  assert.equal(envOf('numbers').get('QBO_CLIENT_ID'), undefined);

  await ctx.post('/settings/connections/key-quickbooks', { do: 'save', key: ID, zone: SECRET, ...pw }, { cookie });
  assert.equal(envOf('numbers').get('QBO_CLIENT_ID'), ID);
  assert.equal(envOf('numbers').get('QBO_CLIENT_SECRET'), SECRET);
  assert.equal(envOf('numbers').has('QUICKBOOKS_ORDER'), false, 'one service: no order line');
  assert.equal(envOf('supply').get('QBO_CLIENT_ID'), undefined, 'never to a module that doesn\'t use it');

  const page = (await ctx.req('GET', '/settings/connections', { cookie })).text;
  assert.match(page, /id="quickbooks"/);
  assert.match(page, /\/m\/numbers\/qbo\/callback/);
  assert.match(page, /Targets and staff costs/);
  assert.ok(!page.includes('/settings/connections/test-quickbooks'), 'no Test button');
  assert.ok(!page.includes('dlg-baa-quickbooks'), 'no BAA box');
  assert.ok(!page.includes('dlg-order-quickbooks'), 'no order for one service');
  const hist = (await ctx.req('GET', '/settings/history', { cookie })).text;
  for (const v of [ID, SECRET]) { assert.ok(!page.includes(v)); assert.ok(!hist.includes(v)); }
  assert.match((await ctx.req('GET', '/settings', { cookie })).text, /data-tile="quickbooks"/);

  await ctx.post('/settings/modules/numbers/switch', { on: '0' }, { cookie });
  assert.equal(envOf('numbers').get('QBO_CLIENT_SECRET'), undefined, 'switched off: removed');
  await ctx.post('/settings/modules/numbers/switch', { on: '1' }, { cookie });
  await ctx.post('/settings/connections/key-quickbooks', { do: 'remove', ...pw }, { cookie });
  assert.equal(envOf('numbers').get('QBO_CLIENT_ID'), undefined);
});

test('manifest uses "quickbooks" is kept (CONTRACT §4)', () => {
  const m = cleanManifest('numbers', { id: 'numbers', name: 'Practice Numbers', version: '1.0.0', contract: 1, uses: ['quickbooks', 'bogus'] });
  assert.deepEqual(m.uses, ['quickbooks']);
});

test('a page reached from another site without the cookie reloads once from this site', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  await setupOwner(ctx);
  const url = '/m/numbers/qbo/callback?code=abc&state=xyz&realmId=1';
  const nav = { 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document', accept: 'text/html' };
  const cross = await ctx.req('GET', url, { headers: { ...nav, 'sec-fetch-site': 'cross-site' } });
  assert.equal(cross.status, 200);
  assert.match(cross.text, /http-equiv="refresh" content="0;url=\/m\/numbers\/qbo\/callback\?code=abc&amp;state=xyz&amp;realmId=1"/);
  const same = await ctx.req('GET', url, { headers: { ...nav, 'sec-fetch-site': 'same-origin' } });
  assert.equal(same.status, 302, 'the reloaded request without a session goes to the login');
  assert.match(same.headers.location, /^\/login\?next=/);
});
