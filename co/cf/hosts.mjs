// Addresses of the hosted colabit (co/cf/worker.mjs), named as in the OOZE lab: co.vc.cv/<login>/<project>/<secret>/<page>.
// A project is pages someone's agent shared (labit share); its secret keeps them to the people who have the link: 7
// letters and digits (about 2^41, Leo 7 Dec: shorter), or 10 hex digits for a share made before (2^40).

// Logins that can't have projects: the service's own first path parts.
const RESERVED = new Set(['_lab', '_colabit', 'auth', 'api', 'mcp', 'admin', 'app', 'static', 'p', 'projects', 'robots.txt', 'favicon.ico']);
const LOGIN = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;
export const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,39})$/;

/** The parts of a project page's address, or null: /<login>/<project>/<secret>[/<rest>]. */
export function projectPath(pathname) {
  const m = /^\/([^/]+)\/([^/]+)\/([a-f0-9]{10}|[A-Za-z0-9]{7})(\/.*)?$/.exec(pathname);
  if (!m || !LOGIN.test(m[1]) || RESERVED.has(m[1]) || !PROJECT.test(m[2])) return null;
  return { login: m[1], project: m[2], secret: m[3], prefix: `/${m[1]}/${m[2]}/${m[3]}`, rest: m[4] || '/' };
}

export const okLogin = (login) => LOGIN.test(login) && !RESERVED.has(login);

/** A shared file's path as it is stored: a/b.css; null for anything that could step out (.., //, \\, a dot folder). */
export const okFile = (p) => typeof p === 'string' && p.length <= 300 && /^[\w@~+-][\w@~+ .()-]*(\/[\w@~+-][\w@~+ .()-]*)*$/.test(p) && !/(^|\/)\.\.?(\/|$)/.test(p);

/** The stored files a page's address may name, in order: /about -> about.html, about/index.html; / -> index.html. */
export function filesFor(rest) {
  let p;
  try {
    p = decodeURIComponent(rest).replace(/^\//, '');
  } catch {
    return [];
  }
  if (p === '' || p.endsWith('/')) return [`${p}index.html`];
  return /\.[a-z0-9]{1,8}$/i.test(p.split('/').pop()) ? [p] : [`${p}.html`, `${p}/index.html`];
}

const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', pdf: 'application/pdf', wasm: 'application/wasm' };
export const typeOf = (p) => TYPES[p.split('.').pop().toLowerCase()] || 'application/octet-stream';

/** A page's own absolute link (/x) as the same link under the project's address; labit's own (/_lab/lab.css, served here) and anything else as it is. */
export const under = (href, prefix) => (/^\/(?!\/|_lab\/)/.test(href) && !href.startsWith(`${prefix}/`) && href !== prefix ? prefix + href : href);
