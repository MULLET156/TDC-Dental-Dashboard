'use strict';
// Settings history (CONTRACT §8, issue #70): who changed which setting, and
// when. data/settings-history.jsonl, one JSON line per change. It never holds
// a value: no passwords, PINs, keys, secrets or tokens, only what changed
// ("New password set for Jane Smith").
const fs = require('node:fs');
const path = require('node:path');

const KEEP = 1000; // when the file passes 2 × KEEP lines, the oldest are dropped

class History {
  constructor(file, { now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    this.lines = null;
  }

  read() {
    if (this.lines) return this.lines;
    try { this.lines = fs.readFileSync(this.file, 'utf8').split('\n').filter(Boolean); } catch { this.lines = []; }
    return this.lines;
  }

  // who = username; area = settings tab ("staff", "office"…); what = plain words.
  add(who, area, what) {
    const line = JSON.stringify({
      time: new Date(this.now()).toISOString(),
      user: String(who || '').slice(0, 40),
      area: String(area || '').slice(0, 30),
      what: String(what || '').replace(/[\r\n]+/g, ' ').slice(0, 200),
    });
    const lines = this.read();
    lines.push(line);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      if (lines.length > 2 * KEEP) {
        this.lines = lines.slice(-KEEP);
        const tmp = `${this.file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, this.lines.join('\n') + '\n', { mode: 0o600 });
        fs.renameSync(tmp, this.file);
      } else {
        fs.appendFileSync(this.file, line + '\n', { mode: 0o600 });
      }
    } catch { /* history must never break a settings change */ }
  }

  // Newest first.
  recent(n = 200) {
    return this.read().slice(-n).reverse().map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  }
}

module.exports = { History };
