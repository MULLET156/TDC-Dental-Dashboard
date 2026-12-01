'use strict';
// The QR code for the office certificate (lib/qr.js). Its output was checked
// against OpenCV's decoder and an independent Reed-Solomon calculation.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { qrMatrix, qrSvg } = require('../lib/qr');
const { startAll, setupOwner } = require('./helpers');

// Internals, for the codeword check.
const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'qr.js'), 'utf8') + '\nmodule.exports.__i = { codewords, interleave };';
const mod = new module.constructor(); mod._compile(src, path.join(__dirname, '..', 'lib', 'qr-internals.js'));
const { codewords, interleave } = mod.exports.__i;

test('codewords: data, padding and error correction match an independent calculation', () => {
  assert.deepEqual(interleave(codewords([...Buffer.from('y')], 1), 1),
    [64, 23, 144, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17, 236, 255, 0, 11, 88, 9, 235, 98, 28, 252, 231]);
});

test('size grows with the text; finder patterns in three corners; too long is refused', () => {
  const sizes = [['A', 21], ['x'.repeat(20), 25], ['https://nas.local:3443/office-ca.crt', 29], ['v'.repeat(130), 49], ['t'.repeat(200), 57]];
  for (const [t, n] of sizes) {
    const m = qrMatrix(t);
    assert.equal(m.length, n, t.length + ' bytes');
    const finder = (x0, y0) => {
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
        const d = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        assert.equal(m[y0 + y][x0 + x], d !== 2, `finder at ${x0},${y0}`);
      }
    };
    finder(0, 0); finder(n - 7, 0); finder(0, n - 7);
    assert.equal(m[n - 8][8], true, 'the dark module');
  }
  assert.throws(() => qrMatrix('z'.repeat(300)), /Too long/);
});

test('the SVG: black on white with a quiet zone, and the label', () => {
  const svg = qrSvg('https://nas.local:3443/office-ca.crt', { px: 200, label: 'QR <code>' });
  assert.match(svg, /^<svg class="tdc-qr"[^>]*viewBox="0 0 37 37"/);
  assert.match(svg, /<rect width="37" height="37" fill="#fff"\/>/);
  assert.match(svg, /aria-label="QR &lt;code&gt;"/);
});

test('wizard and Status show the QR for the address the page was opened with; not for localhost', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-ca-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const caFile = path.join(dir, 'local-ca.pem');
  fs.writeFileSync(caFile, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n');
  const ctx = await startAll({ hello: false, appOptions: { officeCaFile: caFile } });
  t.after(() => ctx.close());
  const cookie = await setupOwner(ctx);
  const at = (p, host) => ctx.req('GET', p, { cookie, headers: { host } });
  for (const p of ['/settings/status', '/settings/wizard/https']) {
    const office = (await at(p, 'nas.local:3443')).text;
    assert.match(office, /<svg class="tdc-qr"/, p);
    assert.match(office, /https:\/\/nas\.local:3443\/office-ca\.crt/);
    assert.match(office, /Certificate Trust Settings/);
    const local = (await at(p, 'localhost:3443')).text;
    assert.ok(!/<svg class="tdc-qr"/.test(local), 'no code pointing at localhost');
    assert.match(local, /opened on the server itself/);
  }
  // A strange Host header never ends up in the page.
  const odd = (await at('/settings/status', 'evil"><script>')).text;
  assert.ok(!odd.includes('<script>'));
  assert.ok(!/<svg class="tdc-qr"/.test(odd));
});
