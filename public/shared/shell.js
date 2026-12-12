/* TDC Office shared shell (CONTRACT §6, DESIGN.md §5). Include on every page:
 *   <link rel="stylesheet" href="/shared/tdc.css">
 *   <script src="/shared/shell.js" defer></script>
 *   <body data-module="daysheet"> ... <main class="tdc-main"> ... </main>
 *
 * What it does:
 * - Draws the header: logo | app name + date | Apps, user, theme, Lock, Log out,
 *   and on row 2 the page's own buttons (<nav class="tdc-actions">).
 * - Phones (640px and narrower): mark + app name + initials; the page banner
 *   (.tdc-pagehead) and search row (.tdc-find) move into the header; status tiles
 *   (.tdc-stats) become the bottom tab bar with a "More" tab holding everything else.
 * - Light/dark theme (follows the device; the theme button overrides it).
 * - Fills in icons: <span data-icon="bell"></span> becomes the shared icon.
 * - Keeps the login alive while someone is using the page, and sends them to
 *   the lock or login screen when needed.
 * Modules can use window.TDC.icon(name) and window.TDC.ready (resolves to { me, nav }).
 */
(function () {
  'use strict';

  var ICONS = {
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
    beaker: '<path d="M9 3h6M10 3v6.2L4.8 18.6A1.6 1.6 0 0 0 6.2 21h11.6a1.6 1.6 0 0 0 1.4-2.4L14 9.2V3M7 15h10"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3M7.5 15h9"/>',
    tooth: '<path d="M7 3.5c-2.4 0-4 2-4 4.6 0 2.3 1 3.6 1.6 5.5.7 2.4.8 7.4 2.6 7.4 1.6 0 1.5-4.6 2.2-6 .4-.8 1-1.1 1.6-1.1s1.2.3 1.6 1.1c.7 1.4.6 6 2.2 6 1.8 0 1.9-5 2.6-7.4.6-1.9 1.6-3.2 1.6-5.5 0-2.6-1.6-4.6-4-4.6-1.8 0-2.6 1-4 1s-2.2-1-4-1z"/>',
    box: '<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
    wrench: '<path d="M15 4.2a5 5 0 0 0-6 6.3L3.5 16a2.1 2.1 0 0 0 3 3L12 13.5a5 5 0 0 0 6.3-6l-3 3-2.6-.7-.7-2.6z"/>',
    home: '<path d="M3 11 12 4l9 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
    // CONTRACT §4 (#206, #224, Ryan): `shield` = insurance; `shield-check` = insurance that was
    // confirmed / verified. Shared Design's drawing.
    shield: '<path d="M12 3 5 6v5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6l-7-3Z"/>',
    'shield-check': '<path d="M12 3 5 6v5c0 4.4 3 8.3 7 9.5 4-1.2 7-5.1 7-9.5V6l-7-3Z"/><path d="m9 12 2 2 4-4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    logout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M9 16l-4-4 4-4M5 12h11"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    grid: '<rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/>',
    link: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    alert: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.01"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    pending: '<circle cx="12" cy="12" r="8.5" stroke-dasharray="3 3"/>',
    check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.2 2.4 2.4 4.8-5"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5"/><path d="M3.5 4v4.5H8M12 8v4l3 2"/>',
    dollar: '<path d="M12 3v18M16.5 7.5c-.8-1.3-2.4-2-4.5-2-2.6 0-4.5 1.3-4.5 3.3 0 4.5 9 2.3 9 6.8 0 2-1.9 3.4-4.5 3.4-2.2 0-3.9-.8-4.7-2.2"/>',
    xray: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8.6 7.5c-1.3 0-2.1 1-2.1 2.3 0 1.5.6 2.4 1 4.2.3 1.4.6 2.5 1.3 2.5.6 0 .9-.9 1.1-2.1l.4-1.6h1.4l.4 1.6c.2 1.2.5 2.1 1.1 2.1.7 0 1-1.1 1.3-2.5.4-1.8 1-2.7 1-4.2 0-1.3-.8-2.3-2.1-2.3-1.1 0-1.8.6-3.4.6s-2.3-.6-3.4-.6z"/>',
    'phone-off': '<path d="M5.5 3.5H9l1.5 4-2.2 1.6a12 12 0 0 0 6.6 6.6l1.6-2.2 4 1.5v3.5a2 2 0 0 1-2 2A16 16 0 0 1 3.5 5.5a2 2 0 0 1 2-2z"/><path d="M21 3L3 21"/>',
    'user-plus': '<circle cx="9.5" cy="8" r="3.5"/><path d="M3.5 20a6 6 0 0 1 12 0M19 8v6M16 11h6"/>',
    clipboard: '<rect x="5" y="4.5" width="14" height="16.5" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 10l1.2 1.2L12 9M8.5 15.5l1.2 1.2L12 14.5M14 10.5h2M14 16h2"/>',
    note: '<path d="M13 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6"/><path d="M8 8h8M8 12h8M8 16h3"/><path d="M14.5 21v-2.3l5-5 2.3 2.3-5 5z"/>',
    truck: '<path d="M2.5 6h11v10h-11zM13.5 9.5h4l3 3.5v3h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="16.5" cy="17.5" r="1.8"/>',
    cart: '<path d="M3 4h2.5l2.2 10.5h10.6L20.5 7H6.3"/><circle cx="9" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
    // Page icons for Settings (Dashboard #52); not app icons (CONTRACT §4 lists those).
    database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.6-4.5L3 9M4 13a8 8 0 0 0 14.6 4.5L21 15M3 4v5h5M21 20v-5h-5"/>',
    pulse: '<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21"/>',
    pause: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6M14 9v6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    filter: '<path d="M4 5h16l-6 7.5V19l-4 1.5v-8z"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>'
  };

  function icon(name) {
    return '<svg class="tdc-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + (ICONS[name] || ICONS.home) + '</svg>';
  }

  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'html') e.innerHTML = attrs[k]; // only ever our own icon markup
      else e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  function withIcon(node, name) { node.insertAdjacentHTML('afterbegin', icon(name)); return node; }

  function hydrateIcons(root) {
    (root || document).querySelectorAll('[data-icon]:not([data-icon-done])').forEach(function (n) {
      n.setAttribute('data-icon-done', '');
      n.insertAdjacentHTML('afterbegin', icon(n.getAttribute('data-icon')));
    });
  }

  // ---------- Theme (DESIGN.md §6) ----------
  var THEME_KEY = 'tdc-theme';
  var darkMq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function storedTheme() { try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; } }
  function isDark() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return !!(darkMq && darkMq.matches);
  }
  function applyTheme(t) {
    if (t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    swapLogos();
    var b = document.querySelector('[data-tdc-theme-btn]');
    if (b) {
      b.innerHTML = icon(isDark() ? 'sun' : 'moon');
      b.setAttribute('aria-label', isDark() ? 'Switch to light theme' : 'Switch to dark theme');
      b.setAttribute('title', b.getAttribute('aria-label'));
    }
  }
  function toggleTheme() {
    var next = isDark() ? 'light' : 'dark';
    // Back to "follow the device" when the choice matches the device anyway.
    var device = darkMq && darkMq.matches ? 'dark' : 'light';
    try { if (next === device) localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode */ }
    applyTheme(next === device ? null : next);
  }
  // Logos: <img data-src-light="…" data-src-dark="…">
  function swapLogos() {
    var dark = isDark();
    document.querySelectorAll('img[data-src-dark]').forEach(function (img) {
      var want = dark ? img.getAttribute('data-src-dark') : img.getAttribute('data-src-light');
      if (want && img.getAttribute('src') !== want) img.setAttribute('src', want);
    });
  }
  applyTheme(storedTheme());
  if (darkMq && darkMq.addEventListener) darkMq.addEventListener('change', function () { applyTheme(storedTheme()); });

  // ---------- Talking to the Dashboard ----------
  function bg(url, opts) {
    opts = opts || {};
    opts.credentials = 'same-origin';
    opts.headers = Object.assign({ 'X-TDC-Background': '1', 'Accept': 'application/json' }, opts.headers || {});
    return fetch(url, opts);
  }
  function getJson(url) {
    return bg(url).then(function (r) {
      if (r.status === 401) { goLogin(); throw new Error('Logged out'); }
      if (r.status === 423) { goLock(); throw new Error('Locked'); }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }
  function here() { return location.pathname + location.search; }
  function goLogin() { location.href = '/login?next=' + encodeURIComponent(here()); }
  function goLock() { location.href = '/lock?next=' + encodeURIComponent(here()); }

  // ---------- Header ----------
  var phoneMq = window.matchMedia ? window.matchMedia('(max-width: 640px)') : null;
  var isPhone = function () { return !!(phoneMq && phoneMq.matches); };
  var parts = {};

  function longDate(d) {
    return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
  }
  function greeting() {
    var h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  }
  function initials(name) {
    var w = String(name || '').replace(/^(dr\.?|mr\.?|mrs\.?|ms\.?)\s+/i, '').replace(/,.*$/, '').split(/\s+/).filter(function (x) { return /^[A-Za-z]/.test(x) && !/^(dds|dmd|rdh|md|phd|jr|sr)\.?$/i.test(x); });
    return ((w[0] || '?').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
  }

  function logoImg(cls, light, dark, alt) {
    var img = el('img', { 'class': cls, src: isDark() ? dark : light, 'data-src-light': light, 'data-src-dark': dark, alt: alt });
    return img;
  }

  function buildHeader() {
    var moduleId = document.body.getAttribute('data-module') || 'dashboard';
    var header = el('header', { 'class': 'tdc-header' });
    var row = el('div', { 'class': 'tdc-header-in' });

    var practice = 'Dental Office Suite'; // replaced by the practice's name once /api/nav answers
    // DESIGN.md §5 (#289): the logo sits on a white tile in the tinted header, so it's always the light one.
    var brand = el('a', { 'class': 'tdc-brand', href: '/', 'aria-label': practice + ' — Home' }, [
      logoImg('tdc-logo-full', '/shared/logo-horizontal.png', '/shared/logo-horizontal.png', practice),
      logoImg('tdc-logo-mark', '/shared/logo-mark.png', '/shared/logo-mark.png', practice)
    ]);
    // The module chip + name is one button: Go to… on desktop, the Switch to… sheet on phones.
    var chip = el('span', { 'class': 'tdc-modchip', 'aria-hidden': 'true', html: icon(moduleId === 'dashboard' ? 'home' : 'grid') });
    var title = el('span', { 'class': 'tdc-appname-title', text: document.body.getAttribute('data-module-name') || (moduleId === 'dashboard' ? 'Dental Dashboard' : '') });
    var caret = el('span', { 'class': 'tdc-modswitch-caret', 'aria-hidden': 'true', html: icon('down') });
    var sw = el('button', { type: 'button', 'class': 'tdc-modswitch', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, [chip, title, caret]);
    var date = el('div', { 'class': 'tdc-appname-date' });
    var dateText = longDate(new Date());
    if (moduleId === 'dashboard' && location.pathname === '/') dateText += ' · ' + greeting();
    date.textContent = dateText;
    var appname = el('div', { 'class': 'tdc-appname' }, [sw, date]);

    var row1 = el('div', { 'class': 'tdc-hrow1' });
    var row2 = el('div', { 'class': 'tdc-hrow2' });
    var right = el('div', { 'class': 'tdc-hright' }, [row1, row2]);
    var userBtn = el('button', { type: 'button', 'class': 'tdc-hctl tdc-user-btn', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Menu' });

    row.appendChild(brand); row.appendChild(appname); row.appendChild(right); row.appendChild(userBtn);
    header.appendChild(row);
    var phoneBox = el('div', { 'class': 'tdc-header-phone' });
    header.appendChild(phoneBox);
    document.body.insertBefore(header, document.body.firstChild);

    parts = { header: header, title: title, chip: chip, sw: sw, row1: row1, row2: row2, userBtn: userBtn, phoneBox: phoneBox, moduleId: moduleId };
  }

  var openMenu = null;
  function closeMenus() {
    if (!openMenu) return;
    openMenu.panel.hidden = true;
    if (openMenu.scrim) openMenu.scrim.hidden = true;
    openMenu.btn.setAttribute('aria-expanded', 'false');
    openMenu = null;
  }
  function toggle(btn, panel, scrim) {
    var wasOpen = openMenu && openMenu.panel === panel;
    closeMenus();
    if (wasOpen) return;
    panel.hidden = false;
    if (scrim) scrim.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    openMenu = { btn: btn, panel: panel, scrim: scrim };
    var first = panel.querySelector('a, button');
    if (first) first.focus();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && openMenu) { var b = openMenu.btn; closeMenus(); b.focus(); } });
  document.addEventListener('click', function (e) {
    if (openMenu && !openMenu.panel.contains(e.target) && !openMenu.btn.contains(e.target)) closeMenus();
  });

  function postForm(action, label, iconName, cls, next) {
    var f = el('form', { method: 'post', action: action });
    if (next) f.appendChild(el('input', { type: 'hidden', name: 'next', value: here() }));
    f.appendChild(withIcon(el('button', { type: 'submit', 'class': cls || '' }, [label]), iconName));
    return f;
  }

  function fillHeader(me, nav) {
    if (nav && nav.practice) {
      document.querySelectorAll('.tdc-brand').forEach(function (a) { a.setAttribute('aria-label', nav.practice + ' — Home'); });
      document.querySelectorAll('.tdc-brand img').forEach(function (img) { img.setAttribute('alt', nav.practice); });
    }
    var cur = (nav.modules || []).filter(function (m) { return m.id === parts.moduleId; })[0];
    if (cur && !parts.title.textContent) parts.title.textContent = cur.name;
    if (!parts.title.textContent) parts.title.textContent = 'Dental Dashboard';
    document.title = document.title || parts.title.textContent;

    // CONTRACT §6: a Demo data badge on every page while the gateway is
    // connected to the shared demo Open Dental. Modules don't draw their own.
    if (nav && nav.demo && !document.querySelector('.tdc-demo-badge')) {
      // Beside the title, not inside it, so a long title's ellipsis never hides it.
      // DESIGN.md §5 "Demo data badge" (#146): a button, so the explanation works on iPads and phones.
      var badge = el('button', { type: 'button', 'class': 'tdc-demo-badge tdc-compact', 'aria-label': 'Demo data: invented patients. Tap for details' });
      badge.innerHTML = icon('beaker') + '<span>Demo data</span>';
      badge.addEventListener('click', function () { toast('Demo Open Dental: invented patients. Nothing here reaches a real chart.'); });
      var titleRow = el('div', { 'class': 'tdc-title-row' });
      parts.sw.parentNode.insertBefore(titleRow, parts.sw);
      titleRow.appendChild(parts.sw);
      titleRow.appendChild(badge);
    }

    // Row 1: Apps, user, theme, Lock, Log out
    var row1 = parts.row1;
    // DESIGN.md §5 (#289): the module bar replaces the Apps button; Settings keeps its own.
    if (nav.settings) {
      var setLink = withIcon(el('a', { 'class': 'tdc-hctl', href: '/settings' }, ['Settings']), 'settings');
      if (location.pathname.indexOf('/settings') === 0) setLink.setAttribute('aria-current', 'page');
      row1.appendChild(setLink);
    }
    buildSwitching(nav);
    var userLink = el('a', { 'class': 'tdc-hctl', href: '/account', title: 'My account' }, [el('span', { 'class': 'tdc-initials', text: initials(me.name) }), me.name]);
    if (location.pathname === '/account') userLink.setAttribute('aria-current', 'page');
    row1.appendChild(userLink);
    var themeBtn = el('button', { type: 'button', 'class': 'tdc-hctl', 'data-tdc-theme-btn': '' });
    themeBtn.addEventListener('click', toggleTheme);
    row1.appendChild(themeBtn);
    if (nav.canLock) row1.appendChild(postForm('/lock', 'Lock', 'lock', 'tdc-hctl', true));
    row1.appendChild(postForm('/logout', 'Log out', 'logout', 'tdc-hctl'));
    applyTheme(storedTheme());

    // Phone: initials ▾ opens the More sheet.
    parts.userBtn.appendChild(el('span', { 'class': 'tdc-initials', text: initials(me.name) }));
    // axe label-content-name-mismatch (#47): the accessible name starts with the visible initials.
    parts.userBtn.setAttribute('aria-label', initials(me.name) + ', menu for ' + me.name);
    parts.userBtn.insertAdjacentHTML('beforeend', icon('down'));
    buildMore(me, nav);
  }

  // ---------- Which module you're in, and switching modules (DESIGN.md §5, #289) ----------
  // The office's module order comes from /api/nav (Settings → Modules); this is the standard one,
  // used until it answers. A module's Alt number is its place in the order (Home 1), so it never
  // moves when another module is switched on or off.
  var ORDER = ['dashboard', 'daysheet', 'finder', 'insurance', 'voice', 'numbers', 'lab', 'supply', 'maintenance'];
  var SHORT = { dashboard: 'Home', daysheet: 'Daysheet', finder: 'Finder', insurance: 'Insurance', voice: 'Voice', numbers: 'Numbers', lab: 'Lab', supply: 'Supply', maintenance: 'Maint.' };
  // Kept for this browser tab only (sessionStorage). Paths only, never a query string:
  // patient details never go into browser storage (CONTRACT).
  function ss(k, v) {
    try {
      if (v === undefined) return JSON.parse(sessionStorage.getItem('tdc:' + k) || 'null');
      sessionStorage.setItem('tdc:' + k, JSON.stringify(v));
    } catch (e) { return null; }
    return null;
  }
  function modulesOf(nav) {
    var list = [{ id: 'dashboard', name: 'Home', short: 'Home', icon: 'home', home: '/', nav: [] }];
    (nav.modules || []).forEach(function (m) { list.push({ id: m.id, name: m.name, short: SHORT[m.id] || m.name, icon: m.icon, home: m.href, nav: m.nav || [] }); });
    (nav.links || []).forEach(function (l) { if (ORDER.indexOf(l.id) >= 0) list.push({ id: l.id, name: l.name, short: SHORT[l.id] || l.name, icon: l.icon, home: l.url, nav: [], external: true }); });
    var order = nav.order || ORDER;
    var rank = function (m) { var i = order.indexOf(m.id); return i < 0 ? 99 : i; };
    return list.map(function (m, i) {
      m.i = i;
      var r = order.indexOf(m.id);
      m.alt = r >= 0 && r < 9 ? r + 1 : 0;
      return m;
    }).sort(function (a, b) { return rank(a) - rank(b) || a.i - b.i; });
  }
  // "Back where you were": the page last open in that module, this tab; its home if it's the current one.
  function hrefOf(m) {
    if (m.external || m.id === 'dashboard' || m.id === parts.moduleId) return m.home;
    return ss('last:' + m.id) || m.home;
  }
  function samePath(a, b) { return String(a || '').replace(/[?#].*$/, '').replace(/\/+$/, '') === String(b || '').replace(/[?#].*$/, '').replace(/\/+$/, ''); }
  function rememberPage(mods) {
    var cur = parts.moduleId, path = location.pathname;
    if (cur !== 'dashboard') ss('last:' + cur, path);
    var mod = mods.filter(function (m) { return m.id === cur; })[0];
    var label = '';
    if (cur === 'dashboard') label = path === '/' ? 'Home' : (document.title || '').split(' · ')[0];
    else if (mod) {
      // Only labels from the module's own manifest: a page title could hold a patient's name.
      var n = mod.nav.filter(function (x) { return samePath(x.href, path); })[0];
      label = n ? n.label : samePath(mod.home, path) ? mod.name : '';
    }
    if (!label || !mod) return;
    var recent = (ss('recent') || []).filter(function (r) { return r.p !== path; });
    recent.unshift({ p: path, label: label.slice(0, 60), mod: cur });
    ss('recent', recent.slice(0, 6));
  }
  function goTo(m, newTab) {
    var href = hrefOf(m);
    if (m.external || newTab) window.open(href, '_blank', 'noopener'); else location.href = href;
  }
  function countBadge(id, counts) {
    var c = counts && counts[id];
    if (!c || id === parts.moduleId) return null;
    // The pill holds a number only: tile values like "4 to check" were cut off ("4 to che").
    var n = String(c.value == null ? '' : c.value).match(/^\s*(\d[\d,]*)/);
    if (!n) return null;
    return el('span', { 'class': 'tdc-modbar-count', 'data-status': c.status, text: n[1], title: String(c.value) });
  }
  function pillLink(m, cls) {
    var a = el('a', { 'class': cls, href: hrefOf(m), 'data-module': m.id }, [el('span', { 'class': 'tdc-modbar-icon', 'aria-hidden': 'true', html: icon(m.icon) }), el('span', { 'class': 'tdc-modbar-name', text: m.short })]);
    if (m.external) { a.target = '_blank'; a.rel = 'noopener'; }
    if (m.id === parts.moduleId) a.setAttribute('aria-current', 'page');
    return a;
  }
  function typing(t) { return t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)); }

  function buildSwitching(nav) {
    var mods = modulesOf(nav);
    var cur = mods.filter(function (m) { return m.id === parts.moduleId; })[0];
    if (cur && cur.id !== 'dashboard') parts.chip.innerHTML = icon(cur.icon);
    rememberPage(mods);

    // 1. Module bar at the very top of the page, above the header (Ryan, 2026-12-03; wider than
    // 640px). It scrolls away; the header stays pinned as before.
    var bar = el('nav', { 'class': 'tdc-modbar', 'aria-label': 'Modules' });
    var inner = el('div', { 'class': 'tdc-modbar-in' });
    mods.forEach(function (m) { inner.appendChild(pillLink(m, 'tdc-modbar-pill')); });
    bar.appendChild(inner);
    parts.header.parentNode.insertBefore(bar, parts.header);

    // 2. Go to… (Ctrl/⌘ + K, or the module name on desktop).
    var scrim = el('div', { 'class': 'tdc-scrim tdc-goto-scrim', hidden: '' });
    var box = el('div', { 'class': 'tdc-dialog tdc-goto', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tdc-goto-t', hidden: '' });
    var input = el('input', { type: 'search', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'tdc-goto-list', 'aria-autocomplete': 'list', 'aria-label': 'Find a module or page', placeholder: 'Type a module or page', autocomplete: 'off', spellcheck: 'false' });
    var list = el('ul', { 'class': 'tdc-goto-list', id: 'tdc-goto-list', role: 'listbox', 'aria-label': 'Go to' });
    box.appendChild(el('h2', { id: 'tdc-goto-t', text: 'Go to' }));
    box.appendChild(input);
    box.appendChild(list);
    box.appendChild(el('p', { 'class': 'tdc-goto-keys', html: '<kbd>↑</kbd> <kbd>↓</kbd> choose · <kbd>Enter</kbd> open · <kbd>Esc</kbd> close' }));
    document.body.appendChild(scrim);
    document.body.appendChild(box);
    var items = [], active = 0, opener = null;
    function entries() {
      var out = [];
      mods.forEach(function (m) { out.push({ group: 'Modules', text: m.name, sub: '', m: m, key: m.alt ? 'Alt + ' + m.alt : '' }); });
      mods.forEach(function (m) {
        if (m.nav.length < 2) return;
        m.nav.forEach(function (n) { out.push({ group: 'Pages', text: n.label, sub: m.short, m: m, href: n.href }); });
      });
      if (nav.settings) out.push({ group: 'Pages', text: 'Settings', sub: 'Home', m: mods[0], href: '/settings' });
      var byId = {}; mods.forEach(function (m) { byId[m.id] = m; });
      (ss('recent') || []).filter(function (r) { return byId[r.mod] && r.p !== location.pathname; }).slice(0, 5).forEach(function (r) {
        out.push({ group: 'Recent', text: r.label, sub: byId[r.mod].short, m: byId[r.mod], href: r.p });
      });
      return out;
    }
    function render() {
      var q = input.value.trim().toLowerCase();
      list.innerHTML = '';
      var seen = {};
      items = entries().filter(function (e) {
        if (q && (e.text + ' ' + e.sub).toLowerCase().indexOf(q) < 0) return false;
        // While searching, a page listed twice (Pages and Recent) shows once.
        var k = e.href || e.m.id;
        if (q && seen[k]) return false;
        seen[k] = true; return true;
      });
      var last = '';
      items.forEach(function (e, i) {
        if (e.group !== last) { list.appendChild(el('li', { 'class': 'tdc-goto-group', role: 'presentation', text: e.group })); last = e.group; }
        var li = el('li', { 'class': 'tdc-goto-item', role: 'option', id: 'tdc-goto-' + i, 'data-module': e.m.id, 'aria-selected': 'false' }, [
          el('span', { 'class': 'tdc-modchip tdc-modchip-sm', 'aria-hidden': 'true', html: icon(e.m.icon) }),
          el('span', { 'class': 'tdc-goto-text', text: e.text + (e.sub ? ' · ' + e.sub : '') })
        ]);
        if (e.key) li.appendChild(el('kbd', { text: e.key }));
        li.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        li.addEventListener('click', function () { open(i); });
        list.appendChild(li);
      });
      if (!items.length) list.appendChild(el('li', { 'class': 'tdc-goto-none', role: 'presentation', text: 'Nothing matches.' }));
      setActive(0);
    }
    function setActive(i) {
      if (!items.length) { input.removeAttribute('aria-activedescendant'); return; }
      active = (i + items.length) % items.length;
      list.querySelectorAll('[role=option]').forEach(function (o) { o.setAttribute('aria-selected', String(o.id === 'tdc-goto-' + active)); });
      input.setAttribute('aria-activedescendant', 'tdc-goto-' + active);
      var o = document.getElementById('tdc-goto-' + active);
      if (o && o.scrollIntoView) o.scrollIntoView({ block: 'nearest' });
    }
    function open(i) {
      var e = items[i]; if (!e) return;
      close(false);
      if (e.href) { if (e.m.external) window.open(e.href, '_blank', 'noopener'); else location.href = e.href; } else goTo(e.m);
    }
    function show() {
      closeMenus();
      opener = document.activeElement;
      input.value = '';
      render();
      scrim.hidden = false; box.hidden = false;
      parts.sw.setAttribute('aria-expanded', 'true');
      input.focus();
    }
    function close(refocus) {
      if (box.hidden) return;
      scrim.hidden = true; box.hidden = true;
      parts.sw.setAttribute('aria-expanded', 'false');
      if (refocus !== false && opener && opener.focus) opener.focus();
    }
    input.addEventListener('input', render);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setActive(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(active - 1); }
      else if (e.key === 'Enter') { e.preventDefault(); open(active); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); } // focus stays in the dialog
    });
    scrim.addEventListener('click', function () { close(); });

    // 3. Phones: "Switch to…" sheet.
    var sScrim = el('div', { 'class': 'tdc-more-scrim tdc-modsheet-scrim', hidden: '' });
    var sheet = el('div', { 'class': 'tdc-modsheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tdc-modsheet-t', hidden: '' });
    sheet.appendChild(el('h2', { id: 'tdc-modsheet-t', text: 'Switch to…' }));
    var grid = el('div', { 'class': 'tdc-modsheet-grid' });
    mods.forEach(function (m) { grid.appendChild(pillLink(m, 'tdc-modsheet-tile')); });
    sheet.appendChild(grid);
    document.body.appendChild(sScrim);
    document.body.appendChild(sheet);
    sScrim.addEventListener('click', closeMenus);

    parts.sw.setAttribute('aria-label', parts.title.textContent + ', switch module');
    parts.sw.addEventListener('click', function (e) {
      e.stopPropagation();
      if (isPhone()) toggle(parts.sw, sheet, sScrim); else show();
    });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (box.hidden) show(); else close();
        return;
      }
      if (e.key === 'Escape' && !box.hidden) { close(); return; }
      // Alt + 1 … 9, in the bar's order; never while typing in a field.
      var d = /^Digit([1-9])$/.exec(e.code || '');
      if (e.altKey && !e.ctrlKey && !e.metaKey && d && !typing(e.target) && box.hidden) {
        var m = mods.filter(function (x) { return x.alt === Number(d[1]); })[0];
        if (m) { e.preventDefault(); goTo(m); }
      }
    });

    // Counts on the other modules' pills (their red or amber tile).
    getJson('/api/counts').then(function (r) {
      document.querySelectorAll('.tdc-modbar-pill, .tdc-modsheet-tile').forEach(function (a) {
        var b = countBadge(a.getAttribute('data-module'), r.counts);
        if (b) {
          a.appendChild(b);
          a.setAttribute('aria-label', a.textContent.replace(b.textContent, '').trim() + ', ' + b.textContent + (b.getAttribute('data-status') === 'alert' ? ' need attention' : ' to check'));
        }
      });
    }).catch(function () {});
    parts.goto = { show: show, close: close };
  }

  // ---------- Phone: bottom tab bar + More sheet ----------
  function buildMore(me, nav) {
    var scrim = el('div', { 'class': 'tdc-more-scrim', hidden: '' });
    var sheet = el('div', { 'class': 'tdc-more-sheet', role: 'dialog', 'aria-label': 'More', hidden: '' });
    var actionsSlot = el('div', { 'class': 'tdc-more-actions' });
    sheet.appendChild(actionsSlot);
    if ((nav.links || []).some(function (l) { return ORDER.indexOf(l.id) < 0; })) {
      var others = el('div', { 'class': 'tdc-more-list' });
      others.appendChild(el('h3', { text: 'Other apps' }));
      nav.links.filter(function (l) { return ORDER.indexOf(l.id) < 0; }).forEach(function (l) {
        others.appendChild(withIcon(el('a', { href: l.url, target: '_blank', rel: 'noopener' }, [l.name]), l.icon));
      });
      sheet.appendChild(others);
    }
    var acct = el('div', { 'class': 'tdc-more-list' });
    acct.appendChild(el('h3', { text: me.name }));
    acct.appendChild(withIcon(el('a', { href: '/account' }, ['My account']), 'user'));
    if (nav.settings) acct.appendChild(withIcon(el('a', { href: '/settings' }, ['Settings']), 'settings'));
    var t = withIcon(el('button', { type: 'button' }, ['Light / dark theme']), 'moon');
    t.addEventListener('click', toggleTheme);
    acct.appendChild(t);
    if (nav.canLock) acct.appendChild(postForm('/lock', 'Lock', 'lock', '', true));
    acct.appendChild(postForm('/logout', 'Log out', 'logout'));
    sheet.appendChild(acct);
    document.body.appendChild(scrim);
    document.body.appendChild(sheet);
    scrim.addEventListener('click', closeMenus);
    parts.sheet = sheet; parts.sheetActions = actionsSlot;

    // The tab bar: the page's status tiles, or Home when there are none.
    var bar = document.querySelector('.tdc-stats');
    if (!bar) {
      bar = el('nav', { 'class': 'tdc-stats tdc-tabbar-only', 'aria-label': 'Tabs' });
      var home = el('a', { 'class': 'tdc-stat', 'data-status': 'accent', href: '/' }, [el('span', { 'class': 'tdc-stat-count' }), el('span', { 'class': 'tdc-stat-label', text: 'Home' })]);
      withIcon(home, 'home');
      if (location.pathname === '/') home.setAttribute('aria-current', 'page');
      bar.appendChild(home);
      document.body.appendChild(bar);
    }
    var more = el('button', { type: 'button', 'class': 'tdc-stat tdc-stat-more', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, [el('span', { 'class': 'tdc-stat-count' }), el('span', { 'class': 'tdc-stat-label', text: 'More' })]);
    // DESIGN.md §5 (#180): in a tablist, More is a tab too.
    if (bar.getAttribute('role') === 'tablist') { more.setAttribute('role', 'tab'); more.setAttribute('aria-selected', 'false'); }
    withIcon(more, 'menu');
    bar.appendChild(more);
    more.addEventListener('click', function (e) { e.stopPropagation(); toggle(more, sheet, scrim); });
    parts.userBtn.addEventListener('click', function (e) { e.stopPropagation(); toggle(parts.userBtn, sheet, scrim); });
  }

  // Search rows: add a "Filters" button for phones when there are dropdowns.
  function prepareFind() {
    document.querySelectorAll('.tdc-find').forEach(function (f) {
      if (!f.querySelector('select') || f.querySelector('.tdc-filters-btn')) return;
      var b = el('button', { type: 'button', 'class': 'tdc-filters-btn', 'aria-expanded': 'false', text: 'Filters' });
      b.addEventListener('click', function () {
        var open = f.classList.toggle('tdc-open');
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      var search = f.querySelector('input[type="search"], .tdc-search');
      if (search && search.nextSibling) f.insertBefore(b, search.nextSibling); else f.appendChild(b);
    });
  }

  // Move page pieces to where they belong for this screen size.
  var placeholders = [];
  function remember(node) {
    if (!node || node.__tdcHome) return;
    var mark = document.createComment('tdc-place');
    node.parentNode.insertBefore(mark, node);
    node.__tdcHome = mark;
    placeholders.push(node);
  }
  function putBack(node) { if (node && node.__tdcHome && node.__tdcHome.parentNode) node.__tdcHome.parentNode.insertBefore(node, node.__tdcHome.nextSibling); }
  function place() {
    var actions = document.querySelector('main .tdc-actions, .tdc-hrow2 .tdc-actions, .tdc-more-actions .tdc-actions');
    var head = document.querySelector('.tdc-pagehead');
    var find = document.querySelector('.tdc-find');
    [actions, head, find].forEach(remember);
    if (actions) (isPhone() ? parts.sheetActions : parts.row2).appendChild(actions);
    if (isPhone()) {
      if (head) parts.phoneBox.appendChild(head);
      if (find) parts.phoneBox.appendChild(find);
    } else {
      putBack(head); putBack(find);
    }
    closeMenus();
  }

  // ---------- Group headings (DESIGN.md §5, built by tdc-shared.css/.js) ----------
  // Pages may write <h3 class="tdc-group">Name <span class="tdc-count">3</span></h3> (v0.1 style)
  // or the suite markup <h3 class="tdc-gh"><span>Name</span><span class="tdc-gcount">3</span></h3>.
  // Both end up as the suite heading: above its card, with a fold arrow.
  function groupHeadings() {
    document.querySelectorAll('.tdc-group:not(.tdc-gh)').forEach(function (h) {
      var count = h.querySelector(':scope > .tdc-count');
      if (count) count.classList.add('tdc-gcount');
      // The name must be the heading's first element: wrap loose text in a <span>.
      if (!h.firstElementChild || h.firstChild !== h.firstElementChild || h.firstElementChild === count) {
        var name = document.createElement('span');
        while (h.firstChild && h.firstChild !== count) name.appendChild(h.firstChild);
        h.insertBefore(name, h.firstChild);
      }
      h.classList.add('tdc-gh');
    });
  }

  // The suite's shared script (DESIGN.md §9): fold arrows on group headings.
  // Loaded once by the shell, so module pages don't have to include it.
  function loadSharedScript() {
    if (document.querySelector('script[src="/shared/tdc-shared.js"]')) return;
    var sc = document.createElement('script');
    sc.src = '/shared/tdc-shared.js';
    sc.defer = true;
    document.head.appendChild(sc);
  }

  // ---------- Toasts (DESIGN.md §11) ----------
  // TDC.toast('Saved') or TDC.toast('Marked done', { action: 'Undo', onAction: fn, ms: 5000 })
  function toast(text, opts) {
    opts = opts || {};
    var old = document.querySelector('.tdc-toast');
    if (old) old.remove();
    var t = el('div', { 'class': 'tdc-toast', role: 'status', 'aria-live': 'polite' }, [el('span', { text: text })]);
    if (opts.action) {
      var b = el('button', { type: 'button', text: opts.action });
      b.addEventListener('click', function () { t.remove(); if (opts.onAction) opts.onAction(); });
      t.appendChild(b);
    }
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, opts.ms || 4000);
    return t;
  }

  // ---------- (i) info button on page banners (DESIGN.md §5) ----------
  // <header class="tdc-pagehead"><h2>Title</h2> <span class="tdc-count">…</span>
  //   <p class="tdc-help">One line of help.</p></header>
  // The help line starts hidden; the (i) button after the title shows it.
  var infoCount = 0;
  function infoButtons() {
    document.querySelectorAll('.tdc-pagehead').forEach(function (head) {
      var help = head.querySelector('.tdc-help') || head.querySelector(':scope > p');
      var title = head.querySelector('h1, h2, h3');
      if (!help || !title || head.querySelector('.tdc-info')) return;
      help.classList.add('tdc-help');
      if (!help.id) help.id = 'tdc-help-' + (++infoCount);
      help.hidden = true;
      var b = el('button', { type: 'button', 'class': 'tdc-info', 'aria-label': 'About this page', 'aria-expanded': 'false', 'aria-controls': help.id, text: 'i' });
      b.addEventListener('click', function () {
        var open = help.hidden;
        help.hidden = !open;
        b.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      title.insertAdjacentElement('afterend', b);
    });
  }

  // ---------- Page colour (DESIGN.md §2) ----------
  // The header line and page banner follow the page: the selected status tile,
  // else the header button marked aria-current, else the app's accent. A module
  // that sets data-page-status or data-page-kind on <body> itself is left alone.
  var STATUS_PAGE = { alert: 'alert', 911: 'alert', warn: 'warn', low: 'warn', ok: 'ok', 'new': 'new', info: 'info' };
  var explicitPage = document.body && (document.body.hasAttribute('data-page-status') || document.body.hasAttribute('data-page-kind'));
  function pageColour() {
    if (explicitPage) return;
    var b = document.body;
    // DESIGN.md §5 (#180): tiles are <button aria-pressed>, or role="tab" with aria-selected.
    var tile = document.querySelector('.tdc-stats .tdc-stat[aria-pressed="true"]:not(.tdc-stat-more), .tdc-stats .tdc-stat[aria-selected="true"]:not(.tdc-stat-more), .tdc-stats .tdc-stat[aria-current="page"]:not(.tdc-stat-more)');
    var btn = document.querySelector('.tdc-actions .tdc-hbtn[aria-current="page"]');
    var status = tile ? STATUS_PAGE[tile.getAttribute('data-status')] : null;
    var kind = !tile && btn ? (btn.getAttribute('data-kind') || 'list') : null;
    if (kind === 'new') kind = null; // "+ New" pages use the accent
    if (status) b.setAttribute('data-page-status', status); else b.removeAttribute('data-page-status');
    if (kind) b.setAttribute('data-page-kind', kind); else b.removeAttribute('data-page-kind');
  }
  function watchPageColour() {
    pageColour();
    if (explicitPage || !window.MutationObserver) return;
    new MutationObserver(pageColour).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'aria-current'] });
  }

  // ---------- Keep the login alive while someone is using the page ----------
  var lastBeat = Date.now();
  function activity() {
    if (Date.now() - lastBeat < 60000) return;
    lastBeat = Date.now();
    fetch('/api/activity', { method: 'POST', credentials: 'same-origin' }).catch(function () {});
  }
  function watchSession() {
    setInterval(function () {
      bg('/api/session').then(function (r) { return r.json(); }).then(function (s) {
        if (s.state === 'locked') goLock();
        else if (s.state !== 'ok') goLogin();
      }).catch(function () {});
    }, 30000);
  }

  var resolveReady, rejectReady;
  window.TDC = {
    icon: icon,
    getJson: getJson,
    hydrateIcons: hydrateIcons,
    infoButtons: infoButtons,
    toast: toast,
    ready: new Promise(function (res, rej) { resolveReady = res; rejectReady = rej; })
  };
  window.TDC.ready.catch(function () {});

  // ---------- Pages that are waiting on something refresh by themselves (Ryan, 2026-12-02) ----------
  // A page marks what it's waiting for with data-tdc-pending (the gateway taking keys, an update
  // running, a module getting its gateway key, a test…). While anything is marked, the page
  // reloads every few seconds, but never while someone is typing, has changed a field or has a
  // box open, and only once the server answers (an update may be restarting it).
  // Every 4 s for 2 minutes, then every 15 s; it stops after 15 minutes.
  var edited = false;
  function busy() {
    var a = document.activeElement;
    if (edited || document.hidden || openMenu) return true;
    if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return true;
    try { if (document.querySelector(':popover-open')) return true; } catch (e) { /* older browsers */ }
    return !!document.querySelector('.tdc-goto:not([hidden]), .tdc-modsheet:not([hidden]), dialog[open]');
  }
  function autoRefresh() {
    var key = 'tdc:wait:' + location.pathname;
    if (!document.querySelector('[data-tdc-pending]')) { try { sessionStorage.removeItem(key); } catch (e) { /* none */ } return; }
    var started = Date.now();
    try { started = Number(sessionStorage.getItem(key)) || Date.now(); sessionStorage.setItem(key, String(started)); } catch (e) { /* none */ }
    var waited = Date.now() - started;
    if (waited > 15 * 60 * 1000) return;
    var main = document.querySelector('.tdc-main');
    if (main && !main.querySelector('.tdc-autorefresh')) {
      var note = el('p', { 'class': 'tdc-muted tdc-autorefresh', text: 'This page updates by itself until it\'s done.' });
      var head = main.querySelector('.tdc-pagehead');
      var after = main.querySelector('.tdc-msg') || head;
      if (after && after.parentNode === main) main.insertBefore(note, after.nextSibling); else main.insertBefore(note, main.firstChild);
    }
    document.addEventListener('input', function (e) { if (e.target && e.target.form) edited = true; }, true);
    function tick() {
      if (busy()) { setTimeout(tick, 3000); return; }
      fetch('/health', { cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) { if (r.ok) location.reload(); else setTimeout(tick, 5000); })
        .catch(function () { setTimeout(tick, 5000); });
    }
    setTimeout(tick, waited < 2 * 60 * 1000 ? 4000 : 15000);
  }

  // A button that was pressed shows it's working (a test can take a few seconds), and a
  // second press doesn't send the form twice.
  function busyForms() {
    document.addEventListener('submit', function (e) {
      var f = e.target;
      if (!f || String(f.method).toLowerCase() !== 'post' || e.defaultPrevented) return;
      if (f.__tdcSent) { e.preventDefault(); return; }
      f.__tdcSent = true;
      var b = e.submitter || f.querySelector('button[type=submit], button:not([type])');
      setTimeout(function () {
        if (!b) return;
        b.__tdcHtml = b.innerHTML;
        b.setAttribute('aria-busy', 'true');
        b.classList.add('tdc-working');
        b.textContent = 'Working…';
      }, 0);
      // If the page stays (a download, or the browser kept it), let the form be used again.
      setTimeout(function () { f.__tdcSent = false; idle(b); }, 15000);
    });
    function idle(b) {
      if (!b || b.__tdcHtml === undefined) return;
      b.innerHTML = b.__tdcHtml; delete b.__tdcHtml;
      b.removeAttribute('aria-busy'); b.classList.remove('tdc-working');
    }
    // Back/forward cache: a page shown again must not keep "Working…".
    window.addEventListener('pageshow', function (e) {
      if (!e.persisted) return;
      document.querySelectorAll('.tdc-working').forEach(idle);
      document.querySelectorAll('form').forEach(function (f) { f.__tdcSent = false; });
    });
  }

  function start() {
    hydrateIcons();
    swapLogos();
    infoButtons();
    groupHeadings();
    loadSharedScript();
    explicitPage = document.body.hasAttribute('data-page-status') || document.body.hasAttribute('data-page-kind');
    watchPageColour();
    if (document.body.getAttribute('data-shell') === 'none') return;
    buildHeader();
    prepareFind();
    busyForms();
    autoRefresh();
    Promise.all([getJson('/api/me'), getJson('/api/nav')]).then(function (r) {
      fillHeader(r[0], r[1]);
      place();
      if (phoneMq && phoneMq.addEventListener) phoneMq.addEventListener('change', place);
      ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(function (ev) {
        window.addEventListener(ev, activity, { passive: true });
      });
      watchSession();
      resolveReady({ me: r[0], nav: r[1] });
    }).catch(rejectReady);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
