// Who an address belongs to, and which sites someone may show (co/cf/worker.mjs).

// Logins that can't have an address: names the service keeps for itself.
export const RESERVED = new Set(['www', 'api', 'mcp', 'auth', 'admin', 'app', 'docs', 'status', 'mail', 'co', 'lab', 'static']);

/** A site address someone may show: https, a real host, never this service itself. */
export function siteOf(raw, base) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || !host.includes('.') || host === base || host.endsWith(`.${base}`)) return null;
  return u.origin;
}

/** Whose address a host is: <login>.<base>, or null for the base and anything else. */
export function ownerOfHost(host, base) {
  if (!host.endsWith(`.${base}`)) return null;
  const login = host.slice(0, -(base.length + 1));
  return /^[a-z0-9](?:[a-z0-9-]{0,38})$/.test(login) && !RESERVED.has(login) ? login : null;
}
