'use strict';
// The shared icon set (CONTRACT §4).
const test = require('node:test');
const assert = require('node:assert/strict');

test('the shield icon (CONTRACT §4, #206): accepted from manifests and drawn by shell.js', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  assert.match(src('lib/modules.js'), /const ICONS = \[[^\]]*'shield'\]/);
  assert.match(src('scripts/check-module.js'), /const ICONS = \[[^\]]*'shield'\]/);
  assert.match(src('public/shared/shell.js'), /shield: '<path d="M12 3 5 6v5c0 4\.4 3 8\.3 7 9\.5 4-1\.2 7-5\.1 7-9\.5V6l-7-3Z"\/><path d="m9 12 2 2 4-4"\/>'/);
  // Every icon the contract lists is drawn.
  const shell = src('public/shared/shell.js');
  for (const name of ['calendar', 'search', 'mic', 'chart', 'flask', 'box', 'wrench', 'home', 'settings', 'shield']) assert.match(shell, new RegExp(`\\n    ${name}: '`), name);
});
