'use strict';
// The practice's own logo (TDC-Dental-Dashboard#12, point 4).
//
// The owner uploads up to four pictures in Settings → Office. They are kept
// in data/branding/ and served at the same /shared/ addresses as the built-in
// built-in logo files, so the header (shell.js), the login page and every module
// show them with no change on their side. With nothing uploaded, the suite's logo
// files in public/shared/ are served as before.
//
// Only PNG, JPEG and WebP are accepted (checked by their first bytes, not the
// file name). No SVG: it can carry script.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_BYTES = 1024 * 1024; // 1 MB per picture

// The four pictures the owner can upload. `wide` comes first; the others are optional.
const SLOTS = {
  wide: 'Logo',
  wideDark: 'Logo for dark mode',
  mark: 'Small square logo',
  markDark: 'Small square logo for dark mode',
};

// Public file name → which uploaded picture to use, best first.
const SERVES = {
  'logo-horizontal.png': ['wide'],
  'logo-stacked.png': ['wide'],
  'logo-horizontal-dark.png': ['wideDark', 'wide'],
  'logo-mark.png': ['mark', 'wide'],
  'logo-mark-dark.png': ['markDark', 'mark', 'wideDark', 'wide'],
  'icon-64.png': ['mark', 'wide'],
  'icon-192.png': ['mark', 'wide'],
  'icon-512.png': ['mark', 'wide'],
  'apple-touch-icon.png': ['mark', 'wide'],
};

const TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

class BrandingError extends Error {}

class Branding {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'branding');
    this.cache = new Map(); // slot → { mtime, buf, type, etag }
  }

  file(slot) {
    for (const ext of Object.keys(TYPES)) {
      const f = path.join(this.dir, `${slot}.${ext}`);
      if (fs.existsSync(f)) return { f, ext };
    }
    return null;
  }

  get(slot) {
    if (!SLOTS[slot]) return null;
    const hit = this.file(slot);
    if (!hit) { this.cache.delete(slot); return null; }
    let st;
    try { st = fs.statSync(hit.f); } catch { return null; }
    let c = this.cache.get(slot);
    if (!c || c.mtime !== st.mtimeMs || c.f !== hit.f) {
      const buf = fs.readFileSync(hit.f);
      c = { f: hit.f, mtime: st.mtimeMs, buf, type: TYPES[hit.ext], etag: `"b-${crypto.createHash('sha256').update(buf).digest('base64url').slice(0, 22)}"` };
      this.cache.set(slot, c);
    }
    return c;
  }

  // Which pictures are uploaded: { wide: true, wideDark: false, ... }
  state() {
    return Object.fromEntries(Object.keys(SLOTS).map((s) => [s, !!this.file(s)]));
  }

  custom() { return !!this.file('wide'); }

  // A public file name → the uploaded picture to serve, or null for the built-in file.
  // `custom()` must be true: without the main logo, everything stays TDC.
  resolve(name) {
    const chain = SERVES[name];
    if (!chain || !this.custom()) return null;
    for (const slot of chain) {
      const c = this.get(slot);
      if (c) return c;
    }
    return null;
  }

  set(slot, buf) {
    if (!SLOTS[slot]) throw new BrandingError('Unknown logo.');
    if (!buf || !buf.length) throw new BrandingError('Choose a picture first.');
    if (buf.length > MAX_BYTES) throw new BrandingError('That picture is bigger than 1 MB. Please use a smaller one.');
    const ext = sniff(buf);
    if (!ext) throw new BrandingError('Use a PNG, JPEG or WebP picture.');
    if (slot !== 'wide' && !this.custom()) throw new BrandingError('Add the main logo first.');
    fs.mkdirSync(this.dir, { recursive: true });
    this.remove(slot);
    const f = path.join(this.dir, `${slot}.${ext}`);
    fs.writeFileSync(`${f}.tmp`, buf, { mode: 0o600 });
    fs.renameSync(`${f}.tmp`, f);
    this.cache.delete(slot);
  }

  remove(slot) {
    for (const ext of Object.keys(TYPES)) {
      try { fs.rmSync(path.join(this.dir, `${slot}.${ext}`)); } catch { /* none */ }
    }
    this.cache.delete(slot);
  }

  // Removing the main logo goes back to the suite's logo everywhere.
  clear() { for (const s of Object.keys(SLOTS)) this.remove(s); }

  // For the settings backup: { slot: base64 }.
  contents() {
    const out = {};
    for (const s of Object.keys(SLOTS)) {
      const c = this.get(s);
      if (c) out[s] = c.buf.toString('base64');
    }
    return Object.keys(out).length ? out : null;
  }

  restore(obj) {
    if (!obj || typeof obj !== 'object') return;
    this.clear();
    // The main logo first: the others need it.
    for (const s of Object.keys(SLOTS)) {
      if (typeof obj[s] !== 'string') continue;
      try { this.set(s, Buffer.from(obj[s], 'base64')); } catch { /* skip a bad picture */ }
    }
  }
}

module.exports = { Branding, BrandingError, SLOTS, SERVES, MAX_BYTES, sniff };
