'use strict';
// The shared icon set (CONTRACT §4).
const test = require('node:test');
const assert = require('node:assert/strict');

test('the shield icon (CONTRACT §4, #206): accepted from manifests and drawn by shell.js', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(src('lib/modules.js'), /const ICONS = \[[^\]]*'shield'[,\]]/);
  assert.match(src('scripts/check-module.js'), /const ICONS = \[[^\]]*'shield'[,\]]/);
  // #224 (Ryan): plain shield = insurance; shield-check = verified insurance.
  assert.match(src('public/shared/shell.js'), /\n    shield: '<path d="M12 3 5 6v5c0 4\.4 3 8\.3 7 9\.5 4-1\.2 7-5\.1 7-9\.5V6l-7-3Z"\/>',/);
  assert.match(src('public/shared/shell.js'), /\n    'shield-check': '<path d="M12 3 5 6v5c0 4\.4 3 8\.3 7 9\.5 4-1\.2 7-5\.1 7-9\.5V6l-7-3Z"\/><path d="m9 12 2 2 4-4"\/>',/);
  // shield-check is drawn for pages and tiles; as a module's app icon it waits for CONTRACT §4 to list it.
  assert.ok(!/'shield-check'/.test(src('lib/modules.js')));
  assert.ok(!/'shield-check'/.test(src('scripts/check-module.js')));
  // Every icon the contract lists is drawn.
  const shell = src('public/shared/shell.js');
  for (const name of ['calendar', 'search', 'mic', 'chart', 'flask', 'box', 'wrench', 'home', 'settings', 'shield', 'shield-check']) assert.match(shell, new RegExp(`\\n    '?${name}'?: '`), name);
});

test('#46: Insurance\'s aubergine accent is in tdc.css', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'shared', 'tdc.css'), 'utf8');
  assert.match(css, /\[data-module="insurance"\][^{]*\{[^}]*#5B2A6E/i);
  assert.match(css, /\[data-module="insurance"\][^{]*\{[^}]*#A97BC0/i);
});

test('#47: the phone user button\'s accessible name starts with the visible initials', () => {
  const shell = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'shared', 'shell.js'), 'utf8');
  assert.match(shell, /setAttribute\('aria-label', initials\(me\.name\) \+ ', menu for ' \+ me\.name\)/);
});
