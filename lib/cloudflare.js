'use strict';
// Cloudflare DNS, through its API with a token that can only edit DNS in the
// practice's own zone (Zone → DNS → Edit, one zone). Used for the office address:
// an A record (office.example.com → the server's office-network address) and the
// TXT record Let's Encrypt checks (DNS-01). Node.js built-ins only. The token is
// never logged or shown.

const API = 'https://api.cloudflare.com/client/v4';

class CloudflareError extends Error {}

function client({ token, fetchImpl = fetch, api = API }) {
  if (!token) throw new CloudflareError('The Cloudflare token is missing.');
  async function call(method, pathAndQuery, body) {
    let r;
    try {
      r = await fetchImpl(`${api}${pathAndQuery}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      throw new CloudflareError("Couldn't reach Cloudflare. Check the server's internet connection.");
    }
    let j = null;
    try { j = await r.json(); } catch { /* not JSON */ }
    if (r.status === 401 || r.status === 403) throw new CloudflareError('Cloudflare did not accept the token. Make a new one with Zone → DNS → Edit for this domain only.');
    if (!r.ok || !j || j.success === false) {
      const why = j && j.errors && j.errors[0] && j.errors[0].message ? `: ${String(j.errors[0].message).slice(0, 120)}` : '';
      throw new CloudflareError(`Cloudflare answered ${r.status}${why}.`);
    }
    return j.result;
  }

  return {
    /** The zone (domain) that holds `name`: office.example.com → example.com. */
    async findZone(name) {
      const labels = String(name).toLowerCase().split('.');
      for (let i = 0; i < labels.length - 1; i++) {
        const candidate = labels.slice(i).join('.');
        const zones = await call('GET', `/zones?name=${encodeURIComponent(candidate)}&status=active`);
        if (Array.isArray(zones) && zones[0]) return { id: zones[0].id, name: zones[0].name };
      }
      throw new CloudflareError(`None of the domains this token can edit hold ${name}. Check the name, and that the domain is active in Cloudflare.`);
    },
    async records(zoneId, type, name) {
      return call('GET', `/zones/${zoneId}/dns_records?type=${type}&name=${encodeURIComponent(name)}`);
    },
    /** One A record, DNS only (never proxied: the address is inside the office). */
    async setA(zoneId, name, ip, comment = 'Dental Office Suite: the Dashboard inside the office') {
      const have = await this.records(zoneId, 'A', name);
      const rec = { type: 'A', name, content: ip, ttl: 300, proxied: false, comment };
      if (have && have[0]) {
        if (have[0].content === ip && have[0].proxied === false) return { changed: false };
        await call('PUT', `/zones/${zoneId}/dns_records/${have[0].id}`, rec);
        return { changed: true };
      }
      await call('POST', `/zones/${zoneId}/dns_records`, rec);
      return { changed: true };
    },
    async addTxt(zoneId, name, value) {
      const r = await call('POST', `/zones/${zoneId}/dns_records`, { type: 'TXT', name, content: value, ttl: 60 });
      return r && r.id;
    },
    async removeTxt(zoneId, name) {
      const have = await this.records(zoneId, 'TXT', name);
      for (const rec of have || []) await call('DELETE', `/zones/${zoneId}/dns_records/${rec.id}`);
    },
  };
}

/** A DNS provider for lib/acme.js: publishes the Let's Encrypt check record and removes it afterwards. */
function cloudflareProvider({ cf, zoneId }) {
  return {
    async set(name, value) {
      await cf.removeTxt(zoneId, name); // leftovers from an earlier try
      await cf.addTxt(zoneId, name, value);
    },
    async cleanup(name) {
      try { await cf.removeTxt(zoneId, name); } catch { /* best effort */ }
    },
  };
}

module.exports = { client, cloudflareProvider, CloudflareError, API };
