'use strict';
// Which parts have a newer release (Dashboard #55, "Update all"). The same check each part's runner
// makes (GitHub's latest regular release), asked only while someone has Settings → Updates open,
// and kept 30 minutes so the office stays far under GitHub's limits.

const REPOS = {
  dashboard: 'MULLET156/TDC-Dental-Dashboard',
  gateway: 'MULLET156/opendental-claude',
  daysheet: 'MULLET156/TDC-Dental-Daysheet',
  finder: 'MULLET156/TDC-Treatment-Finder',
  voice: 'MULLET156/TDC-Voice-Charting',
  numbers: 'MULLET156/TDC-Practice-Numbers',
  insurance: 'MULLET156/TDC-Insurance',
  lab: 'MULLET156/lab-tracker', // renamed by Ryan 2026-12-07
  supply: 'MULLET156/TDC-Supply-Room',
  maintenance: 'MULLET156/TDC-Maintenance-Tracker',
};
const CACHE_MS = 30 * 60 * 1000;

function compareVersions(a, b) {
  const pa = String(a || '').split('.').map(Number);
  const pb = String(b || '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

class Releases {
  constructor({ fetchImpl = globalThis.fetch, now = () => Date.now(), api = 'https://api.github.com', timeoutMs = 6000 } = {}) {
    Object.assign(this, { fetchImpl, now, api, timeoutMs });
    this.cache = new Map();
  }

  // The newest regular release's version ("1.2.3"), or null if it can't be told.
  async latest(id) {
    const repo = REPOS[id];
    if (!repo) return null;
    const hit = this.cache.get(id);
    if (hit && this.now() - hit.at < CACHE_MS) return hit.version;
    let version = null;
    try {
      const res = await this.fetchImpl(`${this.api}/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'tdc-dashboard' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.ok) {
        const rel = await res.json();
        const v = String(rel.tag_name || '').replace(/^v/, '');
        if (!rel.prerelease && !rel.draft && /^\d+\.\d+\.\d+$/.test(v)) version = v;
      }
    } catch { version = null; }
    // A failed check is remembered for 5 minutes only.
    this.cache.set(id, { at: version ? this.now() : this.now() - CACHE_MS + 5 * 60 * 1000, version });
    return version;
  }
}

module.exports = { Releases, REPOS, compareVersions };
