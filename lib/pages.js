'use strict';
// The Dashboard's own pages, rendered on the server. No inline scripts
// (the Content-Security-Policy blocks them); page scripts live in public/js.
const { esc } = require('./http-util');
const { ROLES } = require('./users');

const ROLE_LABELS = { owner: 'Owner', admin: 'Admin', doctor: 'Doctor', hygienist: 'Hygienist', assistant: 'Assistant', front: 'Front desk' };

// The practice name from the setup wizard (page titles); the TDC name until set.
// #40: a fresh install is "Dental Office Suite"; the practice's name once set in Settings → Office.
let BRAND = 'Dental Office Suite';
function setBrand(name) { BRAND = String(name || '').trim() || 'Dental Office Suite'; }

function layout({ title, body, shell = true, scripts = [], module = 'dashboard', pageKind = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} · ${esc(BRAND)}</title>
<link rel="icon" href="/shared/icon-64.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Office">
<meta name="theme-color" content="#23333D">
<link rel="preload" href="/shared/fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/shared/tdc.css">
<script src="/shared/shell.js" defer></script>
${scripts.map((s) => `<script src="${esc(s)}" defer></script>`).join('\n')}
</head>
<body data-module="${esc(module)}"${pageKind ? ` data-page-kind="${esc(pageKind)}"` : ''}${shell ? '' : ' data-shell="none"'}>
${body}
</body>
</html>`;
}

function msg(flash) {
  if (!flash) return '';
  const kind = flash.kind === 'error' ? 'error' : flash.kind === 'info' ? 'info' : 'ok';
  return `<div class="tdc-msg tdc-msg-${kind}" role="${kind === 'error' ? 'alert' : 'status'}">${esc(flash.text)}</div>`;
}

const logoBlock = (sub) => `<div class="tdc-login-logo"><img src="/shared/logo-stacked.png" data-src-light="/shared/logo-stacked.png" data-src-dark="/shared/logo-horizontal-dark.png" alt="${esc(BRAND)}"><div class="tdc-muted">${esc(sub)}</div></div>`;

function narrow(title, inner) {
  return layout({ title, shell: false, body: `<main class="tdc-narrow">${inner}</main>` });
}

function rolesChecks(selected = [], { allowOwner = true, prefix = 'roles' } = {}) {
  return `<fieldset><legend>Roles</legend>${ROLES.map((r) => {
    const dis = !allowOwner && r === 'owner';
    return `<label class="tdc-check"><input type="checkbox" name="${prefix}" value="${r}"${selected.includes(r) ? ' checked' : ''}${dis ? ' disabled' : ''}> ${ROLE_LABELS[r]}</label>`;
  }).join('')}</fieldset>`;
}

// ---------- Login, setup, lock ----------

function setupPage({ flash, values = {}, needsCode, codeWhere, restoreError = '' }) {
  return narrow('Welcome', `${logoBlock('Office Dashboard — first-time setup')}
<p class="tdc-muted">Start fresh with a new owner account, or restore staff, settings and keys from a settings backup.</p>
<div class="tdc-card">
<details${restoreError ? ' open' : ''}>
<summary><strong>Restore from a backup</strong></summary>
${restoreError ? msg({ kind: 'error', text: restoreError }) : ''}
<p class="tdc-muted">Brings back the staff logins, settings, module switches, keys and the office certificate from a <code>.tdcbak</code> file made in Settings → Backup. Saved lists and drafts in the modules aren't in it.</p>
<form class="tdc-form" method="post" action="/setup/restore" enctype="multipart/form-data" autocomplete="off">
${needsCode ? `<label>Setup code <span class="tdc-hint">${esc(codeWhere)}</span><input name="code" required autocomplete="off"></label>` : ''}
<label>Backup file<input type="file" name="backup" accept=".tdcbak,application/json" required></label>
<label>Passphrase <span class="tdc-hint">The one typed when the backup was made</span><input type="password" name="passphrase" required autocomplete="off"></label>
<button class="tdc-btn tdc-btn-primary" type="submit">Restore</button>
</form>
</details>
</div>
<div class="tdc-card">
<h1>Start fresh: create the owner account</h1>
<p class="tdc-muted">This is the first account. The owner can add other staff later in Settings.</p>
${msg(flash)}
<form class="tdc-form" method="post" action="/setup" autocomplete="off">
${needsCode ? `<label>Setup code <span class="tdc-hint">${esc(codeWhere)}</span><input name="code" required autocomplete="off"></label>` : ''}
<label>Your name <span class="tdc-hint">As staff should see it, for example "Dr. Ryan Millet"</span><input name="name" required maxlength="80" value="${esc(values.name)}"></label>
<label>Login name <span class="tdc-hint">Lowercase, no spaces, for example "ryan"</span><input name="username" required maxlength="32" autocapitalize="none" value="${esc(values.username)}"></label>
<label>Password <span class="tdc-hint">At least 10 characters</span><input type="password" name="password" required minlength="10" autocomplete="new-password"></label>
<label>Password again<input type="password" name="password2" required minlength="10" autocomplete="new-password"></label>
<label>PIN (optional) <span class="tdc-hint">4–6 digits, to quickly unlock a shared tablet</span><input type="password" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"></label>
<button class="tdc-btn tdc-btn-primary" type="submit">Create owner account</button>
</form>
</div>`);
}

function restoredPage({ staff, gateway, shared, gatewayIncluded, odDiffers = null }) {
  return narrow('Restored', `${logoBlock('Office Dashboard')}
<div class="tdc-card">
<h1>Restored from the backup</h1>
${msg({ kind: 'ok', text: `${staff} staff login${staff === 1 ? '' : 's'}, the settings and the office certificate are back. Everyone logs in with their usual login and password.` })}
${odDiffers ? msg({ kind: 'info', text: odDiffers.madeOn === 'demo'
    ? 'This backup was made while the suite used the demo database, and this office is now connected to its own Open Dental. After logging in, check Settings → Connections shows the Open Dental you expect.'
    : 'This backup was made while the suite was connected to a real Open Dental, and this setup is on the demo database now. After logging in, check Settings → Connections shows the Open Dental you expect.' }) : ''}
<ul>
${shared ? '<li>Module switches and keys are back. Each module gets a fresh secret within 30 seconds, and the gateway gives each module that\'s on a fresh key.</li>' : ''}
${gateway ? '<li>The gateway is restoring its own settings and the Open Dental keys now. <strong>Settings → Status</strong> shows its result and the Open Dental light in a minute.</li>' : gatewayIncluded ? '<li>The backup has the gateway\'s settings, but this Dashboard isn\'t connected to a gateway (no shared folder), so they weren\'t restored.</li>' : '<li>This backup has no gateway part; enter the Open Dental keys in Settings → Connections.</li>'}
<li>Saved lists and drafts in the modules aren't in a settings backup; they come back only from a copy of the data folder.</li>
</ul>
<p><a class="tdc-btn tdc-btn-primary" href="/login">Log in</a></p>
</div>`);
}

function loginPage({ flash, next, username = '' }) {
  return narrow('Log in', `${logoBlock('Office Dashboard')}
<div class="tdc-card">
<h1>Log in</h1>
${msg(flash)}
<form class="tdc-form" method="post" action="/login">
<input type="hidden" name="next" value="${esc(next)}">
<label>Login name<input name="username" required autocapitalize="none" autocomplete="username" value="${esc(username)}" autofocus></label>
<label>Password<input type="password" name="password" required autocomplete="current-password"></label>
<button class="tdc-btn tdc-btn-primary" type="submit">Log in</button>
</form>
</div>`);
}

function lockPage({ flash, name, next, hasPin }) {
  return narrow('Locked', `${logoBlock('This screen is locked')}
<div class="tdc-card">
<h1>${esc(name)}</h1>
${msg(flash)}
${hasPin ? `<form class="tdc-form" method="post" action="/unlock">
<input type="hidden" name="next" value="${esc(next)}">
<label>Enter your PIN to unlock<input class="tdc-pin" type="password" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" required autocomplete="off" autofocus></label>
<button class="tdc-btn tdc-btn-primary" type="submit">Unlock</button>
</form>` : '<p>Please log in again.</p>'}
<form method="post" action="/logout" style="margin-top:14px">
<button class="tdc-btn" type="submit">Not ${esc(name)}? Log out</button>
</form>
</div>`);
}

// ---------- Home ----------

function homePage({ name, flash, setupLeft = [], backupWarn = '' }) {
  // Layout: brand/reference/7-desktop-dashboard.png (TDC-Office-Plan).
  return layout({
    title: 'Home', scripts: ['/js/home.js'],
    body: `<main class="tdc-main">
${msg(flash)}
${backupWarn ? `<div class="tdc-callout" data-status="warn" role="status" data-backup-warn><span data-icon="alert"></span><div><strong>Settings backup</strong>${esc(backupWarn)} <a href="/settings/backup">Make a backup</a></div></div>` : ''}
${setupLeft.length ? `<div class="tdc-msg tdc-msg-info"><strong>Finish setting up ${esc(BRAND)}:</strong> ${setupLeft.length} step${setupLeft.length > 1 ? 's' : ''} left (${setupLeft.map((s) => esc(WIZARD_LABEL[s] || s)).join(', ')}). <a href="/settings/wizard">Continue the setup wizard</a></div>` : ''}
<h1 class="tdc-visually-hidden">Home — hello, ${esc(name)}</h1>
<p class="tdc-startline" id="startline" hidden></p>
<div id="callout" aria-live="polite"></div>
<section id="tiles-section" hidden>
<h2 class="tdc-section-title">Today</h2>
<div class="tdc-grid tdc-home-grid" id="tiles" aria-live="polite"></div>
<div class="tdc-allclear" id="allclear" role="status" hidden></div>
<div class="tdc-home-tools" id="home-tools" hidden></div>
</section>
<section id="links-section" hidden>
<h2 class="tdc-section-title">Office apps</h2>
<div class="tdc-links" id="links"></div>
</section>
<section id="planned-section" hidden>
<h2 class="tdc-section-title">Coming next</h2>
<div class="tdc-planned" id="planned"></div>
</section>
<div class="tdc-empty" id="no-tiles" hidden><p>Nothing set up yet</p>An owner or admin can add modules in Settings → Modules and links in Settings → Other apps.</div>
</main>`,
  });
}

// ---------- Account ----------

function accountPage({ user, flash }) {
  return layout({
    title: 'My account',
    body: `<main class="tdc-main" style="max-width:640px">
<header class="tdc-pagehead"><h2><span data-icon="user"></span>My account</h2></header>
${msg(flash)}
<div class="tdc-card">
<p><strong>${esc(user.name)}</strong> · login name <code>${esc(user.username)}</code><br>
<span class="tdc-muted">Roles: ${user.roles.map((r) => ROLE_LABELS[r]).join(', ')}</span></p>
</div>
<div class="tdc-card">
<h2>Change password</h2>
<form class="tdc-form" method="post" action="/account/password">
<label>Current password<input type="password" name="current" required autocomplete="current-password"></label>
<label>New password <span class="tdc-hint">At least 10 characters</span><input type="password" name="password" required minlength="10" autocomplete="new-password"></label>
<label>New password again<input type="password" name="password2" required minlength="10" autocomplete="new-password"></label>
<button class="tdc-btn tdc-btn-primary" type="submit">Change password</button>
</form>
</div>
<div class="tdc-card">
<h2>Quick-unlock PIN</h2>
<p class="tdc-muted">${user.pinHash ? 'You have a PIN. ' : 'You have no PIN. '}With a PIN, a shared tablet locks after a few idle minutes (or when you tap Lock) and you unlock it with your PIN instead of logging in again.</p>
<form class="tdc-form" method="post" action="/account/pin">
<label>Current password<input type="password" name="current" required autocomplete="current-password"></label>
<label>New PIN <span class="tdc-hint">4–6 digits. Leave empty to remove your PIN.</span><input type="password" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"></label>
<button class="tdc-btn tdc-btn-primary" type="submit">Save PIN</button>
</form>
</div>
</main>`,
  });
}

// ---------- Settings ----------

// DESIGN.md §5 "Settings and other pages with many tabs" (#105): four groups.
const SETTINGS_GROUPS = [
  ['Practice', [['office', 'Office', 'calendar'], ['providers', 'Providers', 'user'], ['staff', 'Staff', 'user'], ['sessions', 'Login times', 'clock']]],
  ['Connections', [['connections', 'Connections', 'link']]],
  ['Modules', [['modules', 'Modules', 'grid'], ['links', 'Other apps', 'link'], ['tiles', 'Tiles', 'list']]],
  ['System', [['status', 'Status', 'pulse'], ['address', 'Office address', 'link'], ['updates', 'Updates', 'down'], ['backup', 'Backup', 'lock'], ['history', 'History', 'history']]],
];
const TABS = SETTINGS_GROUPS.flatMap(([, tabs]) => tabs.map(([id, label]) => [id, label]));

// Sub-pages have no pill row (Dashboard #52): "‹ Settings" goes back to the tiles.

function settingsLayout(tab, inner, flash) {
  const label = TABS.find(([id]) => id === tab)?.[1] || 'Settings';
  return layout({
    title: `${label} · Settings`, pageKind: 'setup', // DESIGN.md: Setup pages take the Setup grey
    body: `<main class="tdc-main">
<header class="tdc-pagehead"><h2><a class="tdc-back" href="/settings">‹ Settings</a><span data-icon="settings"></span><span class="tdc-settings-title">Settings</span><span class="tdc-settings-here">${esc(label)}</span></h2></header>
${msg(flash)}
${inner}
</main>`,
  });
}

// /settings: the list page (on phones, instead of the pills). status: { tabId: 'one line' }.
// Settings home (Dashboard #52, Ryan's canvas, 2026-12-01): tiles in four groups. Each tile
// says what the section is for and shows one status badge; "Things need you" sits above.
const SETTINGS_TILES = [
  ['Practice', [
    ['office', '/settings/office', 'Office', 'home', 'Name, logo, clinic days, closed dates, time zone.'],
    ['staff', '/settings/staff', 'Staff', 'user', 'Who can log in, and what each person can open.'],
    ['providers', '/settings/providers', 'Providers', 'user', 'Doctors and hygienists, and their colours on schedules.'],
    ['sessions', '/settings/sessions', 'Login times', 'clock', 'How long a login lasts, and when the screen locks.'],
  ]],
  ['Connections', [
    ['opendental', '/settings/connections#od', 'Open Dental', 'database', 'Which database the suite reads and writes.'],
    ['ai', '/settings/connections#ai', 'AI', 'spark', 'Claude, OpenAI or Gemini: drafts notes, reads cards, booklets and product pages.'],
    ['scrapers', '/settings/connections#scrapers', 'Web page services', 'search', 'Read supplier product pages that turn servers away.'],
    ['quickbooks', '/settings/connections#quickbooks', 'QuickBooks Online', 'chart', 'The practice\'s books, read-only, for overhead and profit in Practice Numbers.'],
    ['links', '/settings/links', 'Other apps', 'link', 'Tiles from the Lab Tracker, Supply Room and Maintenance Tracker.'],
  ]],
  ['Modules', [
    ['modules', '/settings/modules', 'Modules', 'grid', 'Turn each part of the suite on or off.'],
    ['tiles', '/settings/tiles', 'Home tiles', 'list', 'Which tiles show on the home page.'],
  ]],
  ['System', [
    ['status', '/settings/status', 'Status', 'pulse', 'Is every part running.'],
    ['address', '/settings/address', 'Office address', 'link', 'Your own web address for the Dashboard, with a certificate every device already trusts.'],
    ['updates', '/settings/updates', 'Updates', 'refresh', 'Nightly updates. Pause, pin or roll back.'],
    ['backup', '/settings/backup', 'Backup', 'box', 'Save the settings, keys and staff to a file.'],
    ['history', '/settings/history', 'History', 'history', 'Every settings change: who and when.'],
    ['wizard', '/settings/wizard', 'Setup wizard', 'check', 'Walk through first-time setup again.'],
  ]],
];
// DESIGN.md §5 "Settings" (#256): the status badge is a dot and a few words.
const sbadge = ([text, kind]) => `<span class="tdc-sbadge" data-status="${esc(kind || 'new')}">${esc(text)}</span>`;
const ALERT_SVG = '<svg class="tdc-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>';

function settingsIndexPage({ badges = {}, needs = [], flash, apps = [] }) {
  const worst = needs.some((n) => n.kind === 'alert') ? 'alert' : 'warn';
  const banner = needs.length ? `<div class="tdc-needs" data-status="${worst}" role="status">${ALERT_SVG}<div><strong>${needs.length === 1 ? '1 thing needs you' : `${needs.length} things need you`}</strong>
<div class="tdc-needs-list">${needs.map((n) => esc(n.text)).join(' · ')}</div></div><a href="${esc(needs[0].href)}">${needs.length === 1 ? 'Fix it' : 'Fix the first one'}</a></div>` : '';
  const appsGroup = apps.length ? `<section class="tdc-set-group" aria-labelledby="sg-apps">
<h3 class="tdc-gh" data-nofold id="sg-apps"><span>Apps</span></h3>
<div class="tdc-settiles">
${apps.map((a) => `<a class="tdc-settile" href="${esc(a.href)}" data-tile="app-${esc(a.id)}" data-module="${esc(a.id)}"><span class="tdc-settile-head"><span data-icon="${esc(a.icon)}"></span>${esc(a.name)}</span><span class="tdc-settile-desc">${esc(a.description || `Settings for ${a.name} only.`)}</span>${sbadge([`${a.name} settings`, 'info'])}</a>`).join('\n')}
</div>
</section>` : '';
  return layout({
    title: 'Settings', pageKind: 'setup',
    body: `<main class="tdc-main">
<header class="tdc-pagehead"><h2><span data-icon="settings"></span>Settings</h2></header>
<p class="tdc-muted">Each tile says what it's for and how it stands right now. Anything that needs you is listed first.</p>
${msg(flash)}
${banner}
${SETTINGS_TILES.map(([group, tiles]) => `<section class="tdc-set-group" aria-labelledby="sg-${esc(group.toLowerCase())}">
<h3 class="tdc-gh" data-nofold id="sg-${esc(group.toLowerCase())}"><span>${esc(group)}</span></h3>
<div class="tdc-settiles">
${tiles.map(([id, href, label, icon, what]) => `<a class="tdc-settile" href="${href}" data-tile="${id}"><span class="tdc-settile-head"><span data-icon="${icon}"></span>${esc(label)}</span><span class="tdc-settile-desc">${esc(what)}</span>${badges[id] ? sbadge(badges[id]) : ''}</a>`).join('\n')}
</div>
</section>${group === 'Modules' ? `\n${appsGroup}` : ''}`).join('\n')}
</main>`,
  });
}

function staffPage({ users, me, lockouts, flash }) {
  const meIsOwner = me.roles.includes('owner');
  const rows = users.map((u) => {
    const editable = meIsOwner || !u.roles.includes('owner');
    const locked = lockouts.find((l) => l.key === `user:${u.username}`);
    return `<details class="tdc-card">
<summary>${esc(u.name)} <span class="tdc-muted">(${esc(u.username)})</span>
${u.roles.map((r) => `<span class="tdc-badge">${ROLE_LABELS[r]}</span>`).join(' ')}
${u.disabled ? '<span class="tdc-badge-alert">Turned off</span>' : ''}
${u.pinHash ? '<span class="tdc-badge-ok">PIN</span>' : ''}
${locked ? `<span class="tdc-badge-warn">Locked out ${locked.minutesLeft} min</span>` : ''}</summary>
${editable ? `
<form class="tdc-form" method="post" action="/settings/staff/${esc(u.username)}">
<label>Display name<input name="name" required maxlength="80" value="${esc(u.name)}"></label>
${rolesChecks(u.roles, { allowOwner: meIsOwner })}
<label class="tdc-check"><input type="checkbox" name="disabled" value="1"${u.disabled ? ' checked' : ''}> Turned off (can't log in)</label>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save</button></div>
</form>
<hr>
<form class="tdc-form tdc-inline" method="post" action="/settings/staff/${esc(u.username)}/password">
<label>New password <span class="tdc-hint">Give it to them; they can change it under My account</span><input type="password" name="password" minlength="10" required autocomplete="new-password"></label>
<button class="tdc-btn" type="submit">Set password</button>
</form>
<form class="tdc-form tdc-inline" method="post" action="/settings/staff/${esc(u.username)}/pin">
<label>New PIN <span class="tdc-hint">4–6 digits; empty removes it</span><input type="password" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"></label>
<button class="tdc-btn" type="submit">Set PIN</button>
</form>
<div class="tdc-btn-row" style="margin-top:12px">
${locked ? `<form method="post" action="/settings/staff/${esc(u.username)}/unblock"><button class="tdc-btn" type="submit">Clear lockout</button></form>` : ''}
${u.username !== me.username ? `<form method="post" action="/settings/staff/${esc(u.username)}/delete"><button class="tdc-btn tdc-btn-danger" type="submit">Delete account</button></form>` : ''}
</div>` : '<p class="tdc-muted">Only an owner can change an owner account.</p>'}
</details>`;
  }).join('\n');

  return settingsLayout('staff', `
<div class="tdc-card">
<h2>Add a staff member</h2>
<form class="tdc-form" method="post" action="/settings/staff/add" autocomplete="off">
<div class="tdc-inline">
<label>Display name<input name="name" required maxlength="80"></label>
<label>Login name <span class="tdc-hint">lowercase, no spaces</span><input name="username" required maxlength="32" autocapitalize="none"></label>
</div>
${rolesChecks([], { allowOwner: meIsOwner })}
<div class="tdc-inline">
<label>Starting password <span class="tdc-hint">at least 10 characters</span><input type="password" name="password" required minlength="10" autocomplete="new-password"></label>
<label>PIN (optional)<input type="password" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"></label>
</div>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Add staff member</button></div>
</form>
</div>
<h2 class="tdc-section-title">Staff (${users.length}) — tap a name to change it</h2>
${rows}`, flash);
}

function modulesPage({ modules, flash, newSecret, shared = false, known = {}, ready = {}, order = [] }) {
  // DESIGN.md §5 (Ryan, 2026-12-02): the office's module order and fixed Alt shortcuts.
  const chip = (id, icon) => `<span class="tdc-modchip tdc-modchip-sm" data-module="${esc(id)}" aria-hidden="true"><span data-icon="${esc(icon)}"></span></span>`;
  const orderCard = order.length ? `<section class="tdc-card" id="order">
<h2>Order and shortcuts</h2>
<p class="tdc-muted">The module bar, Go to and the phone's Switch to… list use this order for everyone in the office, and it sets each module's <strong>Alt</strong> shortcut. Home is always first and Alt + 1. A module that's off keeps its place.</p>
<ol class="tdc-order">
<li><span class="tdc-order-name">${chip('dashboard', 'home')}Home</span><kbd>Alt + 1</kbd><span class="tdc-order-btns"></span></li>
${order.map((o, i) => `<li data-order="${esc(o.id)}"><span class="tdc-order-name">${chip(o.id, o.icon)}${esc(o.name)}${o.state ? ` <span class="tdc-muted">${esc(o.state)}</span>` : ''}</span>${i + 2 <= 9 ? `<kbd>Alt + ${i + 2}</kbd>` : '<span class="tdc-muted">No shortcut</span>'}
<form class="tdc-order-btns" method="post" action="/settings/modules/order"><input type="hidden" name="id" value="${esc(o.id)}"><button class="tdc-btn" type="submit" name="move" value="up" aria-label="Move ${esc(o.name)} up"${i === 0 ? ' disabled' : ''}>Move up</button><button class="tdc-btn" type="submit" name="move" value="down" aria-label="Move ${esc(o.name)} down"${i === order.length - 1 ? ' disabled' : ''}>Move down</button></form></li>`).join('\n')}
</ol>
<form method="post" action="/settings/modules/order"><input type="hidden" name="move" value="reset"><button class="tdc-btn" type="submit">Reset to the standard order</button></form>
</section>` : '';
  const example = 'http://127.0.0.1:3101';
  const secretBox = newSecret ? `<div class="tdc-card" style="border-color:var(--tdc-primary)">
<h2>New secret for “${esc(newSecret.id)}”</h2>
<p>Copy this into that module's <code>.env</code> file as <code>MODULE_SECRET=</code>, then restart the module. <strong>It is shown only this once.</strong></p>
<div class="tdc-secret">${esc(newSecret.secret)}</div>
</div>` : '';
  // #39: the on/off switch sits on the module's row, not inside the folded settings.
  const switchBtn = (m) => (m.builtIn ? '' : `<form class="tdc-mod-switch" method="post" action="/settings/modules/${esc(m.id)}/switch"><input type="hidden" name="on" value="${m.enabled === false ? '1' : '0'}"><button class="tdc-btn${m.enabled === false ? ' tdc-btn-primary' : ''}" type="submit" aria-label="${m.enabled === false ? 'Turn on' : 'Turn off'} ${esc(m.name)}">${m.enabled === false ? 'Turn on' : 'Turn off'}</button></form>`);
  const rows = modules.map((m) => `<div class="tdc-card tdc-mod">
<div class="tdc-mod-row"><div class="tdc-mod-title"><strong>${esc(m.name)}</strong> <span class="tdc-muted">/m/${esc(m.id)}</span>
${m.enabled === false ? '' : m.health ? `<span class="tdc-badge-ok">Running v${esc(m.health.version || '?')}</span>` : '<span class="tdc-badge-alert">Not responding</span>'}
${m.manifestError && m.health ? `<span class="tdc-badge-warn">${esc(m.manifestError)}</span>` : ''}
${m.enabled === false ? `<span class="tdc-badge-warn">${shared ? 'Off' : 'Hidden'}</span>` : ''}
${m.secret ? '' : '<span class="tdc-badge-warn">No secret</span>'}
${m.files && m.enabled !== false && m.opendental !== 'none' && !m.files.gatewayKey ? '<span class="tdc-badge-warn" data-tdc-pending>Waiting for its gateway key</span>' : ''}
${m.opendental === 'none' ? '<span class="tdc-badge">No Open Dental</span>' : ''}
${m.builtIn ? '<span class="tdc-badge">Built-in demo</span>' : ''}</div>
${switchBtn(m)}</div>
<details><summary>Settings</summary>
${m.builtIn ? '<p class="tdc-muted">This sample module runs inside the Dashboard because DEMO_HELLO=1 is set. Remove that setting to hide it.</p>' : `
<form class="tdc-form" method="post" action="/settings/modules/${esc(m.id)}">
<label>Name<input name="name" maxlength="60" value="${esc(m.name)}"></label>
<label>Address <span class="tdc-hint">for example ${esc(example)}</span><input type="url" name="baseUrl" required value="${esc(m.baseUrl)}"></label>
${shared ? '' : `<label>Secret <span class="tdc-hint">Leave empty to keep the current one. Must match MODULE_SECRET in the module's .env.</span><input type="password" name="secret" autocomplete="off"></label>`}
<label class="tdc-check"><input type="checkbox" name="enabled" value="1"${m.enabled !== false ? ' checked' : ''}> ${shared ? 'On: show this module and give it its gateway key' : 'Show this module'}</label>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save</button></div>
</form>
<div class="tdc-btn-row" style="margin-top:12px">
<form method="post" action="/settings/modules/${esc(m.id)}/secret"><button class="tdc-btn" type="submit">Make a new secret</button></form>
<form method="post" action="/settings/modules/${esc(m.id)}/delete"><button class="tdc-btn tdc-btn-danger" type="submit">Remove module</button></form>
</div>
${m.files ? `<h3 style="margin-top:20px">Settings file</h3>
<p class="tdc-muted">Written by the Dashboard to the shared folder; the module reads it within 30 seconds. Its values are never shown.
${m.files.secret ? '<span class="tdc-badge-ok">Secret set</span>' : '<span class="tdc-badge-warn">No secret</span>'}
${m.files.gatewayKey ? '<span class="tdc-badge-ok">Gateway key set</span>' : '<span class="tdc-badge">No gateway key</span>'}</p>
${m.opendental === 'none' ? '<p class="tdc-muted">This module doesn\'t use Open Dental, so it needs no gateway key.</p>' : `<p class="tdc-muted">In the one-file install the gateway fills in the gateway key by itself when the module is on. Paste one here only if the gateway runs on another machine.</p>
<form class="tdc-form tdc-inline" method="post" action="/settings/modules/${esc(m.id)}/gateway-key" autocomplete="off">
<label>Gateway key<input type="password" name="gatewayKey" autocomplete="off"></label>
<button class="tdc-btn" type="submit">Save gateway key</button>
</form>
${m.files.gatewayKey ? `<form method="post" action="/settings/modules/${esc(m.id)}/gateway-key-clear" style="margin-top:8px"><button class="tdc-btn tdc-btn-danger" type="submit">Remove gateway key</button></form>` : ''}`}` : ''}`}
</details>
</div>`).join('\n');
  // The suite's own modules not added yet: Add, or "Coming soon" until installed (#39).
  const notAdded = Object.entries(known).filter(([id]) => !modules.some((m) => m.id === id));
  const suite = notAdded.length ? `<div class="tdc-card">
<h2>Suite modules</h2>
${notAdded.map(([id, k]) => `<div class="tdc-mod-row${ready[id] === false ? ' tdc-soon' : ''}" data-module="${esc(id)}"><div class="tdc-mod-title"><strong>${esc(k.name)}</strong>${k.opendental === 'none' ? ' <span class="tdc-muted">(no Open Dental)</span>' : ''}${ready[id] === false ? ' <span class="tdc-badge">Coming soon</span>' : ''}</div>
${ready[id] === false ? '' : `<form class="tdc-mod-switch" method="post" action="/settings/modules/add"><input type="hidden" name="id" value="${esc(id)}"><button class="tdc-btn tdc-btn-primary" type="submit" aria-label="Add ${esc(k.name)}">Add</button></form>`}</div>`).join('\n')}
${notAdded.some(([id]) => ready[id] === false) ? '<p class="tdc-muted">"Coming soon" modules aren\'t installed on this server yet. They can be added once they are.</p>' : ''}
</div>` : '';

  return settingsLayout('modules', `${orderCard}
${secretBox}
<h2 class="tdc-section-title">Modules (${modules.length})</h2>
${rows || '<p class="tdc-muted">None yet.</p>'}
${suite}
<details class="tdc-card">
<summary>Add another module by hand</summary>
<p class="tdc-muted">Modules run on this server. Use http://127.0.0.1 and the module's port (Daysheet 3101, Treatment Finder 3102, Voice Charting 3103, Practice Numbers 3104, Lab Tracker 3105, Supply Room 3106, Maintenance Tracker 3107, Insurance 3108). A module on another machine on the internet needs an https:// address.</p>
<form class="tdc-form" method="post" action="/settings/modules/add" autocomplete="off">
<div class="tdc-inline">
<label>Module id <span class="tdc-hint">short, lowercase, e.g. daysheet</span><input name="id" required maxlength="31" autocapitalize="none"></label>
<label>Name<input name="name" maxlength="60" placeholder="Dental Daysheet"></label>
</div>
<label>Address <span class="tdc-hint">Leave empty for daysheet, finder, voice, numbers, lab, supply, maintenance or insurance: the Dashboard fills it in.</span><input type="url" name="baseUrl" placeholder="${esc(example)}"></label>
${shared ? '<p class="tdc-muted">The Dashboard makes the module\'s secret and writes it to the module\'s settings file. Nothing to copy.</p>' : '<label>Secret <span class="tdc-hint">Leave empty and the Dashboard makes one for you to copy into the module\'s .env</span><input type="password" name="secret" autocomplete="off"></label>'}
<div><button class="tdc-btn tdc-btn-primary" type="submit">Add module</button></div>
</form>
</details>`, flash);
}

function linksPage({ apps, flash, newToken, replaced = [] }) {
  const tokenBox = newToken ? `<div class="tdc-card" style="border-color:var(--tdc-accent)">
<h2>New tile token for ${esc(newToken.name)}</h2>
<p>Put this in the ${esc(newToken.name)}'s server settings (its <code>config.php</code>) as <code>TILE_TOKEN</code>. <strong>It is shown only this once.</strong> Don't email or text it; copy and paste it.</p>
<div class="tdc-secret">${esc(newToken.token)}</div>
</div>` : '';
  const check = (c) => (c.result.ok
    ? `<span class="tdc-badge-ok">${esc(c.title)}: ${esc(c.result.tile.value || 'OK')}</span>`
    : `<span class="tdc-badge-alert">${esc(c.title)}: ${esc(c.result.error)}</span>`);
  const appCard = (a) => `<section class="tdc-card" data-module="${esc(a.id)}">
<h2>${esc(a.name)}</h2>
<input type="hidden" name="apps" value="${esc(a.id)}">
<label>Address <span class="tdc-hint">The app's own site, for example https://lab.example.com. Leave empty to hide its card.</span><input type="url" name="${esc(a.id)}" value="${esc(a.url)}" placeholder="https://"></label>
<fieldset><legend>Who sees its tiles on the home page</legend>${ROLES.map((r) => `<label class="tdc-check"><input type="checkbox" name="roles_${esc(a.id)}" value="${r}"${a.roles.includes(r) ? ' checked' : ''}> ${ROLE_LABELS[r]}</label>`).join('')}</fieldset>
<p class="tdc-muted">Tiles: ${a.tileIds.map((t) => `<code>${esc(t)}</code>`).join(', ')}. ${a.hasToken ? '<span class="tdc-badge-ok">Token set</span>' : '<span class="tdc-badge">No token: tiles off</span>'}</p>
${a.checks.length ? `<p>${a.checks.map(check).join(' ')}</p>` : ''}
</section>`;
  const tokenForms = (a) => `<details class="tdc-card" data-module="${esc(a.id)}">
<summary>${esc(a.name)} tile token ${a.hasToken ? '<span class="tdc-badge-ok">Set</span>' : '<span class="tdc-badge">Not set</span>'}</summary>
<p class="tdc-muted">The token lets the Dashboard read ${esc(a.name)}'s counts. The same token goes in the app's <code>config.php</code> as <code>TILE_TOKEN</code>.</p>
<div class="tdc-btn-row">
<form method="post" action="/settings/links/${esc(a.id)}/token-new"><button class="tdc-btn tdc-btn-primary" type="submit">Make a new token</button></form>
${a.hasToken ? `<form method="post" action="/settings/links/${esc(a.id)}/token-clear"><button class="tdc-btn tdc-btn-danger" type="submit">Turn tiles off</button></form>` : ''}
</div>
<form class="tdc-form tdc-inline" method="post" action="/settings/links/${esc(a.id)}/token-set" autocomplete="off" style="margin-top:12px">
<label>Or paste the token the app already has<input type="password" name="token" autocomplete="off"></label>
<button class="tdc-btn" type="submit">Save token</button>
</form>
</details>`;
  const replacedNote = replaced.length ? `<p class="tdc-msg tdc-msg-info">${replaced.map(esc).join(', ')} now ${replaced.length > 1 ? 'run' : 'runs'} as ${replaced.length > 1 ? 'modules' : 'a module'} in the suite (Settings → Modules), so ${replaced.length > 1 ? 'their' : 'its'} card and tiles below are no longer shown. Switch the module off to go back to the site.</p>` : '';
  return settingsLayout('links', `${tokenBox}${replacedNote}
<p class="tdc-muted">The Lab Tracker, Supply Room and Maintenance Tracker run on their own sites. Their cards on the home page open them in a new tab. With a tile token, the cards also show the app's counts (no patient names).</p>
<form class="tdc-form" method="post" action="/settings/links">
${apps.map(appCard).join('\n')}
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save addresses and roles</button></div>
</form>
<h2 class="tdc-section-title">Tile tokens</h2>
${apps.map(tokenForms).join('\n')}`, flash);
}

function tilesPage({ groups, hidden, tileRoles = {}, flash }) {
  // Calm home (Ryan, 2026-12-12): which roles see each tile by default. Each person can then
  // hide or move tiles for themselves (Customize my home, under the tiles).
  const body = groups.map((g) => `<fieldset><legend>${esc(g.name)}${g.error ? ` <span class="tdc-badge-alert">${esc(g.error)}</span>` : ''}</legend>
${g.tiles.length ? g.tiles.map((t) => {
    const key = `${g.id}/${t.id}`;
    const allowed = t.roles && t.roles.length ? t.roles : ROLES;
    const on = hidden.includes(key) ? [] : (tileRoles[key] || allowed);
    return `<div class="tdc-tilerole"><strong>${esc(t.title)}</strong><input type="hidden" name="all" value="${esc(key)}">
<div class="tdc-inline">${allowed.map((r) => `<label class="tdc-check"><input type="checkbox" name="roles_${esc(key)}" value="${esc(r)}"${on.includes(r) ? ' checked' : ''}> ${esc(ROLE_LABELS[r] || r)}</label>`).join('')}</div></div>`;
  }).join('\n') : '<span class="tdc-muted">No tiles.</span>'}
</fieldset>`).join('\n');
  return settingsLayout('tiles', `<div class="tdc-card">
<h2>Home page tiles</h2>
<p class="tdc-muted">Tick the roles that see each tile on their home page. Untick every role to hide a tile for everyone. Only the roles the module allows are listed. Each person can still hide or move tiles for themselves with <strong>Customize my home</strong>.</p>
<form class="tdc-form" method="post" action="/settings/tiles">
${body || '<p class="tdc-muted">No modules are set up yet.</p>'}
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save tiles</button></div>
</form>
</div>`, flash);
}

function sessionsPage({ sessions, flash }) {
  return settingsLayout('sessions', `<div class="tdc-card">
<h2>Login times</h2>
<p class="tdc-muted">Everyone is logged out 12 hours after logging in. Before that, they are logged out after this many idle minutes. Someone with several roles gets the shortest time.</p>
<form class="tdc-form" method="post" action="/settings/sessions">
<div class="tdc-inline">
${ROLES.map((r) => `<label>${ROLE_LABELS[r]} <span class="tdc-hint">idle minutes</span><input type="number" name="idle_${r}" min="5" max="720" required value="${esc(sessions.idleMinutes[r])}"></label>`).join('\n')}
</div>
<label>Quick lock after <span class="tdc-hint">idle minutes, for people with a PIN (0 = never auto-lock)</span><input type="number" name="lockMinutes" min="0" max="120" required value="${esc(sessions.lockMinutes)}"></label>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save</button></div>
</form>
</div>`, flash);
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// US time zones first; any IANA name can be typed.
const ZONES = ['America/Los_Angeles', 'America/Denver', 'America/Phoenix', 'America/Chicago', 'America/New_York', 'America/Anchorage', 'Pacific/Honolulu'];

const LOGO_HELP = {
  wide: 'The full logo with the practice name, for the header on computers and tablets and the login page. A wide picture works best, about 4 times as wide as it is tall, at least 120 pixels tall.',
  wideDark: 'Optional. The same logo with light colours, for dark mode. Without it, the logo above is used.',
  mark: 'Optional. A square version without the words, for the header on phones and the app icon on home screens. At least 512 × 512 pixels.',
  markDark: 'Optional. The square logo for dark mode.',
};
const LOGO_PREVIEW = { wide: 'logo-horizontal.png', wideDark: 'logo-horizontal-dark.png', mark: 'logo-mark.png', markDark: 'logo-mark-dark.png' };

function logoCard(logos, slots) {
  const custom = logos.wide;
  const rows = Object.keys(slots).map((s) => {
    const have = logos[s];
    const remove = have ? `<button class="tdc-btn" type="submit" form="tdc-logo-remove-${s}">Remove</button>` : '';
    const disabled = !custom && s !== 'wide' ? ' disabled' : '';
    return `<div class="tdc-logo-row">
<div class="tdc-logo-preview${s.endsWith('Dark') ? ' tdc-logo-preview-dark' : ''}">${have ? `<img src="/shared/${LOGO_PREVIEW[s]}?v=${Date.now()}" alt="">` : `<span class="tdc-muted">${custom || s === 'wide' ? 'Not set' : 'Add the logo first'}</span>`}</div>
<label>${esc(slots[s])} <span class="tdc-hint">${LOGO_HELP[s]}</span><input type="file" name="${s}" accept="image/png,image/jpeg,image/webp"${disabled}></label>
${remove}
</div>`;
  }).join('');
  const removeForms = Object.keys(slots).filter((s) => logos[s]).map((s) => `<form id="tdc-logo-remove-${s}" method="post" action="/settings/office/logo-remove"><input type="hidden" name="slot" value="${s}"></form>`).join('');
  return `<section class="tdc-card">
<h2>Logo</h2>
<p class="tdc-muted">${custom
    ? 'Your logo is shown in the header of the Dashboard and every module, on the login page and as the app icon. Removing the main logo goes back to the Dental Office Suite logo.'
    : 'The Dental Office Suite logo is shown now. Upload your own to show it in the header of the Dashboard and every module, on the login page and as the app icon.'} PNG, JPEG or WebP, up to 1 MB each.</p>
<form class="tdc-form" method="post" action="/settings/office/logo" enctype="multipart/form-data">
${rows}
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save logo</button></div>
</form>
${removeForms}
</section>`;
}

function officePage({ office, header, homeNames = false, isOwner = false, practiceName = '', logos = {}, slots = {}, flash }) {
  const o = office || { tz: 'America/Los_Angeles', days: [1, 2, 3, 4, 5], closed: [] };
  return settingsLayout('office', `<p class="tdc-muted">Set once here, used by every module: the Daysheet, Treatment Finder and the others take the office's time zone, clinic days and closed dates from this page.${office ? '' : ' <strong>Not saved yet:</strong> until you save, each module uses its own defaults.'}</p>
<form class="tdc-form tdc-card" method="post" action="/settings/office">
<label>Practice name <span class="tdc-hint">Shown in page titles, on the login page and on home screens.</span><input name="practiceName" maxlength="80" value="${esc(practiceName)}" placeholder="Example Dental" required></label>
<label>Time zone <span class="tdc-hint">Where the office is. Pick one, or type another, like Europe/London.</span>
<input name="tz" list="tdc-zones" value="${esc(o.tz)}" required autocomplete="off"><datalist id="tdc-zones">${ZONES.map((z) => `<option value="${z}">`).join('')}</datalist></label>
<fieldset><legend>Clinic days</legend>${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="tdc-check"><input type="checkbox" name="days" value="${d}"${o.days.includes(d) ? ' checked' : ''}> ${DAY_NAMES[d]}</label>`).join('')}</fieldset>
<label>Closed dates <span class="tdc-hint">Holidays and other days the office is closed, one per line, like 2026-12-25. Past dates are ignored.</span>
<textarea name="closed" rows="6" spellcheck="false">${esc(o.closed.join('\n'))}</textarea></label>
${isOwner ? `<input type="hidden" name="namesSeen" value="1"><label class="tdc-check"><input type="checkbox" name="homeNames" value="1"${homeNames ? ' checked' : ''}> Show patient names on Home <span class="tdc-hint">Off: home tiles show counts and times only, for screens patients can see. Names still show inside each app.</span></label>` : ''}
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save office settings</button></div>
</form>
${header ? `<p class="tdc-muted">Sent to modules as: <code>${esc(header)}</code></p>` : ''}
${Object.keys(slots).length ? logoCard(logos, slots) : ''}`, flash);
}

const OD_STATE = {
  ok: ['tdc-badge-ok', 'Connected'],
  demo: ['tdc-badge-warn', 'Demo database'],
  'wrong-key': ['tdc-badge-alert', 'Keys not accepted'],
  unreachable: ['tdc-badge-alert', 'Open Dental not reachable'],
  'not-set': ['tdc-badge-warn', 'No keys yet'],
  unknown: ['tdc-badge', 'Unknown'],
};

// "Which Open Dental?" (Ryan, 2026-12-02): one choice between two numbered options, the same
// in the setup wizard and Settings → Connections. Picking an option shows only what that
// option needs (CSS :has, no script); the current one needs nothing. current: 'demo' | 'real' | ''.
// inUse: only shown as a badge (the wizard always asks you to confirm a choice).
function odChooser({ action, current = '', inUse: using = current, odAddress = '', realBadge = null, disabled = false, submitLabel = null }) {
  const opt = (n, value, title, text, badge) => `<label class="tdc-choice" data-choice="${value}"><input type="radio" name="db" value="${value}"${current === value ? ' checked' : ''} required><span class="tdc-choice-text"><span class="tdc-choice-step">Option ${n}</span><b>${title}</b><span>${text}</span>${badge ? sbadge(badge) : ''}</span></label>`;
  const inUse = (v) => (using === v ? [current ? 'In use' : 'In use now', v === 'demo' ? 'warn' : 'ok'] : null);
  const verb = (v) => submitLabel || (current ? (v === 'demo' ? 'Switch to the demo database' : 'Switch to my Open Dental') : (v === 'demo' ? 'Use the demo database' : 'Connect my Open Dental'));
  return `<form class="tdc-form tdc-od-chooser" method="post" action="${action}" autocomplete="off" data-current="${esc(current)}">
<fieldset class="tdc-choices"${disabled ? ' disabled' : ''}><legend class="tdc-od-legend">Choose one</legend>
${opt(1, 'demo', 'Demo database', 'Try the suite with a pretend practice and invented patients. No keys needed, and nothing touches a real chart.', inUse('demo'))}
${opt(2, 'real', 'My Open Dental', 'Work with your real patients. You\'ll need the developer key and customer key from Open Dental\'s API setup.', using === 'real' ? (realBadge || inUse('real')) : null)}
</fieldset>
${disabled ? '' : `<div class="tdc-od-next" data-for="demo">
<p class="tdc-muted">The suite switches to the demo practice within a minute. Every page shows a <strong>Demo data</strong> badge while it's on.</p>
</div>
<div class="tdc-od-next" data-for="real">
<label>Open Dental address <span class="tdc-hint">Its API Service, for example http://192.168.1.201:30223/api/v1. Leave empty if the gateway already has it.</span><input type="url" name="odAddress" value="${esc(odAddress)}"></label>
<label>Developer key<input type="password" name="developerKey" autocomplete="off"></label>
<label>Customer key<input type="password" name="customerKey" autocomplete="off"></label>
<p class="tdc-muted">The keys go straight to the gateway. The Dashboard keeps no copy and never shows them.</p>
</div>
<div class="tdc-od-next tdc-od-confirm">
<label>Your password <span class="tdc-hint">Asked once, before anything changes.</span><input type="password" name="password" autocomplete="current-password"></label>
<div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary tdc-od-go" data-for="demo" type="submit">${esc(verb('demo'))}</button><button class="tdc-btn tdc-btn-primary tdc-od-go" data-for="real" type="submit">${esc(verb('real'))}</button></div>
</div>`}
${current ? '' : '<p class="tdc-muted tdc-od-later">You can switch between the two any time in Settings → Connections.</p>'}
</form>`;
}

// Connections (Dashboard #52, Ryan's canvas; DESIGN.md §5 Settings, #256): "Which Open Dental?"
// as real radio choice cards, then one card per service with a status badge and detail rows.
// Every password prompt is one .tdc-dialog, opened with the browser's own popover (no script).
// One step back onto this site (see app.js: SameSite=Strict); no script needed.
function sameSiteReload(url) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${esc(url)}"><title>One moment…</title><link rel="stylesheet" href="/shared/tdc.css"></head>
<body><main class="tdc-main"><p class="tdc-muted">One moment… <a href="${esc(url)}">Continue</a></p></main></body></html>`;
}

function connectionsPage({ shared, meOwner, gateway, odWaiting, testWaiting, services = [], groups = {}, odAddress = '', onDemo = false, resetWaiting = false, recheck = null, links = { set: 0, total: 0 }, tz, flash, qboRedirects = [] }) {
  const when = (t) => {
    if (!t) return '';
    try { return new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) }); } catch { return ''; }
  };
  const pw = '<label>Your password <span class="tdc-hint">Asked once, before anything changes.</span><input type="password" name="password" autocomplete="current-password" required></label>';
  const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
  // A dialog (popover) holding one form; its button on the card opens it.
  const dialog = (id, title, action, fields, submit, { danger = false, extra = '' } = {}) => `<div class="tdc-dialog tdc-askpw" id="${id}" popover role="dialog" aria-labelledby="${id}-t">
<form class="tdc-form" method="post" action="${action}" autocomplete="off">
<h3 class="tdc-dtitle" id="${id}-t">${esc(title)}</h3>
${fields}
${pw}
<div class="tdc-btn-row"><button class="tdc-btn ${danger ? 'tdc-btn-danger' : 'tdc-btn-primary'}" type="submit">${esc(submit)}</button><button class="tdc-btn" type="button" popovertarget="${id}" popovertargetaction="hide">Cancel</button>${extra}</div>
</form></div>`;
  const opens = (id, label, primary = false) => `<button class="tdc-btn${primary ? ' tdc-btn-primary' : ''}" type="button" popovertarget="${id}">${esc(label)}</button>`;
  if (!shared) {
    return settingsLayout('connections', `<p class="tdc-muted">Every key the suite uses is entered here in the office's one-file install: the Open Dental keys (handed to the gateway, never kept by the Dashboard), the AI keys (Claude, OpenAI, Gemini), the web page services and QuickBooks Online. The Cloudflare token is in Office address.</p>
<p class="tdc-empty">This Dashboard isn't part of the one-file install (no shared folder), so there's nothing to set here. Module secrets are in <a href="/settings/modules">Modules</a>, app tile tokens in <a href="/settings/links">Other apps</a>.</p>`, flash);
  }
  const ownerOnly = meOwner ? '' : '<p class="tdc-msg tdc-msg-info">Only an owner can change connections. Owners and admins can test the services and reset the demo.</p>';
  const st = gateway?.opendental || 'unknown';
  const OD_SB = { ok: ['Connected', 'ok'], demo: ['Demo database', 'warn'], 'wrong-key': ['Keys not accepted', 'alert'], unreachable: ['Not reachable', 'alert'], 'not-set': ['Not set up', 'new'], unknown: ['Gateway not reporting', 'warn'] };
  const odSb = gateway ? (OD_SB[st] || OD_SB.unknown) : OD_SB.unknown;

  // 1. Which Open Dental?
  const r = gateway?.demoReset;
  const realBadge = onDemo ? ['Not in use', 'new'] : st === 'ok' ? [`In use · connected${gateway?.testedAt ? ` · tested ${when(gateway.testedAt)}` : ''}`, 'ok'] : [`In use · ${odSb[0].toLowerCase()}`, odSb[1]];
  const progress = recheck ? `<div class="tdc-msg tdc-msg-info" data-recheck${recheck.modules.every((m) => m.done) ? '' : ' data-tdc-pending'}><p><strong>${recheck.modules.every((m) => m.done) ? 'Every module has switched.' : 'Switching…'}</strong> Each module clears what it remembered and reloads by itself; no restart is needed. <span class="tdc-recheck">${recheck.modules.map((m) => `${esc(m.name)} ${m.done ? '✓' : '…'}`).join(' · ')}</span></p></div>`
    : '<div class="tdc-msg tdc-msg-info"><p><strong>Switching takes about a minute.</strong> The gateway changes over, then every module clears what it remembered and reloads by itself. This page shows each one as it switches. No restart of the app is needed.</p></div>';
  const which = `<section class="tdc-card" id="which">
<h2>Which Open Dental?</h2>
${odChooser({ action: '/settings/connections/which', current: onDemo ? 'demo' : 'real', odAddress, realBadge, disabled: !meOwner })}
${progress}
${onDemo ? `<h3>Demo data</h3>
${r && r.at ? `<p class="tdc-muted">Last reset ${esc(when(r.at))}: ${r.result === 'ok' ? 'done' : r.result === 'not-demo' ? 'refused, the gateway wasn\'t on the demo database' : 'it didn\'t work, try again or check Settings → Status'}.</p>` : ''}
<form class="tdc-form" method="post" action="/settings/connections/demo-reset">
<label class="tdc-check"><input type="checkbox" name="confirm" value="yes" required> Put the demo practice back the way it started (every change made in the demo is lost)</label>
<div${resetWaiting ? ' data-tdc-pending' : ''}><button class="tdc-btn" type="submit"${resetWaiting ? ' disabled' : ''}>${resetWaiting ? 'Reset running…' : 'Reset demo data'}</button></div>
</form>` : ''}
</section>`;

  // 2. Open Dental connection
  const od = `<section class="tdc-card" id="od">
<div class="tdc-card-head"><h2>Open Dental connection</h2>${sbadge(odSb)}</div>
${odWaiting ? `<p data-tdc-pending>${sbadge(['Waiting for the gateway to take the change', 'info'])}</p>` : ''}${testWaiting ? `<p data-tdc-pending>${sbadge(['Test running', 'info'])}</p>` : ''}
<dl class="tdc-details">
${row('Address', onDemo ? 'The demo database, on this server' : odAddress ? `<code>${esc(odAddress)}</code>` : '<span class="tdc-muted">Not set here (the gateway uses the one in its own settings)</span>')}
${row('Keys', onDemo ? 'Not needed for the demo' : gateway?.keysSetAt ? `Developer and customer key set ${esc(when(gateway.keysSetAt))}` : '<span class="tdc-muted">Not set</span>')}
${row('Last test', gateway?.testedAt ? esc(when(gateway.testedAt)) : '<span class="tdc-muted">Not tested yet</span>')}
${row('Gateway', gateway ? (gateway.version ? `v${esc(gateway.version)}` : 'Reporting') : 'The gateway writes its status to the shared folder. If this stays empty, check that the gateway app is running.')}
</dl>
<p class="tdc-muted">The keys go straight to the gateway, which keeps them in its own folder. The Dashboard keeps no copy and never shows them. The test reads no patient information.</p>
<div class="tdc-btn-row"><form method="post" action="/settings/connections/test"><button class="tdc-btn tdc-btn-primary" type="submit"${meOwner ? '' : ' disabled'}>Test connection</button></form>${meOwner && !onDemo ? `${opens('dlg-address', odAddress ? 'Change address' : 'Set address')}${opens('dlg-keys', st === 'not-set' || !gateway ? 'Enter keys' : 'Change keys')}` : ''}</div>
${meOwner && !onDemo ? dialog('dlg-address', 'Open Dental address', '/settings/connections/od-address', `<label>API address <span class="tdc-hint">Open Dental's API Service, for example http://192.168.1.201:30223/api/v1</span><input type="url" name="odAddress" value="${esc(odAddress)}" required></label>`, 'Give the address to the gateway')
    + dialog('dlg-keys', 'Open Dental keys', '/settings/connections/opendental', `<label>Developer key <span class="tdc-hint">The developer key Open Dental gave you for the API.</span><input type="password" name="developerKey" autocomplete="off" required></label>
<label>Customer key <span class="tdc-hint">This office's API key, from Open Dental's API setup.</span><input type="password" name="customerKey" autocomplete="off" required></label>`, 'Give the keys to the gateway') : ''}
</section>`;

  // 3 and 4. AI and Web page services (CONTRACT §8, #273): a card per service, a Use-first order per group.
  const svcCard = (v) => {
    const t = v.test;
    const sb = !v.set ? ['Not set', 'new'] : v.noTest ? ['Set', 'ok'] : !t ? ['Key set · not tested', 'info'] : t.ok ? ['Works', 'ok'] : ['Last test failed', 'alert'];
    const keyWord = v.keyLabel === 'API key' ? 'key' : 'keys';
    const ai = v.group === 'ai';
    return `<section class="tdc-card" id="${esc(v.id)}">
<div class="tdc-card-head"><h3>${esc(v.name)}</h3>${sbadge(sb)}</div>
${v.note ? `<p class="tdc-muted">${esc(v.note)}</p>` : ''}
<dl class="tdc-details">
${row(v.keyLabel === 'API key' ? 'Key' : `${v.keyLabel} and ${v.zoneLabel.toLowerCase()}`, v.set ? (v.zoneSecret ? 'Set' : `Set${v.zone ? ', with its zone' : ''}`) : `<span class="tdc-muted">Not set. Get ${v.zoneSecret ? 'them' : 'one'} at ${esc(v.where)}.</span>`)}
${ai ? row('Patient information', v.baa ? `OK (BAA signed)${v.id === 'claude' ? '. The practice has a signed BAA with Anthropic.' : ''}` : '<span class="tdc-muted">Not allowed. Only modules without patient data use it.</span>') : ''}
${row('Given to', v.givenTo.length ? esc(v.givenTo.join(', ')) : '<span class="tdc-muted">No module that uses it is switched on</span>')}
${v.noTest ? row('Check', 'Connect it in Practice Numbers → Targets and staff costs. The sign-in there checks these keys.') : row('Last test', !t ? '<span class="tdc-muted">Not tested yet</span>' : t.ok ? `Worked, ${esc(when(t.at))}${t.note ? ` (${esc(t.note)})` : ''}` : `<span class="tdc-text-alert">Failed, ${esc(when(t.at))}:</span> "${esc(t.reason || 'no reason given')}"${/credit|billing|balance|quota/i.test(t.reason || '') ? ' Check the account\'s billing, then test again.' : ''}`)}
</dl>
<div class="tdc-btn-row">${v.set && !v.noTest ? `<form method="post" action="/settings/connections/test-${esc(v.id)}"><button class="tdc-btn tdc-btn-primary" type="submit">Test ${esc(v.short)}</button></form>` : ''}${meOwner ? `${opens(`dlg-key-${v.id}`, v.set ? `Replace ${keyWord}` : `Add ${keyWord}`, !v.set)}${v.set ? opens(`dlg-rm-${v.id}`, `Remove ${keyWord}`) : ''}${ai ? opens(`dlg-baa-${v.id}`, 'Patient information…') : ''}` : ''}</div>
${meOwner ? dialog(`dlg-key-${v.id}`, `${v.set ? 'Replace' : 'Add'} the ${v.short} ${keyWord}`, `/settings/connections/key-${v.id}`, `<input type="hidden" name="do" value="save"><label>${esc(v.keyLabel)} <span class="tdc-hint">${esc(v.hint)}</span><input type="password" name="key" autocomplete="off" required></label>${v.zone ? (v.zoneSecret ? `<label>${esc(v.zoneLabel)} <span class="tdc-hint">${esc(v.zoneHint)}</span><input type="password" name="zone" autocomplete="off" required></label>` : `<label>${esc(v.zoneLabel)} <span class="tdc-hint">${esc(v.zoneHint)}</span><input type="text" name="zone" autocomplete="off" required pattern="[a-z0-9_\\-]{1,64}"></label>`) : ''}`, `Save ${keyWord}`) : ''}
${meOwner && v.set ? dialog(`dlg-rm-${v.id}`, `Remove the ${v.short} ${keyWord}`, `/settings/connections/key-${v.id}`, `<input type="hidden" name="do" value="remove"><p>Modules stop using ${esc(v.short)}${groups[v.group]?.ids.length > 1 ? ' and use the next service in the order, if one is set' : ''}.</p>`, `Remove ${keyWord}`, { danger: true }) : ''}
${meOwner && ai ? dialog(`dlg-baa-${v.id}`, `${v.short} and patient information`, `/settings/connections/baa-${v.id}`, `<p>Voice Charting and Insurance send patient information to the AI. Tick this only when the practice has a signed BAA (business associate agreement) with ${esc(v.id === 'claude' ? 'Anthropic' : v.id === 'openai' ? 'OpenAI' : 'Google')} that covers this key.${v.id === 'gemini' ? ' A free Gemini key from AI Studio is not covered.' : ''}</p>
<label class="tdc-check"><input type="checkbox" name="baa" value="yes"${v.baa ? ' checked' : ''}> OK for patient information (BAA signed)</label>`, 'Save') : ''}
</section>`;
  };
  const groupSection = (gid, title, intro, extra = '') => {
    const g = groups[gid] || { ids: [], order: [], users: [] };
    const list = services.filter((v) => v.group === gid);
    const name = (id) => services.find((v) => v.id === id)?.short || id;
    return `<section class="tdc-conn-group" id="${gid}" aria-labelledby="${gid}-h">
<h2 class="tdc-gh" data-nofold id="${gid}-h"><span>${esc(title)}</span></h2>
<div class="tdc-card">
<p class="tdc-muted">${intro}</p>
<dl class="tdc-details">
${row('Used by', g.users.length ? esc(g.users.join(', ')) : '<span class="tdc-muted">No module yet</span>')}
${g.ids.length > 1 ? row('Order', `${esc(g.order.map(name).join(', then '))}. Each one that's set is tried in turn if the one before can't answer.`) : ''}
</dl>
${extra}
${meOwner && g.ids.length > 1 ? `<div class="tdc-btn-row">${opens(`dlg-order-${gid}`, 'Change order')}</div>
${dialog(`dlg-order-${gid}`, `${title}: use first`, `/settings/connections/order-${gid}`, `<label>Use first<select name="first">${g.order.map((id) => `<option value="${esc(id)}">${esc(name(id))}</option>`).join('')}</select></label>`, 'Save order')}` : ''}
</div>
${list.map(svcCard).join('\n')}
</section>`;
  };
  const ai = groupSection('ai', 'AI', 'Keys for Claude, OpenAI or Google Gemini. Modules with patient data get only the keys marked OK for patient information.')
    + groupSection('scrapers', 'Web page services', 'Read supplier product pages that turn servers away (Amazon, Net32 and others). Product details only, never patient information, so no BAA is needed.')
    + groupSection('quickbooks', 'QuickBooks Online', 'The practice\'s books, read-only, for overhead and profit in Practice Numbers. Never patient information, so no BAA is needed.',
      `<ol class="tdc-steps"><li>Sign in at <strong>developer.intuit.com</strong> → <strong>My apps</strong> → <strong>Create an app</strong> → QuickBooks Online and Payments, scope <strong>Accounting</strong>.</li>
<li>In the app's <strong>Keys &amp; credentials</strong> (Production), add ${qboRedirects.length > 1 ? 'these redirect addresses' : 'this redirect address'}: ${qboRedirects.length ? qboRedirects.map((u) => `<code>${esc(u)}</code>`).join(' and ') : '<code>https://&lt;office address&gt;/m/numbers/qbo/callback</code>'}</li>
<li>Copy the <strong>Client ID</strong> and <strong>Client secret</strong> into the card below.</li>
<li>Then connect the company in <strong>Practice Numbers → Targets and staff costs</strong>.</li></ol>`);

  // 4. Other connections
  const others = `<section class="tdc-card" id="other">
<h2>Other connections</h2>
<dl class="tdc-details">
${row('Lab Tracker, Supply Room, Maintenance Tracker', `Tile codes for the home page. ${links.total ? sbadge([`${links.set} of ${links.total} connected`, links.set === links.total ? 'ok' : 'warn']) : sbadge(['Not set', 'new'])} <a href="/settings/links">Other apps</a>`)}
${row('Cloudflare', 'Your own address and a certificate every device trusts, at home too through Tailscale. <a href="/settings/address">Office address</a>')}
${row('Module keys', 'Made automatically when a module is switched on. <a href="/settings/modules">Modules</a>')}
</dl>
</section>`;
  return settingsLayout('connections', `<p class="tdc-muted">Where the suite gets its data, and the services it uses. Keys are entered here once and never shown again.</p>
${ownerOnly}${which}${od}${ai}${others}`, flash);
}

function statusPage({ dashboard, gateway, modules, apps, shared, now, tz, flash, backup = null, officeCa = null }) {
  const when = (t) => {
    if (!t) return '';
    try { return new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) }); } catch { return ''; }
  };
  const light = (kind, text) => `<span class="${kind ? `tdc-badge-${kind}` : 'tdc-badge'}"${/^Waiting/.test(text) ? ' data-tdc-pending' : ''}>${esc(text)}</span>`;
  const upd = (u) => (u ? `${u.lastCheck ? `Update check ${esc(when(u.lastCheck))}` : ''}${u.result ? `: ${esc(u.result)}` : ''}${u.previous ? ` (previous v${esc(u.previous)})` : ''}` : '');
  const row = (status, name, light1, detail) => `<div class="tdc-row" data-status="${status}"><div class="tdc-row-main"><strong>${esc(name)}</strong><div class="tdc-muted">${detail}</div></div><div>${light1}</div></div>`;

  // Dashboard + certificate
  const c = dashboard.cert;
  const daysLeft = c.validTo ? Math.floor((Date.parse(c.validTo) - now) / 86400000) : null;
  const [certStatus, certText] = c.validTo == null
    ? (/missing/i.test(c.kind) ? ['alert', 'Missing'] : ['ok', 'OK'])
    : daysLeft < 0 ? ['alert', 'Expired'] : daysLeft < 14 ? ['warn', `${daysLeft} days left`] : ['ok', `${daysLeft} days left`];
  const certLight = light(certStatus, certText);
  const dash = [
    row('ok', 'Dental Dashboard', light('ok', `v${dashboard.version}`), `running since ${esc(when(dashboard.startedAt))}${dashboard.update ? ` · ${upd(dashboard.update)}` : ''}`),
    row(certStatus, 'HTTPS certificate', certLight, `${esc(c.kind)}${c.validTo ? ` · ends ${esc(when(c.validTo))}` : ''}`),
  ].join('');

  // Gateway
  let gw = '';
  if (gateway) {
    const st = gateway.status;
    const map = { ok: ['ok', 'Connected'], demo: ['warn', 'Demo database'], 'wrong-key': ['alert', 'Keys not accepted'], unreachable: ['alert', 'Open Dental not reachable'], 'not-set': ['warn', 'No Open Dental keys'] };
    const [k, t] = st ? (map[st.opendental] || ['warn', 'Unknown']) : ['alert', 'Not reporting'];
    gw = row(k, 'Gateway and Open Dental', light(k, t), st ? `${st.version ? `v${esc(st.version)} · ` : ''}${st.testedAt ? `tested ${esc(when(st.testedAt))}` : ''}${gateway.update ? ` · ${upd(gateway.update)}` : ''} · <a href="/settings/connections">Connections</a>` : 'No status from the gateway. Check that its app is running.');
  }

  // Modules
  const mods = modules.map((m) => {
    if (!m.enabled) return row('', m.name, light('', 'Off'), 'Switched off in Modules.');
    const h = m.health;
    const [k, t] = !h ? ['alert', 'Not responding'] : ['ok', `v${h.version || '?'}`];
    return row(k, m.name, light(k, t), `/m/${esc(m.id)}${m.builtIn ? ' · built-in sample' : ''}${m.update ? ` · ${upd(m.update)}` : ''}`);
  }).join('');

  // Standalone apps
  const appRows = apps.map((a) => {
    const [k, t] = !a.token ? ['', 'No tile token'] : a.ok ? ['ok', 'Tiles working'] : ['alert', a.error || 'Not responding'];
    return row(k, a.name, light(k, t), 'Its own site · <a href="/settings/links">Other apps</a>');
  }).join('');

  const section = (title, body) => (body ? `<h2 class="tdc-section-title">${title}</h2><div class="tdc-list">${body}</div>` : '');
  return settingsLayout('status', `<p class="tdc-muted">Each part of the suite, checked when this page opened. <a href="/settings/status">Check again</a>.${shared ? '' : ' The gateway and update details show in the one-file install.'}</p>
${section('Dashboard', dash)}
${section('Gateway', gw)}
${section(`Modules (${modules.length})`, mods || row('', 'No modules yet', '', '<a href="/settings/modules">Add one in Modules</a>.'))}
${section('Other apps', appRows)}
${backup ? section('Backup', [
    row(backup.reminder ? 'warn' : 'ok', 'Settings backup', light(backup.reminder ? 'warn' : 'ok', backup.last ? when(backup.last.at) : 'None yet'), `${backup.reminder ? esc(backup.reminder) + ' ' : ''}<a href="/settings/backup">Backup</a>`),
    backup.restore ? row(
      backup.restore.gateway?.result === 'ok' || (!backup.restore.gatewayId) ? 'ok' : backup.restore.gateway ? 'alert' : 'warn',
      'Last restore',
      light(backup.restore.gateway?.result === 'ok' ? 'ok' : backup.restore.gateway ? 'alert' : backup.restore.gatewayId ? 'warn' : 'ok', backup.restore.gatewayId ? (backup.restore.gateway ? (backup.restore.gateway.result === 'ok' ? 'Gateway restored' : `Gateway: ${backup.restore.gateway.result}`) : 'Waiting for the gateway') : 'Done'),
      `${esc(when(backup.restore.at))}`) : '',
  ].join('')) : ''}
<h2 class="tdc-section-title">Setup wizard</h2>
<form class="tdc-card" method="post" action="/settings/wizard/restart"><p class="tdc-muted">Walk through the first-time setup again: practice, Open Dental, modules, staff and HTTPS. Nothing is lost; every step shows what's set now and can be skipped.</p><button class="tdc-btn" type="submit">Restart the setup wizard</button></form>${officeCaCard(officeCa)}`, flash);
}

const COLOUR_LABEL = { blue: 'Blue', teal: 'Teal', purple: 'Purple', magenta: 'Magenta', brown: 'Brown', slate: 'Slate' };

function providersPage({ providers, fromGateway, colours, flash }) {
  const swatch = (c) => `<span class="tdc-prov-swatch" style="background:var(--tdc-prov-${c})" aria-hidden="true"></span>`;
  const row = (p) => `<div class="tdc-row"><div class="tdc-row-main">
<span class="tdc-prov-chip" style="background:var(--tdc-prov-${p.colour}-tint)">${swatch(p.colour)} ${esc(p.abbr || p.name)}</span>
<strong>${esc(p.name || p.abbr)}</strong>${p.hygienist ? ' <span class="tdc-muted">Hygienist</span>' : ''}
<span class="tdc-muted tdc-mono">#${p.provNum}</span>${p.chosen ? '' : ' <span class="tdc-badge">Suggested</span>'}
<fieldset class="tdc-prov-pick"><legend class="tdc-visually-hidden">Colour for ${esc(p.abbr || p.name)}</legend>${colours.map((c) => `<label class="tdc-check" title="${COLOUR_LABEL[c]}"><input type="radio" name="c_${p.provNum}" value="${c}"${p.colour === c ? ' checked' : ''}> ${swatch(c)} ${COLOUR_LABEL[c]}</label>`).join('')}</fieldset>
</div>${fromGateway ? '' : `<button class="tdc-btn tdc-btn-danger" type="submit" formaction="/settings/providers/${p.provNum}/delete" formnovalidate>Remove</button>`}</div>`;
  const add = fromGateway ? '' : `<section class="tdc-card">
<h2>Add a provider</h2>
<p class="tdc-muted">In the office, the gateway lists the providers from Open Dental and this form isn't needed. Here (no gateway), add them by hand.</p>
<form class="tdc-form" method="post" action="/settings/providers/add" autocomplete="off">
<div class="tdc-inline">
<label>ProvNum <span class="tdc-hint">The provider's number in Open Dental</span><input type="number" name="provNum" min="1" required></label>
<label>Abbreviation<input name="abbr" maxlength="12" placeholder="DOC1"></label>
<label>Name<input name="name" maxlength="60" placeholder="Dr. Example"></label>
</div>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Add provider</button></div>
</form></section>`;
  return settingsLayout('providers', `<p class="tdc-muted">Each provider's colour in the Daysheet's appointment book and goal cards, one of six (DESIGN.md). ${fromGateway ? 'The list comes from Open Dental through the gateway; each colour starts as the closest match to the provider\'s Open Dental colour (marked Suggested until you save).' : ''} Modules always show the name or initials too.</p>
${providers.length ? `<form class="tdc-form" method="post" action="/settings/providers"><div class="tdc-list">${providers.map(row).join('')}</div>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Save provider colours</button></div></form>` : `<p class="tdc-empty">No providers yet.${fromGateway ? '' : ' Add them below.'}</p>`}
${add}`, flash);
}

function updatesPage({ parts, meOwner, self, tz, flash, progress = null }) {
  const when = (t) => {
    if (!t) return '';
    try { return new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) }); } catch { return ''; }
  };
  const resultText = (r) => {
    if (!r) return '';
    if (r === 'current') return 'Up to date';
    if (r === 'off') return 'Automatic updates off';
    if (/^off \(AUTO_UPDATE=off/.test(r)) return 'Set in the install file';
    const m = /^(updated|rolled-back|pinned):(.+)$/.exec(r);
    if (m) return { updated: `Updated to v${m[2]}`, 'rolled-back': `Went back from v${m[2]}`, pinned: `Held at v${m[2]}` }[m[1]];
    if (/^failed/.test(r)) return 'Update check failed';
    return r;
  };
  const card = (u) => {
    const running = u.version?.running || (u.id === 'dashboard' ? self : u.health?.version) || '';
    // #20: AUTO_UPDATE=off in the install file wins; the buttons can't change it.
    const byYaml = /^off \(AUTO_UPDATE=off/.test(u.version?.result || '');
    const status = !u.version && u.id !== 'dashboard' ? ['', 'Updater not reporting'] : u.control.request ? ['info', u.control.request === 'roll-back' ? 'Going back…' : 'Updating…'] : /fail|rolled-back/.test(u.version?.result || '') ? ['warn', resultText(u.version.result)] : ['ok', resultText(u.version?.result) || 'Running'];
    return `<section class="tdc-card"${u.mod ? ` data-module="${esc(u.id)}"` : ''}>
<h2>${esc(u.name)} ${running ? `<span class="tdc-mono tdc-muted">v${esc(running)}</span>` : ''}</h2>
<p><span class="${status[0] ? `tdc-badge-${status[0]}` : 'tdc-badge'}"${u.control.request ? ' data-tdc-pending' : ''}>${esc(status[1])}</span>
${byYaml ? '<span class="tdc-badge-warn">Set in the install file: updates off</span>' : u.control.autoUpdate ? '<span class="tdc-badge-ok">Automatic updates on</span>' : '<span class="tdc-badge-warn">Automatic updates off</span>'}
${u.control.pin ? `<span class="tdc-badge">Pinned to v${esc(u.control.pin)}</span>` : ''}</p>
<p class="tdc-muted">${[
    u.version?.lastCheck ? `Last check ${esc(when(u.version.lastCheck))}${u.version.result ? `: ${esc(resultText(u.version.result))}` : ''}.` : '',
    u.version?.previous ? `Previous version v${esc(u.version.previous)}.` : '',
  ].join(' ') || 'No update checks yet.'}</p>
${u.available ? `<p>${sbadge([`v${u.latest} available`, 'info'])}${u.control.pin ? ' <span class="tdc-muted">Pinned, so Update all leaves it.</span>' : ''}</p>` : ''}
${byYaml ? '<p class="tdc-muted">AUTO_UPDATE=off is set for this part in the install file (the YAML), so it stays on its version. Change it there to use these buttons.</p>' : ''}
${meOwner && !byYaml ? `<div class="tdc-btn-row">
<form method="post" action="/settings/updates/${esc(u.id)}/auto"><input type="hidden" name="autoUpdate" value="${u.control.autoUpdate ? '0' : '1'}"><button class="tdc-btn" type="submit">${u.control.autoUpdate ? 'Turn automatic updates off' : 'Turn automatic updates on'}</button></form>
<form method="post" action="/settings/updates/${esc(u.id)}/update-now"><button class="tdc-btn tdc-btn-primary" type="submit"${u.control.request ? ' disabled' : ''}>Update now</button></form>
${u.version?.previous ? `<form method="post" action="/settings/updates/${esc(u.id)}/roll-back"><button class="tdc-btn tdc-btn-danger" type="submit"${u.control.request ? ' disabled' : ''}>Roll back to v${esc(u.version.previous)}</button></form>` : ''}
</div>` : ''}
</section>`;
  };
  // #55: Update all, with one question first, then each part's progress.
  const ready = parts.filter((u) => u.eligible);
  const left = parts.filter((u) => u.available && !u.eligible);
  const unknown = parts.filter((u) => u.unknown);
  // While an Update all is running, the card shows only its progress.
  const running = !!(progress && progress.rows.some((r) => r.state === 'working' || r.state === 'waiting'));
  const allBadge = running ? ['Updating…', 'info'] : ready.length ? [ready.length === 1 ? '1 update available' : `${ready.length} updates available`, 'info']
    : unknown.length === parts.length ? ['Couldn\'t check for new versions', 'warn'] : ['Everything is up to date', 'ok'];
  const STATE = { done: ['✓', 'ok'], current: ['up to date', 'ok'], working: ['…', 'info'], waiting: ['waits for the others', 'info'], 'rolled-back': ['rolled back', 'warn'], held: ['held at its pin', 'warn'], failed: ['didn\'t update', 'alert'] };
  const prog = progress ? `<div class="tdc-msg tdc-msg-info" data-update-all${progress.rows.some((r) => r.state === 'working' || r.state === 'waiting') ? ' data-tdc-pending' : ''}><p><strong>Update all</strong>, started ${esc(when(progress.at))}:</p>
<p class="tdc-update-progress">${progress.rows.map((r) => `<span data-part="${esc(r.id)}" data-state="${esc(r.state)}">${esc(r.name)} ${esc(STATE[r.state][0])}${r.state === 'done' && r.version ? ` v${esc(r.version)}` : ''}</span>`).join(' · ')}</p>
${progress.rows.some((r) => r.state === 'rolled-back') ? '<p class="tdc-muted">A part that "rolled back" didn\'t start on the new version, so it went back by itself and is running as before.</p>' : ''}</div>` : '';
  const allCard = parts.length ? `<section class="tdc-card" id="update-all">
<div class="tdc-card-head"><h2>Update all</h2>${sbadge(allBadge)}</div>
${running ? '' : ready.length ? `<p>${ready.map((u) => `${esc(u.name)} v${esc(u.running)} → v${esc(u.latest)}`).join(' · ')}</p>` : unknown.length === parts.length ? '<p class="tdc-muted">GitHub didn\'t answer, so the newest versions aren\'t known right now. Each part still checks by itself at night.</p>' : '<p class="tdc-muted">Every part that can be updated from here runs its newest release.</p>'}
${!running && unknown.length && unknown.length < parts.length ? `<p class="tdc-muted">Couldn't check: ${unknown.map((u) => esc(u.name)).join(', ')}.</p>` : ''}
${!running && left.length ? `<p class="tdc-muted">Not included: ${left.map((u) => `${esc(u.name)} (${u.control.pin ? 'pinned' : u.byYaml ? 'set in the install file' : u.control.request ? 'already updating' : 'not reporting'})`).join(', ')}.</p>` : ''}
${prog}
${meOwner ? `<div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="button" popovertarget="dlg-update-all"${ready.length && !running ? '' : ' disabled'}>Update all</button></div>
${ready.length && !running ? `<div class="tdc-dialog tdc-askpw" id="dlg-update-all" popover role="dialog" aria-labelledby="dlg-update-all-t">
<form class="tdc-form" method="post" action="/settings/updates/all">
<h3 class="tdc-dtitle" id="dlg-update-all-t">Update ${ready.length === 1 ? '1 part' : `${ready.length} parts`} now?</h3>
<p>Each restarts for a few seconds, and goes back by itself if the new version doesn't start.${ready.some((u) => u.id === 'dashboard') ? ' The Dashboard goes last, so this page stays up while the others update.' : ''}</p>
<p class="tdc-muted">${ready.map((u) => esc(u.name)).join(', ')}</p>
<div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="submit">Update now</button><button class="tdc-btn" type="button" popovertarget="dlg-update-all" popovertargetaction="hide">Cancel</button></div>
</form></div>` : ''}` : ''}
</section>` : '';
  return settingsLayout('updates', `<p class="tdc-muted">Each part of the suite updates itself at night from tested releases, checks each download, and goes back by itself if a new version doesn't start. Here you can turn that off, update now, or go back to the previous version.${meOwner ? '' : ' <strong>Only an owner can change these.</strong>'} Versions pinned in the install file always win.</p>
${allCard}
${parts.length ? parts.map(card).join('\n') : '<p class="tdc-empty">Updates are managed here in the office\'s one-file install. This copy of the Dashboard updates when its code is deployed.</p>'}`, flash);
}

const WIZARD_LABEL = { practice: 'Practice', opendental: 'Open Dental', modules: 'Modules', staff: 'Staff', https: 'HTTPS', done: 'Done' };

// The office certificate on phones and tablets: a QR code to its download.
function officeCaCard(ca) {
  if (!ca) return '';
  const qr = ca.url && !ca.local ? require('./qr').qrSvg(ca.url, { px: 200, label: 'QR code: download the office certificate' }) : '';
  return `<section class="tdc-card tdc-office-ca">
<h2>Trust the office certificate on a phone or iPad</h2>
${qr ? `<div class="tdc-qr-row"><div class="tdc-qr-box">${qr}</div>
<div><p>Point the iPad's or phone's <strong>camera</strong> at this code and tap the link. It downloads the office certificate from <code>${esc(ca.url)}</code>.</p>
<p class="tdc-muted">Do this once on each device. Until then it shows a "Not secure" warning, and Voice Charting can't use the microphone.</p></div></div>`
    : `<p>${ca.local ? 'This page was opened on the server itself, so a code would point to an address phones can\'t reach. Open the Dashboard from the office address (for example <code>https://nas.local:3443</code>) to see the QR code.' : 'Open <code>/office-ca.crt</code> on this site from each device.'}</p>`}
<p><strong>iPhone or iPad</strong>, after the download (in Safari):</p>
<ol>
<li>Tap <strong>Allow</strong>, then <strong>Close</strong>.</li>
<li>Open <strong>Settings → General → VPN &amp; Device Management</strong>, tap the certificate ending in <strong>local CA</strong>, then <strong>Install</strong>.</li>
<li>Open <strong>Settings → General → About → Certificate Trust Settings</strong> and turn that certificate on.</li>
</ol>
<p class="tdc-muted">Windows, Mac and Android: see <a href="https://github.com/MULLET156/TDC-Office-Installer/blob/main/INSTALL.md#trust-the-office-certificate-on-each-device" target="_blank" rel="noopener">the install guide</a>, "Trust the office certificate". <a href="/office-ca.crt">Download the certificate</a> on this device.</p>
</section>`;
}

function wizardPage({ step, steps, wizard, shared, flash, office, practiceName, gateway, odAddress = '', known, modules, staff, cert, officeCa, ready = {} }) {
  const all = [...steps, 'done'];
  const n = all.indexOf(step);
  // DESIGN.md §5 "Steps" (#105): .tdc-steps; done and skipped steps can be tapped.
  const state = (s) => (wizard.finished.includes(s) ? 'done' : wizard.skipped.includes(s) ? 'skipped' : 'todo');
  const stepItem = (s, i) => {
    const inner = `<span class="tdc-step-n">${i + 1}</span><span class="tdc-step-name">${WIZARD_LABEL[s]}</span>${state(s) === 'skipped' ? '<small>skipped</small>' : ''}`;
    if (s === step) return `<li class="tdc-step" aria-current="step"><span class="tdc-step-n">${i + 1}</span><span class="tdc-step-name">${WIZARD_LABEL[s]}</span></li>`;
    const st = s === 'done' ? 'todo' : state(s);
    return `<li class="tdc-step" data-state="${st}">${st === 'todo' ? inner : `<a href="/settings/wizard/${s}">${inner}</a>`}</li>`;
  };
  const handled = steps.filter((s) => wizard.finished.includes(s) || wizard.skipped.includes(s)).length;
  const progress = `<ol class="tdc-steps" aria-label="Setup steps">${all.map(stepItem).join('')}</ol>
<div class="tdc-steps-now">Step ${n + 1} of ${all.length} · ${esc(WIZARD_LABEL[step])} <div class="tdc-meter" style="--value: ${Math.round((handled / steps.length) * 100)}%"></div></div>`;
  const skip = `<button class="tdc-btn" type="submit" name="action" value="skip" formnovalidate>Skip, do this later</button>`;
  const shell = (title, intro, inner) => layout({
    title: `Setup: ${title}`, pageKind: 'setup',
    body: `<main class="tdc-main">
<header class="tdc-pagehead"><h2><span data-icon="settings"></span>Set up ${esc(BRAND)}</h2></header>
${progress}
${msg(flash)}
<section class="tdc-card">
<h2>Step ${n + 1} of ${all.length}: ${esc(title)}</h2>
<p class="tdc-muted">${intro}</p>
${inner}
</section>
</main>`,
  });
  const o = office || { tz: 'America/Los_Angeles', days: [1, 2, 3, 4, 5], closed: [] };
  const action = `/settings/wizard/${step}`;
  if (step === 'practice') {
    return shell('Practice', 'Your practice\'s name, time zone, clinic days and closed dates. Every module uses these. You can change them later in Settings → Office.', `<form class="tdc-form" method="post" action="${action}">
<label>Practice name<input name="practiceName" maxlength="80" value="${esc(practiceName)}" placeholder="Example Dental" required></label>
<label>Time zone<input name="tz" list="tdc-zones" value="${esc(o.tz)}" required autocomplete="off"><datalist id="tdc-zones">${ZONES.map((z) => `<option value="${z}">`).join('')}</datalist></label>
<fieldset><legend>Clinic days</legend>${[1, 2, 3, 4, 5, 6, 0].map((d) => `<label class="tdc-check"><input type="checkbox" name="days" value="${d}"${o.days.includes(d) ? ' checked' : ''}> ${DAY_NAMES[d]}</label>`).join('')}</fieldset>
<label>Closed dates <span class="tdc-hint">One per line, like 2026-12-25. Optional.</span><textarea name="closed" rows="4" spellcheck="false">${esc(o.closed.join('\n'))}</textarea></label>
<p class="tdc-muted">To show your own logo instead of the Dental Office Suite logo, upload it in Settings → Office after setup.</p>
<div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="submit">Save and continue</button>${skip}</div>
</form>`);
  }
  if (step === 'opendental') {
    const st = gateway?.opendental;
    if (!shared) {
      return shell('Open Dental', 'In the office\'s one-file install, the Open Dental keys are entered here and go straight to the gateway. This copy of the Dashboard isn\'t part of that install, so there\'s nothing to set.', `<form method="post" action="${action}"><div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="submit" name="action" value="skip">Continue</button></div></form>`);
    }
    return shell('Open Dental', 'Pick one of two options. You can change your mind later.', `${odChooser({ action, inUse: st === 'demo' ? 'demo' : st === 'ok' ? 'real' : '', odAddress })}
<form method="post" action="${action}"><div class="tdc-btn-row">${skip}</div></form>`);
  }
  if (step === 'modules') {
    const isOn = (id) => modules.some((m) => m.id === id && m.enabled !== false);
    return shell('Modules', 'Tick the modules this practice uses. A module that\'s off is hidden and gets no Open Dental key; turn it on any time in Settings → Modules.', `<form class="tdc-form" method="post" action="${action}">
<fieldset><legend>Modules</legend>${Object.entries(known).map(([id, k]) => {
    const soon = !isOn(id) && ready[id] === false;
    return `<label class="tdc-check${soon ? ' tdc-soon' : ''}" data-module="${esc(id)}"><input type="checkbox" name="on" value="${esc(id)}"${isOn(id) ? ' checked' : ''}${soon ? ' disabled aria-describedby="soon-' + esc(id) + '"' : ''}> ${esc(k.name)}${k.opendental === 'none' ? ' <span class="tdc-muted">(no Open Dental)</span>' : ''}${soon ? ` <span class="tdc-badge" id="soon-${esc(id)}">Coming soon</span>` : ''}</label>`;
  }).join('<br>')}</fieldset>
${Object.keys(known).some((id) => !isOn(id) && ready[id] === false) ? '<p class="tdc-muted">"Coming soon" modules aren\'t installed on this server yet. They can be switched on once they are.</p>' : ''}
<div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="submit">Save and continue</button>${skip}</div>
</form>`);
  }
  if (step === 'staff') {
    return shell('Staff', 'Add the people who will log in. Each gets their own login, so the history shows who did what. You can add more later in Settings → Staff.', `<p>${staff.map((u) => `<span class="tdc-badge">${esc(u.name)}</span>`).join(' ')}</p>
<form class="tdc-form" method="post" action="${action}" autocomplete="off">
<input type="hidden" name="action" value="add">
<div class="tdc-inline">
<label>Name<input name="name" maxlength="60" required></label>
<label>Login name<input name="username" maxlength="32" required autocapitalize="none"></label>
</div>
${rolesChecks([], { allowOwner: true })}
<div class="tdc-inline">
<label>Password <span class="tdc-hint">At least 10 characters; they can change it later.</span><input type="password" name="password" autocomplete="new-password" required></label>
<label>PIN (optional) <span class="tdc-hint">4–6 digits, for shared tablets</span><input name="pin" inputmode="numeric" maxlength="6"></label>
</div>
<div><button class="tdc-btn" type="submit">Add this person</button></div>
</form>
<form method="post" action="${action}" style="margin-top:16px"><div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="submit" name="action" value="next">Continue</button>${skip}</div></form>`);
  }
  if (step === 'https') {
    const days = cert.validTo ? Math.floor((Date.parse(cert.validTo) - Date.now()) / 86400000) : null;
    return shell('HTTPS', 'Browsers need a secure connection for logins and the microphone.', `<p><strong>${esc(cert.kind)}</strong>${days != null ? ` · ${days} days left` : ''}</p>
${officeCa ? `<p>Until the practice's own certificate is set up, each PC, tablet and phone trusts the office certificate once.</p>${officeCaCard(officeCa)}` : '<p class="tdc-muted">Nothing to do here.</p>'}
<form method="post" action="${action}"><div class="tdc-btn-row"><button class="tdc-btn tdc-btn-primary" type="submit" name="action" value="next">Continue</button>${skip}</div></form>`);
  }
  // done
  const tabFor = { practice: 'office', opendental: 'connections', modules: 'modules', staff: 'staff', https: 'status' };
  const skipped = steps.filter((s) => !wizard.finished.includes(s));
  return shell('Done', skipped.length ? `${BRAND} is ready to use. These steps were skipped; finish them any time:` : `${BRAND} is set up.`, `${skipped.length ? `<ul>${skipped.map((s) => `<li><a href="/settings/${tabFor[s]}">${WIZARD_LABEL[s]}</a> (Settings → ${esc(TABS.find(([id]) => id === tabFor[s])?.[1] || '')})</li>`).join('')}</ul>` : ''}
<p class="tdc-muted">You can run this wizard again from Settings → Status.</p>
<p><a class="tdc-btn tdc-btn-primary" href="/">Go to the home page</a></p>`);
}

// Settings → Office address (lib/publiccert.js): the practice's own name for the Dashboard
// with a Let's Encrypt certificate, through Cloudflare DNS.
function addressPage({ st, meOwner, suggestIp = '', port = '', flash }) {
  const url = st.name ? `https://${st.name}${port && port !== '443' ? `:${port}` : ''}` : '';
  const rurl = st.remote ? `https://${st.remote}${port && port !== '443' ? `:${port}` : ''}` : '';
  const last = st.last ? `<p>${sbadge([st.last.ok ? st.last.message : `Didn't work: ${st.last.message}`, st.last.ok ? 'ok' : 'alert'])}</p>` : '';
  const now = st.running
    ? `<div class="tdc-msg tdc-msg-info" data-tdc-pending><p><strong>Working on it…</strong> Setting the address and asking Let's Encrypt for the certificate. This usually takes 1 to 5 minutes; this page updates by itself.</p></div>`
    : st.active
      ? `<div class="tdc-msg tdc-msg-ok"><p><strong>In use.</strong> Open the Dashboard at <a href="${esc(url)}">${esc(url)}</a> on every computer, tablet and phone in the office. No device has to trust the office certificate for it. The certificate renews by itself.</p>${st.remoteActive ? `<p><strong>Away from the office:</strong> with Tailscale on, open <a href="${esc(rurl)}">${esc(rurl)}</a>.</p>` : ''}</div>`
      : '';
  const form = meOwner ? `<form class="tdc-form" method="post" action="/settings/address">
<input type="hidden" name="action" value="save">
<label>Office address <span class="tdc-hint">a name under your own domain, for example office.example.com</span><input name="name" required maxlength="253" autocomplete="off" spellcheck="false" inputmode="url" value="${esc(st.name)}" placeholder="office.example.com"></label>
<label>This server's address in the office <span class="tdc-hint">the address you use today, for example 192.168.1.200. The name points here, so it only works inside the office.</span><input name="ip" required maxlength="15" inputmode="decimal" autocomplete="off" value="${esc(st.ip || suggestIp)}" placeholder="192.168.1.200"></label>
<label>Cloudflare token <span class="tdc-hint">${st.tokenSet ? 'Saved. Leave empty to keep it.' : 'Cloudflare → My Profile → API Tokens → Create Token → "Edit zone DNS", for this domain only.'}</span><input type="password" name="token" maxlength="200" autocomplete="off" spellcheck="false"${st.tokenSet ? '' : ' required'}></label>
<h3>Away from the office (optional)</h3>
<p class="tdc-muted">A second name for when you're at home or travelling. It points to this server's Tailscale address, so it only works on devices signed in to the practice's Tailscale, and it never clashes with a home network. The same certificate covers both names.</p>
<label>Away address <span class="tdc-hint">another name under the same domain, for example remote.example.com</span><input name="remote" maxlength="253" autocomplete="off" spellcheck="false" inputmode="url" value="${esc(st.remote)}" placeholder="remote.example.com"></label>
<label>This server's Tailscale address <span class="tdc-hint">starts with 100. (Tailscale → Machines)</span><input name="remoteIp" maxlength="15" inputmode="decimal" autocomplete="off" value="${esc(st.remoteIp)}" placeholder="100.x.x.x"></label>
<label>E-mail for certificate notices <span class="tdc-hint">optional; Let's Encrypt writes only if renewing keeps failing</span><input type="email" name="email" maxlength="120" value="${esc(st.email)}"></label>
<div><button class="tdc-btn tdc-btn-primary" type="submit"${st.running ? ' disabled' : ''}>Save and get the certificate</button></div>
</form>` : '<p class="tdc-muted">Only an owner can change the office address.</p>';
  const more = meOwner && st.name ? `<div class="tdc-btn-row" style="margin-top:12px">
<form method="post" action="/settings/address"><input type="hidden" name="action" value="renew"><button class="tdc-btn" type="submit"${st.running ? ' disabled' : ''}>Check again now</button></form>
<form method="post" action="/settings/address"><input type="hidden" name="action" value="clear"><button class="tdc-btn tdc-btn-danger" type="submit"${st.running ? ' disabled' : ''}>Stop using it</button></form>
</div>` : '';
  return settingsLayout('address', `<div class="tdc-card">
<h2>Office address</h2>
<p class="tdc-muted">Give the Dashboard a name under your own domain, like <span class="tdc-mono">office.example.com</span>, with a free certificate from Let's Encrypt that every browser already trusts. The domain's DNS must be at Cloudflare. Nothing is opened to the internet: the name points to this server's office address, and Let's Encrypt checks a DNS record instead of visiting the server.</p>
${now}
${last}
${form}
${more}
</div>
<div class="tdc-card">
<h2>Making the Cloudflare token</h2>
<ol>
<li>Sign in at dash.cloudflare.com → <strong>My Profile</strong> → <strong>API Tokens</strong> → <strong>Create Token</strong>.</li>
<li>Use the <strong>Edit zone DNS</strong> template. Under <strong>Zone Resources</strong> pick <strong>Specific zone</strong> and your domain.</li>
<li><strong>Continue to summary</strong> → <strong>Create Token</strong>, then copy it into the box above. Cloudflare shows it once.</li>
</ol>
<p class="tdc-muted">The token can only change DNS records of that one domain. It's kept on this server, never shown again, and not put in logs.</p>
</div>`, flash);
}

function backupPage({ last, lastAgo = '', reminder, meOwner, shared, tz, flash }) {
  const when = (t) => { try { return new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) }); } catch { return t; } };
  return settingsLayout('backup', `<p class="tdc-muted">One file, locked with a passphrase, that holds everything needed to set the suite up again on a new machine: staff logins, settings, module switches, keys (including the Open Dental keys, inside the gateway's part) and the office certificate. It never holds Open Dental's own data or the modules' saved lists and drafts; those are in the data folder, which TrueNAS backs up.</p>
<p>${last ? `Last backup: <strong>${esc(lastAgo || when(last.at))}</strong> <span class="tdc-muted">(${esc(when(last.at))})</span>.` : 'No settings backup yet.'} ${reminder ? `<span class="tdc-badge-warn">${esc(reminder)}</span>` : last ? '<span class="tdc-badge-ok">Up to date</span>' : ''}</p>
${meOwner ? `<form class="tdc-form tdc-card" method="post" action="/settings/backup/make" autocomplete="off">
<h2>Make a backup</h2>
<div class="tdc-msg tdc-msg-info"><strong>If you lose the passphrase, the backup can't be opened by anyone.</strong> Write it down and keep it with the office's important papers.</div>
<label>Passphrase <span class="tdc-hint">At least 12 characters. A few unrelated words work well.</span><input type="password" name="passphrase" minlength="12" required autocomplete="new-password"></label>
<label>Passphrase again<input type="password" name="passphrase2" minlength="12" required autocomplete="new-password"></label>
<label>Your password <span class="tdc-hint">Asked again before a backup is made.</span><input type="password" name="password" required autocomplete="current-password"></label>
<div><button class="tdc-btn tdc-btn-primary" type="submit">Make backup</button></div>
<p class="tdc-muted">${shared ? 'The gateway adds its own locked part; this takes a few seconds.' : 'This copy of the Dashboard has no gateway, so the file holds the Dashboard\'s part only.'} The file downloads to this computer. Keep it on a USB stick or in Google Drive: it's locked.</p>
</form>` : '<p class="tdc-msg tdc-msg-info">Only an owner can make a backup.</p>'}
<p class="tdc-muted">To restore, open a new, empty Dashboard and choose <strong>Restore from a backup</strong> on its first screen.</p>`, flash);
}

function historyPage({ entries, names, tz, flash }) {
  const when = (t) => {
    try { return new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', ...(tz ? { timeZone: tz } : {}) }); } catch { return t; }
  };
  const label = Object.fromEntries(TABS);
  const rows = entries.map((e) => `<tr><td class="tdc-mono">${esc(when(e.time))}</td><td>${esc(names[e.user] || e.user)}</td><td>${esc(label[e.area] || e.area)}</td><td>${esc(e.what)}</td></tr>`).join('');
  return settingsLayout('history', `<p class="tdc-muted">Every change made in Settings: who, when and what. Passwords, PINs, keys and tokens are never recorded, only that they were changed.</p>
${entries.length ? `<div class="tdc-table-wrap"><table class="tdc-table"><thead><tr><th>When</th><th>Who</th><th>Section</th><th>What changed</th></tr></thead><tbody>${rows}</tbody></table></div>` : '<p class="tdc-empty">No changes yet.</p>'}`, flash);
}

function errorPage({ status, title, text, loggedIn }) {
  const inner = `<div class="tdc-card"><h1>${esc(title)}</h1><p>${esc(text)}</p><p><a class="tdc-btn" href="/">Go to the home page</a></p></div>`;
  return loggedIn
    ? layout({ title, body: `<main class="tdc-main" style="max-width:640px">${inner}</main>` })
    : narrow(title, `${logoBlock('Office Dashboard')}${inner}`);
}

module.exports = {
  sameSiteReload, addressPage, settingsIndexPage, restoredPage, backupPage, setBrand, wizardPage, updatesPage, providersPage, statusPage, connectionsPage, officePage, historyPage,
  layout, setupPage, loginPage, lockPage, homePage, accountPage,
  staffPage, modulesPage, linksPage, tilesPage, sessionsPage, errorPage, ROLE_LABELS,
};
