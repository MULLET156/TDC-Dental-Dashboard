> **Moved (2026-12-12):** this repo is now the folder [`dashboard/`](https://github.com/MULLET156/dental-office-suite/tree/main/dashboard) in **[MULLET156/dental-office-suite](https://github.com/MULLET156/dental-office-suite)**, with its full history. This repo is archived (read-only); its issues stay readable here. New work, issues and releases go there.

<p><picture><source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/MULLET156/TDC-Office-Plan/main/brand/suite/logo-horizontal-dark.svg"><img src="https://raw.githubusercontent.com/MULLET156/TDC-Office-Plan/main/brand/suite/logo-horizontal.svg" alt="Dental Office Suite" height="56"></picture></p>

# TDC Dental Dashboard

> **Installing the whole suite for a practice?** Use the one install guide: [TDC-Office-Installer INSTALL.md](https://github.com/MULLET156/TDC-Office-Installer/blob/main/INSTALL.md) (TrueNAS first, then any Docker host). It also covers trusting the office certificate on each device. This README is for running and developing the Dashboard on its own.

The **front door** of Toledo Dental Care's office website. Staff open one link, log in once, and see one site: a home page with tiles from each module, a shared header, and the modules themselves (Daysheet, Treatment Finder, Voice Charting, Practice Numbers) behind it. It also links to the Lab Tracker, Supply Room and Maintenance Tracker.

The Dashboard **never talks to Open Dental**. It handles logins and passes each staff member's requests to the right module, with a tamper-proof stamp saying who they are (see the shared plan, [TDC-Office-Plan](https://github.com/MULLET156/TDC-Office-Plan)).

**Nothing is installed on staff computers or tablets.** They open the link in Chrome or Edge and log in.

## What it does (version 0.24)

- **Logins** for each staff member, with roles (owner, admin, doctor, hygienist, assistant, front desk). Passwords are scrambled with `scrypt` before saving; the Dashboard never stores them as typed.
- **First-run screen** to create the owner account (protected by a setup code), then a **setup wizard**: practice name, time zone and clinic days; Open Dental keys; modules on/off; staff; HTTPS. Every step after the owner account can be skipped; the home page reminds the owner until it's done, and **Settings → Status → Restart the setup wizard** runs it again.
- **Optional PIN** for shared tablets: the screen locks after a few idle minutes (or when you tap **Lock**) and unlocks with the PIN.
- **Automatic log-out** after 30 idle minutes (adjustable per role) and always after 12 hours.
- **Restarts don't log anyone out.** Logins are saved in the `data` folder, but only as a scrambled fingerprint (SHA-256) of each browser's login code, so the file can't be used to log in.
- **Lockout** after 5 wrong passwords for 15 minutes (an owner or admin can clear it), and 20 wrong tries from one device blocks that device for 15 minutes.
- **Settings** (owner and admin only): staff and roles, **office** (practice name, time zone, clinic days and closed dates, sent to every module; and **your own logo**: a wide one, optional dark-mode and small square versions, PNG/JPEG/WebP up to 1 MB, shown in every module's header, on the login page and as the app icon; with none, the Dental Office Suite logo is used), modules, links to other apps, which tiles show, login times, and a **history** of every settings change (who, when, what; never a password or key). In the office's one-file install, **Settings → Modules** writes each module's secret into its settings file itself, with an **on/off switch** per module, so nothing is copied by hand. **Settings → Connections** takes every other key: the Open Dental keys (handed straight to the gateway; the Dashboard keeps no copy), with a **Test connection** button and the gateway's status; the **AI** keys (Claude, OpenAI, Google Gemini) and the **web page services** that read supplier pages (Apify, ScrapingBee, Bright Data), each with a **Test** button and a **Use first** order; and the **QuickBooks Online** app keys (client ID and secret) for Practice Numbers, with the redirect address to give Intuit (the company is connected in Practice Numbers itself). Keys go only to modules that are on and say they use them (manifest `uses`); modules with patient data get only the AI keys ticked **OK for patient information (BAA signed)**. Only an owner can change them, after typing their password again. **Settings → Providers** gives each provider one of the six DESIGN.md colours for the Daysheet (suggested from Open Dental's own colour, which is never shown), sent to modules in `X-TDC-Office` as `prov=`. **Settings → Updates** shows each part's version, its last update check and when a newer version is out, with an automatic-updates switch, **Update now**, **Roll back** and **Update all** (every part with a newer version, the Dashboard last, with each part's progress; owner only). **Settings → Modules → Order and shortcuts** sets the module order for the whole office, which also fixes each module's **Alt + number**. Pages that are waiting on something (a gateway key, an update, a test) refresh by themselves. **Settings → Backup** (owner only) makes one passphrase-locked file with the staff logins, settings, module switches, keys and office certificate; the gateway adds its own locked part with the Open Dental keys. A new, empty Dashboard restores it from its first screen (**Restore from a backup**). **Settings → Status** shows a light for each part: the Dashboard and its HTTPS certificate (days left), the gateway and Open Dental, every module and the other apps, with each part's last update.
- **Demo or real Open Dental:** the setup wizard and Settings → Connections offer **Try it with the demo database** (invented patients, no keys) or **Connect to my Open Dental**. While on the demo, every page shows a **Demo data** badge, and an owner or admin can **Reset demo data**. The Dashboard only tells the gateway through the shared folder; it never talks to Open Dental or the demo itself.
- **Home page** with tiles from each module. If a module is down, its tiles say **Not responding** and everything else still works.
- **The shared look** for every module, following [DESIGN.md](https://github.com/MULLET156/TDC-Office-Plan/blob/main/DESIGN.md): `/shared/tdc.css`, `/shared/shell.js`, the fonts (`/shared/fonts/`) and the logos. One accent colour per app, a light and a dark theme, and a phone layout with a bottom tab bar. See "The shared look" below.
- **Sample module** ("Hello") and a **contract checker** for the other module builders.
- **HTTPS:** a test certificate for this computer, and a built-in Let's Encrypt client for the office server that renews by itself ([docs/CERTIFICATE.md](docs/CERTIFICATE.md)).
- **Office server (Docker):** a Docker image for any Docker host (TrueNAS at TDC) that updates itself every night with automatic roll-back, plus the office's own HTTPS certificate until Let's Encrypt is set up. See "Run it with Docker".
- **Security:** only this site's own pages can submit forms, security headers on every page, and nothing a browser sends can pretend to be a different staff member.

## How to test (Windows, on your own computer)

This uses made-up staff and the sample module. There is no patient data anywhere in the Dashboard.

### 1. Install Node.js (one time)

Go to <https://nodejs.org>, download the **LTS** version for Windows, and install it with the default options.

### 2. Get the code

- With **GitHub Desktop**: *File → Clone repository → MULLET156/TDC-Dental-Dashboard*, then switch to the branch you're testing (for a pull request, the branch named in the PR).
- Or on GitHub, open the branch, click **Code → Download ZIP**, and unzip it.

### 3. Start it

Open the folder and **double-click `start.cmd`**. The first time, it:
- copies `.env.example` to `.env` (your settings),
- makes a test certificate in `certs\`,
- starts the Dashboard, and shows: `running: https://127.0.0.1:8443/`

Leave that black window open (closing it stops the Dashboard).

### 4. Open it

1. In Chrome or Edge, go to **https://127.0.0.1:8443**
2. You'll see a privacy warning. That's expected **only** for this test certificate: click **Advanced → Continue to 127.0.0.1**. (Staff never see this; the office server uses a real certificate.)

### 5. Create the owner account

1. You'll see **Create the owner account**. It asks for a **setup code**. Copy it from the black window where the Dashboard is running (the line starting "First run"), or open `data\SETUP-CODE.txt` inside the Dashboard folder with Notepad.
2. Fill in your name, a login name (e.g. `ryan`), a password (10+ characters), and optionally a 4–6 digit PIN.
3. Click **Create owner account**. You land on the home page with the Hello tiles.

### 6. Try these

| Try | You should see |
|---|---|
| Click **Hello (sample)** in the header | A page from the sample module, inside the Dashboard's header, showing your name and roles |
| **Echo form** → type something → **Send** | "You said: …" (a form going through the Dashboard to the module) |
| **Settings → Staff** → add someone with role **Front desk** | They appear in the list |
| Log out, log in as that person | No **Settings** in the header; the "Owner-only tile" isn't on their home page; **Owners only** page says "Not allowed" |
| Type a wrong password 5 times | "Too many wrong tries. Please wait 15 minutes…". Then as owner: **Settings → Staff**, tap the person, **Clear lockout** |
| If you set a PIN: click **Lock** | Lock screen. Enter the PIN to come back |
| **Settings → Other apps**: add the Lab Tracker address | A **Lab Tracker** card under "Other apps" on the home page |
| **Settings → Tiles**: untick "Hello tile", Save | That tile disappears from the home page |
| Close the black window, then reload the page | The page can't load. Start `start.cmd` again and reload: you're still logged in (unless you were away longer than the idle time) |

### 7. Automatic tests (optional)

In the Dashboard folder, click the address bar, type `cmd`, press Enter, then type:

```
npm test
```

It should end with `# fail 0`.

## Run it with Docker

The Dental Dashboard is published as a **Docker image**: **`ghcr.io/mullet156/tdc-dental-dashboard`**. It's public, tagged `latest` and with each version (for example `:1.2.3`). It runs on any machine with Docker:
- a Linux server;
- a NAS (TrueNAS SCALE, Synology, Unraid and others);
- Docker Desktop on Windows or Mac, for trying it out.

> **For a practice, use the one-file install.** `tdc-office.yaml` in [TDC-Office-Installer](https://github.com/MULLET156/TDC-Office-Installer) runs the gateway, the Dental Dashboard and every module together, with an on/off switch for each module in the Dashboard. The steps below run the Dental Dashboard on its own, in the same folders, so it can join the one-file install later without moving anything.

### What it needs

| | |
|---|---|
| Image | `ghcr.io/mullet156/tdc-dental-dashboard:latest` |
| Network | `network_mode: host`. It's the only part staff browsers reach: it listens on the office network on `PORT` (default `3443`, because TrueNAS's own web page uses 80 and 443). The modules and the gateway stay on `127.0.0.1`. |
| User | `568:568`, which must own its folders |

**Folders** (`${TDC_DATA}` is the one data folder for the whole suite):

| On the host | In the container | What's in it |
|---|---|---|
| `${TDC_DATA}/dashboard` | `/config` | Staff logins, settings, certificates |
| `${TDC_DATA}/module-settings` | `/module-settings` | The shared settings folder: the Dashboard writes module keys, on/off switches and update requests here for the modules and the gateway |

**Settings** (environment variables):

| Variable | |
|---|---|
| `TZ` | Time zone, for example `America/Los_Angeles` |
| `PORT` | Port staff open, default `3443` |
| `HOST` | `0.0.0.0` (listen on the office network) |
| `OFFICE_CERT` | `on`: the office's own HTTPS certificate until Let's Encrypt is set up ([docs/CERTIFICATE.md](docs/CERTIFICATE.md)) |
| `OFFICE_NAMES` | Optional: extra names staff type, comma-separated |
| `MODULE_SETTINGS_DIR` | `/module-settings` |
| `UPDATE_HOUR` | Hour of the nightly update check (default `3`) |

### With Docker Compose (any machine)

1. Pick the data folder for the suite, for example `/srv/dental-office-suite`. Create the Dental Dashboard's folders and give them to user 568:
   ```bash
   sudo mkdir -p /srv/dental-office-suite/dashboard /srv/dental-office-suite/module-settings
   sudo chown -R 568:568 /srv/dental-office-suite
   ```
2. Save this as `compose.yaml`. It's the same as [`truenas/compose.yaml`](truenas/compose.yaml), with a different folder:
   ```yaml
   services:
     tdc-dashboard:
       image: ghcr.io/mullet156/tdc-dental-dashboard:latest
       restart: unless-stopped
       network_mode: host
       user: "568:568"
       environment:
         TZ: America/Los_Angeles
         PORT: "3443"
         HOST: "0.0.0.0"
         OFFICE_CERT: "on"
         MODULE_SETTINGS_DIR: "/module-settings"
         UPDATE_HOUR: "3"
       volumes:
         - /srv/dental-office-suite/dashboard:/config
         - /srv/dental-office-suite/module-settings:/module-settings
   ```
3. Start it: `docker compose up -d`.
4. Check it: `curl -k https://127.0.0.1:3443/health` should answer `{"ok":true,…}`. If it doesn't, `docker compose logs` shows why.
5. Open `https://<server address>:3443` in a browser and create the owner account. Each device trusts the office certificate once, from `/office-ca.crt`, unless you set up Settings → Office address (a domain at Cloudflare, docs/CERTIFICATE.md): then no device needs it. Then, in **Settings → Modules**, add the modules: `http://127.0.0.1:3101` (Daysheet), `:3102` (Treatment Finder), `:3103` (Voice Charting) and `:3104` (Practice Numbers).

**Docker Desktop (Windows or Mac):** turn on host networking first (**Settings → Resources → Network → Enable host networking**), and use a folder like `C:\dental-office-suite` instead of `/srv/dental-office-suite`. This is good for trying it out. For the office, use a Linux Docker host or NAS, or wait for the Windows install.

### On TrueNAS SCALE

1. **Once for the whole suite:** create a dataset named `dental-office-suite` with preset **Apps** and **Encryption: Key** (Datasets → Add Dataset). Its path is `/mnt/<pool>/dental-office-suite`.
   Then, in **System → Shell**, create this part's folders and give them to the apps user: the same `mkdir` and `chown` lines as in step 1 of the Docker Compose steps, with `/mnt/<pool>/dental-office-suite` in place of `/srv/dental-office-suite`. If you skip this, Docker creates the folders owned by the wrong user and the app can't save anything.
2. **Apps → Discover Apps → ⋮ → Install via YAML.** Name the app, then paste [`truenas/compose.yaml`](truenas/compose.yaml) with `<pool>` replaced by your pool's name. Click **Save**.
3. **Check it:** **Apps →** your app **→ Logs** shows it starting. In **System → Shell**, `curl -k https://127.0.0.1:3443/health` answers `{"ok":true,…}`.
4. Open `https://<server address>:3443` in a browser and create the owner account. Each device trusts the office certificate once, from `/office-ca.crt`, unless you set up Settings → Office address (a domain at Cloudflare, docs/CERTIFICATE.md): then no device needs it. Then, in **Settings → Modules**, add the modules: `http://127.0.0.1:3101` (Daysheet), `:3102` (Treatment Finder), `:3103` (Voice Charting) and `:3104` (Practice Numbers).

Every step, with screenshots: **[docs/truenas.md](docs/truenas.md)**.

### Updates

Each container checks GitHub for a new release every night (`UPDATE_HOUR`, default 3 am). It checks the download, switches to it, and goes back to the last good version by itself if the new one doesn't start. In the suite, **Dashboard → Settings → Updates** can switch automatic updates off, pin a version, update now or roll back. To pin by hand, change `:latest` to a version, for example `:1.2.3`.

## Settings file (`.env`)

All settings are explained in `.env.example`. The important ones:

| Setting | Meaning |
|---|---|
| `TLS` | `on`: the Dashboard does HTTPS itself. `off`: something in front of it does (a proxy) |
| `HOST`, `PORT` | Where it listens. This computer: `127.0.0.1` / `8443`. Office server: `0.0.0.0` / `443` |
| `DATA_DIR` | Where accounts and settings are kept (`data` by default; never uploaded to GitHub) |
| `SETUP_CODE` | Needed once to create the owner account. 8 characters or more. If empty (or too short), a code is made up: it's printed in the window or log on each start until the owner exists, and written to `data\SETUP-CODE.txt` |
| `DEMO_HELLO` | `1` = run the sample module inside the Dashboard |

**Forgot the owner password?** If another owner exists, they can set a new one in **Settings → Staff**. If not, stop the Dashboard, rename `data\users.json` to `users-old.json`, start it again, and create the owner account again (staff accounts would need re-adding; module settings are kept).

## The shared look

Every page in the suite uses one stylesheet and one header script, both served by the Dashboard. They follow [DESIGN.md](https://github.com/MULLET156/TDC-Office-Plan/blob/main/DESIGN.md) and the pictures in `TDC-Office-Plan/brand/reference/`.

- **Header:** tinted in the module's own colour, with its icon chip and name, so you can tell where you are at a glance. On the right: **Settings**, your name, the light/dark button, **Lock** and **Log out**. A second row holds the page's own buttons.
- **Switching modules:** a **module bar** at the very top of the page (Home, Daysheet, Finder, Insurance, Voice, Numbers, Lab, Supply, Maint.), with a small count on a module that has something red or amber. Press **Ctrl + K** (⌘ + K on a Mac) or click the module name for **Go to**, a search over modules, their pages and your last 5 pages. **Alt + 1 … 9** jumps straight to a module; each module keeps its number, and the order (and so the numbers) is set for the whole office in **Settings → Modules → Order and shortcuts**. On phones, tap the module name for **Switch to…**. A module you've already used in this tab opens on the page you last had open.
- **Phones:** a slim header with the logo mark, and a tab bar at the bottom. Everything else is under **More**.
- **Colours:** each app has its own accent (Dashboard navy, Daysheet blue, Treatment Finder violet, and so on), set by `<body data-module="…">`. Status colours mean the same everywhere (red overdue/911, amber due soon, green done).
- **Dark mode:** follows the device. The sun/moon button switches it, and the choice is remembered on that device.
- **Fonts:** Archivo, Figtree and JetBrains Mono, served from `/shared/fonts/`. Nothing loads from outside sites.
- The sample module's **Design kit** page (`/m/hello/kit` with `DEMO_HELLO=1`) shows every piece with made-up data.

The suite's shared files `public/shared/tdc-shared.css` and `tdc-shared.js` are **exact copies** of `TDC-Office-Plan/brand/` (DESIGN.md §9). Never edit them here; copy them again from the plan repo when they change. The **Design check** on GitHub fails if they differ. `tdc.css` imports `tdc-shared.css`, and `shell.js` loads `tdc-shared.js`, so modules get both automatically.

`public/shared/tdc.css` is generated: change `scripts/build-css.js` (colours) or `scripts/tdc-css-components.css` (everything else), then run `node scripts/build-css.js`. A test fails if you forget.

## Counts from the Lab Tracker, Supply Room and Maintenance Tracker

These three apps run on their own sites, but they can show their counts on the Dashboard home page ("Late: 2", "To order: 10", "Overdue: 3"). They show counts only, never patient names. Each app needs a **tile token**: a long secret that only that app and the Dashboard know.

1. In the Dashboard: **Settings → Other apps**. Check each app's address, and tick who should see its counts.
2. Under **Tile tokens**, open the app and click **Make a new token**. Copy the token it shows (it is shown only once).
3. Put it in that app's server settings (its `config.php` on Hostinger) as `TILE_TOKEN`. Don't email or text it; copy and paste it.
4. Back in **Settings → Other apps**, each tile shows a green badge with its number, or the reason it isn't working ("Wrong token", "Tiles are turned off in the app").

If the app already has a token, paste it under **Or paste the token the app already has** instead. **Turn tiles off** removes the token from the Dashboard.

## For module builders

Read [examples/hello-module/README.md](examples/hello-module/README.md). It explains how to check the Dashboard's signature, serve a manifest and tiles, use the shared look, and how to run the contract checker:

```
node scripts\check-module.js http://127.0.0.1:3101 --env C:\path\to\your-module\.env
```

## Files

| Path | What |
|---|---|
| `server.js`, `start.cmd` | Start the Dashboard |
| `lib/` | The Dashboard's code |
| `public/shared/` | Shared look for every module (CSS, header script, logo) |
| `examples/hello-module/` | Sample module |
| `scripts/` | Test certificate, real certificate, contract checker |
| `docs/` | Certificate guide and the step-by-step TrueNAS guide (any Docker host: "Run it with Docker") |
| `test/` | Automatic tests (fake data only) |
| `data/`, `certs/`, `.env` | Your accounts, certificates and settings. Never uploaded to GitHub |

## License

Copyright © 2026 Ryan A. Millet. **All rights reserved.** The code is public so it can be read, but it may not be copied, changed, sold or used without written permission. See [LICENSE](LICENSE).
