# Dashboard on TrueNAS SCALE (the office server)

> **For a practice installing the whole suite:** follow [INSTALL.md](https://github.com/MULLET156/TDC-Office-Installer/blob/main/INSTALL.md) in TDC-Office-Installer instead (one YAML for every part). This page is for running the Dashboard on its own.

The Dental Dashboard is the **front door** of TDC Office in the office: staff open it in Chrome or Edge, log in, and reach every module through it. It runs on the TrueNAS box next to the gateway and the modules, and it updates itself from GitHub releases, just like the gateway ([opendental-claude docs/truenas.md](https://github.com/MULLET156/opendental-claude/blob/main/docs/truenas.md)).

```
Office browsers ──► Dashboard  https://<NAS address>:3443   ◄── Cloudflare Tunnel + Access (later)
                        │ 127.0.0.1 only
                   modules  daysheet :3101, numbers :3104 (finder :3102, voice :3103 later)
                        │ 127.0.0.1:8787
                   gateway ──► Open Dental
```

- **Port 3443.** TrueNAS's own web page uses 80 and 443, and 3443 isn't used by TrueNAS, the gateway (8787), the modules (3101–3104) or the common TrueNAS apps. To change it, change `PORT` in the app's YAML.
- The Dashboard **never talks to Open Dental** and needs no gateway key. Its `/health` says `"ok":true` and its version.
- It's the **only** part staff browsers reach. The modules and the gateway listen only on the NAS itself (`127.0.0.1`).
- **HTTPS** uses the office's own certificate for now (step 4): each PC, tablet and phone trusts it once. When toledodentalcare.com's DNS is at Cloudflare, it switches to a free Let's Encrypt certificate and that step goes away ([CERTIFICATE.md](CERTIFICATE.md)).

You need TrueNAS SCALE **24.10 (Electric Eel) or newer**, as for the gateway.

## 1. The data folder

The whole suite keeps its data in **one dataset**, `dental-office-suite`, with a folder for each part (TDC-Office-Plan PLAN.md, "The data folder"). The Daysheet, Practice Numbers and the gateway use the same dataset, so if you've already made it for one of them, skip to the folders.

In TrueNAS: **Datasets** → your pool → **Add Dataset**.
- Name: `dental-office-suite`
- Dataset Preset: **Apps**
- Encryption: **on**, type **Key** (keep the key somewhere safe, off the NAS)

Then make two folders in it for the Dashboard. In **System → Shell**, replacing `<pool>` with your pool's name (for example `tank`):

```sh
sudo mkdir -p /mnt/<pool>/dental-office-suite/dashboard /mnt/<pool>/dental-office-suite/module-settings
sudo chown -R 568:568 /mnt/<pool>/dental-office-suite/dashboard /mnt/<pool>/dental-office-suite/module-settings
```

- `dashboard` holds staff logins, settings and the office certificate (`/config` in the app).
- `module-settings` is where the Dashboard hands settings to the modules and the gateway: each module's secret, its on/off switch, the Open Dental key drop box and update requests (`/module-settings` in the app).

There's no `.env` to fill in.

## 2. Install the Dashboard app

In TrueNAS: **Apps → Discover Apps → ⋮ (top right) → Install via YAML**. Name it `tdc-dashboard`, and paste [`truenas/compose.yaml`](../truenas/compose.yaml) with `<pool>` on the two `volumes` lines replaced by your pool's name:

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
      OFFICE_NAMES: ""
      MODULE_SETTINGS_DIR: "/module-settings"
      UPDATE_HOUR: "3"
    volumes:
      - /mnt/<pool>/dental-office-suite/dashboard:/config
      - /mnt/<pool>/dental-office-suite/module-settings:/module-settings
```

Click **Save**. When the app shows **Running**, open its logs. You should see `starting Dashboard v…`, `office-certificate` and `TDC Dashboard … is running: https://this server's address:3443/`.

If TrueNAS says it can't download the image, the package on GitHub isn't public yet: **github.com/MULLET156?tab=packages → tdc-dental-dashboard → Package settings → Change visibility → Public**.

**`OFFICE_NAMES`** is optional. The certificate already covers the NAS's office address (like `192.168.1.20`) and its name (like `truenas` and `truenas.local`). If staff will use another name, list it here (comma-separated), then restart the app.

## 3. Check it

In **System → Shell**:

```sh
curl -k https://127.0.0.1:3443/health
```

You should see `"ok":true` and the version. (`-k` skips the certificate check, which is fine on the NAS itself.)

## 4. Trust the office certificate on each device

Do this once per PC, tablet and phone. Until you do, the browser shows a "Your connection is not private" warning.

On the device, open `https://<NAS address>:3443/office-ca.crt`. The first time, the browser warns: click **Advanced → Continue** (Chrome/Edge) or **Show Details → visit this website** (Safari). The file **Office-CA.crt** downloads. It's a public certificate, with no password or key in it.

- **Windows PC** (Chrome and Edge): double-click the file → **Install Certificate** → **Local Machine** → **Place all certificates in the following store** → **Browse** → **Trusted Root Certification Authorities** → **Next → Finish**. Or, in **Terminal (Admin)** in the Downloads folder: `certutil -addstore -f Root Office-CA.crt`.
- **Easiest for iPads and phones:** open **Settings → Status** (or the setup wizard's HTTPS step) on a computer, using the office address, and point the iPad's camera at the QR code there. It opens the link below.
- **iPhone / iPad:** open the link in **Safari** → **Allow**. Then **Settings → General → VPN & Device Management → Office local CA → Install**. Then **Settings → General → About → Certificate Trust Settings** → turn on **Office local CA**.
- **Android:** **Settings → Security (or Security & privacy) → More security settings → Encryption & credentials → Install a certificate → CA certificate** → **Install anyway** → pick the file.
- **Mac:** double-click the file → **Keychain Access** puts it in **login**. Double-click **Office local CA** → **Trust → When using this certificate: Always Trust**.

Close and reopen the browser, then open `https://<NAS address>:3443`. No warning means it worked.

The certificate authority is valid for 10 years. The NAS's own certificate renews itself every year, and when the NAS's address changes, without touching the devices again. Its private key never leaves `certs/` in your folder; don't copy that folder anywhere.

## 5. Create the owner account

Open **Apps → the Dashboard → Logs** in TrueNAS and find the line starting **First run**: it shows the setup code. It's shown on every start until the owner account exists, and stops working after that. (If you set `SETUP_CODE` in the YAML yourself, use that instead; it must be 8 characters or more.)

On an office PC, open `https://<NAS address>:3443`, enter that setup code, and create your owner account (name, login, password, optional PIN). Then add staff in **Settings → Staff**.

## 6. Connect the modules and apps

**Settings → Modules → Add a module** for each module running on the NAS:

| Module | Address | Secret |
|---|---|---|
| Daysheet (`daysheet`) | `http://127.0.0.1:3101` | the `MODULE_SECRET` from the Daysheet app's settings |
| Practice Numbers (`numbers`) | `http://127.0.0.1:3104` | the `MODULE_SECRET` from the Practice Numbers app's settings |
| Treatment Finder (`finder`), Voice Charting (`voice`) | `http://127.0.0.1:3102`, `http://127.0.0.1:3103` | later, when they're built |

Paste each secret straight from that app's settings into this page. Never put it in chat, email or GitHub.

**Settings → Other apps:** the Lab Tracker, Supply Room and Maintenance Tracker stay on Hostinger. Enter their addresses, then for each one click **Make a new token**, copy it once into that app's `TILE_TOKEN` setting, and choose who sees its tiles. The NAS needs internet access to reach them; the Dashboard asks them for tile counts from the server, never from a browser.

Each app keeps one `TILE_TOKEN`: pasting a new one replaces the old one.

## Backups

Make a **settings backup** in **Settings → Backup** after setup and whenever staff or keys change: one passphrase-locked file to keep on a USB stick or in Google Drive. If the server ever has to be rebuilt, install the Dashboard again and choose **Restore from a backup** on its first screen. TrueNAS should also take daily **snapshots** of the `dental-office-suite` dataset for everything else (the modules' saved lists and drafts). The install guide's BACKUP.md (TDC-Office-Installer) has the details.

## Updates

You don't do anything. Once a day at 3 am (`UPDATE_HOUR`), the Dashboard checks GitHub for a newer **regular release** of TDC-Dental-Dashboard. A release only exists after its tests pass. When it finds one:

1. It downloads it into `code/<version>` in your folder and checks it against the release's published checksums.
2. It makes sure the new version accepts your settings.
3. It switches over and confirms `/health` answers with the new version within a minute.
4. If anything fails, it goes back to the version that was working and never tries that version again. The app log says what happened.

Logins survive the switch, so nobody is logged out by an update.

You can also switch automatic updates off, update now, or roll back in **Settings → Updates** (owner only). To hold a version whatever the Settings page says, add `AUTO_UPDATE: "off"` to the app's YAML: Settings → Updates then shows **set in the install file**. To roll back by hand, set the image to a version, like `ghcr.io/mullet156/tdc-dental-dashboard:0.10.0`, with `AUTO_UPDATE: "off"`, and delete the `code` folder in `dental-office-suite/dashboard`.

## Using it from outside the office (later)

The gateway's guide has the steps (move DNS to Cloudflare, tunnel, Cloudflare Access sign-in). For the Dashboard, the tunnel's **Service URL** is `https://127.0.0.1:3443` with **No TLS Verify** on. Never point it at the gateway or a module port. Before the tunnel is turned on, the Dashboard gets an update so its login lockouts count each outside visitor separately; until then, leave `TRUST_PROXY` unset.

## Troubleshooting

| What you see | What to do |
|---|---|
| TrueNAS can't download the image | Make the GitHub package public (step 2). |
| App log: `port 3443 is already in use` | Another app uses 3443. Change `PORT` in the YAML (for example `3444`) and use that in the address. |
| App log: `could not make the office certificate` | The `dashboard` folder must belong to the apps user (568): run the `chown` line from step 1 again. |
| Browser warning on a device | That device doesn't trust the office certificate yet (step 4), or you typed a name the certificate doesn't cover (add it to `OFFICE_NAMES`, restart the app). |
| A module tile says "Not responding" | Check that the module's app is running and its address and secret in **Settings → Modules**. |
| An app tile says "Wrong token" | Make a new token in **Settings → Other apps** and paste it into that app's `TILE_TOKEN`. |
| App log: `update check failed` | Usually a temporary GitHub problem; it tries again the next day. The running version keeps working. |
