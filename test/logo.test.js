'use strict';
// The practice's own logo (#12): Settings → Office → Logo.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { startAll, setupOwner, addUser, login, SETUP_CODE, OWNER } = require('./helpers');
const { sniff } = require('../lib/branding');

// Tiny fake pictures: only the first bytes matter to the Dashboard.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), crypto.randomBytes(40)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(40)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), crypto.randomBytes(40)]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function multipart(files) {
  const boundary = '----tdclogo' + crypto.randomBytes(6).toString('hex');
  const parts = [];
  for (const [name, data] of Object.entries(files)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${name}.png"\r\nContent-Type: image/png\r\n\r\n`), data, Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${boundary}` };
}
const upload = (ctx, cookie, files) => {
  const m = multipart(files);
  return ctx.req('POST', '/settings/office/logo', { cookie, body: m.body, headers: { 'content-type': m.type, origin: ctx.origin } });
};
const flash = async (ctx, cookie) => (await ctx.req('GET', '/settings/office', { cookie })).text;

test('sniff: PNG, JPEG and WebP by their first bytes; SVG and others refused', () => {
  assert.equal(sniff(PNG), 'png');
  assert.equal(sniff(JPEG), 'jpg');
  assert.equal(sniff(WEBP), 'webp');
  assert.equal(sniff(SVG), null);
  assert.equal(sniff(Buffer.from('GIF89a......')), null);
});

test('no upload: the suite\'s own logo files are served, and re-checked on every load', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const r = await ctx.req('GET', '/shared/logo-horizontal.png');
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-type'], 'image/png');
  assert.equal(r.headers['cache-control'], 'no-cache');
  assert.ok(r.headers.etag);
  const again = await ctx.req('GET', '/shared/logo-horizontal.png', { headers: { 'if-none-match': r.headers.etag } });
  assert.equal(again.status, 304);
  assert.match((await ctx.req('GET', '/manifest.webmanifest')).text, /Dental Office Suite/, '#40: neutral name until the practice is set');
});

test('upload the logo: served at the shared logo and icon addresses, for every module', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  assert.match(await flash(ctx, cookie), /The Dental Office Suite logo is shown now/);

  // The others need the main logo first.
  await upload(ctx, cookie, { mark: PNG });
  assert.match(await flash(ctx, cookie), /Add the main logo first/);

  const r = await upload(ctx, cookie, { wide: JPEG });
  assert.equal(r.status, 303);
  assert.match(await flash(ctx, cookie), /Logo saved/);
  for (const f of ['/shared/logo-horizontal.png', '/shared/logo-stacked.png', '/shared/logo-horizontal-dark.png', '/shared/logo-mark.png', '/shared/logo-mark-dark.png', '/shared/icon-192.png', '/favicon.ico', '/apple-touch-icon.png']) {
    const g = await ctx.req('GET', f);
    assert.equal(g.status, 200, f);
    assert.equal(g.headers['content-type'], 'image/jpeg', `${f} is the uploaded logo`);
    assert.equal(g.headers['cache-control'], 'no-cache');
  }
  // Other shared files are untouched.
  assert.equal((await ctx.req('GET', '/shared/tdc.css')).headers['content-type'], 'text/css; charset=utf-8');

  // A square logo and a dark one take over their own places.
  await upload(ctx, cookie, { mark: WEBP, wideDark: PNG });
  assert.equal((await ctx.req('GET', '/shared/logo-mark.png')).headers['content-type'], 'image/webp');
  assert.equal((await ctx.req('GET', '/shared/icon-512.png')).headers['content-type'], 'image/webp');
  assert.equal((await ctx.req('GET', '/shared/logo-mark-dark.png')).headers['content-type'], 'image/webp', 'square dark falls back to the square logo');
  assert.equal((await ctx.req('GET', '/shared/logo-horizontal-dark.png')).headers['content-type'], 'image/png');
  assert.equal((await ctx.req('GET', '/shared/logo-horizontal.png')).headers['content-type'], 'image/jpeg');
  assert.match(await flash(ctx, cookie), /Your logo is shown/);

  // Remove one: it falls back again. Remove the main logo: back to TDC everywhere.
  await ctx.post('/settings/office/logo-remove', { slot: 'mark' }, { cookie });
  assert.equal((await ctx.req('GET', '/shared/logo-mark.png')).headers['content-type'], 'image/jpeg');
  await ctx.post('/settings/office/logo-remove', { slot: 'wide' }, { cookie });
  assert.deepEqual(fs.readdirSync(path.join(ctx.dataDir, 'branding')), []);
  const tdc = await ctx.req('GET', '/shared/logo-horizontal.png');
  assert.equal(tdc.headers['content-type'], 'image/png');
  assert.ok(!tdc.headers.etag.startsWith('"b-'), 'the built-in TDC file');

  // History names what changed, never the picture.
  const hist = (await ctx.req('GET', '/settings/history', { cookie })).text;
  assert.match(hist, /Logo saved/);
  assert.match(hist, /back to the Dental Office Suite logo/);
});

test('refused: SVG, other files, over 1 MB, nothing chosen, and staff without Settings', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await upload(ctx, cookie, { wide: SVG });
  assert.match(await flash(ctx, cookie), /Use a PNG, JPEG or WebP picture/);
  await upload(ctx, cookie, { wide: Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]) });
  assert.match(await flash(ctx, cookie), /bigger than 1 MB/);
  await upload(ctx, cookie, {});
  assert.match(await flash(ctx, cookie), /Choose a picture first/);
  assert.ok(!fs.existsSync(path.join(ctx.dataDir, 'branding', 'wide.png')));

  await addUser(ctx, cookie, { username: 'front1', roles: ['front'] });
  const front = await login(ctx, 'front1', 'staff-password-1');
  const r = await upload(ctx, front.cookie, { wide: PNG });
  assert.equal(r.status, 403);
  assert.equal((await ctx.req('GET', '/shared/logo-horizontal.png')).headers['content-type'], 'image/png');

  // No Origin: refused like every other change.
  const m = multipart({ wide: PNG });
  const noOrigin = await ctx.req('POST', '/settings/office/logo', { cookie, body: m.body, headers: { 'content-type': m.type } });
  assert.equal(noOrigin.status, 403);
});

test('practice name: in Settings → Office, the header, the login page and the app manifest', async (t) => {
  const ctx = await startAll({ hello: false });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  await ctx.post('/settings/office', { practiceName: 'Example Dental', tz: 'America/Los_Angeles', days: ['1', '2'] }, { cookie });
  assert.equal(ctx.app.config.data.practiceName, 'Example Dental');
  assert.match((await ctx.req('GET', '/settings/office', { cookie })).text, /value="Example Dental"/);
  assert.equal((await ctx.req('GET', '/api/nav', { cookie })).json.practice, 'Example Dental');
  const m = (await ctx.req('GET', '/manifest.webmanifest')).json;
  assert.equal(m.name, 'Office — Example Dental');
  assert.equal(m.icons[0].src, '/shared/icon-192.png');
  assert.match((await ctx.req('GET', '/login')).text, /alt="Example Dental"/);
  // An empty name is refused, and nothing else changes.
  await ctx.post('/settings/office', { practiceName: '  ', tz: 'America/Los_Angeles', days: ['1'] }, { cookie });
  assert.equal(ctx.app.config.data.practiceName, 'Example Dental');
  assert.deepEqual(ctx.app.config.data.office.days, [1, 2]);
});

test('the logo goes in the settings backup and comes back on restore', async (t) => {
  const PASS = 'a long test passphrase';
  const a = await startAll({ hello: false });
  t.after(() => a.close());
  const cookie = await setupOwner(a);
  await upload(a, cookie, { wide: JPEG, mark: WEBP });
  const r = await a.post('/settings/backup/make', { passphrase: PASS, passphrase2: PASS, password: OWNER.password }, { cookie });
  assert.equal(r.status, 200);

  const c = await startAll({ hello: false });
  t.after(() => c.close());
  const m = (() => {
    const boundary = '----tdcrestore' + crypto.randomBytes(6).toString('hex');
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="code"\r\n\r\n${SETUP_CODE}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="passphrase"\r\n\r\n${PASS}\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="backup"; filename="x.tdcbak"\r\n\r\n`), Buffer.from(r.text), Buffer.from('\r\n'),
      Buffer.from(`--${boundary}--\r\n`),
    ]);
    return { body, type: `multipart/form-data; boundary=${boundary}` };
  })();
  const done = await c.req('POST', '/setup/restore', { body: m.body, headers: { 'content-type': m.type, origin: c.origin } });
  assert.match(done.text, /Restored from the backup/);
  assert.equal((await c.req('GET', '/shared/logo-horizontal.png')).headers['content-type'], 'image/jpeg');
  assert.equal((await c.req('GET', '/shared/logo-mark.png')).headers['content-type'], 'image/webp');
});

test('#40: the built-in logo is the Dental Office Suite logo (brand/suite), not TDC\'s', () => {
  const size = (f) => { const b = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(size('logo-horizontal.png'), [763, 160]);
  assert.deepEqual(size('logo-horizontal-dark.png'), [763, 160]);
  assert.deepEqual(size('logo-stacked.png'), [763, 160], 'the login page uses the wide suite logo');
  assert.deepEqual(size('logo-mark.png'), [512, 512]);
  for (const [f, n] of [['icon-64.png', 64], ['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) assert.deepEqual(size(f), [n, n], f);
});
