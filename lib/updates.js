'use strict';
// The Updates page's files (CONTRACT §10). Each part's runner reads
//   <dir>/update.json  { autoUpdate, pin, request: null | "update-now" | "roll-back" }
// and writes
//   <dir>/version.json { running, previous, lastCheck, result }
// <dir> is /modules/<id> for the gateway and each module, and the Dashboard's own
// config folder for the Dashboard.
const fs = require('node:fs');
const path = require('node:path');

const pick = (v, n = 80) => (typeof v === 'string' ? v.slice(0, n) : null);

function readControl(dir) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dir, 'update.json'), 'utf8'));
    return {
      autoUpdate: c.autoUpdate !== false,
      pin: typeof c.pin === 'string' && /^\d+\.\d+\.\d+$/.test(c.pin) ? c.pin : null,
      request: ['update-now', 'roll-back'].includes(c.request) ? c.request : null,
    };
  } catch { return { autoUpdate: true, pin: null, request: null }; }
}

// Changes only what's given; keeps the pin set elsewhere.
function writeControl(dir, changes) {
  const next = { ...readControl(dir), ...changes };
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'update.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
  return next;
}

function readVersion(dir) {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8'));
    return { running: pick(v.running), previous: pick(v.previous), lastCheck: pick(v.lastCheck), result: pick(v.result) };
  } catch { return null; }
}

module.exports = { readControl, writeControl, readVersion };
