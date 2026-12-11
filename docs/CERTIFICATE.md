# The office HTTPS certificate (Let's Encrypt)

**When:** whenever the office wants a certificate every browser trusts without installing anything. Until then, the Dashboard on the TrueNAS box uses the office's own certificate (`OFFICE_CERT=on`, [truenas.md](truenas.md) step 4), which each device trusts once.

**Why:** browsers only allow the microphone (Voice Charting's office mic) on a secure `https://` page with a certificate they trust. A free **Let's Encrypt** certificate for a name like `office.example.com` needs nothing installed on staff devices.

## The easy way: Settings → Office address (Cloudflare)

Since Dashboard 0.25.0, this is done in the browser. You need a domain whose DNS is at **Cloudflare** (the free plan is fine). It can be the practice's main domain or a second one bought at Cloudflare just for this (Ryan's choice, 2026-12-05).

1. **Make a Cloudflare token** that can only edit that domain's DNS: dash.cloudflare.com → **My Profile** → **API Tokens** → **Create Token** → template **Edit zone DNS** → **Zone Resources: Specific zone**, your domain → **Continue to summary** → **Create Token**. Copy it (Cloudflare shows it once).
2. **Give the server a fixed office address**: a DHCP reservation in the router, e.g. `192.168.1.200` (see Step 1 below).
3. In the Dashboard: **Settings → Office address**. Fill in:
   - the name, e.g. `office.example.com`;
   - this server's office address (filled in for you when you opened the Dashboard by its address);
   - the token;
   - optionally an e-mail for Let's Encrypt notices.
   Then **Save and get the certificate**.
4. Wait 1 to 5 minutes; the page updates by itself. When it says **In use**, open `https://office.example.com:3443` on every device from now on.

What the Dashboard does:
- It keeps an **A record** (the name → the office address, DNS only, never proxied), so the name works only inside the office.
- It proves the domain to Let's Encrypt with a short-lived **TXT record** that it removes afterwards. The server is never opened to the internet.
- It renews by itself every day it has 30 days or fewer left, and switches to the new certificate without a restart.
- It keeps the token in `data/acme/cloudflare.token` (only the Dashboard can read it). It never shows the token again and never logs it.
- **Stop using it** goes back to the office certificate.

**Away from the office (Tailscale, Ryan 2026-12-11):** fill in the optional **Away address** (e.g. `remote.example.com`) and **this server's Tailscale address** (starts with `100.`, from Tailscale → Machines). The Dashboard adds a second A record (that name → the Tailscale address, DNS only) and gets **one certificate for both names**. At home or travelling, turn Tailscale on and open `https://remote.example.com:3443`. Only devices signed in to the practice's Tailscale can reach a `100.x` address, and it never clashes with a home network that also uses `192.168.1.x`. In the Tailscale access rules, allow only that address and port: `{"grants": [{"src": ["autogroup:member"], "dst": ["100.x.x.x"], "ip": ["tcp:3443"]}]}`. No subnet route is needed. Traffic is encrypted end to end between the device and the server; nothing passes through Cloudflare.

**Some routers refuse DNS answers that point to an office address** (called "DNS rebinding protection"). If `office.example.com` doesn't open inside the office but the IP address does, allow the domain in the router's DNS settings, or ask whoever manages the network.

---

The older ways below (acme-dns with GoDaddy, or the command-line helper) still work, but the Settings page above is the one to use.

## What you need

- The office server, with the Dashboard installed and working (the Installer will do this later).
- Access to GoDaddy's DNS settings for `toledodentalcare.com` (where the practice website's domain is managed).
- 20–40 minutes, mostly waiting for DNS.

## Step 1: Give the office server a fixed address on the office network

The name `office.toledodentalcare.com` will point to the server's address *inside* the office (something like `192.168.1.20`). That address must not change.

1. Find the server's current address: on the server, open **Command Prompt** and type `ipconfig`. Look for **IPv4 Address** (for example `192.168.1.20`).
2. In your office router's settings, make a **DHCP reservation** (sometimes called "static lease" or "reserved IP") for the server, using that address. If someone else manages the network, ask them to do this.

## Step 2: Point the name at the server (GoDaddy, one time)

1. Log in to GoDaddy → **My Products** → next to `toledodentalcare.com` choose **DNS**.
2. **Add New Record**:
   - **Type:** `A`
   - **Name:** `office`
   - **Value:** the server's office address from Step 1 (for example `192.168.1.20`)
   - **TTL:** 1 hour (or the default)
3. Save.

This address only works inside the office. From outside, the name leads nowhere useful, which is what we want.

> Some routers block DNS names that point to office-network addresses ("DNS rebinding protection"). If, after Step 6, office PCs say the site "can't be reached" but the server itself works, add `office.toledodentalcare.com` as an exception in the router's DNS settings (or tell me the router model and I'll find the setting).

## Step 3: Fill in the Dashboard's settings

On the server, open the Dashboard folder and edit `.env` (Notepad is fine). Set:

```
ACME_DOMAIN=office.toledodentalcare.com
ACME_EMAIL=your email (Let's Encrypt only uses it to warn about problems)
```

## Step 4: Sign up with acme-dns and add the second record (one time)

1. On the server, open **Command Prompt** in the Dashboard folder and run:
   ```
   node scripts\get-cert.js setup
   ```
   It signs up with acme-dns, saves the login in `data\acme\acme-dns.json` (keep that file private), and shows a record like this:
   ```
   Type:  CNAME
   Name:  _acme-challenge.office
   Value: 3f1c9a2e-....auth.acme-dns.io
   ```
2. In GoDaddy DNS, **Add New Record** with exactly that **Type**, **Name** and **Value**. Save.
3. Wait 10–30 minutes, then check it:
   ```
   node scripts\get-cert.js check
   ```
   It should say **"The DNS record is in place."** If not, wait a bit longer and try again.

## Step 5: Practice run, then the real certificate

1. Practice run against Let's Encrypt's test server (doesn't count against any limits):
   ```
   node scripts\get-cert.js issue --staging
   ```
   It should end with **"The practice run worked."**
2. The real one:
   ```
   node scripts\get-cert.js issue
   ```
   It saves `certs\office-cert.pem` and `certs\office-key.pem` and tells you two lines to put in `.env`:
   ```
   TLS_CERT=certs/office-cert.pem
   TLS_KEY=certs/office-key.pem
   ```

## Step 6: Switch the Dashboard to the real certificate

In `.env`, also set:

```
PUBLIC_URL=https://office.toledodentalcare.com
```

and set `OFFICE_CERT` to `"off"` in the app's YAML on TrueNAS (the port stays 3443). Restart the Dashboard. Staff then use `https://office.toledodentalcare.com:3443` with no certificate to trust on their devices.

From an operatory PC, open `https://office.toledodentalcare.com`. You should see the login page with a normal padlock and no warning.

## Renewal

Nothing to do. While `ACME_DOMAIN` is set, the Dashboard checks once a day. When fewer than 30 days are left, it gets a new certificate through acme-dns and switches to it without a restart. Each attempt is written to its log as `certificate-renewed` or `certificate-renewal-failed`.

## If something goes wrong

| What you see | What to do |
|---|---|
| `The DNS record is not visible yet` | Wait 30 minutes and run `check` again. Make sure the Name is `_acme-challenge.office` (GoDaddy adds `.toledodentalcare.com` itself). |
| `Let's Encrypt refused: ...` | Run `check`. If it passes, try `issue --staging` again; send me the message if it repeats. |
| Browser warning on office PCs | `.env` still points at `certs/dev-cert.pem`. Use the `TLS_CERT`/`TLS_KEY` lines from Step 5 and restart. |
| Office PCs can't reach the site | Check the `A` record (Step 2) and the router note under Step 2. |

**Without acme-dns:** `node scripts\get-cert.js issue --manual` asks you to add a `TXT` record by hand instead. That works, but you would have to repeat it every 60–90 days, so it's only for a first try.
