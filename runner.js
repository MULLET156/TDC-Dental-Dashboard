#!/usr/bin/env node
'use strict';
// TrueNAS / Docker entry point: `node runner.js /config`. Starts the Dashboard
// with the settings in /config and keeps it up to date (lib/runner.js,
// docs/truenas.md). On your own computer, use `npm start` instead.
const path = require('node:path');
const { createRunner } = require('./lib/runner');

const configDir = path.resolve(process.argv[2] || '/config');
require('./lib/env').loadEnv(path.join(configDir, '.env'));
const log = (m) => console.log(`[runner ${new Date().toISOString()}] ${m}`);
const r = createRunner({ configDir });
r.start();
// Nightly check, plus the Updates page's requests (update.json) every 15 seconds.
r.schedule();
if (String(process.env.AUTO_UPDATE || 'on').toLowerCase() !== 'off') {
  // Also check a couple of minutes after starting, so a restart picks up a release.
  setTimeout(() => r.checkForUpdate().then((x) => { log(`update check: ${x}`); r.report(x); }, (e) => log(`update check failed: ${e.message}`)), 120000).unref();
} else log('automatic updates are off (AUTO_UPDATE=off)');
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => r.stop().then(() => process.exit(0)));
