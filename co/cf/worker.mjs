// The hosted colabit: colabit for anyone, with nothing to deploy, named as in the OOZE lab. All on one address:
//
//   co.vc.cv                                   sign in with GitHub: what you shared, its pins, resolve and delete
//   co.vc.cv/<login>/<project>/<secret>/<page> pages your agent shared (labit share), with the widget on every page
//   PUT co.vc.cv/api/share/<project>            labit share's upload, with the key this computer got at sign-in
//   DELETE co.vc.cv/api/share/<project>         labit unshare
//
// As the OOZE lab, pages go up from the agent, not a form: `labit share page.html` signs this computer in once (GitHub,
// in the browser, a key back to the command), then uploads and prints the link. The files are kept in R2.
//
// A project's pages are other people's code on this address, so each one is served in a browser sandbox (a CSP sandbox
// without allow-same-origin): its scripts run as a nameless origin, so they can't read this address's cookies or
// storage, load the owner pages as the visitor, or reach its own owner's power. Nothing on a project page carries an
// owner's power anyway: anyone with the link pins, replies and edits their own pins. Resolving and deleting happen on
// the owner pages (no framing, a signed form token). The comments API is colabit's own (co/api/comments.mjs),
// unchanged: its Redis commands go to Durable Objects (store.mjs).
import { DurableObject } from 'cloudflare:workers';
import { GET, POST, OPTIONS, useRedis } from '../api/comments.mjs';
import { pagePath } from '../api/_lib/comments-api.mjs';
import { durableRedis, runCommands } from './store.mjs';
import { filesFor, okFile, okLogin, PROJECT, projectPath, typeOf, under } from './hosts.mjs';
import LAB_CSS from '../../src/lab.css';
import FAVICON from '../../public/_lab/favicon.svg';
import CO_JS from '../co.js';
import BOARDVIEW_JS from '../../public/_lab/boardview.js';
import { imageInfo } from '../api/_lib/images.mjs';
import { Buffer } from 'node:buffer';
import { authorizeUrl, cookie, DAY, loginFromCode, SESSION, setCookie, sign, unsign } from './auth.mjs';

// data-me: the commenter's name to start from, the visitor's GitHub login when they are signed in here.
const TAG = (me) => `<script src="/_lab/co.js" data-site="lab"${me ? ` data-me="${esc(me)}"` : ''} defer></script>`;
// First in a shared page: the sandbox takes localStorage away (reading it throws), which broke the page's own scripts
// and the widget's settings (its comment tool, its name). This keeps both for the visit instead, and opens the page
// with comments shown and the comment tool on: it is there to be commented on.
const STORAGE = `<script>(()=>{const D=[['lab-on','1'],['lab-mode','comment'],['lab-mode-board','comment']];try{for(const[k,v]of D)if(localStorage.getItem(k)===null)localStorage.setItem(k,v);return}catch{}const mk=()=>{const m=new Map();return{getItem:(k)=>(m.has(String(k))?m.get(String(k)):null),setItem:(k,v)=>void m.set(String(k),String(v)),removeItem:(k)=>void m.delete(String(k)),clear:()=>m.clear(),key:(i)=>[...m.keys()][i]??null,get length(){return m.size}}};const l=mk();for(const[k,v]of D)l.setItem(k,v);for(const[n,v]of[['localStorage',l],['sessionStorage',mk()]])try{Object.defineProperty(window,n,{value:v,configurable:true})}catch{}})()</script>`;
const MAX_PROJECTS = 50;
const MAX_FILES = 500;
const MAX_BYTES = 50e6; // one share, all its files
const KEYS = 10; // computers that can share, per person
const MAX_LISTED = 50; // pages of a project read for its pins on its owner page
// A project page's sandbox: its scripts, forms, popups and dialogs work; its origin is nobody's.
const SANDBOX = 'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads';

export class Store extends DurableObject {
  async fetch(request) {
    const out = await runCommands(this.ctx.storage, await request.json());
    // A value with an end time (a nonce, an hour's count) is cleared by the alarm, not left behind.
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + 3600e3);
    return Response.json(out);
  }
  async alarm() {
    let left = false;
    for (const [k, v] of await this.ctx.storage.list()) {
      if (v && typeof v === 'object' && 'until' in v) {
        if (v.until <= Date.now()) await this.ctx.storage.delete(k);
        else left = true;
      }
    }
    if (left) await this.ctx.storage.setAlarm(Date.now() + 3600e3);
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const NO_FRAME = { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" };
// labit's look: its design system (src/lab.css, as every lab page links it) and its mark.
const MARK = FAVICON.replace('<svg ', '<svg width="20" height="20" aria-hidden="true" ');
const STYLE = `.lab form{margin:0}.lab input{font:inherit;color:inherit;border:0;border-radius:var(--lab-corner);background:var(--lab-soft);padding:9px 12px;box-sizing:border-box;outline:none}
.lab input:focus-visible,.lab-button:focus-visible{outline:2px solid var(--lab-fg);outline-offset:2px}.lab-button{text-decoration:none;display:inline-block}
.lab-button.go{background:var(--lab-fg);color:var(--lab-bg);box-shadow:none}.lab-button.quiet{box-shadow:none;background:var(--lab-soft);padding:6px 10px}
.co-row{padding:12px 0;border-top:var(--lab-hair);display:grid;gap:6px}.co-row:first-child{border-top:0;padding-top:0}.co-row:last-child{padding-bottom:0}
.co-row.done{opacity:.55}.co-line{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.lab main:has(.co-signin){min-height:calc(100svh - 80px);align-content:center;justify-items:center}.lab main:has(.co-signin) .lab-brand{justify-self:center}
.co-top{display:flex;justify-content:space-between;align-items:center}.co-menu{position:relative}.co-menu summary{list-style:none;cursor:pointer}.co-menu summary::-webkit-details-marker{display:none}
.co-pop{position:absolute;right:0;top:calc(100% + 6px);z-index:1;display:grid;gap:4px;min-width:12rem;padding:6px}.co-pop a,.co-pop button{display:block;text-align:left;width:100%;padding:8px 10px;border-radius:var(--lab-corner);color:inherit;text-decoration:none;font:inherit;background:none;border:0;cursor:pointer}.co-pop a:hover,.co-pop button:hover{background:var(--lab-soft)}`;
const page = (title, body, status = 200, headers = {}, menu = '') =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<link rel="icon" href="/_lab/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/_lab/lab.css"><style>${STYLE}</style>
<body class="lab"><main>${menu ? `<header class="co-top"><a class="lab-brand" href="/">${MARK}colabit</a>${menu}</header>` : `<a class="lab-brand" href="/">${MARK}colabit</a>`}${body}</main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...headers } },
  );
const go = (location, headers = {}) => new Response(null, { status: 302, headers: { location, ...headers } });

/** What someone has: { projects: { <name>: { secret, at, files, bytes } }, keys: [<sha-256 of a computer's key>] }. */
async function accountOf(redis, login) {
  const [raw] = await redis([['GET', `acct:${login}`]]);
  try {
    const a = raw ? JSON.parse(raw) : null;
    return a?.projects ? { keys: [], ...a } : { projects: {}, keys: [] };
  } catch {
    return { projects: {}, keys: [] };
  }
}
const saveAccount = (redis, login, acct) => redis([['SET', `acct:${login}`, JSON.stringify(acct)]]);

/** The project a page belongs to, when its address names a real one with the right secret. */
async function projectOf(redis, pathname) {
  const p = projectPath(pathname);
  if (!p) return null;
  const proj = (await accountOf(redis, p.login)).projects[p.project];
  return proj && proj.secret === p.secret ? p : null;
}

// The widget, from labit's latest release (as every colabit loads it).
// The widget and the board view as this deploy built them (npm run build:co, npm run build), sent from here: what
// co.vc.cv runs is what was deployed, not whatever release is newest.
async function script(js) {
  return new Response(js, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' } });
}

// colabit's API for a request made here: the pages as their addresses say (data-site "lab"), the visitor's address
// from Cloudflare (never a header they send), and the owner's key only when this Worker asks for it (the owner pages).
function api(method, url, body, ip, owner, env, stamp) {
  const headers = { 'content-type': 'application/json', 'x-co-site': 'lab', 'x-forwarded-for': ip || 'unknown' };
  if (owner) headers['x-lab-admin'] = env.LAB_COMMENTS_ADMIN_TOKEN;
  // This Worker's own stamp key, made on its first use (not at startup: no random values there); the API takes a stamp only with it.
  if (stamp) process.env.LAB_STAMP_KEY ||= `${crypto.randomUUID()}${crypto.randomUUID()}`;
  if (stamp) Object.assign(headers, { 'x-lab-stamp-key': process.env.LAB_STAMP_KEY, 'x-lab-stamp': encodeURIComponent(JSON.stringify(stamp)) });
  const r = new Request(url, { method, headers, body });
  return method === 'GET' ? GET(r) : POST(r);
}

// The comments API on co.vc.cv: only for pages of a real project, and never with an owner's power.
async function comments(request, env, redis, url) {
  if (request.method === 'OPTIONS') return OPTIONS();
  const ip = request.headers.get('cf-connecting-ip');
  if (request.method === 'GET') {
    if (!(await projectOf(redis, url.searchParams.get('page') || ''))) return Response.json({ error: 'no such page' }, { status: 404 });
    return api('GET', url, undefined, ip, false, env);
  }
  if (request.method !== 'POST') return new Response('method', { status: 405 });
  const text = await request.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const proj = typeof body?.page === 'string' && (await projectOf(redis, body.page));
  if (!proj) return Response.json({ error: 'no such page' }, { status: 404 });
  // A comment's pictures: sent first (POST /_lab/api/image, below), named here by their tokens; what they are comes from
  // what was stored, never from the page.
  let staged = [];
  let stamp;
  if (body.attachments !== undefined) {
    const tokens = body.attachments;
    if (!Array.isArray(tokens) || tokens.length > 4 || tokens.some((t) => typeof t !== 'string' || !/^[a-f0-9]{24}$/.test(t))) return Response.json({ error: 'bad attachments' }, { status: 400 });
    staged = await Promise.all(tokens.map((t) => env.FILES.head(`${STAGED}${t}`)));
    const lost = tokens.filter((t, i) => !staged[i]);
    if (lost.length && !body.nonce) return Response.json({ error: 'pictures expired', tokens: lost }, { status: 409, headers: CORS });
    if (lost.length) staged = []; // a retry of a comment already saved: its pictures are in place
    else stamp = { images: staged.map((o) => ({ type: o.customMetadata.ext, w: +o.customMetadata.w, h: +o.customMetadata.h, size: o.size })) };
  }
  const going = body.action === 'delete' ? await picturesOf(env, url, ip, body.page, body.id) : [];
  const res = await api('POST', url, text, ip, false, env, stamp);
  if (res.status === 201 && staged.length) {
    const { comment } = await res.clone().json();
    await Promise.all(staged.map(async (o, i) => {
      const got = await env.FILES.get(o.key);
      if (got) await env.FILES.put(`${ATTACH}${comment.id}-${i + 1}.${o.customMetadata.ext}`, got.body, { httpMetadata: o.httpMetadata });
      await env.FILES.delete(o.key);
    }));
  }
  if (res.ok && going.length) await env.FILES.delete(going);
  // The owner pages read the pages that have comments.
  if (res.status === 201) await redis([['HSET', `pages:${proj.login}:${proj.project}`, pagePath(body.page), '1']]);
  return res;
}

// Pictures in comments, in R2: att/<comment id>-<n>.<type>, and att/.staged/<token> for those sent and not yet in a
// comment (gone after an hour). Anyone on a shared page may send some, as anyone may comment: a few an hour per address.
const ATTACH = 'att/';
const STAGED = 'att/.staged/';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, x-lab-admin, x-co-site' };
const MAX_PICTURE = 10e6;
const PICTURES_PER_HOUR = 60;
async function picture(request, env, redis) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'access-control-max-age': '86400' } });
  if (request.method !== 'POST') return new Response('POST', { status: 405 });
  const say = (error, status) => Response.json({ error }, { status, headers: CORS });
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const hour = `co:rate:pics-${ip}:${Math.floor(Date.now() / 3600e3)}`; // (in the address's object, beside its comment count)
  const [n] = await redis([['INCR', hour], ['EXPIRE', hour, '3600']]);
  if (n > PICTURES_PER_HOUR) return say('too many pictures, try again later', 429);
  if (+(request.headers.get('content-length') || 0) > MAX_PICTURE) return say(`A picture is at most ${MAX_PICTURE / 1e6} MB here.`, 413);
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > MAX_PICTURE) return say(`A picture is at most ${MAX_PICTURE / 1e6} MB here.`, 413);
  const info = imageInfo(bytes);
  if (!info || info.type !== request.headers.get('content-type')) return say("That isn't a png, jpeg, webp or gif picture.", 415);
  const token = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.FILES.put(`${STAGED}${token}`, bytes, { httpMetadata: { contentType: info.type }, customMetadata: { ext: info.ext, w: String(info.w), h: String(info.h) } });
  // Ones sent and never used, an hour on.
  const old = (await env.FILES.list({ prefix: STAGED, limit: 100 })).objects.filter((o) => Date.now() - o.uploaded.getTime() > 3600e3).map((o) => o.key);
  if (old.length) await env.FILES.delete(old);
  return Response.json({ token, w: info.w, h: info.h, type: info.ext, size: bytes.length }, { status: 201, headers: CORS });
}
// The pictures a delete takes away: the comment's and its replies'.
async function picturesOf(env, url, ip, page, id) {
  if (typeof page !== 'string' || typeof id !== 'string') return [];
  const u = new URL(url);
  u.search = String(new URLSearchParams({ page }));
  const got = await (await api('GET', u, undefined, ip, false, env)).json().catch(() => null);
  return (got?.comments || []).filter((c) => c.id === id || c.parent === id).flatMap((c) => (c.images || []).map((i) => `${ATTACH}${c.id}-${i.n}.${i.type}`));
}
async function attachment(env, file) {
  if (!/^[a-f0-9]{12}-[1-4]\.(png|jpg|webp|gif)$/.test(file)) return new Response('not found', { status: 404 });
  const o = await env.FILES.get(`${ATTACH}${file}`);
  if (!o) return new Response('not found', { status: 404 });
  return new Response(o.body, { headers: { 'content-type': o.httpMetadata?.contentType || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400, immutable' } });
}

// A shared page or file, from R2: the widget on every page, the page's own /links kept under the project's address.
async function served(request, env, proj) {
  // A sandboxed page is a nameless origin, so its own fetches, fonts and module scripts are cross-origin here: they are
  // answered for any origin, without credentials (no cookie of this address goes with them anyway).
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS', 'access-control-allow-headers': request.headers.get('access-control-request-headers') || '*', 'access-control-max-age': '86400' } });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Only reading here.', { status: 405 });
  const headers = { 'x-robots-tag': 'noindex', 'content-security-policy': SANDBOX, 'access-control-allow-origin': '*', 'cache-control': 'no-cache' };
  const tries = filesFor(proj.rest);
  let found = null;
  let obj = null;
  for (const f of tries) if ((obj = await env.FILES.get(`${proj.login}/${proj.project}/${f}`)) && (found = f)) break;
  // A folder's page without its slash: sent to it, so the page's own relative links (style.css) resolve inside it.
  if (found?.endsWith('/index.html') && !proj.rest.endsWith('/')) return go(`${proj.prefix}/${found.slice(0, -'index.html'.length)}`);
  if (!obj) return new Response('Nothing at this address.', { status: 404, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
  const type = typeOf(found);
  const out = new Headers({ ...headers, 'content-type': type, etag: obj.httpEtag });
  if (request.headers.get('if-none-match') === obj.httpEtag) return new Response(null, { status: 304, headers: out });
  if (type.startsWith('text/css')) {
    const css = (await obj.text()).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => `url(${q}${under(u, proj.prefix)}${q})`);
    return new Response(css, { headers: out });
  }
  const shown = new Response(request.method === 'HEAD' ? null : obj.body, { headers: out });
  if (!type.startsWith('text/html')) return shown;
  const me = await signedIn(request, env);
  if (me) shown.headers.set('cache-control', 'private, no-cache');
  const fix = (attr) => ({ element: (e) => e.setAttribute(attr, under(e.getAttribute(attr), proj.prefix)) });
  let first = false;
  const before = { element: (e) => void (first || ((first = true), e.prepend(STORAGE, { html: true }))) };
  return new HTMLRewriter()
    .on('head', before)
    .on('script[src*="/_lab/co.js"], script[src*="/_lab/comments.js"]', { element: (e) => e.remove() })
    .on('a[href], link[href]', fix('href'))
    .on('script[src], img[src], source[src], video[src], audio[src], iframe[src]', fix('src'))
    .on('form[action]', fix('action'))
    .on('body', { element: (e) => (before.element(e), e.append(TAG(me), { html: true })) })
    .transform(shown);
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const keyHash = async (k) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)));

// labit share's upload: PUT /api/share/<project>, its files as form fields named file:<path>. The files replace the
// project's (the link and its pins stay); the answer is the link.
async function share(request, env, redis, url) {
  const name = decodeURIComponent(url.pathname.slice('/api/share/'.length)).toLowerCase();
  const say = (error, status) => Response.json({ error }, { status });
  if (!['PUT', 'DELETE'].includes(request.method)) return say('PUT the files, or DELETE the share', 405);
  const k = /^Bearer (co_[\w-]{20,})$/.exec(request.headers.get('authorization') || '')?.[1];
  const [who] = k ? await redis([['GET', `key:${await keyHash(k)}`]]) : [null];
  if (!who) return say('Not signed in on this computer, or its key was signed out on co.vc.cv. Run labit share again to sign in.', 401);
  if (!PROJECT.test(name)) return say('A name is letters, digits and dashes, up to 40.', 400);
  // labit unshare: the files and the link go (its pins stay in the store, unreachable).
  if (request.method === 'DELETE') {
    const acct = await accountOf(redis, who);
    if (!acct.projects[name]) return say(`Nothing shared as "${name}".`, 404);
    await dropFiles(env, `${who}/${name}/`);
    delete acct.projects[name];
    await saveAccount(redis, who, acct);
    return Response.json({ deleted: name });
  }
  if (Number(request.headers.get('content-length') || 0) > MAX_BYTES + 1e6) return say(`Up to ${MAX_BYTES / 1e6} MB a share.`, 413);
  let form;
  try {
    form = await request.formData();
  } catch {
    return say('Send the files as a form.', 400);
  }
  const files = [];
  let bytes = 0;
  for (const [field, v] of form) {
    const path = field.startsWith('file:') ? field.slice(5) : null;
    if (!path || typeof v === 'string' || !okFile(path)) return say(`Not a file path that can be shared: ${field}`, 400);
    files.push([path, v]);
    bytes += v.size;
  }
  if (!files.length) return say('No files.', 400);
  if (files.length > MAX_FILES || bytes > MAX_BYTES) return say(`Up to ${MAX_FILES} files and ${MAX_BYTES / 1e6} MB a share.`, 413);
  const acct = await accountOf(redis, who);
  if (!acct.projects[name] && Object.keys(acct.projects).length >= MAX_PROJECTS) return say(`Up to ${MAX_PROJECTS} shares. Delete one on co.vc.cv.`, 400);
  const base = `${who}/${name}/`;
  await Promise.all(files.map(([p, f]) => env.FILES.put(base + p, f.stream(), { httpMetadata: { contentType: typeOf(p) } })));
  // What the last share had and this one doesn't goes.
  const keep = new Set(files.map(([p]) => base + p));
  let cursor;
  do {
    const list = await env.FILES.list({ prefix: base, cursor });
    const gone = list.objects.map((o) => o.key).filter((key) => !keep.has(key));
    if (gone.length) await env.FILES.delete(gone);
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  const was = acct.projects[name];
  acct.projects[name] = { secret: was?.secret || newSecret(), at: was?.at || new Date().toISOString(), updated: new Date().toISOString(), files: files.length, bytes };
  await saveAccount(redis, who, acct);
  return Response.json({ url: `${env.SCHEME || 'https'}://${env.CO_HOST}/${who}/${name}/${acct.projects[name].secret}/`, files: files.length, bytes });
}

async function dropFiles(env, base) {
  let cursor;
  do {
    const list = await env.FILES.list({ prefix: base, cursor });
    if (list.objects.length) await env.FILES.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

async function signedIn(request, env) {
  const s = await unsign(env.SESSION_SECRET, cookie(request, SESSION));
  return s?.login && s.host === new URL(request.url).host ? s.login : null;
}

async function co(request, env, url, redis) {
  const scheme = env.SCHEME || 'https';
  if (url.pathname === '/_lab/co/comments') return comments(request, env, redis, url);
  // Sign-in: GitHub's answer comes back here (the app's callback) and becomes this address's signed cookie.
  const callback = `${scheme}://${env.CO_HOST}/auth/callback`;
  if (url.pathname === '/auth/login') {
    const state = crypto.randomUUID();
    const headers = new Headers({ location: authorizeUrl(env.GITHUB_CLIENT_ID, callback, state) });
    headers.append('set-cookie', setCookie('co_state', state, 600));
    // From labit share's sign-in (/auth/cli): back there once signed in.
    const next = url.searchParams.get('next') || '';
    headers.append('set-cookie', setCookie('co_next', next.startsWith('/auth/cli?') ? encodeURIComponent(next) : '', next ? 600 : 0));
    return new Response(null, { status: 302, headers });
  }
  // Where labit share's sign-in ends, once the command has its key.
  if (url.pathname === '/auth/done') return page('Signed in · colabit', '<p class="co-signin lede">Signed in. Back to your terminal.</p>', 200, NO_FRAME);
  if (url.pathname === '/auth/callback') {
    const state = url.searchParams.get('state');
    if (!state || state !== cookie(request, 'co_state')) return page('Sign in', '<p>That sign-in link is old. <a href="/">Try again</a>.</p>', 400);
    let login;
    try {
      login = await loginFromCode(env, url.searchParams.get('code'), callback);
    } catch (e) {
      return page('Sign in', `<p>GitHub sign-in failed: ${esc(e.message)}. <a href="/">Try again</a>.</p>`, 400);
    }
    if (!okLogin(login)) return page('Sign in', `<p>The name ${esc(login)} is kept for the service, so it can't have projects.</p>`, 403);
    let next = '/';
    try {
      next = decodeURIComponent(cookie(request, 'co_next')) || '/';
    } catch {}
    const headers = new Headers({ location: next.startsWith('/auth/cli?') ? next : '/' });
    headers.append('set-cookie', setCookie('co_next', '', 0));
    headers.append('set-cookie', setCookie(SESSION, await sign(env.SESSION_SECRET, { login, host: env.CO_HOST }, 30 * DAY), 30 * DAY));
    headers.append('set-cookie', setCookie('co_state', '', 0));
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname.startsWith('/api/share/')) return share(request, env, redis, url);
  const proj = await projectOf(redis, url.pathname);
  if (proj) return served(request, env, proj);
  return owner(request, env, url, redis);
}

// Pins of a project, every page with comments, read with the owner's key.
async function pinsOf(env, redis, login, name) {
  const [flat] = await redis([['HGETALL', `pages:${login}:${name}`]]);
  const pages = (flat || []).filter((_, i) => i % 2 === 0).slice(0, MAX_LISTED);
  const out = [];
  for (const p of pages) {
    const res = await api('GET', `https://${env.CO_HOST}/_lab/co/comments?page=${encodeURIComponent(p)}`, undefined, '', true, env);
    const list = res.ok ? (await res.json()).comments || [] : [];
    for (const c of list) if (!c.parent) out.push({ ...c, page: p, replies: list.filter((r) => r.parent === c.id).length });
  }
  return out.sort((a, b) => Number(a.resolved) - Number(b.resolved) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

const newSecret = () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('');

// The owner pages: projects, their pins, resolve and delete.
async function owner(request, env, url, redis) {
  const scheme = env.SCHEME || 'https';
  const coBase = `${scheme}://${env.CO_HOST}`;
  const notHere = () => page('Not here', '<p>Nothing at this address. <a href="/">colabit</a></p>', 404, NO_FRAME);
  if (url.pathname === '/auth/logout') return go('/', { 'set-cookie': setCookie(SESSION, '', 0) });
  const login = await signedIn(request, env);
  const cli = url.pathname === '/auth/cli' && cliAsk(url);
  if (!login) {
    if (cli) return go(`/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`);
    if (url.pathname !== '/') return /^\/(p|projects)(\/|$)/.test(url.pathname) ? go('/') : notHere();
    return page(
      'colabit',
      `<a class="lab-button go co-signin" href="${coBase}/auth/login">Sign in with GitHub</a>`,
      200,
      NO_FRAME,
    );
  }

  // Every change is a form posted from this address, with a token only its own pages carry.
  if (request.method === 'POST') {
    const form = await request.formData().catch(() => new FormData());
    const token = await unsign(env.SESSION_SECRET, form.get('csrf'));
    const origin = request.headers.get('origin');
    if (!token?.csrf || token.login !== login || (origin && origin !== coBase)) return page('colabit', '<p>That form is old. <a href="/">Back</a></p>', 403, NO_FRAME);
    const acct = await accountOf(redis, login);
    const name = String(form.get('name') || '').toLowerCase();
    // labit share's sign-in, said yes to: a key for that computer, handed to the command waiting on this computer.
    if (cli && request.method === 'POST') {
      const k = `co_${hex(crypto.getRandomValues(new Uint8Array(24)))}`;
      const h = await keyHash(k);
      const drop = acct.keys.slice(0, Math.max(0, acct.keys.length - KEYS + 1)); // the oldest go past the limit
      acct.keys = [...acct.keys.slice(drop.length), h];
      await redis([['SET', `key:${h}`, login], ...drop.map((d) => ['DEL', `key:${d}`])]);
      await saveAccount(redis, login, acct);
      return go(`http://127.0.0.1:${cli.port}/done?${new URLSearchParams({ key: k, state: cli.state })}`);
    }
    if (url.pathname === '/keys/delete') {
      if (acct.keys.length) await redis(acct.keys.map((h) => ['DEL', `key:${h}`]));
      acct.keys = [];
      await saveAccount(redis, login, acct);
      return go('/');
    }
    if (url.pathname === '/projects/delete' && acct.projects[name]) {
      await dropFiles(env, `${login}/${name}/`);
      delete acct.projects[name];
      await saveAccount(redis, login, acct);
      return go('/');
    }
    const act = /^\/p\/([^/]+)\/act$/.exec(url.pathname);
    if (act && acct.projects[act[1]]) {
      const proj = acct.projects[act[1]];
      const pg = String(form.get('page') || '');
      const action = String(form.get('action') || '');
      if (pg.startsWith(`/${login}/${act[1]}/${proj.secret}`) && ['resolve', 'reopen', 'delete'].includes(action)) {
        const id = String(form.get('id') || '');
        const going = action === 'delete' ? await picturesOf(env, `https://${env.CO_HOST}/_lab/co/comments`, '', pg, id) : [];
        const res = await api('POST', `https://${env.CO_HOST}/_lab/co/comments`, JSON.stringify({ page: pg, action, id }), '', true, env);
        if (res.ok && going.length) await env.FILES.delete(going);
      }
      return go(`/p/${act[1]}`);
    }
    return go('/');
  }

  const acct = await accountOf(redis, login);
  const csrf = esc(await sign(env.SESSION_SECRET, { login, csrf: 1 }, 12 * 3600));
  const linkOf = (name) => `${coBase}/${login}/${name}/${acct.projects[name].secret}/`;
  // Who is signed in, and signing out, only in this menu.
  const menu = `<details class="co-menu"><summary class="lab-button quiet">${esc(login)}</summary><div class="lab-box co-pop">${
    acct.keys.length ? `<form method="post" action="/keys/delete"><input type="hidden" name="csrf" value="${csrf}"><button>Sign out ${acct.keys.length === 1 ? 'the computer' : `the ${acct.keys.length} computers`} that share</button></form>` : ''
  }<a href="/auth/logout">Sign out</a></div></details>`;
  if (cli)
    return page(
      'Sign in labit · colabit',
      `<form method="post"><input type="hidden" name="csrf" value="${csrf}"><button class="lab-button go co-signin">Sign in labit as ${esc(login)}</button></form>`,
      200,
      NO_FRAME,
    );
  const one = /^\/p\/([^/]+)$/.exec(url.pathname);
  if (one && acct.projects[one[1]]) {
    const name = one[1];
    const pins = await pinsOf(env, redis, login, name);
    const row = (c) => `<div class="co-row${c.resolved ? ' done' : ''}"><div><b>${esc(c.name)}</b> <span class="lab-muted lab-small">on <a href="${esc(coBase + c.page)}">${esc(c.page.split('/').slice(4).join('/') || '/')}</a>${c.replies ? ` · ${c.replies} repl${c.replies === 1 ? 'y' : 'ies'}` : ''}</span></div>
<div>${esc(c.text || '(a drawing or a picture)')}</div>
<form class="co-line" method="post" action="/p/${esc(name)}/act"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="page" value="${esc(c.page)}"><input type="hidden" name="id" value="${esc(c.id)}">
<button name="action" value="${c.resolved ? 'reopen' : 'resolve'}" class="lab-button quiet">${c.resolved ? 'Reopen' : 'Resolve'}</button><button name="action" value="delete" class="lab-button quiet">Delete</button></form></div>`;
    return page(
      `${name} · colabit`,
      `<div><p class="lab-small"><a href="/">← Shared</a></p><h1>${esc(name)}</h1><p class="lede"><a href="${esc(linkOf(name))}">${esc(linkOf(name))}</a></p></div>
<div class="lab-box">${pins.length ? pins.map(row).join('') : '<p class="lab-muted">No comments yet.</p>'}</div>`,
      200,
      NO_FRAME,
      menu,
    );
  }
  if (url.pathname !== '/') return /^\/(p|projects)(\/|$)/.test(url.pathname) ? go('/') : notHere();
  const names = Object.keys(acct.projects).sort();
  const size = (b) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`);
  const project = (n) => {
    const p = acct.projects[n];
    return `<div class="co-row"><div class="co-line"><b><a href="/p/${esc(n)}">${esc(n)}</a></b><span class="lab-muted lab-small">${p.files ? `${p.files} file${p.files === 1 ? '' : 's'} · ${size(p.bytes)} · ` : ''}${esc(String(p.updated || p.at).slice(0, 10))}</span></div>
<div><a href="${esc(linkOf(n))}">${esc(linkOf(n))}</a></div>
<form class="co-line" method="post" action="/projects/delete"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="name" value="${esc(n)}"><a class="lab-button quiet" href="/p/${esc(n)}">Comments</a><button class="lab-button quiet">Delete</button></form></div>`;
  };
  // Nothing shared yet: the mark and signing out, as the sign-in page (sharing starts from the agent).
  if (!names.length) return page('colabit', `<a class="lab-button go co-signin" href="/auth/logout">Sign out</a>`, 200, NO_FRAME);
  return page(
    'colabit',
    `<h1>Shared</h1>
<div class="lab-box">${names.map(project).join('')}</div>`,
    200,
    NO_FRAME,
    menu,
  );
}

/** labit share's sign-in asks: the port its command listens on (this computer) and the state it checks. */
function cliAsk(url) {
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state') || '';
  return Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[\w-]{16,64}$/.test(state) ? { port, state } : null;
}

export default {
  async fetch(request, env) {
    const redis = durableRedis(env.STORE);
    useRedis(redis);
    const url = new URL(request.url);
    if (url.pathname === '/_lab/lab.css') return new Response(LAB_CSS, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    if (url.pathname === '/_lab/favicon.svg') return new Response(FAVICON, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    if (url.host.toLowerCase() !== env.CO_HOST) return page('Not here', '<p>Nothing at this address.</p>', 404);
    if (url.pathname === '/_lab/boardview.js') return script(BOARDVIEW_JS);
    if (url.pathname === '/_lab/api/image') return picture(request, env, redis);
    if (url.pathname.startsWith('/_lab/attachments/')) return attachment(env, url.pathname.slice('/_lab/attachments/'.length));
    return url.pathname === '/_lab/co.js' ? script(CO_JS) : co(request, env, url, redis);
  },
};
