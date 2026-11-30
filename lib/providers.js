'use strict';
// Provider colours (DESIGN.md §2, CONTRACT §3 and §8, issue #87).
// The gateway lists the providers (staff, never patients) in providers.json; the
// owner or an admin picks one of six colours each in Settings → Providers,
// pre-filled with the nearest match to Open Dental's own colour, which is never
// shown. Modules get the choices in X-TDC-Office as prov=<ProvNum>:<colour>,…
const COLOURS = ['blue', 'teal', 'purple', 'magenta', 'brown', 'slate'];
// Nearest of the six to "#RRGGBB", by hue: greens and cyans → teal, blues → blue,
// violets → purple, pinks → magenta, reds, oranges and yellows → brown. Greys,
// near-black and near-white → slate. null when the colour can't be read.
// It's only a starting point: the owner can pick any of the six.
function nearest(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16) / 255);
  const max = Math.max(r, g, b); const min = Math.min(r, g, b); const d = max - min;
  if (d < 0.1 || max < 0.12 || min > 0.92) return 'slate';
  let h;
  if (max === r) h = 60 * (((g - b) / d) % 6);
  else if (max === g) h = 60 * ((b - r) / d + 2);
  else h = 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  if (h >= 75 && h < 200) return 'teal';
  if (h >= 200 && h < 255) return 'blue';
  if (h >= 255 && h < 290) return 'purple';
  if (h >= 290 && h < 345) return 'magenta';
  return 'brown';
}

// One provider entry from providers.json, or null if it isn't usable.
function cleanProvider(p) {
  if (!p || typeof p !== 'object') return null;
  const provNum = Number(p.provNum);
  if (!Number.isInteger(provNum) || provNum < 1 || provNum > 1e9) return null;
  const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
  return {
    provNum,
    abbr: str(p.abbr, 12),
    name: str(p.name, 60),
    odColor: /^#[0-9a-f]{6}$/i.test(p.odColor || '') ? p.odColor : null,
    hidden: p.hidden === true,
    hygienist: p.hygienist === true,
  };
}

// The list the Settings page shows: the gateway's providers (not hidden), or the
// ones added by hand when there's no gateway file. Each gets its colour: the
// chosen one, else the nearest to Open Dental's, else the next in order.
function effective({ fromGateway, manual, chosen }) {
  const base = fromGateway ? fromGateway.filter((p) => !p.hidden) : manual;
  return base.map((p, i) => ({
    ...p,
    colour: COLOURS.includes(chosen[p.provNum]) ? chosen[p.provNum] : (nearest(p.odColor) || COLOURS[i % COLOURS.length]),
    chosen: COLOURS.includes(chosen[p.provNum]),
  }));
}

const provPart = (list) => list.map((p) => `${p.provNum}:${p.colour}`).join(',');

module.exports = { COLOURS, nearest, cleanProvider, effective, provPart };
