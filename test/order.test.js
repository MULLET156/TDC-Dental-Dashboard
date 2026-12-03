'use strict';
// Settings → Modules: the office's module order and fixed Alt shortcuts (DESIGN.md §5, Ryan 2026-12-02).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login } = require('./helpers');

const shell = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'shell.js'), 'utf8');

test('standard order, Move up / Move down, history, nav order, reset', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const nav = async () => JSON.parse((await ctx.req('GET', '/api/nav', { cookie })).text).order;
  assert.deepEqual(await nav(), ['dashboard', 'daysheet', 'finder', 'insurance', 'voice', 'numbers', 'lab', 'supply', 'maintenance']);
  let page = (await ctx.req('GET', '/settings/modules', { cookie })).text;
  assert.match(page, /Home<\/span><kbd>Alt \+ 1<\/kbd>/);
  assert.match(page, /data-order="lab"[\s\S]*?<kbd>Alt \+ 7<\/kbd>/);
  assert.match(page, /aria-label="Move Dental Daysheet up" disabled/, 'the first one can\'t go up');

  await ctx.post('/settings/modules/order', { id: 'lab', move: 'up' }, { cookie });
  assert.deepEqual((await nav()).slice(5, 8), ['lab', 'numbers', 'supply']);
  page = (await ctx.req('GET', '/settings/modules', { cookie })).text;
  assert.match(page, /data-order="lab"[\s\S]*?<kbd>Alt \+ 6<\/kbd>/);
  assert.match((await ctx.req('GET', '/settings/history', { cookie })).text, /Module order: Lab Tracker moved up, now Alt \+ 6/);

  // Switching a module on doesn't move anyone's number.
  await ctx.post('/settings/modules/add', { id: 'voice' }, { cookie });
  assert.equal((await nav()).indexOf('lab') + 1, 6);

  await ctx.post('/settings/modules/order', { id: 'daysheet', move: 'up' }, { cookie });
  assert.match((await ctx.req('GET', '/settings/modules', { cookie })).text, /can(&#39;|')t move that way/);
  await ctx.post('/settings/modules/order', { move: 'reset' }, { cookie });
  assert.equal((await nav()).indexOf('lab') + 1, 7);
});

test('staff without Settings can\'t change the order', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'fd', roles: ['front'] });
  const { cookie } = await login(ctx, 'fd', 'staff-password-1');
  await ctx.post('/settings/modules/order', { id: 'lab', move: 'up' }, { cookie });
  const order = JSON.parse((await ctx.req('GET', '/api/nav', { cookie: owner })).text).order;
  assert.equal(order.indexOf('lab') + 1, 7);
});

test('shell: Alt numbers come from the saved order, not from which modules are on; Lab is flask', () => {
  assert.match(shell, /var order = nav\.order \|\| ORDER;/);
  assert.match(shell, /m\.alt = r >= 0 && r < 9 \? r \+ 1 : 0;/);
  assert.match(shell, /return x\.alt === Number\(d\[1\]\);/);
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'lib', 'app.js'), 'utf8'), /LINK_ICONS = \{ lab: 'flask'/);
});
