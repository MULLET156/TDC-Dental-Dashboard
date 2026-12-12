# TDC Dental Dashboard — notes for agents

Read the shared plan first: **MULLET156/TDC-Office-Plan** (README, PLAN, CONTRACT, SITE-OUTLINE, STATUS). Follow CONTRACT.md exactly; propose changes as an issue there titled `Contract change: ...`.

This repo is the **front door**: login, staff and roles, sessions, Settings, the home tiles, the shared look (`/shared/tdc.css`, `/shared/shell.js`), and the signed pass-through `/m/<id>/...`. **It never calls Open Dental**, not even the fake gateway.

## Rules
- Node.js 20+ built-ins only. No npm dependencies.
- Pull `main` and check open PRs first. Work on a short branch and open a PR; never push to `main` directly.
- **Merge as you go** (Ryan, 2026-11-16, see TDC-Office-Plan/CLAUDE.md): merge your own PR as soon as CI is green on Windows and Linux and your own checks pass. Don't wait for Ryan. There is no Hostinger preview any more (retired by Ryan, 2026-11-30): merging `main` publishes the image, and a new version in `package.json` makes a release that the office TrueNAS installs at night, so check the release workflow after merging and revert at once if it broke. Contract changes still need Ryan's OK first.
- No real patient data anywhere (code, tests, logs, screenshots). Tests use fake staff only.
- Never print or commit secrets. `.env`, `data/` and `certs/` are git-ignored.
- README and PR descriptions in plain language, Windows first, with "How to test".
- Update only the Dental Dashboard row in TDC-Office-Plan/STATUS.md, by PR there.

## Map
- `server.js` — reads `.env`, starts HTTPS (or HTTP behind a proxy, `TLS=off`), optional built-in Hello demo, certificate reload/renewal.
- `lib/app.js` — all routes. `lib/modules.js` — pass-through, manifests, tiles. `lib/sign.js` — CONTRACT §3 signature.
- `lib/users.js` (scrypt), `lib/sessions.js` (12 h / idle / PIN lock; saved to data/sessions.json as SHA-256 hashes only), `lib/limiter.js` (lockout), `lib/config.js` (data/config.json, incl. Settings → Office → `X-TDC-Office`), `lib/modulefiles.js` (CONTRACT §8/§10 shared folder `MODULE_SETTINGS_DIR`, `/module-settings` in the container: `<id>/module.env` with MODULE_SECRET, optional GATEWAY_KEY, other lines kept; `enabled.json`; also the gateway's drop box `gateway/inbox/` and `gateway/status.json` for Settings → Connections, which never keeps or shows a key), `lib/providers.js` (provider colours, #87: nearest of six by hue, `prov=` part of `X-TDC-Office`; tokens `--tdc-prov-*` in build-css.js), `lib/updates.js` (Settings → Updates: `update.json`/`version.json` per part, CONTRACT §10; runner.js obeys them for the Dashboard itself), `lib/backup.js` (settings backup/restore, TDC-Office-Plan #77: scrypt → HKDF per part → AES-256-GCM over gzip JSON, AAD `tdc-office-backup/1/<part>`; the gateway seals its own part through `gateway/inbox` + `outbox`; test vector `test/fixtures/backup-vector.json` from `scripts/make-backup-vector.js`, shared with the gateway), `lib/multipart.js` (the restore upload), `lib/history.js` (settings history: every successful Settings change is recorded from its flash message, so messages must never contain a value).
- `lib/connections.js` — Settings → Connections AI, web page service and QuickBooks Online keys (#273, #391): kept in `data/connections.env` (never the shared folder, #58), copied into `<id>/module.env` by manifest `uses`; BAA tick for modules with patient data. `lib/claudetest.js` its Claude test. `lib/releases.js` — newest GitHub release per part for Update all (#55), cached 30 min. `lib/branding.js` (your own logo), `lib/qr.js` (office certificate QR), `lib/setupcode.js`.
- `lib/apptiles.js` — CONTRACT §5b tiles from the standalone apps (server to server, Bearer TILE_TOKEN, 30 s cache, same-app links only). Tokens live in data/config.json and never reach a browser or log.
- `lib/inproc.js` — runs the built-in sample module inside the process (one listening server per app; the Hello demo, `DEMO_HELLO=1`).
- `lib/x509.js` + `lib/acme.js` + `lib/renew.js` — dev certificate and Let's Encrypt DNS-01, no dependencies. `lib/publiccert.js` + `lib/cloudflare.js` — Settings → Office address: the practice's own name (A record to the office address, DNS only) and a Let's Encrypt certificate through Cloudflare DNS; optional away name → the server's Tailscale address (100.64.0.0/10), same certificate (SAN); token in `data/acme/cloudflare.token`, never shown or logged; server.js serves it over the office certificate once it's good. `lib/officecert.js` — the office's own CA + NAS certificate (`OFFICE_CERT=on`, served at `/office-ca.crt`).
- **Office (TrueNAS):** `Dockerfile`, `truenas/compose.yaml`, `docs/truenas.md`. `runner.js` + `lib/runner.js` start `server.js` with `TDC_CONFIG_DIR=/config` and self-update from GitHub releases (checksums, `server.js --check`, `/health`, roll-back), same design as the gateway's. `lib/tar.js` is the gateway's, unchanged. `.github/workflows/release.yml` publishes `ghcr.io/mullet156/tdc-dental-dashboard` on every merge and a release when `package.json`'s version is new: **bump the version** for anything the office should get.
- `public/shared/` — the shared look every module uses (DESIGN.md in TDC-Office-Plan). `tdc.css` is **generated**: edit `scripts/build-css.js` (tokens, accents, dark values) or `scripts/tdc-css-components.css`, then `node scripts/build-css.js`. `shell.js`: colour band header, module bar at the very top, Go to (Ctrl/⌘ + K), Alt + 1–9 from `/api/nav` `order`, phone Switch to… sheet, and pages with `data-tdc-pending` refresh by themselves. `public/js/home.js` — home page.
- Follow DESIGN.md exactly; don't restyle on your own. When DESIGN.md is unclear or won't work, open a `Design: ...` issue in TDC-Office-Plan for the Shared Design agent instead of guessing.
- `examples/hello-module/` — the sample module other agents copy. `scripts/check-module.js` — contract checker.
- `npm test` — `node --test`, runs on Windows and Linux in CI.

## Security choices to keep
- Browser `X-TDC-*`, `Cookie`, `Authorization` and other headers are not forwarded (allow-list in `lib/modules.js`).
- `Set-Cookie` and security headers from modules are dropped; the Dashboard's own security headers (CSP `script-src 'self'`) apply to every page.
- Non-GET/HEAD requests must carry this site's `Origin` (or `Referer`).
- The session cookie is `SameSite=Strict`: a cross-site page load with no cookie (an OAuth callback such as `/m/numbers/qbo/callback`) gets a one-step same-site reload page, then the normal login if still signed out.
- Logs: one JSON line per request, path only (no query strings, no bodies).
