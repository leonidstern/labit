// Addresses of the hosted colabit (co/cf/worker.mjs), named as in the OOZE lab: co.vc.cv/<login>/<project>/<secret>/<page>.
// A project is one site; its secret (10 hex digits) keeps its pages to the people who have the link.

// Logins that can't have projects: the service's own first path parts.
const RESERVED = new Set(['_lab', '_colabit', 'auth', 'api', 'mcp', 'admin', 'app', 'static', 'p', 'projects', 'robots.txt', 'favicon.ico']);
const LOGIN = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;
export const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,39})$/;

/** The parts of a project page's address, or null: /<login>/<project>/<secret>[/<rest>]. */
export function projectPath(pathname) {
  const m = /^\/([^/]+)\/([^/]+)\/([a-f0-9]{10})(\/.*)?$/.exec(pathname);
  if (!m || !LOGIN.test(m[1]) || RESERVED.has(m[1]) || !PROJECT.test(m[2])) return null;
  return { login: m[1], project: m[2], secret: m[3], prefix: `/${m[1]}/${m[2]}/${m[3]}`, rest: m[4] || '/' };
}

export const okLogin = (login) => LOGIN.test(login) && !RESERVED.has(login);

/** A site address someone may show: https, a real host, never one of this service's own. */
export function siteOf(raw, own) {
  let u;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || !host.includes('.')) return null;
  if (own.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  return u.origin;
}

/** A page's own absolute link (/x) as the same link under the project's address; anything else as it is. */
export const under = (href, prefix) => (/^\/(?!\/)/.test(href) && !href.startsWith(`${prefix}/`) && href !== prefix ? prefix + href : href);
