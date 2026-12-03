'use strict';
// Pages waiting on something refresh by themselves; pressed buttons say "Working…" (Ryan, 2026-12-02).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../lib/pages');

const shell = fs.readFileSync(path.join(__dirname, '..', 'public', 'shared', 'shell.js'), 'utf8');

test('shell: reloads only while something is marked data-tdc-pending, and only when the server answers', () => {
  assert.match(shell, /querySelector\('\[data-tdc-pending\]'\)/);
  assert.match(shell, /fetch\('\/health'/);
  assert.match(shell, /if \(busy\(\)\) \{ setTimeout\(tick/);
  assert.match(shell, /15 \* 60 \* 1000/, 'gives up after 15 minutes');
  assert.match(shell, /b\.textContent = 'Working…'/);
  assert.match(shell, /if \(f\.__tdcSent\) \{ e\.preventDefault\(\); return; \}/, 'no double submit');
});

test('Settings → Modules: a module waiting for its gateway key marks the page as waiting', () => {
  const mod = { id: 'daysheet', name: 'Dental Daysheet', baseUrl: 'http://127.0.0.1:3101', secret: 'x', enabled: true, opendental: 'read', health: { version: '1.0.0' } };
  const waiting = P.modulesPage({ modules: [{ ...mod, files: { gatewayKey: false } }], shared: true });
  assert.match(waiting, /data-tdc-pending>Waiting for its gateway key/);
  const done = P.modulesPage({ modules: [{ ...mod, files: { gatewayKey: true } }], shared: true });
  assert.ok(!done.includes('data-tdc-pending'));
  const off = P.modulesPage({ modules: [{ ...mod, enabled: false, files: { gatewayKey: false } }], shared: true });
  assert.ok(!off.includes('data-tdc-pending'), 'a module switched off waits for nothing');
});

test('Settings → Updates: an update or roll-back in progress marks the page as waiting', () => {
  const part = (request) => ({ id: 'daysheet', name: 'Dental Daysheet', mod: true, version: { running: '1.0.0', result: 'ok' }, control: { autoUpdate: true, pin: null, request } });
  assert.match(P.updatesPage({ parts: [part('update')], meOwner: true }), /data-tdc-pending>Updating…/);
  assert.ok(!P.updatesPage({ parts: [part(null)], meOwner: true }).includes('data-tdc-pending'));
});
