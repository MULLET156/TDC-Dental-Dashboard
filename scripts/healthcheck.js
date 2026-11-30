'use strict';
// Docker HEALTHCHECK: does the Dashboard answer /health on this machine?
// Reads PORT/TLS from the environment or /config/.env, like the runner.
const path = require('node:path');
require('../lib/env').loadEnv(path.join(process.env.TDC_CONFIG_DIR || '/config', '.env'));
require('../lib/runner').getHealth(process.env, 4000).then((h) => process.exit(h && h.ok ? 0 : 1));
