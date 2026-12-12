/* Dashboard home: the calm home (DESIGN.md §5 "Home tiles", Ryan 2026-12-12).
 * One start line, "Needs you today" as links, compact tiles (number + label, 3 lines,
 * +N more), red then amber first, nothing-to-do tiles folded into one All clear line,
 * and Customize my home (hide or move tiles, saved with the person's login). */
(function () {
  'use strict';

  // Suite modules (DESIGN.md §2 accents). Shown under "Coming next" until set up.
  var PLANNED = [
    { id: 'daysheet', name: 'Dental Daysheet', icon: 'calendar' },
    { id: 'finder', name: 'Treatment Finder', icon: 'search' },
    { id: 'numbers', name: 'Practice Numbers', icon: 'chart' },
    { id: 'voice', name: 'Voice Charting', icon: 'mic' }
  ];
  var SHOWN_ITEMS = 3;
  var RANK = { alert: 0, warn: 1, normal: 2, down: 3, loading: 4, calm: 5 };

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function iconBox(name) {
    var s = el('span', { 'class': 'tdc-tile-icon' });
    s.innerHTML = window.TDC.icon(name);
    return s;
  }
  function openLink(href, external) {
    var a = el('a', { 'class': 'tdc-tile-open', href: href }, 'Open');
    a.insertAdjacentHTML('beforeend', ' ' + window.TDC.icon(external ? 'link' : 'arrow'));
    a.querySelector('svg').style.width = '16px';
    if (external) { a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', 'Open (new tab)'); }
    return a;
  }
  function head(iconName, name, href, external) {
    var h = el('div', { 'class': 'tdc-tile-head' });
    h.appendChild(iconBox(iconName));
    var n = el(href ? 'a' : 'span', href ? { 'class': 'tdc-tile-name', href: href } : { 'class': 'tdc-tile-name' }, name);
    if (href && external) { n.target = '_blank'; n.rel = 'noopener'; }
    h.appendChild(n);
    if (href) h.appendChild(openLink(href, external));
    return h;
  }

  // CONTRACT §5: value is short, label the words under it. Older tiles send "4 tight spots"
  // with no label: split off the leading number.
  function bigParts(data) {
    var value = String(data.value || '').trim();
    var label = String(data.label || '').trim();
    if (!label) {
      var m = /^([-+]?\$?[\d,.]+%?)\s+(.+)$/.exec(value);
      if (m) { value = m[1]; label = m[2]; }
    }
    return { value: value, label: label };
  }
  function isZero(v) {
    var n = String(v || '').replace(/[$,%\s]/g, '');
    return n !== '' && !isNaN(n) && Number(n) === 0;
  }

  // ---- state ----
  var tiles = [];          // module tiles from /api/tiles, in the office's default order
  var state = {};          // key → { kind, data, t, card }
  var prefs = { order: [], hidden: [] };
  var appAlerts = {};      // standalone app rows that are red
  var editing = false;

  function orderedKeys() {
    var keys = tiles.map(function (t) { return t.key; });
    var mine = prefs.order.filter(function (k) { return keys.indexOf(k) >= 0; });
    return mine.concat(keys.filter(function (k) { return mine.indexOf(k) < 0; }));
  }

  function kindOf(t, data) {
    if (!data) return 'loading';
    if (data === 'down') return 'down';
    if (data.status === 'alert') return 'alert';
    if (data.status === 'warn') return 'warn';
    var b = bigParts(data);
    if ((b.value && isZero(b.value)) || (!b.value && !(data.items || []).length)) return 'calm';
    return 'normal';
  }

  function renderDown(card, t) {
    card.className = 'tdc-card tdc-tile tdc-tile-down';
    card.textContent = '';
    card.appendChild(head(t.icon, t.title));
    card.appendChild(el('div', { 'class': 'tdc-tile-value tdc-muted' }, 'Not responding'));
  }

  function renderTile(card, t, data) {
    card.className = 'tdc-card tdc-tile';
    card.textContent = '';
    card.appendChild(head(t.icon, data.title || t.title, data.link, false));
    var b = bigParts(data);
    if (b.value || b.label) {
      var big = el('div', { 'class': 'tdc-tile-big' });
      if (b.value) {
        var v = el('span', { 'class': 'tdc-tile-value' }, b.value);
        if (data.status !== 'ok') v.setAttribute('data-status', data.status);
        big.appendChild(v);
      }
      if (b.label) big.appendChild(el('span', { 'class': 'tdc-tile-label' }, b.label));
      card.appendChild(big);
    }
    var items = data.items || [];
    if (items.length) {
      var ul = el('ul');
      items.slice(0, SHOWN_ITEMS).forEach(function (i) {
        var li = el('li');
        li.appendChild(i.href ? el('a', { href: i.href, title: i.text }, i.text) : el('span', { title: i.text }, i.text));
        ul.appendChild(li);
      });
      card.appendChild(ul);
      if (items.length > SHOWN_ITEMS) {
        var more = '+' + (items.length - SHOWN_ITEMS) + ' more';
        card.appendChild(data.link ? el('a', { 'class': 'tdc-tile-more', href: data.link }, more) : el('span', { 'class': 'tdc-tile-more' }, more));
      }
    }
    // "Updated …" only when the tile is late (older than twice its refresh time).
    if (data.updated) {
      var d = new Date(data.updated);
      if (!isNaN(d) && Date.now() - d.getTime() > 2 * (t.refreshSeconds || 300) * 1000) {
        card.appendChild(el('div', { 'class': 'tdc-tile-foot' }, 'Updated ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
      }
    }
  }

  function editButtons(card, key) {
    var h = card.querySelector('.tdc-tile-head');
    if (!h) return;
    var open = h.querySelector('.tdc-tile-open');
    if (open) open.hidden = true;
    var box = el('div', { 'class': 'tdc-tile-edit' });
    var hidden = prefs.hidden.indexOf(key) >= 0;
    [['up', 'Move up', '↑'], ['down', 'Move down', '↓'], ['hide', hidden ? 'Show' : 'Hide', hidden ? 'Show' : 'Hide']].forEach(function (b) {
      var btn = el('button', { type: 'button', 'class': 'tdc-btn', 'aria-label': b[1] + ': ' + (state[key].t.title) }, b[2]);
      btn.addEventListener('click', function () { edit(key, b[0]); });
      box.appendChild(btn);
    });
    h.appendChild(box);
  }

  function draw() {
    var grid = document.getElementById('tiles');
    var keys = orderedKeys();
    var list = keys.map(function (k) { return state[k]; }).filter(Boolean);
    if (!editing) {
      list = list.filter(function (s) { return prefs.hidden.indexOf(s.t.key) < 0; });
      list.sort(function (a, b) { return (RANK[a.kind] - RANK[b.kind]) || (keys.indexOf(a.t.key) - keys.indexOf(b.t.key)); });
    }
    Object.keys(state).forEach(function (k) {
      var c = state[k].card;
      c.hidden = true;
      Array.prototype.forEach.call(c.querySelectorAll('.tdc-tile-edit'), function (x) { x.remove(); });
      Array.prototype.forEach.call(c.querySelectorAll('.tdc-tile-open'), function (x) { x.hidden = false; });
    });
    var calm = [];
    list.forEach(function (s) {
      if (s.kind === 'calm' && !editing) { calm.push(s); return; }
      if (s.data === 'down') renderDown(s.card, s.t); else if (s.data) renderTile(s.card, s.t, s.data);
      s.card.classList.toggle('tdc-tile-hidden', editing && prefs.hidden.indexOf(s.t.key) >= 0);
      if (editing) editButtons(s.card, s.t.key);
      s.card.hidden = false;
      grid.appendChild(s.card);
    });

    // All clear: one line naming the tiles with nothing to do, each a link.
    var clear = document.getElementById('allclear');
    clear.textContent = '';
    clear.hidden = !calm.length;
    if (calm.length) {
      clear.innerHTML = window.TDC.icon('check');
      clear.appendChild(el('strong', {}, 'All clear:'));
      calm.forEach(function (s, i) {
        var name = (s.data && s.data.title) || s.t.title;
        clear.appendChild(s.data && s.data.link ? el('a', { href: s.data.link }, name) : el('span', {}, name));
        if (i < calm.length - 1) clear.appendChild(document.createTextNode(' · '));
      });
    }

    // "Needs you today": one line of links to the red and amber tiles (and red app rows).
    var need = list.filter(function (s) { return s.kind === 'alert' || s.kind === 'warn'; });
    var box = document.getElementById('callout');
    box.textContent = '';
    var appList = Object.keys(appAlerts).map(function (k) { return appAlerts[k]; }).filter(Boolean);
    var count = need.length + appList.length;
    if (count && !editing) {
      var worst = need.some(function (s) { return s.kind === 'alert'; }) || appList.length ? 'alert' : 'warn';
      var c = el('div', { 'class': 'tdc-callout', 'data-status': worst, role: 'status' });
      c.innerHTML = window.TDC.icon('alert');
      var tx = el('div');
      tx.appendChild(el('strong', {}, 'Needs you today'));
      var links = el('div', { 'class': 'tdc-callout-links' });
      need.forEach(function (s) {
        var b = bigParts(s.data);
        var text = (b.value + ' ' + (b.label || s.data.title || s.t.title)).trim();
        links.appendChild(s.data.link ? el('a', { href: s.data.link }, text) : el('span', {}, text));
      });
      appList.forEach(function (a) { links.appendChild(a.href ? el('a', { href: a.href, target: '_blank', rel: 'noopener' }, a.text) : el('span', {}, a.text)); });
      tx.appendChild(links);
      c.appendChild(tx);
      box.appendChild(c);
    }

    // Start line: the next clinic day's headline, and how many things need you.
    var start = document.getElementById('startline');
    start.textContent = '';
    var hl = list.filter(function (s) { return s.t.headline && s.data && s.data.headline; })[0];
    if (hl && !editing) {
      start.appendChild(document.createTextNode(hl.data.headline));
      if (count) {
        start.appendChild(document.createTextNode(' · '));
        start.appendChild(el('span', { 'data-status': 'warn' }, count === 1 ? '1 thing needs you' : count + ' things need you'));
      }
    }
    start.hidden = !start.textContent;

    var tools = document.getElementById('home-tools');
    tools.textContent = '';
    tools.hidden = !tiles.length;
    if (editing) {
      var reset = el('button', { type: 'button', 'class': 'tdc-btn' }, 'Reset to my role’s tiles');
      reset.addEventListener('click', function () { prefs = { order: [], hidden: [] }; save(true); });
      var done = el('button', { type: 'button', 'class': 'tdc-btn tdc-btn-primary' }, 'Done');
      done.addEventListener('click', function () { editing = false; draw(); });
      tools.appendChild(reset); tools.appendChild(done);
    } else {
      var cz = el('button', { type: 'button', 'class': 'tdc-btn' }, 'Customize my home');
      cz.addEventListener('click', function () { editing = true; draw(); });
      tools.appendChild(cz);
    }
  }

  function edit(key, what) {
    var keys = orderedKeys();
    var i = keys.indexOf(key);
    if (what === 'up' && i > 0) { keys.splice(i, 1); keys.splice(i - 1, 0, key); prefs.order = keys; }
    if (what === 'down' && i < keys.length - 1) { keys.splice(i, 1); keys.splice(i + 1, 0, key); prefs.order = keys; }
    if (what === 'hide') {
      var h = prefs.hidden.indexOf(key);
      if (h >= 0) prefs.hidden.splice(h, 1); else prefs.hidden.push(key);
    }
    save(false);
  }

  function save(reset) {
    var body = reset ? 'reset=1' : 'order=' + encodeURIComponent(prefs.order.join(',')) + '&hidden=' + encodeURIComponent(prefs.hidden.join(','));
    draw();
    fetch('/account/home', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body })
      .then(function (r) { if (!r.ok) throw new Error(); })
      .catch(function () { if (window.TDC.toast) window.TDC.toast('Couldn’t save your home. Try again.'); });
  }

  // CONTRACT §5b: a standalone app's tile is one label/number row in its card.
  function renderAppRow(row, t, r) {
    row.textContent = '';
    var tile = r && r.ok ? r.tile : null;
    var label = tile && tile.link ? el('a', { href: tile.link, target: '_blank', rel: 'noopener' }, tile.title || t.title) : el('span', {}, (tile && tile.title) || t.title);
    row.appendChild(label);
    var v = el('span', { 'class': 'tdc-kv-value' }, tile ? (tile.value || '—') : 'Not responding');
    if (tile && tile.status !== 'ok') v.setAttribute('data-status', tile.status);
    if (!tile) v.className += ' tdc-muted';
    row.appendChild(v);
    appAlerts[t.url] = tile && tile.status === 'alert' ? { text: (tile.value ? tile.value + ' ' : '') + (tile.title || t.title), href: tile.link } : null;
    draw();
  }
  function loadAppRow(row, t) {
    window.TDC.getJson(t.url).then(function (r) { renderAppRow(row, t, r); }).catch(function () { renderAppRow(row, t, null); });
  }

  function loadTile(t) {
    var s = state[t.key];
    window.TDC.getJson(t.url).then(function (r) {
      s.data = r.ok && r.tile ? r.tile : 'down';
    }).catch(function () { s.data = 'down'; }).then(function () {
      s.kind = kindOf(t, s.data);
      draw();
    });
  }

  var nav;
  window.TDC.ready.then(function (ctx) {
    nav = ctx.nav;
    // Office apps: Lab Tracker, Supply Room, Maintenance Tracker (open in a new tab).
    var links = document.getElementById('links');
    nav.links.forEach(function (l) {
      var card = el('section', { 'class': 'tdc-card tdc-tile tdc-link-card', 'data-module': l.id || '', 'aria-label': l.name });
      card.appendChild(head(l.icon, l.name, l.url, true));
      var rows = el('div', { 'class': 'tdc-kv', 'data-app': l.id || '' });
      card.appendChild(rows);
      card.appendChild(el('div', { 'class': 'tdc-muted tdc-link-note' }, 'Opens in a new tab'));
      links.appendChild(card);
    });
    document.getElementById('links-section').hidden = !nav.links.length;

    // Coming next: suite modules not set up yet.
    var have = {};
    nav.modules.forEach(function (m) { have[m.id] = true; });
    var planned = document.getElementById('planned');
    PLANNED.filter(function (p) { return !have[p.id]; }).forEach(function (p) {
      var d = el('div', { 'data-module': p.id });
      d.appendChild(iconBox(p.icon));
      var t = el('div');
      t.appendChild(el('strong', {}, p.name));
      t.appendChild(el('span', {}, 'Planned'));
      d.appendChild(t);
      planned.appendChild(d);
    });
    document.getElementById('planned-section').hidden = !planned.children.length;
    return window.TDC.getJson('/api/tiles');
  }).then(function (r) {
    if (r.home) prefs = { order: r.home.order || [], hidden: r.home.hidden || [] };
    var appTiles = r.tiles.filter(function (t) { return t.app; });
    tiles = r.tiles.filter(function (t) { return !t.app; });
    tiles.forEach(function (t) { if (!t.key) t.key = t.module + '/' + (t.id || 'down'); });
    appTiles.forEach(function (t) {
      var box = document.querySelector('.tdc-kv[data-app="' + t.module + '"]');
      if (!box) return;
      var row = el('div', { 'class': 'tdc-kv-row' }, t.title);
      box.appendChild(row);
      loadAppRow(row, t);
      setInterval(function () { if (!document.hidden) loadAppRow(row, t); }, (t.refreshSeconds || 120) * 1000);
    });
    document.getElementById('tiles-section').hidden = !tiles.length;
    document.getElementById('no-tiles').hidden = !!(r.tiles.length || nav.links.length);
    tiles.forEach(function (t) {
      var card = el('section', { 'class': 'tdc-card tdc-tile', 'data-module': t.module, 'aria-label': t.title });
      card.appendChild(head(t.icon, t.title));
      card.appendChild(el('div', { 'class': 'tdc-muted' }, 'Loading…'));
      state[t.key] = { t: t, card: card, data: null, kind: 'loading' };
      if (t.down && !t.url) { state[t.key].data = 'down'; state[t.key].kind = 'down'; return; }
      loadTile(t);
      setInterval(function () { if (!document.hidden && !editing) loadTile(t); }, (t.refreshSeconds || 300) * 1000);
    });
    draw();
  }).catch(function () { /* shell.js handles login/lock redirects */ });
})();
