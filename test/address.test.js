'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { startAll, setupOwner, addUser, login } = require('./helpers');

test('Settings → Office address: owner page, checks the form, never shows the token', async (t) => {
  const ctx = await startAll({ hello: false, appOptions: { addressRun: { fetchImpl: async () => { throw new Error('offline in tests'); } }, certsDir: path.join(require('node:os').tmpdir(), `tdc-certs-${process.pid}-${Date.now()}`) } });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  const page = await ctx.req('GET', '/settings/address', { cookie: owner });
  assert.equal(page.status, 200);
  assert.match(page.text, /Office address/);
  assert.match(page.text, /Edit zone DNS/);
  const list = await ctx.req('GET', '/settings', { cookie: owner });
  assert.match(list.text, /data-tile="address"/);

  const bad = await ctx.post('/settings/address', { action: 'save', name: 'not a name', ip: '192.168.1.200', token: 'tok_abcdefghijklmnopqrstuvwxyz' }, { cookie: owner });
  assert.equal(bad.status, 303);
  assert.match((await ctx.req('GET', '/settings/address', { cookie: owner })).text, /full name, for example office\.example\.com/);

  const token = 'tok_abcdefghijklmnopqrstuvwxyz';
  const ok = await ctx.post('/settings/address', { action: 'save', name: 'office.example.com', ip: '192.168.1.200', token }, { cookie: owner });
  assert.equal(ok.status, 303);
  const after = await ctx.req('GET', '/settings/address', { cookie: owner });
  assert.match(after.text, /office\.example\.com/);
  assert.ok(!after.text.includes(token), 'the token is never shown');
  assert.match(after.text, /Saved\. Leave empty to keep it/);
  for (const f of fs.readdirSync(path.join(ctx.dataDir))) {
    if (f.endsWith('.json')) assert.ok(!fs.readFileSync(path.join(ctx.dataDir, f), 'utf8').includes(token), `${f} has no token`);
  }
  assert.ok(!ctx.logs.join('\n').includes(token), 'logs have no token');

  await addUser(ctx, owner, { username: 'boss2', roles: ['admin'] });
  const { cookie: admin } = await login(ctx, 'boss2', 'staff-password-1');
  const denied = await ctx.post('/settings/address', { action: 'clear' }, { cookie: admin });
  assert.equal(denied.status, 303);
  assert.match((await ctx.req('GET', '/settings/address', { cookie: admin })).text, /Only an owner/);
});
