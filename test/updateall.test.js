'use strict';
// Settings → Updates → Update all (Dashboard #55). Fake GitHub, fake runners.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login, OWNER } = require('./helpers');
const { Releases, compareVersions } = require('../lib/releases');

const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const LATEST = { 'TDC-Dental-Dashboard': '0.2.0', 'opendental-claude': '0.19.0', 'TDC-Dental-Daysheet': '0.8.4', 'TDC-Treatment-Finder': '1.0.0', 'TDC-Insurance': '0.5.0' };
const fakeGitHub = async (url) => {
  const repo = /repos\/MULLET156\/([^/]+)\/releases\/latest$/.exec(url)?.[1];
  if (!LATEST[repo]) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => ({ tag_name: `v${LATEST[repo]}`, prerelease: false, draft: false }) };
};

async function office(t) {
  const ctx = await startAll({ hello: false, shared: true, stage: 'live', selfUpdate: true, appOptions: { releaseFetch: fakeGitHub } });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  for (const id of ['daysheet', 'finder', 'insurance']) await ctx.post('/settings/modules/add', { id }, { cookie });
  const put = (id, v) => { fs.mkdirSync(path.join(ctx.modulesDir, id), { recursive: true }); fs.writeFileSync(path.join(ctx.modulesDir, id, 'version.json'), JSON.stringify(v)); };
  put('gateway', { running: '0.18.0', lastCheck: '2026-11-30T11:00:00Z', result: 'current' });
  put('daysheet', { running: '0.8.3', lastCheck: '2026-11-30T11:00:00Z', result: 'current' });
  put('finder', { running: '1.0.0', lastCheck: '2026-11-30T11:00:00Z', result: 'current' });
  put('insurance', { running: '0.4.0', lastCheck: '2026-11-30T11:00:00Z', result: 'pinned:0.4.0' });
  fs.writeFileSync(path.join(ctx.modulesDir, 'insurance', 'update.json'), JSON.stringify({ autoUpdate: true, pin: '0.4.0', request: null }));
  return { ctx, cookie, put };
}

test('Update all: counts what is newer, leaves pinned parts, asks once, Dashboard last, shows progress', async (t) => {
  const { ctx, cookie, put } = await office(t);
  let page = (await ctx.req('GET', '/settings/updates', { cookie })).text;
  assert.match(page, /3 updates available/);
  assert.match(page, /Gateway v0\.18\.0 → v0\.19\.0/);
  assert.match(page, /Dental Daysheet v0\.8\.3 → v0\.8\.4/);
  assert.match(page, /Not included: Insurance \(pinned\)/);
  assert.match(page, /Update 3 parts now\?/);
  assert.match(page, /The Dashboard goes last/);
  assert.match(page, /v0\.8\.4 available/);
  assert.ok(!/Treatment Finder v1\.0\.0 →/.test(page), 'an up-to-date part is left out');

  await ctx.post('/settings/updates/all', {}, { cookie });
  const req = (id) => json(path.join(id === 'dashboard' ? ctx.selfUpdateDir : path.join(ctx.modulesDir, id), 'update.json')).request;
  assert.equal(req('gateway'), 'update-now');
  assert.equal(req('daysheet'), 'update-now');
  assert.equal(json(path.join(ctx.modulesDir, 'insurance', 'update.json')).request, null, 'pinned: not asked');
  assert.equal(fs.existsSync(path.join(ctx.modulesDir, 'finder', 'update.json')), false, 'current: not asked');
  assert.equal(fs.existsSync(path.join(ctx.selfUpdateDir, 'update.json')), false, 'the Dashboard waits for the others');
  page = (await ctx.req('GET', '/settings/updates', { cookie })).text;
  assert.match(page, /data-update-all data-tdc-pending/);
  assert.match(page, /Dental Dashboard waits for the others/);
  assert.match(page, /Gateway …/);
  assert.match(page, /data-status="info">Updating…/);
  assert.match(page, /popovertarget="dlg-update-all" disabled/, 'no second Update all while one runs');
  await ctx.post('/settings/updates/all', {}, { cookie });
  assert.equal(fs.existsSync(path.join(ctx.selfUpdateDir, 'update.json')), false, 'a second press changes nothing');

  // The runners answer: the gateway updated, the Daysheet didn't start and went back.
  const later = new Date(ctx.clock.t + 20000).toISOString();
  put('gateway', { running: '0.19.0', previous: '0.18.0', lastCheck: later, result: 'updated:0.19.0' });
  put('daysheet', { running: '0.8.3', previous: '0.8.4', lastCheck: later, result: 'rolled-back:0.8.4' });
  fs.writeFileSync(path.join(ctx.modulesDir, 'gateway', 'update.json'), JSON.stringify({ autoUpdate: true, pin: null, request: null }));
  fs.writeFileSync(path.join(ctx.modulesDir, 'daysheet', 'update.json'), JSON.stringify({ autoUpdate: true, pin: null, request: null }));
  page = (await ctx.req('GET', '/settings/updates', { cookie })).text;
  assert.equal(req('dashboard'), 'update-now', 'now the Dashboard is asked');
  assert.match(page, /Gateway ✓ v0\.19\.0/);
  assert.match(page, /Dental Daysheet rolled back/);
  assert.match(page, /went back by itself/);
  assert.match(page, /Dental Dashboard …/);

  const hist = (await ctx.req('GET', '/settings/history', { cookie })).text;
  assert.match(hist, /Update all: asked 3 parts to update, the Dashboard last/);
});

test('Update all: the Dashboard is asked after 5 minutes even if a part never answers', async (t) => {
  const { ctx, cookie } = await office(t);
  await ctx.post('/settings/updates/all', {}, { cookie });
  assert.equal(fs.existsSync(path.join(ctx.selfUpdateDir, 'update.json')), false);
  ctx.clock.t += 6 * 60 * 1000;
  const again = (await login(ctx, OWNER.username, OWNER.password)).cookie; // idle sign-out after 6 minutes
  await ctx.req('GET', '/settings/updates', { cookie: again });
  assert.equal(json(path.join(ctx.selfUpdateDir, 'update.json')).request, 'update-now');
});

test('Update all: owner only; nothing to do when everything is current', async (t) => {
  const { ctx, cookie } = await office(t);
  await addUser(ctx, cookie, { username: 'adm', roles: ['admin'] });
  const adm = (await login(ctx, 'adm', 'staff-password-1')).cookie;
  const page = (await ctx.req('GET', '/settings/updates', { cookie: adm })).text;
  assert.ok(!page.includes('popovertarget="dlg-update-all"'), 'no button for an admin');
  await ctx.post('/settings/updates/all', {}, { cookie: adm });
  assert.equal(fs.existsSync(path.join(ctx.modulesDir, 'gateway', 'update.json')), false);

  const saved = { ...LATEST };
  Object.assign(LATEST, { 'TDC-Dental-Dashboard': '0.1.0', 'opendental-claude': '0.18.0', 'TDC-Dental-Daysheet': '0.8.3', 'TDC-Insurance': '0.4.0' });
  try {
    ctx.clock.t += 31 * 60 * 1000; // past the 30-minute release cache
    const again = (await login(ctx, OWNER.username, OWNER.password)).cookie;
    const p2 = (await ctx.req('GET', '/settings/updates', { cookie: again })).text;
    assert.ok(p2.includes('Everything is up to date'));
    assert.match(p2, /popovertarget="dlg-update-all" disabled/);
    // GitHub not answering: say so, never "up to date".
    for (const k of Object.keys(LATEST)) delete LATEST[k];
    ctx.clock.t += 31 * 60 * 1000;
    const again2 = (await login(ctx, OWNER.username, OWNER.password)).cookie;
    assert.match((await ctx.req('GET', '/settings/updates', { cookie: again2 })).text, /Couldn(&#39;|')t check for new versions/);
  } finally {
    Object.assign(LATEST, saved);
  }
});

test('releases: version compare, pre-releases ignored, cached', async () => {
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.0'), 0);
  let calls = 0;
  const r = new Releases({ fetchImpl: async () => { calls++; return { ok: true, json: async () => ({ tag_name: 'v2.0.0-beta', prerelease: true }) }; } });
  assert.equal(await r.latest('daysheet'), null);
  const r2 = new Releases({ fetchImpl: async () => { calls++; return { ok: true, json: async () => ({ tag_name: 'v1.2.3' }) }; } });
  assert.equal(await r2.latest('gateway'), '1.2.3');
  assert.equal(await r2.latest('gateway'), '1.2.3');
  assert.equal(calls, 2, 'the second ask is cached');
  assert.equal(await r2.latest('unknown-part'), null);
});
