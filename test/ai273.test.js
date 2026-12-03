'use strict';
// AI and web page service connections (CONTRACT §4 `uses`, §8; TDC-Office-Plan #273, Dashboard #54).
// Fake keys and fake services only.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startAll, setupOwner, addUser, login, OWNER } = require('./helpers');
const { ModuleFiles, parse } = require('../lib/modulefiles');
const { Connections, testService, MANAGED } = require('../lib/connections');
const { cleanManifest } = require('../lib/modules');

const K = {
  claude: 'sk-ant-api03-' + 'c'.repeat(40),
  openai: 'sk-proj-' + 'o'.repeat(40),
  gemini: 'AIza' + 'g'.repeat(35),
  apify: 'apify_api_' + 'A'.repeat(36),
  scrapingbee: 'B'.repeat(80),
  brightdata: 'd'.repeat(64),
};
const pw = { password: OWNER.password };

test('hand-out rules: patient-data modules get only BAA-ticked AI keys; scrapers only to modules that use them', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const envOf = (id) => { try { return parse(fs.readFileSync(path.join(ctx.modulesDir, id, 'module.env'), 'utf8')); } catch { return new Map(); } };
  for (const id of ['voice', 'insurance', 'supply']) await ctx.post('/settings/modules/add', { id }, { cookie });
  // Keys saved with no module switched on yet are kept and given out later.
  for (const id of ['claude', 'openai', 'gemini', 'apify', 'scrapingbee']) await ctx.post(`/settings/connections/key-${id}`, { key: K[id], ...pw }, { cookie });
  await ctx.post('/settings/connections/key-brightdata', { key: K.brightdata, zone: 'web_unlocker1', ...pw }, { cookie });

  // Nothing ticked: Voice and Insurance get no AI key; the Supply Room (no patient data) gets all.
  assert.equal(envOf('voice').get('ANTHROPIC_API_KEY'), undefined);
  assert.equal(envOf('insurance').get('OPENAI_API_KEY'), undefined);
  const sup = envOf('supply');
  assert.equal(sup.get('ANTHROPIC_API_KEY'), K.claude);
  assert.equal(sup.get('GEMINI_API_KEY'), K.gemini);
  assert.equal(sup.get('AI_ORDER'), 'claude,openai,gemini');
  assert.equal(sup.get('APIFY_TOKEN'), K.apify);
  assert.equal(sup.get('BRIGHTDATA_ZONE'), 'web_unlocker1');
  assert.equal(sup.get('SCRAPER_ORDER'), 'apify,scrapingbee,brightdata');
  assert.ok(sup.get('MODULE_SECRET'), 'other lines kept');
  // Scrapers never reach a module that doesn't use them.
  assert.equal(envOf('voice').get('APIFY_TOKEN'), undefined);

  // Tick Claude and OpenAI: Voice and Insurance get those two, never Gemini.
  await ctx.post('/settings/connections/baa-claude', { baa: 'yes', ...pw }, { cookie });
  await ctx.post('/settings/connections/baa-openai', { baa: 'yes', ...pw }, { cookie });
  await ctx.post('/settings/connections/order-ai', { first: 'openai', ...pw }, { cookie });
  for (const id of ['voice', 'insurance']) {
    const e = envOf(id);
    assert.equal(e.get('ANTHROPIC_API_KEY'), K.claude, id);
    assert.equal(e.get('OPENAI_API_KEY'), K.openai, id);
    assert.equal(e.get('GEMINI_API_KEY'), undefined, id);
    assert.equal(e.get('AI_ORDER'), 'openai,claude', id);
  }
  assert.equal(envOf('supply').get('AI_ORDER'), 'openai,claude,gemini');
  // Untick Claude: it leaves Voice and Insurance at once.
  await ctx.post('/settings/connections/baa-claude', { ...pw }, { cookie });
  assert.equal(envOf('voice').get('ANTHROPIC_API_KEY'), undefined);
  assert.equal(envOf('voice').get('AI_ORDER'), 'openai');
  // A module switched off loses every managed key; on again, they're back.
  await ctx.post('/settings/modules/supply/switch', { on: '0' }, { cookie });
  for (const k of MANAGED) assert.equal(envOf('supply').get(k), undefined, k);
  await ctx.post('/settings/modules/supply/switch', { on: '1' }, { cookie });
  assert.equal(envOf('supply').get('SCRAPINGBEE_KEY'), K.scrapingbee);
  // Remove a key: gone everywhere.
  await ctx.post('/settings/connections/key-openai', { do: 'remove', ...pw }, { cookie });
  for (const id of ['voice', 'insurance', 'supply']) assert.equal(envOf(id).get('OPENAI_API_KEY'), undefined, id);
  assert.equal(envOf('voice').has('AI_ORDER'), false, 'no AI key left for Voice: no order line either');
  // Never in a page or the history.
  const pages = (await ctx.req('GET', '/settings/connections', { cookie })).text + (await ctx.req('GET', '/settings/history', { cookie })).text;
  for (const k of Object.values(K)) assert.ok(!pages.includes(k));
});

test('a wrong shape, a missing zone, or a non-owner changes nothing', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const owner = await setupOwner(ctx);
  const vault = () => { try { return fs.readFileSync(path.join(ctx.dataDir, 'connections.env'), 'utf8'); } catch { return ''; } };
  await ctx.post('/settings/connections/key-apify', { key: 'not-a-token', ...pw }, { cookie: owner });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie: owner })).text, /doesn(&#39;|')t look like a Apify key/);
  await ctx.post('/settings/connections/key-brightdata', { key: K.brightdata, ...pw }, { cookie: owner });
  assert.match((await ctx.req('GET', '/settings/connections', { cookie: owner })).text, /Enter the zone name too/);
  await addUser(ctx, owner, { username: 'adm', roles: ['admin'] });
  const adm = (await login(ctx, 'adm', 'staff-password-1')).cookie;
  await ctx.post('/settings/connections/key-openai', { key: K.openai, password: 'staff-password-1' }, { cookie: adm });
  await ctx.post('/settings/connections/baa-gemini', { baa: 'yes', password: 'staff-password-1' }, { cookie: adm });
  assert.equal(vault(), '');
  // The vault file is the Dashboard's alone: private, outside every module's folder.
  await ctx.post('/settings/connections/key-openai', { key: K.openai, ...pw }, { cookie: owner });
  // Dashboard #58: in the Dashboard's own data folder, never in the shared folder the gateway mounts.
  const st = fs.statSync(path.join(ctx.dataDir, 'connections.env'));
  assert.equal(fs.existsSync(path.join(ctx.modulesDir, '.dashboard')), false);
  if (process.platform !== 'win32') assert.equal(st.mode & 0o777, 0o600);
});

test('Connections page: AI and Web page services groups, BAA only on AI cards, Settings home badges', async (t) => {
  const ctx = await startAll({ hello: false, shared: true });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/modules/add', { id: 'supply' }, { cookie });
  await ctx.post('/settings/connections/key-gemini', { key: K.gemini, ...pw }, { cookie });
  const page = (await ctx.req('GET', '/settings/connections', { cookie })).text;
  for (const id of ['ai', 'scrapers', 'claude', 'openai', 'gemini', 'apify', 'scrapingbee', 'brightdata']) assert.match(page, new RegExp(`id="${id}"`), id);
  for (const id of ['claude', 'openai', 'gemini']) assert.match(page, new RegExp(`popovertarget="dlg-baa-${id}"`), id);
  for (const id of ['apify', 'scrapingbee', 'brightdata']) assert.ok(!page.includes(`dlg-baa-${id}`), id);
  assert.match(page, /A free Gemini key from AI Studio is not covered/);
  assert.match(page, /id="gemini"[\s\S]*?Given to<\/dt><dd>Supply Room/);
  assert.match(page, /name="zone"/, 'Bright Data asks for its zone');
  const home = (await ctx.req('GET', '/settings', { cookie })).text;
  assert.match(home, /data-tile="ai"[\s\S]*?data-status="info">Gemini · not tested/);
  assert.match(home, /data-tile="scrapers"[\s\S]*?data-status="new">Not set/);
});

test('migration: the Anthropic key from before #273 comes in, ticked as BAA-covered (Dashboard #54)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-273-'));
  const files = new ModuleFiles(dir);
  files.update('voice', { MODULE_SECRET: 's'.repeat(43), ANTHROPIC_API_KEY: K.claude });
  const c = new Connections(path.join(dir, 'data', 'connections.env'));
  assert.equal(c.migrate(files), true);
  assert.equal(c.key('claude'), K.claude);
  assert.ok(c.baa().has('claude'));
  assert.equal(c.migrate(files), false, 'only once');
  // Voice keeps its key after the first hand-out, since Claude is ticked.
  const given = c.sync(files, [{ id: 'voice', enabled: true }], () => ({ uses: ['ai'], opendental: 'write' }));
  assert.deepEqual(given.voice, ['claude']);
  assert.equal(files.read('voice').get('AI_ORDER'), 'claude');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('manifest `uses` is read and checked (CONTRACT §4)', () => {
  const base = { contract: 1, id: 'supply', name: 'Supply Room' };
  assert.deepEqual(cleanManifest('supply', { ...base, uses: ['ai', 'scrapers', 'bitcoin'] }).uses, ['ai', 'scrapers']);
  assert.deepEqual(cleanManifest('supply', base).uses, []);
  assert.deepEqual(cleanManifest('supply', { ...base, uses: 'ai' }).uses, []);
});

// A fake for each service: answers like the real one for a good key, and with an error otherwise.
function fakeFetch(good) {
  const json = (status, body) => ({ status, json: async () => body });
  return async (url, { headers = {} } = {}) => {
    const auth = headers.authorization || headers['x-goog-api-key'] || '';
    const u = new URL(url);
    const key = auth.replace(/^Bearer /, '') || u.searchParams.get('api_key');
    if (key !== good) return json(401, { error: { message: `Invalid key ${key}` } });
    if (u.host === 'app.scrapingbee.com') return json(200, { max_api_credit: 1000, used_api_credit: 250 });
    if (u.host === 'api.brightdata.com') return json(200, [{ name: 'web_unlocker1' }]);
    return json(200, { data: [] });
  };
}

test('Test: each service answers; a failure gives the reason without the key', async () => {
  for (const id of ['openai', 'gemini', 'apify', 'scrapingbee', 'brightdata']) {
    const ok = await testService(id, { key: K[id], zone: 'web_unlocker1' }, { fetchImpl: fakeFetch(K[id]) });
    assert.equal(ok.ok, true, id);
    const bad = await testService(id, { key: K[id], zone: 'web_unlocker1' }, { fetchImpl: fakeFetch('other') });
    assert.equal(bad.ok, false, id);
    assert.ok(!bad.reason.includes(K[id]), `${id} reason hides the key`);
  }
  assert.equal((await testService('scrapingbee', { key: K.scrapingbee }, { fetchImpl: fakeFetch(K.scrapingbee) })).note, '750 credits left');
  const zone = await testService('brightdata', { key: K.brightdata, zone: 'other_zone' }, { fetchImpl: fakeFetch(K.brightdata) });
  assert.match(zone.reason, /zone isn't one of/);
  const down = await testService('apify', { key: K.apify }, { fetchImpl: async () => { throw Object.assign(new Error('x'), { cause: { code: 'ENOTFOUND' } }); } });
  assert.match(down.reason, /Couldn't reach Apify \(ENOTFOUND\)/);
});

test('Test on the page: an admin can test, the result is kept without the key', async (t) => {
  const ctx = await startAll({ hello: false, shared: true, appOptions: { claudeFetch: fakeFetch('nope') } });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/connections/key-apify', { key: K.apify, ...pw }, { cookie });
  await addUser(ctx, cookie, { username: 'adm', roles: ['admin'] });
  const adm = (await login(ctx, 'adm', 'staff-password-1')).cookie;
  await ctx.post('/settings/connections/test-apify', {}, { cookie: adm });
  const page = (await ctx.req('GET', '/settings/connections', { cookie })).text;
  assert.match(page, /id="apify"[\s\S]*?data-status="alert">Last test failed/);
  assert.match((await ctx.req('GET', '/settings', { cookie })).text, /Apify(&#39;|')s last test failed/);
  const cfg = fs.readFileSync(path.join(ctx.dataDir, 'config.json'), 'utf8');
  assert.ok(!cfg.includes(K.apify) && !page.includes(K.apify));
  assert.equal(JSON.parse(cfg).connTests.apify.by, 'adm');
});

test('#58: a key file left in the shared folder by v0.21 moves to the data folder on start', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-58-'));
  const shared = path.join(root, 'module-settings');
  fs.mkdirSync(path.join(shared, '.dashboard'), { recursive: true });
  fs.writeFileSync(path.join(shared, '.dashboard', 'connections.env'), `APIFY_TOKEN=${K.apify}\nBAA=claude\n`);
  const file = path.join(root, 'data', 'connections.env');
  const c = new Connections(file, { sharedDir: shared });
  assert.equal(c.key('apify'), K.apify);
  assert.ok(c.baa().has('claude'));
  assert.equal(fs.existsSync(path.join(shared, '.dashboard')), false, 'gone from the shared folder');
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.rmSync(root, { recursive: true, force: true });
});
