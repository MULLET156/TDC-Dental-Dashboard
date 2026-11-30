'use strict';
// Login sessions. They are saved to data/sessions.json so a restart or a
// redeploy does not log everyone out.
//
// The browser holds a random 32-byte session code in its cookie. The server
// keeps only the SHA-256 of that code, so the file on disk cannot be used to
// log in: someone who reads it still does not have any cookie.
//
// CONTRACT §3: a session ends 12 hours after login, or after the user's
// idle time (set per role in Settings, default 30 minutes). Time while the
// server was stopped counts as idle time.
// Quick lock: a user who has a PIN is locked after a shorter idle time
// (default 5 minutes) or by tapping "Lock". They unlock with the PIN.
// Five wrong PINs end the session. Locks and PIN counts are saved too, so a
// restart never unlocks anyone.
const crypto = require('node:crypto');
const { JsonFile } = require('./store');

const ABSOLUTE_MS = 12 * 60 * 60 * 1000;
const MAX_PIN_FAILS = 5;
const SAVE_DELAY_MS = 2000; // activity-only changes are batched
const KEY_RE = /^[0-9a-f]{64}$/;

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

class Sessions {
  // file: path to sessions.json, or omitted to keep sessions in memory only.
  constructor({ file = null, now = () => Date.now() } = {}) {
    this.map = new Map(); // key = SHA-256 of the cookie code
    this.now = now;
    this.store = file ? new JsonFile(file, { version: 1, sessions: [] }) : null;
    this.timer = null;
    this.load();
  }

  load() {
    if (!this.store) return;
    let data;
    try { data = this.store.load(); } catch { data = { sessions: [] }; } // unreadable file: start empty
    const t = this.now();
    for (const r of Array.isArray(data.sessions) ? data.sessions : []) {
      if (!r || !KEY_RE.test(r.id) || typeof r.username !== 'string') continue;
      if (!Number.isFinite(r.created) || !Number.isFinite(r.lastActive)) continue;
      if (t - r.created > ABSOLUTE_MS) continue;
      this.map.set(r.id, {
        id: r.id, username: r.username, created: r.created, lastActive: r.lastActive,
        locked: r.locked === true, pinFails: Number.isInteger(r.pinFails) ? r.pinFails : 0,
      });
    }
  }

  // Writes now. Flash messages stay in memory only.
  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.store) return;
    this.store.data = {
      version: 1,
      sessions: [...this.map.values()].map((s) => ({
        id: s.id, username: s.username, created: s.created, lastActive: s.lastActive, locked: s.locked, pinFails: s.pinFails,
      })),
    };
    try { this.store.save(); } catch { /* a failed save must not break a request; the next change retries */ }
  }

  saveSoon() {
    if (!this.store || this.timer) return;
    this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    this.timer.unref();
  }

  // Returns the session; s.token is the cookie value and is never saved.
  create(username) {
    const token = crypto.randomBytes(32).toString('base64url');
    const id = hashToken(token);
    const t = this.now();
    const s = { id, username, created: t, lastActive: t, locked: false, pinFails: 0 };
    Object.defineProperty(s, 'token', { value: token, enumerable: false });
    this.map.set(id, s);
    this.flush();
    return s;
  }

  // token = the cookie value.
  get(token) {
    if (typeof token !== 'string' || token.length === 0 || token.length > 100) return null;
    return this.map.get(hashToken(token)) || null;
  }

  // Returns 'ok', 'locked' or 'expired'. Expired sessions are deleted.
  // policy = { idleMs, lockMs } for this user (lockMs 0 = no auto-lock).
  check(s, policy) {
    const t = this.now();
    if (t - s.created > ABSOLUTE_MS || t - s.lastActive > policy.idleMs) {
      this.map.delete(s.id);
      this.flush();
      return 'expired';
    }
    if (!s.locked && policy.lockMs > 0 && t - s.lastActive > policy.lockMs) { s.locked = true; this.flush(); }
    return s.locked ? 'locked' : 'ok';
  }

  touch(s) { s.lastActive = this.now(); this.saveSoon(); }
  lock(s) { s.locked = true; this.flush(); }
  unlock(s) { s.locked = false; s.pinFails = 0; s.lastActive = this.now(); this.flush(); }

  // Records a wrong PIN. Returns true if the session has now been ended.
  pinFailed(s) {
    s.pinFails += 1;
    if (s.pinFails >= MAX_PIN_FAILS) this.map.delete(s.id);
    this.flush();
    return s.pinFails >= MAX_PIN_FAILS;
  }

  // id = the stored key (session.id).
  destroy(id) { if (this.map.delete(id)) this.flush(); }
  // token = a cookie value.
  destroyToken(token) { if (typeof token === 'string' && token) this.destroy(hashToken(token)); }
  destroyUser(username) {
    let changed = false;
    for (const [id, s] of this.map) if (s.username === username) { this.map.delete(id); changed = true; }
    if (changed) this.flush();
  }

  sweep(policyFor) {
    for (const s of [...this.map.values()]) this.check(s, policyFor(s.username));
  }

  close() { if (this.timer) this.flush(); }
}

module.exports = { Sessions, ABSOLUTE_MS, MAX_PIN_FAILS, hashToken };
