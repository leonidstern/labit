// Addresses of the hosted colabit (co/cf/worker.mjs), named as in the OOZE lab: co.vc.cv/<login>/<project>/<secret>/<page>.
// A project is pages someone's agent shared (labit share); its secret keeps them to the people who have the link.
// Its link is co.vc.cv/<secret>/<page>: 11 small letters and digits, about 2^57, so the secret alone is enough (Leo
// 7 Dec: "can short more"; small letters, as page addresses take no capital first). A share made before has 10 hex
// digits (2^40) behind its login and name, and keeps that link: co.vc.cv/<login>/<project>/<secret>/<page>.

// Logins that can't have projects: the service's own first path parts, and the R2 folders beside shares (vf/, att/).
const RESERVED = new Set(['vf', 'att', '_lab', '_colabit', 'auth', 'api', 'mcp', 'admin', 'app', 'static', 'p', 'projects', 'robots.txt', 'favicon.ico']);
const LOGIN = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;
export const PROJECT = /^[a-z0-9](?:[a-z0-9-]{0,39})$/;

const SHORT = /^[a-z0-9]{11}$/;
/** A share's own address, with no slash at the end: /<secret>, or /<login>/<project>/<secret> for one made before. */
export const rootOf = (login, project, secret) => (SHORT.test(secret) ? `/${secret}` : `/${login}/${project}/${secret}`);

/** The parts of a project page's address, or null: /<login>/<project>/<secret>[/<rest>], or /<secret>[/<rest>] with
 * short (the secret alone: its login and project are looked up). */
export function projectPath(pathname) {
  const m = /^\/([^/]+)\/([^/]+)\/([a-f0-9]{10})(\/.*)?$/.exec(pathname);
  if (m && LOGIN.test(m[1]) && !RESERVED.has(m[1]) && PROJECT.test(m[2])) return { login: m[1], project: m[2], secret: m[3], prefix: `/${m[1]}/${m[2]}/${m[3]}`, rest: m[4] || '/' };
  const s = /^\/([^/]+)(\/.*)?$/.exec(pathname);
  return s && SHORT.test(s[1]) ? { short: true, secret: s[1], prefix: `/${s[1]}`, rest: s[2] || '/' } : null;
}

export const okLogin = (login) => LOGIN.test(login) && !RESERVED.has(login);

/** Whether a GitHub account (its number, which stays its own when a login changes hands) may share: SHARERS, account
 * numbers split by commas or spaces. Unset, everyone may (a colabit of your own); set, only those listed (co.vc.cv). */
export const mayShare = (sharers, gid) => sharers == null || (Number.isInteger(gid) && String(sharers).split(/[\s,]+/).includes(String(gid)));
/** What someone not on SHARERS is told, on the sign-in page and by labit share; gid unknown: an account from before it was
 * kept (7 Dec), which a sign-in with GitHub gives it. */
export const notInvited = (login, host, gid) =>
  Number.isInteger(gid)
    ? `Sharing on ${host} is invite-only for now, and ${login} isn't on the list. Pages shared before stay up; labit unshare still deletes them.`
    : `${host} doesn't know ${login}'s GitHub account yet: on https://${host} sign out, sign in with GitHub, then share again.`;

/** A shared file's path as it is stored: a/b.css; null for anything that could step out (.., //, \\, a dot folder). */
// (Letters of any script, as a Mac names a screenshot or a photo, and the marks people put in names: café.png, Снимок
// экрана.png, it's, & more!.png. Never a dot file, .., \, a control character or one HTML or an address treats as its own.)
export const okFile = (p) => typeof p === 'string' && p.length <= 300 && /^[\p{L}\p{N}\p{M}_@~+-][\p{L}\p{N}\p{M}_@~+ .()\-,'&!=[\]$]*(\/[\p{L}\p{N}\p{M}_@~+-][\p{L}\p{N}\p{M}_@~+ .()\-,'&!=[\]$]*)*$/u.test(p) && !/(^|\/)\.\.?(\/|$)/.test(p);

/** The stored files a page's address may name, in order: /about -> about.html, about/index.html; / -> index.html. */
export function filesFor(rest) {
  let p;
  try {
    p = decodeURIComponent(rest).replace(/^\//, '');
  } catch {
    return [];
  }
  if (p === '' || p.endsWith('/')) return [`${p}index.html`];
  return /\.[a-z0-9]{1,11}$/i.test(p.split('/').pop()) ? [p] : [`${p}.html`, `${p}/index.html`];
}

const TYPES = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', pdf: 'application/pdf', wasm: 'application/wasm', vtt: 'text/vtt; charset=utf-8', webmanifest: 'application/manifest+json', xml: 'application/xml', rss: 'application/xml', csv: 'text/csv; charset=utf-8', map: 'application/json', glb: 'model/gltf-binary', gltf: 'model/gltf+json', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', m4v: 'video/mp4', apng: 'image/apng', bmp: 'image/bmp', jxl: 'image/jxl' };
export const typeOf = (p) => TYPES[p.split('.').pop().toLowerCase()] || 'application/octet-stream';

/** A page's own absolute link (/x) as the same link under the project's address; labit's own (/_lab/lab.css, served here) and anything else as it is. */
export const under = (href, prefix) => (/^\/(?!\/|_lab\/)/.test(href) && !href.startsWith(`${prefix}/`) && href !== prefix ? prefix + href : href);
