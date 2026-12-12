'use strict';
// Settings → Office (CONTRACT §3 X-TDC-Office) and the settings history.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login } = require('./helpers');
const { officeFromHeaders } = require('../examples/hello-module/tdc-verify');

const fakeReq = (v) => ({ headers: v === undefined ? {} : { 'x-tdc-office': v } });

test('officeFromHeaders: parses the contract example and falls back part by part', () => {
  assert.deepEqual(officeFromHeaders(fakeReq('tz=America/Los_Angeles;days=1,2,3,4;closed=2026-12-24,2026-12-25')),
    { tz: 'America/Los_Angeles', days: [1, 2, 3, 4], closed: ['2026-12-24', '2026-12-25'], prov: null });
  assert.deepEqual(officeFromHeaders(fakeReq()), { tz: null, days: null, closed: null, prov: null });
  assert.deepEqual(officeFromHeaders(fakeReq('tz=Not/AZone;days=9;closed=')), { tz: null, days: null, closed: [], prov: null });
  assert.deepEqual(officeFromHeaders(fakeReq('days=5,1,1')), { tz: null, days: [1, 5], closed: null, prov: null });
  assert.deepEqual(officeFromHeaders(fakeReq('prov=1:blue,22:teal,3:red,x:slate')).prov, { 1: 'blue', 22: 'teal' });
});

test('until Settings → Office is saved, modules get only names=0 in X-TDC-Office', async (t) => {
  const ctx = await startAll();
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const r = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.headers['x-tdc-office'], 'names=0', 'no patient names on Home by default (CONTRACT §5)');
});

test('Settings → Office: saved once, sent to every module; past and far-off dates dropped', async (t) => {
  const ctx = await startAll();
  t.after(() => ctx.close());
  ctx.clock.t = Date.parse('2026-11-30T18:00:00Z');
  const cookie = await setupOwner(ctx);
  const page = await ctx.req('GET', '/settings/office', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Not saved yet/);
  const save = await ctx.post('/settings/office', { tz: 'America/Los_Angeles', days: ['1', '2', '3', '4'], closed: '2026-12-25\n2026-11-01\n2028-01-01\n2026-12-24' }, { cookie });
  assert.equal(save.status, 303);
  const r = await ctx.req('GET', '/m/hello/api/headers', { cookie });
  assert.equal(r.json.headers['x-tdc-office'], 'tz=America/Los_Angeles;days=1,2,3,4;closed=2026-12-24,2026-12-25;names=0');
  // The browser can't send its own.
  const spoof = await ctx.req('GET', '/m/hello/api/headers', { cookie, headers: { 'x-tdc-office': 'tz=UTC;days=0' } });
  assert.equal(spoof.json.headers['x-tdc-office'], 'tz=America/Los_Angeles;days=1,2,3,4;closed=2026-12-24,2026-12-25;names=0');
});

test('Settings → Office refuses a bad time zone, no clinic days, or a bad date', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  for (const [form, msg] of [
    [{ tz: 'Mars/Olympus', days: ['1'] }, /time zone/],
    [{ tz: 'America/Denver' }, /at least one clinic day/],
    [{ tz: 'America/Denver', days: ['1'], closed: '2026-02-30' }, /a date/],
  ]) {
    await ctx.post('/settings/office', form, { cookie });
    const page = await ctx.req('GET', '/settings/office', { cookie });
    assert.match(page.text, msg);
  }
});

test('settings history: who changed what, never the value', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await addUser(ctx, cookie, { username: 'nopin', roles: ['front'] });
  const target = 'nopin';
  await ctx.post(`/settings/staff/${target}/password`, { password: 'Brand-new-pass-77' }, { cookie });
  await ctx.post('/settings/office', { tz: 'America/Los_Angeles', days: ['1'] }, { cookie });
  await ctx.post('/settings/links/lab/token-new', {}, { cookie });
  const page = await ctx.req('GET', '/settings/history', { cookie });
  assert.equal(page.status, 200);
  assert.match(page.text, /Office settings saved/);
  assert.match(page.text, /New password set for/);
  assert.match(page.text, /New tile token made for Lab Tracker/);
  const file = fs.readFileSync(path.join(ctx.dataDir, 'settings-history.jsonl'), 'utf8');
  assert.ok(!file.includes('Brand-new-pass-77'), 'no password in the history');
  const token = JSON.parse(fs.readFileSync(path.join(ctx.dataDir, 'config.json'), 'utf8')).links.find((l) => l.id === 'lab').token;
  assert.ok(token && !file.includes(token), 'no token in the history');
  assert.equal(file.trim().split('\n').length, 4, 'one line per change, failed or not-changed attempts not counted');
});

test('settings history and Office are for owners and admins only', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  await addUser(ctx, owner, { username: 'nopin', roles: ['front'] });
  const { cookie } = await login(ctx, 'nopin', 'staff-password-1');
  assert.equal((await ctx.req('GET', '/settings/history', { cookie })).status, 403);
  assert.equal((await ctx.req('GET', '/settings/office', { cookie })).status, 403);
});
