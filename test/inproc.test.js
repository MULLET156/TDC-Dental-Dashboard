'use strict';
// The built-in sample module runs inside the Dashboard with no port of its own
// (Hostinger allows one listening server per app).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startAll, setupOwner } = require('./helpers');
const { createHelloServer } = require('../examples/hello-module/server');

async function withInProcessHello(t) {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const secret = crypto.randomBytes(32).toString('hex');
  const hello = createHelloServer({ secret, stage: 'design', log: () => {} });
  ctx.app.config.extraModules.push({ id: 'hello', name: 'Hello (sample)', baseUrl: 'http://in-process', secret, enabled: true, builtIn: true, inProcess: hello });
  assert.equal(hello.listening, false, 'never listens on a port');
  return { ctx, owner: await setupOwner(ctx) };
}

test('in-process sample module: pages, tiles and the manifest work without a port', async (t) => {
  const { ctx, owner } = await withInProcessHello(t);
  const page = await ctx.req('GET', '/m/hello/kit', { cookie: owner });
  assert.equal(page.status, 200);
  assert.match(page.text, /tdc-stats/);
  const nav = (await ctx.req('GET', '/api/nav', { cookie: owner })).json;
  assert.equal(nav.modules[0].id, 'hello');
  const tile = await ctx.req('GET', '/api/tiles/hello/greeting', { cookie: owner });
  assert.equal(tile.json.ok, true);
  const form = await ctx.post('/m/hello/echo', { text: 'in memory' }, { cookie: owner });
  assert.match(form.text, /You said: in memory/);
});

test('in-process sample module: a 20 MB upload passes through unchanged', async (t) => {
  const { ctx, owner } = await withInProcessHello(t);
  const audio = crypto.randomBytes(20 * 1024 * 1024);
  const r = await ctx.req('POST', '/m/hello/api/upload', { cookie: owner, headers: { origin: ctx.origin, 'content-type': 'audio/webm' }, body: audio });
  assert.equal(r.json.bytes, audio.length);
  assert.equal(r.json.sha256, crypto.createHash('sha256').update(audio).digest('hex'));
});

test('sample module helpers: the CONTRACT §1 demo/real check', async (t) => {
  const http = require('node:http');
  const { gatewayDatabase, demoOnly, patientPagesAllowed } = require('../examples/hello-module/tdc-verify');
  let health = {};
  const gw = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(health)); });
  await new Promise((r) => gw.listen(0, '127.0.0.1', r));
  t.after(() => gw.close());
  const url = `http://127.0.0.1:${gw.address().port}`;
  const cases = [[{ opendental: 'demo' }, 'demo'], [{ opendental: 'real' }, 'real'], [{ opendental: 'not-set' }, 'not-set'], [{ stage: 'design' }, 'demo'], [{ stage: 'live' }, 'real'], [{ fake: true }, 'demo'], [{}, null]];
  for (const [h, want] of cases) { health = h; assert.equal(await gatewayDatabase(url), want, JSON.stringify(h)); }
  assert.equal(await gatewayDatabase('http://127.0.0.1:9'), null, 'no gateway');
  assert.equal(demoOnly({ TDC_DEMO_ONLY: 'on' }), true);
  assert.equal(demoOnly({ TDC_STAGE: 'design' }), true, 'old setting still means demo only');
  assert.equal(demoOnly({}), false);
  health = { opendental: 'real' };
  assert.equal(await patientPagesAllowed(url, { TDC_DEMO_ONLY: 'on' }), false, 'demo-only setup never shows real patients');
  assert.equal(await patientPagesAllowed(url, {}), true, 'the office works with either');
  health = { opendental: 'demo' };
  assert.equal(await patientPagesAllowed(url, { TDC_DEMO_ONLY: 'on' }), true);
});
