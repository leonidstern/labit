// The hosted colabit: colabit for anyone, with nothing to deploy, named as in the OOZE lab. All on one address:
//
//   co.vc.cv                                   sign in with GitHub: what you shared, its pins, resolve and delete
//   co.vc.cv/<secret>/<page> (or, made before 7 Dec, /<login>/<project>/<secret>/<page>) pages your agent shared (labit share), with the widget on every page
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
import { filesFor, mayShare, notInvited, okFile, okLogin, PROJECT, projectPath, rootOf, typeOf, under } from './hosts.mjs';
import LAB_CSS from '../../src/lab.css';
import FAVICON from '../../public/_lab/favicon.svg';
import CO_JS from '../co.js';
import { cardPng, drawable } from './card.mjs';
import BOARDVIEW_JS from '../../public/_lab/boardview.js';
import PICS_JS from '../../public/_lab/pics.js';
import { imageInfo } from '../api/_lib/images.mjs';
import { headTags, isIconRel, isViewportName } from '../api/_lib/page-head.mjs';
import { Buffer } from 'node:buffer';
/** A short hash of a text (FNV-1a), for tags: not for secrets. */
const fnv = (text) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};
// What the widget is: its address changes with each deploy that changes it.
const CO_JS_V = fnv(CO_JS + BOARDVIEW_JS); // (the board view is loaded with the widget's version: the two change together)
import { authorizeUrl, cookie, DAY, loginFromCode, SESSION, setCookie, sign, unsign } from './auth.mjs';

// Only on a share of the signed-in visitor's own: whatever the tag carries, the share's own scripts can read too (they run
// beside the widget, in the same sandbox), so on anyone else's share it carries nothing of the visitor's.
// data-me: the commenter's name to start from, their GitHub login.
// data-labs: where ⌘K reads what they shared (the page's own fetches carry no cookie, so the address carries who they
// are, signed, for OWNER_HOURS).
// data-admin: their owner's key for this share (signed, OWNER_HOURS): resolve, move and delete anyone's pins there, as the
// lab's own browser does. The page's fetches send it as x-lab-admin; comments() checks it.
// data-first: the page's comments as they are now, so its pins show without asking again once the widget runs (a
// round trip after the widget's: ~180 ms of a board's ~600 ms to its first pin on co.vc.cv, 7 Dec). Later looks ask.
// The widget's address carries a hash of what it is, so a browser keeps it until a deploy changes it.
const TAG = (me, labs, admin, first) => `<script src="/_lab/co.js?v=${CO_JS_V}" data-site="lab"${me ? ` data-me="${esc(me)}"` : ''}${labs ? ` data-labs="${esc(labs)}"` : ''}${admin ? ` data-admin="${esc(admin)}"` : ''}${first ? ` data-first="${esc(first)}"` : ''} defer></script>`;
const PREVIEWS = ['Twitterbot', 'facebookexternalhit', 'LinkedInBot', 'Slackbot', 'Slack-ImgProxy', 'Discordbot', 'WhatsApp', 'TelegramBot'];
const OWNER_HOURS = 12; // (an open tab keeps resolving for a working day)
const ownerOf = async (env, request, proj) => {
  const s = await unsign(env.SESSION_SECRET, request.headers.get('x-lab-admin') || '').catch(() => null);
  return Boolean(proj && s?.owner && s.owner === `${proj.login}/${proj.project}`);
};
// First in a shared page: the sandbox takes localStorage away (reading it throws; Safari gives one that is gone on the
// next load), which broke the page's own scripts and the widget's memory: its comment tool, its name, which pins were
// read (Leo, 7 Dec: "after update all new"). This puts one in its place that co.vc.cv keeps for this browser and this
// share: what it held comes with the page (the visitor's cookie names it, kept/<visitor>/<share>), and what changes goes
// back a moment later and as the page closes (not counted in the rate limit below: a busy page writes often). It opens with comments shown and the comment tool on.
const STORAGE = (kept, v, page) => `<script>(()=>{const D=[['lab-on','1'],['lab-mode','comment'],['lab-mode-board','comment']],K=${JSON.stringify(kept || {}).replace(/</g, '\\u003c')},V=${JSON.stringify(v)},P=${JSON.stringify(page)};
const m=new Map(D);for(const k in K)m.set(k,String(K[k]));let t=0;const save=()=>{clearTimeout(t);t=0;try{fetch('/_lab/co/kept',{method:'POST',keepalive:true,headers:{'content-type':'application/json'},body:JSON.stringify({v:V,page:P,data:Object.fromEntries(m)})}).catch(()=>{})}catch{}};
const changed=()=>{if(!t)t=setTimeout(save,1200)};addEventListener('pagehide',()=>t&&save());
const mk=(w)=>({getItem:(k)=>(w.has(String(k))?w.get(String(k)):null),setItem:(k,x)=>{w.set(String(k),String(x));w===m&&changed()},removeItem:(k)=>{w.delete(String(k));w===m&&changed()},clear:()=>{w.clear();w===m&&changed()},key:(i)=>[...w.keys()][i]??null,get length(){return w.size}});
for(const[n,x]of[['localStorage',mk(m)],['sessionStorage',mk(new Map())]])try{Object.defineProperty(window,n,{value:x,configurable:true})}catch{}
const U=(u)=>{try{const x=new URL(u,location.href);if(x.host===location.host&&!x.pathname.startsWith(P)&&!x.pathname.startsWith('/_lab/')){x.pathname=P.slice(0,-1)+x.pathname;return x.href}}catch{}return u};
const F=window.fetch;window.fetch=function(i,o){return F.call(this,i instanceof Request?(U(i.url)===i.url?i:new Request(U(i.url),i)):U(String(i)),o)};
const O=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(a,u,...r){return O.call(this,a,U(String(u)),...r)};
for(const[C,a]of[[HTMLImageElement,'src'],[HTMLScriptElement,'src'],[HTMLIFrameElement,'src'],[HTMLSourceElement,'src'],[HTMLMediaElement,'src'],[HTMLEmbedElement,'src'],[HTMLTrackElement,'src'],[HTMLInputElement,'src'],[HTMLLinkElement,'href'],[HTMLAnchorElement,'href'],[HTMLVideoElement,'poster'],[HTMLObjectElement,'data']]){const d=Object.getOwnPropertyDescriptor(C.prototype,a);d&&d.set&&Object.defineProperty(C.prototype,a,{...d,set(x){d.set.call(this,U(String(x)))}})}
const S=Element.prototype.setAttribute,N=/^(src|href|poster|data|action)$/i;Element.prototype.setAttribute=function(n,x){return S.call(this,n,N.test(n)&&typeof x==='string'&&x[0]==='/'?U(x):x)}})()</script>`;
// (A built site's own scripts ask for /data.json, /labit/widget.css, set a picture's or a style's src or href to /x
// (a Vite build preloads its parts so): the last lines send those under the share too.)
const KEPT_MAX = 64e3;
// A visitor's kept storage for one share (STORAGE above): the visitor's id comes from the page it was given to.
async function keep(request, redis) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'access-control-max-age': '86400' } });
  if (request.method !== 'POST') return new Response('POST', { status: 405 });
  const hour = `co:rate:kept-${request.headers.get('cf-connecting-ip') || 'unknown'}:${Math.floor(Date.now() / 3600e3)}`;
  const [n] = await redis([['INCR', hour], ['EXPIRE', hour, '3600']]);
  if (n > 1200) return Response.json({ error: 'too many' }, { status: 429, headers: CORS });
  const text = await request.text();
  if (text.length > KEPT_MAX) return Response.json({ error: 'too big' }, { status: 413, headers: CORS });
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400, headers: CORS });
  }
  const proj = typeof b?.v === 'string' && /^[a-f0-9]{24}$/.test(b.v) && b.data && typeof b.data === 'object' && typeof b.page === 'string' && (await projectOf(redis, b.page));
  if (!proj) return Response.json({ error: 'no such page' }, { status: 404, headers: CORS });
  await redis([['SET', `kept:${b.v}:${proj.login}/${proj.project}`, JSON.stringify(b.data), 'EX', String(180 * 86400)]]);
  return new Response(null, { status: 204, headers: CORS });
}
const MAX_PROJECTS = 50;
const MAX_FILES = 500;
const MAX_BYTES = 50e6; // one share, all its files
const KEYS = 10; // computers that can share, per person
const MAX_LISTED = 50; // pages of a share listed in ⌘K
const VISITOR_COOKIE = 'co_visitor';
// A shared page's policy, as Claude's artifacts have it (Leo, 7 Dec: "do similar to artifacts"): it runs in a sandbox
// whose origin is nobody's, and nothing it holds can leave for another site. Scripts, styles and fonts load from this
// address and a few public CDNs; pictures and media only from here (no picture address can carry data out); its fetches
// only here and to those CDNs; no forms at all. So a page made to look like a sign-in can't collect anything, and
// co.vc.cv is no use for phishing. Its scripts, popups, dialogs and downloads work; links open other sites.
const CDNS = ['https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net', 'https://unpkg.com', 'https://esm.sh', 'https://cdn.tailwindcss.com', 'https://code.jquery.com', 'https://cdn.plot.ly'];
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];
const SHARED_POLICY = (here) =>
  [
    'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads',
    `default-src ${here}`,
    `script-src ${here} 'unsafe-inline' 'unsafe-eval' blob: ${CDNS.join(' ')}`,
    `style-src ${here} 'unsafe-inline' ${CDNS.join(' ')} ${FONTS[0]}`,
    `font-src ${here} data: ${CDNS.join(' ')} ${FONTS[1]}`,
    `img-src ${here} data: blob:`,
    `media-src ${here} data: blob:`,
    `connect-src ${here} ${CDNS.join(' ')}`,
    `worker-src ${here} blob:`,
    `frame-src ${here}`,
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');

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
.lab main:has(.co-signin){min-height:calc(100svh - 80px);align-content:center;justify-items:center}.lab main:has(.co-signin) .lab-brand{justify-self:center}
.co-top{display:flex;justify-content:space-between;align-items:center}`;
const page = (title, body, status = 200, headers = {}, menu = '') =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<link rel="icon" href="/_lab/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/_lab/lab.css"><style>${STYLE}</style>
<body class="lab"><main>${menu ? `<header class="co-top"><a class="lab-brand" href="/">${MARK}colabit</a>${menu}</header>` : `<a class="lab-brand" href="/">${MARK}colabit</a>`}${body}</main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...headers } },
  );
const go = (location, headers = {}) => new Response(null, { status: 302, headers: { location, ...headers } });

/** What someone has: { projects: { <name>: { secret, at, files, bytes } }, keys: [<sha-256 of a computer's key>], gid: <GitHub account number> }. */
async function accountOf(redis, login, fresh = false) {
  const was = ACCOUNTS.get(login);
  if (!fresh && was && Date.now() - was.at < ACCOUNT_SECONDS * 1000) return structuredClone(was.acct);
  const [raw] = await redis([['GET', `acct:${login}`]]);
  let acct;
  try {
    const a = raw ? JSON.parse(raw) : null;
    acct = a?.projects ? { keys: [], ...a } : { projects: {}, keys: [] };
  } catch {
    acct = { projects: {}, keys: [] };
  }
  remember(login, acct);
  return structuredClone(acct);
}
// Accounts as this Worker last read them, for a few seconds: a shared page, each of its files and each poll of its
// comments asked the store for its owner's account (one object for everyone). A change made here is seen here at once;
// a share taken down on another of Cloudflare's machines stops being served within ACCOUNT_SECONDS.
const ACCOUNTS = new Map();
const ACCOUNT_SECONDS = 15;
const remember = (login, acct) => {
  if (ACCOUNTS.size > 1000) ACCOUNTS.clear();
  ACCOUNTS.set(login, { acct: structuredClone(acct), at: Date.now() });
};
/** The account changed in one step in its object (store.mjs ACCT): what it is now, and the computer keys let go. */
const changeAccount = async (redis, login, ...ops) => {
  const [raw] = await redis([['ACCT', `acct:${login}`, JSON.stringify(ops)]]);
  const { acct, removed, full } = JSON.parse(raw);
  remember(login, acct);
  return { acct, removed, full };
};

/** The project a page belongs to, when its address names a real one with the right secret. */
const LINKS = new Map(); // short link → "<login>/<project>" (a link only ever names one share: kept while this Worker runs)
async function projectOf(redis, pathname) {
  const p = projectPath(pathname);
  if (!p) return null;
  if (p.short) {
    const named = LINKS.get(p.secret) ?? (await redis([['GET', `link:${p.secret}`]]))[0];
    if (!named) return null;
    if (LINKS.size > 5000) LINKS.clear();
    LINKS.set(p.secret, named);
    [p.login, p.project] = named.split('/');
  }
  const proj = (await accountOf(redis, p.login)).projects[p.project];
  return proj && proj.secret === p.secret ? p : null;
}

// The widget, from labit's latest release (as every colabit loads it).
// The widget and the board view as this deploy built them (npm run build:co, npm run build), sent from here: what
// co.vc.cv runs is what was deployed, not whatever release is newest.
async function script(js, forever = false) {
  return new Response(js, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': forever ? 'public, max-age=31536000, immutable' : 'public, max-age=300' } });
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
    const proj = await projectOf(redis, url.searchParams.get('page') || '');
    if (!proj) return Response.json({ error: 'no such page' }, { status: 404 });
    // Tagged by what it says: an open page's poll (every 15 s) with nothing new is answered "not changed", no list.
    const res = await api('GET', url, undefined, ip, await ownerOf(env, request, proj), env);
    if (!res.ok) return res;
    const body = await res.text();
    const tag = `"${fnv(body)}"`;
    const headers = new Headers(res.headers);
    headers.set('etag', tag);
    headers.set('cache-control', 'no-cache');
    headers.set('vary', 'x-lab-admin');
    headers.set('access-control-expose-headers', 'etag, x-lab-rev');
    if (request.headers.get('if-none-match') === tag) return new Response(null, { status: 304, headers });
    return new Response(body, { status: res.status, headers });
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
  const res = await api('POST', url, text, ip, await ownerOf(env, request, proj), env, stamp);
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
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS', 'access-control-allow-headers': 'content-type, x-lab-admin, x-co-site' };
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
  await env.FILES.put(`${STAGED}${token}`, bytes, { httpMetadata: { contentType: info.type }, customMetadata: { ext: info.ext, w: String(info.w), h: String(info.h) } }); // (cleared within the hour when unused: clearStaged)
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

// Pictures a visitor puts on a shared board (paste, drop, "+ image"): kept beside the share, not in it (a new share
// replaces its files), in R2 at vf/<login>/<project>/<id>.<type> and listed in the store (frames:<login>/<project>). The
// board's page shows them with its own frames; the owner's next labit share takes them into the board on their computer
// and they go from here (GET and DELETE /api/share/<project>/frames).
const VISITOR = 'vf/';
const VISITOR_FRAMES = 20;
const listKey = (p) => `frames:${p.login}/${p.project}`;
const framesOf = async (redis, p) => {
  const [flat] = await redis([['HGETALL', listKey(p)]]);
  const out = [];
  for (let i = 0; i < (flat || []).length; i += 2) out.push(JSON.parse(flat[i + 1]));
  return out.sort((a, b) => a.at - b.at);
};
const clamp = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, Number(v) || 0)));
async function visitorFrame(request, env, redis, url) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...CORS, 'access-control-max-age': '86400' } });
  const say = (error, status) => Response.json({ error }, { status, headers: CORS });
  const proj = await projectOf(redis, url.searchParams.get('page') || '');
  if (!proj) return say('no such page', 404);
  if (request.method === 'GET') return Response.json({ frames: await framesOf(redis, proj) }, { headers: { ...CORS, 'cache-control': 'no-store' } });
  // Moved or taken off the board (anyone on the link, as anyone put them there): { moves: [{ id, x, y }], gone: [id] }.
  if (request.method === 'PUT') {
    let b;
    try {
      b = JSON.parse(await request.text());
    } catch {
      return say('bad json', 400);
    }
    const all = new Map((await framesOf(redis, proj)).map((f) => [f.id, f]));
    const gone = (Array.isArray(b?.gone) ? b.gone : []).filter((id) => all.has(id));
    const moved = (Array.isArray(b?.moves) ? b.moves : []).filter((m) => all.has(m?.id) && !gone.includes(m.id)).map((m) => ({ ...all.get(m.id), x: clamp(m.x, -1e6, 1e6), y: clamp(m.y, -1e6, 1e6) }));
    if (gone.length) await env.FILES.delete(gone.map((id) => `${VISITOR}${proj.login}/${proj.project}/${all.get(id).file}`));
    const cmds = [...(gone.length ? [['HDEL', listKey(proj), ...gone]] : []), ...(moved.length ? [['HSET', listKey(proj), ...moved.flatMap((f) => [f.id, JSON.stringify(f)])]] : [])];
    if (cmds.length) await redis(cmds);
    return Response.json({ moved: moved.length, gone: gone.length }, { headers: CORS });
  }
  if (request.method !== 'POST') return say('POST', 405);
  if (!(await env.FILES.head(`${proj.login}/${proj.project}/board.json`))) return say('Only a shared board takes pictures.', 400);
  if ((await framesOf(redis, proj)).length >= VISITOR_FRAMES) return say(`This board took ${VISITOR_FRAMES} pictures already: its owner takes them in with their next share.`, 409);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const hour = `co:rate:pics-${ip}:${Math.floor(Date.now() / 3600e3)}`;
  const [n] = await redis([['INCR', hour], ['EXPIRE', hour, '3600']]);
  if (n > PICTURES_PER_HOUR) return say('too many pictures, try again later', 429);
  if (+(request.headers.get('content-length') || 0) > MAX_PICTURE) return say(`A picture is at most ${MAX_PICTURE / 1e6} MB here.`, 413);
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > MAX_PICTURE) return say(`A picture is at most ${MAX_PICTURE / 1e6} MB here.`, 413);
  const info = imageInfo(bytes);
  if (!info || info.type !== request.headers.get('content-type')) return say("That isn't a png, jpeg, webp or gif picture.", 415);
  // Its size and place as the lab gives a pasted one (lib/board.ts addImage): the long side up to 1440, at the point asked.
  const k = Math.min(1, 1440 / Math.max(info.w, info.h));
  const [w, h] = [clamp(info.w * k, 200, 4000), clamp(info.h * k, 200, 4000)];
  const [x, y] = [Number(url.searchParams.get('x')) || 0, Number(url.searchParams.get('y')) || 0];
  const corner = url.searchParams.get('corner') === '1';
  const id = `v${[...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 5)}`;
  const file = `${id}.${info.ext}`;
  await env.FILES.put(`${VISITOR}${proj.login}/${proj.project}/${file}`, bytes, { httpMetadata: { contentType: info.type } });
  const frame = { id, kind: 'image', file, src: `/_lab/co/frame/${proj.login}/${proj.project}/${file}`, iw: info.w, ih: info.h, w, h, x: clamp(corner ? x : x - w / 2, -1e6, 1e6), y: clamp(corner ? y : y - h / 2, -1e6, 1e6), state: 'live', guest: true, at: Date.now() };
  await redis([['HSET', listKey(proj), id, JSON.stringify(frame)]]);
  return Response.json({ frame }, { status: 201, headers: CORS });
}
async function visitorPicture(env, rest) {
  if (!/^[\w-]+\/[\w-]+\/v[a-f0-9]{5}\.(png|jpg|webp|gif)$/.test(rest)) return new Response('not found', { status: 404 });
  const o = await env.FILES.get(`${VISITOR}${rest}`);
  if (!o) return new Response('not found', { status: 404 });
  return new Response(o.body, { headers: { 'content-type': o.httpMetadata?.contentType || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox", 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400, immutable' } });
}

// A shared page or file, from R2: the widget on every page, the page's own /links kept under the project's address.
async function served(request, env, proj, redis) {
  // A sandboxed page is a nameless origin, so its own fetches, fonts and module scripts are cross-origin here: they are
  // answered for any origin, without credentials (no cookie of this address goes with them anyway).
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, OPTIONS', 'access-control-allow-headers': request.headers.get('access-control-request-headers') || '*', 'access-control-max-age': '86400' } });
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Only reading here.', { status: 405 });
  const headers = { 'x-robots-tag': 'noindex', 'content-security-policy': SHARED_POLICY(`${env.SCHEME || 'https'}://${env.CO_HOST}`), 'access-control-allow-origin': '*', 'cache-control': 'no-cache' };
  // A page's card (its og:image): its title as the address gives it, drawn once and kept (only under a real share, so it
  // draws nothing its owner's own page couldn't say).
  if (proj.rest === '/_og.png') {
    const t = (new URL(request.url).searchParams.get('t') || '').slice(0, 120);
    if (!t || !drawable(t)) return new Response('Nothing at this address.', { status: 404, headers });
    return card(env, `_og/${proj.login}/${proj.project}/${fnv(t)}.png`, t);
  }
  const tries = filesFor(proj.rest);
  // Every name the address may mean, asked at once (about.html and about/index.html), and for a page, who is asking: a
  // page waited on these one after another (~500 ms on co.vc.cv, 7 Dec).
  const isPage = tries.some((f) => typeOf(f).startsWith('text/html'));
  // A part of a file, as a video or a sound is asked for (Safari plays nothing that can't be: 7 Dec).
  const ranged = !isPage && (request.headers.get('range') || '').startsWith('bytes=') && !typeOf(tries[0] || '').startsWith('text/css');
  const [objs, me] = await Promise.all([Promise.all(tries.map((f) => env.FILES.get(`${proj.login}/${proj.project}/${f}`, ranged ? { range: request.headers } : undefined).catch(() => null))), isPage ? signedIn(request, env, redis) : null]);
  const at = objs.findIndex(Boolean);
  const found = at < 0 ? null : tries[at];
  const obj = at < 0 ? null : objs[at];
  // A folder's page without its slash: sent to it, so the page's own relative links (style.css) resolve inside it.
  if (found?.endsWith('/index.html') && !proj.rest.endsWith('/')) return go(`${proj.prefix}/${found.slice(0, -'index.html'.length)}`);
  if (!obj) return new Response('Nothing at this address.', { status: 404, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
  const type = typeOf(found);
  // A share's own files (styles, scripts, pictures) are kept by the browser for a minute and used while it checks again:
  // a new share shows within a minute, and a view doesn't ask R2 for each of them.
  // A board's picture asked with its time (?v=: shared again changed, it has a new one) is kept for good: 400 pictures were
  // asked again a minute later, each a round trip on a slow line.
  const forever = new URL(request.url).searchParams.has('v') && /^image\//.test(type);
  const out = new Headers({ ...headers, 'content-type': type, ...(!type.startsWith('text/html') && { etag: obj.httpEtag, 'cache-control': forever ? 'public, max-age=31536000, immutable' : 'max-age=60, stale-while-revalidate=3600', 'accept-ranges': 'bytes' }) });
  if (!type.startsWith('text/html') && request.headers.get('if-none-match') === obj.httpEtag) return new Response(null, { status: 304, headers: out }); // (a page carries the visitor's storage: always sent anew)
  if (type.startsWith('text/css')) {
    const css = cssUnder(await obj.text(), proj.prefix);
    return new Response(css, { headers: out });
  }
  if (ranged && obj.range) {
    const r = obj.range;
    const from = r.suffix != null ? Math.max(0, obj.size - r.suffix) : r.offset || 0;
    const length = r.suffix != null ? obj.size - from : (r.length ?? obj.size - from);
    out.set('content-range', `bytes ${from}-${from + length - 1}/${obj.size}`);
    out.set('content-length', String(length));
    return new Response(request.method === 'HEAD' ? null : obj.body, { status: 206, headers: out });
  }
  const shown = new Response(request.method === 'HEAD' ? null : obj.body, { headers: out });
  if (!type.startsWith('text/html')) return shown;
  // What the tag carries is the visitor's own only on their own share (TAG).
  const own = me === proj.login;
  // The comments, asked now beside what follows: as the widget's own first look would get them (an owner's, on their own share).
  const page = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
  const firstList = api('GET', new URL(`/_lab/co/comments?${new URLSearchParams({ page })}`, request.url), undefined, request.headers.get('cf-connecting-ip'), own, env)
    .then((r) => (r.ok ? r.text() : ''))
    .catch(() => '');
  const [admin, labs] = own
    ? await Promise.all([
        sign(env.SESSION_SECRET, { login: me, owner: `${proj.login}/${proj.project}` }, OWNER_HOURS * 3600),
        sign(env.SESSION_SECRET, { login: me, shares: 1 }, OWNER_HOURS * 3600).then((t) => `${env.SCHEME || 'https'}://${env.CO_HOST}/_lab/co/shares?${new URLSearchParams({ t })}`),
      ])
    : ['', ''];
  const fix = (attr) => ({ element: (e) => e.setAttribute(attr, under(e.getAttribute(attr), proj.prefix)) });
  let first = false;
  // The visitor (a cookie only this address reads, never written into a page), and their id for this share alone, made
  // from it: the share's scripts read that id, and it is good for nothing on any other share.
  let cookieId = cookie(request, VISITOR_COOKIE);
  const known = /^[a-f0-9]{24}$/.test(cookieId || '');
  if (!known) {
    cookieId = hex(crypto.getRandomValues(new Uint8Array(12)));
    shown.headers.append('set-cookie', setCookie(VISITOR_COOKIE, cookieId, 400 * 86400));
  }
  const share = `${proj.login}/${proj.project}`;
  const v = await visitorId(env, cookieId, share);
  shown.headers.set('cache-control', 'private, no-cache');
  // What their storage held here last time: nothing to read for someone new. (Kept before 7 Dec under the cookie itself.)
  const [kept, old] = known ? await redis([['GET', `kept:${v}:${share}`], ['GET', `kept:${cookieId}:${share}`]]).catch(() => [null, null]) : [null, null];
  let held = null;
  try {
    held = (kept || old) && JSON.parse(kept || old);
  } catch {}
  const storage = STORAGE(held, v, `${proj.prefix}/`);
  const firstText = await firstList;
  // The storage goes first, before anything of the page's: inside <html>, <head> or <body>, or before whatever comes first
  // in a page that has none of them (a bit of HTML alone, as a browser shows it). The widget goes last: at the end of the
  // <body>, or of the page when it has none (such a page had no widget before, 7 Dec).
  // A link's preview (Slack, iMessage, X, WhatsApp): the page's own title, description and picture, with what it lacks
  // added (its title or the share's name; labit's card), and its picture's address made whole under the share.
  const pageUrl = new URL(request.url);
  const meta = {};
  let title = '';
  let previewed = false;
  const preview = () => {
    if (previewed) return '';
    previewed = true;
    // What every page labit serves gets, the same as in the local lab: lib/page-head.mjs (the viewport tag, labit's icon).
    const out = [headTags(meta)];
    const add = (k, v) => !meta[k] && out.push(`<meta ${k.startsWith('og:') ? 'property' : 'name'}="${k}" content="${esc(v)}">`);
    const named = title.trim().replace(/\s+/g, ' ').slice(0, 120) || proj.project || 'Shared page';
    add('og:title', named);
    add('og:description', 'Pin comments on this page.');
    // Its own card: the title drawn in labit's look (card.mjs), or the plain one for a title Poppins can't draw.
    add('og:image', drawable(named) ? `${pageUrl.origin}${proj.prefix}/_og.png?${new URLSearchParams({ t: named })}` : `${pageUrl.origin}/_lab/og.png`);
    add('og:url', pageUrl.origin + pageUrl.pathname);
    add('og:site_name', 'co.vc.cv');
    add('twitter:card', 'summary_large_image');
    return out.join('');
  };
  const ogTags = {
    element: (e) => {
      const k = (e.getAttribute('property') || e.getAttribute('name') || '').toLowerCase();
      if (isViewportName(e.getAttribute('name'))) meta.viewport = true;
      if (!/^(og:|twitter:)/.test(k)) return;
      meta[k] = true;
      if (/^(og:image|twitter:image)$/.test(k) && e.getAttribute('content')) {
        try {
          e.setAttribute('content', new URL(under(e.getAttribute('content'), proj.prefix), pageUrl).href);
        } catch {}
      }
    },
  };
  let styleText = '';
  const inlineCss = {
    text: (t) => {
      styleText += t.text;
      if (!t.lastInTextNode) return void t.remove();
      t.replace(cssUnder(styleText, proj.prefix), { html: true });
      styleText = '';
    },
  };
  let headless = true;
  let tagged = false;
  const TAGGED = () => ((tagged = true), TAG(own ? me : '', labs, admin, firstText));
  return new HTMLRewriter()
    .on('*', { element: (e) => void (first || ((first = true), ['html', 'head', 'body'].includes(e.tagName) ? e.prepend(storage, { html: true }) : e.before(storage, { html: true }))) })
    .on('title', { text: (t) => void (title += t.text) })
    .on('meta', ogTags)
    .on('link[rel]', { element: (e) => void (isIconRel(e.getAttribute('rel')) && (meta.icon = true)) })
    .on('head', { element: (e) => ((headless = false), e.onEndTag((end) => end.before(preview(), { html: true }))) })
    .on('body', { element: (e) => void (headless && ((headless = false), e.before(preview(), { html: true }))) })
    .on('script[src*="/_lab/co.js"], script[src*="/_lab/comments.js"]', { element: (e) => e.remove() })
    .on('a[href], link[href]', fix('href'))
    .on('script[src], img[src], source[src], video[src], audio[src], iframe[src], track[src], embed[src], input[src]', fix('src'))
    .on('video[poster]', fix('poster'))
    .on('object[data]', fix('data'))
    .on('form[action]', fix('action'))
    // (SVG's own links: a sprite's <use>, a picture's <image>, with the old xlink: spelling too)
    .on('use, image', { element: (e) => ['href', 'xlink:href'].forEach((a) => e.hasAttribute(a) && e.setAttribute(a, under(e.getAttribute(a), proj.prefix))) })
    .on('link[imagesrcset]', { element: (e) => e.setAttribute('imagesrcset', srcsetUnder(e.getAttribute('imagesrcset'), proj.prefix)) })
    .on('meta[http-equiv]', { element: (e) => /^refresh$/i.test(e.getAttribute('http-equiv')) && e.setAttribute('content', (e.getAttribute('content') || '').replace(/(url\s*=\s*['"]?)([^'"]+)/i, (m, a, u) => a + under(u.trim(), proj.prefix))) })
    // A built site's own: styles inside the page (Astro and Vite put small ones there), a style="" with a picture, srcset.
    .on('style', inlineCss)
    .on('[style*="url("]', { element: (e) => e.setAttribute('style', cssUnder(e.getAttribute('style'), proj.prefix)) })
    .on('img[srcset], source[srcset]', { element: (e) => e.setAttribute('srcset', srcsetUnder(e.getAttribute('srcset'), proj.prefix)) })
    .on('body', { element: (e) => e.append(TAGGED(), { html: true }) })
    .onDocument({ end: (end) => void (end.append(preview(), { html: true }), tagged || end.append(TAGGED(), { html: true })) })
    .transform(shown);
}
// New link (the ⋯ menu on a share, for its owner): the share gets a new secret, a short link (hosts.mjs), and the old
// link opens on nothing. Its pins go with it: each page's comments move to the page's new address.
async function relink(request, env, redis) {
  if (request.method === 'OPTIONS') return OPTIONS();
  if (request.method !== 'POST') return new Response('method', { status: 405 });
  const body = await request.json().catch(() => null);
  const proj = typeof body?.page === 'string' && (await projectOf(redis, body.page));
  if (!proj || !(await ownerOf(env, request, proj))) return Response.json({ error: 'Only the share\'s owner gets it a new link.' }, { status: 403, headers: CORS });
  const was = rootOf(proj.login, proj.project, proj.secret);
  const secret = newSecret();
  await changeAccount(redis, proj.login, { op: 'relink', name: proj.project, secret });
  LINKS.delete(proj.secret);
  const now = `/${secret}`;
  const [flat] = await redis([['HGETALL', `pages:${proj.login}:${proj.project}`]]);
  const pages = (flat || []).filter((_, i) => i % 2 === 0).filter((p) => p === was || p.startsWith(`${was}/`));
  for (const p of pages) {
    const to = now + p.slice(was.length);
    const [all] = await redis([['HGETALL', `lab:comments:${p}`]]);
    if (all?.length) await redis([['HSET', `lab:comments:${to}`, ...all]]);
    if (all?.length) await redis([['HDEL', `lab:comments:${p}`, ...all.filter((_, i) => i % 2 === 0)]]);
  }
  if (pages.length) await redis([['HSET', `pages:${proj.login}:${proj.project}`, ...pages.flatMap((p) => [now + p.slice(was.length), '1'])], ['HDEL', `pages:${proj.login}:${proj.project}`, ...pages]]);
  // (the owner's key names the share, not its link: it keeps working on the new one)
  return Response.json({ url: `${env.SCHEME || 'https'}://${env.CO_HOST}${now}${proj.rest === '/' ? '/' : proj.rest}` }, { headers: CORS });
}

/** A style sheet's own /links (url(/x), @import "/x") as the same links under the share. */
const cssUnder = (css, prefix) => css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => `url(${q}${under(u, prefix)}${q})`).replace(/@import\s+(['"])(\/[^'"]*)\1/g, (m, q, u) => `@import ${q}${under(u, prefix)}${q}`);
/** A srcset's addresses under the share, each with its size. */
const srcsetUnder = (set, prefix) => set.split(',').map((part) => part.trim().replace(/^\S+/, (u) => under(u, prefix))).join(', ');

/** A link card (card.mjs), drawn the first time and kept in R2 under key. */
async function card(env, key, title) {
  const headers = { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', 'access-control-allow-origin': '*' };
  const kept = await env.FILES.get(key);
  if (kept) return new Response(kept.body, { headers });
  const png = await cardPng(title);
  await env.FILES.put(key, png, { httpMetadata: { contentType: 'image/png' } });
  return new Response(png, { headers });
}
/** A visitor's id on one share: the share can't work back to their cookie, or to their id on any other share. */
const visitorId = async (env, cookieId, share) => hex(await crypto.subtle.sign('HMAC', await hmacKey(env.SESSION_SECRET), new TextEncoder().encode(`visitor\0${cookieId}\0${share}`))).slice(0, 24);
let hmacKeyOf = null;
const hmacKey = (secret) => (hmacKeyOf?.secret === secret ? hmacKeyOf.key : (hmacKeyOf = { secret, key: crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) }).key);

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const keyHash = async (k) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)));

// labit share's upload: PUT /api/share/<project>, its files as form fields named file:<path>. The files replace the
// project's (the link and its pins stay); the answer is the link.
async function share(request, env, redis, url) {
  const [name, sub] = decodeURIComponent(url.pathname.slice('/api/share/'.length)).toLowerCase().split('/');
  const say = (error, status) => Response.json({ error }, { status });
  if (sub !== undefined && sub !== 'frames' && sub !== 'pins') return say('not found', 404);
  if (!['PUT', 'DELETE', ...(sub ? ['GET'] : []), ...(sub === 'pins' ? ['POST'] : [])].includes(request.method)) return say('PUT the files, or DELETE the share', 405);
  const k = /^Bearer (co_[\w-]{20,})$/.exec(request.headers.get('authorization') || '')?.[1];
  // A share's files are read while its key is looked up (they came in one after the other, ~40 ms more a share).
  const upload = request.method === 'PUT' && !sub && Number(request.headers.get('content-length') || 0) <= MAX_BYTES + 1e6 ? request.formData().catch(() => null) : null;
  const [who] = k ? await redis([['GET', `key:${await keyHash(k)}`]]) : [null];
  if (!who) return say('Not signed in on this computer, or its key was signed out on co.vc.cv. Run labit share again to sign in.', 401);
  if (!PROJECT.test(name)) return say('A name is letters, digits and dashes, up to 40.', 400);
  // Only those on SHARERS share (checked here, where every share goes, not in labit share); taking a share down, or the
  // pictures labit share already took into the board, stays open to all.
  if (!(request.method === 'DELETE' && sub !== 'pins')) {
    const { gid } = await accountOf(redis, who);
    if (!mayShare(env.SHARERS, gid)) return say(notInvited(who, env.CO_HOST, gid), 403);
  }
  const mine = { login: who, project: name };
  // The pictures visitors put on the shared board: read by labit share, which takes them into the board, then let go here.
  if (sub === 'frames' && request.method === 'GET') return Response.json({ frames: await framesOf(redis, mine) });
  if (sub === 'frames' && request.method === 'DELETE') {
    const ids = (url.searchParams.get('ids') || '').split(',').filter((id) => /^v[a-f0-9]{5}$/.test(id));
    const all = await framesOf(redis, mine);
    const going = all.filter((f) => ids.includes(f.id));
    if (going.length) await env.FILES.delete(going.map((f) => `${VISITOR}${who}/${name}/${f.file}`));
    if (going.length) await redis([['HDEL', listKey(mine), ...going.map((f) => f.id)]]);
    return Response.json({ deleted: going.length });
  }
  if (sub === 'pins') return pinsOf(request, env, redis, url, who, name);
  if (sub) return say('GET or DELETE the frames', 405);
  // labit unshare: everything of it goes (dropShare).
  if (request.method === 'DELETE') {
    const acct = await accountOf(redis, who, true);
    if (!acct.projects[name]) return say(`Nothing shared as "${name}".`, 404);
    await dropShare(env, redis, who, name);
    return Response.json({ deleted: name });
  }
  if (Number(request.headers.get('content-length') || 0) > MAX_BYTES + 1e6) return say(`Up to ${MAX_BYTES / 1e6} MB a share.`, 413);
  const form = await upload;
  if (!form) return say('Send the files as a form.', 400);
  // file:<path> is a file sent; same:<path> (its MD5) one labit share sent last time and didn't change: kept as it is
  // here, if it is (else 409, and labit share sends everything).
  const files = [];
  const same = new Map();
  let bytes = 0;
  for (const [field, v] of form) {
    const [kind, path] = /^(file|same):(.+)$/.exec(field)?.slice(1) || [];
    if (!path || !okFile(path) || (kind === 'file') === (typeof v === 'string') || (kind === 'same' && !/^[a-f0-9]{32}$/.test(v))) return say(`Not a file path that can be shared: ${field}`, 400);
    if (kind === 'same') same.set(path, v);
    else {
      files.push([path, v]);
      bytes += v.size;
    }
  }
  if (!files.length && !same.size) return say('No files.', 400);
  // A board's previews (p/<id>.webp, a few KB each, one per picture) don't count toward the files, else a board of 300
  // pictures couldn't be shared with them; they count on their own (as many again at most) and in the bytes.
  const preview = (path) => /^p\/[\w-]+\.webp$/.test(path);
  const paths = [...files.map(([path]) => path), ...same.keys()];
  const shown = paths.filter((path) => !preview(path)).length;
  if (shown > MAX_FILES || paths.length - shown > MAX_FILES || bytes > MAX_BYTES) return say(`Up to ${MAX_FILES} files and ${MAX_BYTES / 1e6} MB a share.`, 413);
  const base = `${who}/${name}/`;
  // All at once (they were one after another, ~330 ms of a one-page share on co.vc.cv, 7 Dec): the files go in, what is
  // there is listed, and the account takes the share (refused past MAX_PROJECTS, in the same step).
  const listAll = async () => {
    const all = [];
    let cursor;
    do {
      const list = await env.FILES.list({ prefix: base, cursor });
      all.push(...list.objects);
      cursor = list.truncated ? list.cursor : undefined;
    } while (cursor);
    return all;
  };
  const now = new Date().toISOString();
  const [listed, , { acct: after, full }] = await Promise.all([
    listAll(),
    Promise.all(files.map(([p, f]) => env.FILES.put(base + p, f.stream(), { httpMetadata: { contentType: typeOf(p) } }))),
    changeAccount(redis, who, { op: 'project', name, max: MAX_PROJECTS, link: true, init: { secret: newSecret(), at: now }, set: { updated: now, files: files.length + same.size } }),
  ]);
  if (full) {
    if (files.length) await env.FILES.delete(files.map(([p]) => base + p)); // (nothing of a share it didn't take stays)
    return say(`Up to ${MAX_PROJECTS} shares. Delete one on co.vc.cv.`, 400);
  }
  const there = new Map(listed.map((o) => [o.key, o]));
  const missing = [...same].filter(([p, md5]) => there.get(base + p)?.etag !== md5).map(([p]) => p);
  if (missing.length) return Response.json({ error: 'Some files changed here since: send them all.', missing }, { status: 409 });
  // What the last share had and this one doesn't goes.
  const keep = new Set([...files.map(([p]) => base + p), ...[...same.keys()].map((p) => base + p)]);
  const gone = listed.map((o) => o.key).filter((key) => !keep.has(key));
  for (let i = 0; i < gone.length; i += 1000) await env.FILES.delete(gone.slice(i, i + 1000));
  bytes += [...same.keys()].reduce((n, p) => n + there.get(base + p).size, 0);
  return Response.json({ url: `${env.SCHEME || 'https'}://${env.CO_HOST}${rootOf(who, name, after.projects[name].secret)}/`, files: files.length + same.size, sent: files.length, bytes });
}

// labit pins: the agent that shared reads its share's pins (GET: every page with pins, as text an agent reads, newest
// last) and answers them as the share's owner (POST { id, action: 'resolve' | 'reopen' } or { id, reply: '…' }): the
// pins reach the agent without anyone copying a link.
async function pinsOf(request, env, redis, url, who, name) {
  const proj = (await accountOf(redis, who, true)).projects[name];
  if (!proj) return Response.json({ error: `Nothing shared as "${name}".` }, { status: 404 });
  const root = rootOf(who, name, proj.secret);
  const [flat] = await redis([['HGETALL', `pages:${who}:${name}`]]);
  const pages = (flat || []).filter((_, i) => i % 2 === 0).filter((p) => p === root || p.startsWith(`${root}/`)).sort();
  const base = `${env.SCHEME || 'https'}://${env.CO_HOST}`;
  const read = (p, format) => api('GET', `${base}/_lab/co/comments?${new URLSearchParams({ page: p, ...(format ? { format } : {}) })}`, undefined, '', true, env);
  if (request.method === 'GET') {
    // Each page's text says how its owner answers here: labit pins (not the public POST anyone may send).
    const said = (
      await Promise.all(
        pages.map(async (p) => {
          const list = (await (await read(p)).json().catch(() => null))?.comments || [];
          if (!list.some((c) => !c.parent && !c.resolved)) return '';
          return (await (await read(p, 'text')).text()).replace(/^to answer: .*$/m, `to answer: labit pins ${name} reply <id> "<what you did>", then labit pins ${name} resolve <id>`);
        }),
      )
    ).filter(Boolean);
    return new Response(said.length ? said.join('\n\n') : `No open pins on "${name}" (${base}${root}/).`, { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
  }
  const b = await request.json().catch(() => null);
  if (typeof b?.id !== 'string' || !(['resolve', 'reopen'].includes(b.action) || (typeof b.reply === 'string' && b.reply.trim()))) return Response.json({ error: 'Send { id, action: "resolve" | "reopen" } or { id, reply }.' }, { status: 400 });
  let page = null;
  const lists = await Promise.all(pages.map(async (p) => (await (await read(p)).json().catch(() => null))?.comments || []));
  for (const [i, p] of pages.entries()) if (lists[i].some((c) => c.id === b.id)) page = p;
  if (!page) return Response.json({ error: `No pin ${b.id} on "${name}".` }, { status: 404 });
  const body = b.reply ? { page, name: b.name || 'agent', text: b.reply, parent: b.id } : { page, action: b.action, id: b.id };
  return api('POST', `${base}/_lab/co/comments`, JSON.stringify(body), request.headers.get('cf-connecting-ip'), true, env);
}

// A share taken down (labit unshare, or Delete on co.vc.cv): its link, its files, the pictures visitors pasted on it, and
// its pins with their pictures. Nothing of it is left in R2 or the store.
async function dropShare(env, redis, login, name) {
  const mine = { login, project: name };
  await changeAccount(redis, login, { op: 'unproject', name }); // the link goes first: nothing is served while the rest goes
  await dropFiles(env, `${login}/${name}/`);
  await dropFiles(env, `${VISITOR}${login}/${name}/`);
  await dropFiles(env, `_og/${login}/${name}/`); // its link cards
  const left = await framesOf(redis, mine);
  if (left.length) await redis([['HDEL', listKey(mine), ...left.map((f) => f.id)]]);
  const [flat] = await redis([['HGETALL', `pages:${login}:${name}`]]);
  const pages = (flat || []).filter((_, i) => i % 2 === 0);
  for (const p of pages) {
    const key = `lab:comments:${p}`;
    const [all] = await redis([['HGETALL', key]]);
    const ids = (all || []).filter((_, i) => i % 2 === 0);
    const pics = [];
    for (let i = 1; i < (all || []).length; i += 2) {
      try {
        const c = JSON.parse(all[i]);
        for (const im of c.images || []) pics.push(`${ATTACH}${c.id}-${im.n}.${im.type}`);
      } catch {}
    }
    for (let i = 0; i < pics.length; i += 1000) await env.FILES.delete(pics.slice(i, i + 1000));
    if (ids.length) await redis([['HDEL', key, ...ids]]);
  }
  if (pages.length) await redis([['HDEL', `pages:${login}:${name}`, ...pages]]);
}

async function dropFiles(env, base) {
  let cursor;
  do {
    const list = await env.FILES.list({ prefix: base, cursor });
    if (list.objects.length) await env.FILES.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

// A sign-in is good while its account's sign-out count (sv) is the one it was made with: signing out ends it in every
// browser, a stolen cookie included.
async function signedIn(request, env, redis) {
  const s = await unsign(env.SESSION_SECRET, cookie(request, SESSION));
  if (!s?.login || s.host !== new URL(request.url).host) return null;
  return ((await accountOf(redis, s.login)).sv || 0) === (s.sv || 0) ? s.login : null;
}

async function co(request, env, url, redis) {
  const scheme = env.SCHEME || 'https';
  if (url.pathname === '/_lab/co/comments') return comments(request, env, redis, url);
  if (url.pathname === '/_lab/co/shares') return shares(env, redis, url);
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
    let login, gid;
    try {
      ({ login, id: gid } = await loginFromCode(env, url.searchParams.get('code'), callback));
    } catch (e) {
      return page('Sign in', `<p>GitHub sign-in failed: ${esc(e.message)}. <a href="/">Try again</a>.</p>`, 400);
    }
    if (!okLogin(login)) return page('Sign in', `<p>The name ${esc(login)} is kept for the service, so it can't have projects.</p>`, 403);
    // The account is the GitHub account that first signed in under this name, not the name: someone who takes a login
    // given up on GitHub doesn't get its shares.
    const { acct } = await changeAccount(redis, login, { op: 'gid', gid });
    if (acct.gid !== gid) return page('Sign in', `<p>The shares under ${esc(login)} belong to another GitHub account, one that had this name before.</p>`, 403, NO_FRAME);
    let next = '/';
    try {
      next = decodeURIComponent(cookie(request, 'co_next')) || '/';
    } catch {}
    const headers = new Headers({ location: next.startsWith('/auth/cli?') ? next : '/' });
    headers.append('set-cookie', setCookie('co_next', '', 0));
    headers.append('set-cookie', setCookie(SESSION, await sign(env.SESSION_SECRET, { login, host: env.CO_HOST, sv: acct.sv || 0 }, 30 * DAY), 30 * DAY));
    headers.append('set-cookie', setCookie('co_state', '', 0));
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname.startsWith('/api/share/')) return share(request, env, redis, url);
  if (url.pathname === '/api/key') return keyForCode(request, redis);
  const proj = await projectOf(redis, url.pathname);
  if (proj) return served(request, env, proj, redis);
  return owner(request, env, url, redis);
}

// Pins of a project, every page with comments, read with the owner's key.
// ⌘K on a shared page (the widget's labs & pages, src/widget/switcher.ts): what this person shared, each share as a lab
// and its pages (its first page, and every page with pins), with their pins counted.
async function shares(env, redis, url) {
  const headers = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  const who = await unsign(env.SESSION_SECRET, url.searchParams.get('t') || '');
  if (!who?.shares || !okLogin(who.login)) return Response.json({ error: 'sign in again' }, { status: 401, headers });
  const login = who.login;
  const acct = await accountOf(redis, login);
  const here = url.searchParams.get('page') || '';
  const base = `${env.SCHEME || 'https'}://${env.CO_HOST}`;
  const labs = await Promise.all(Object.entries(acct.projects).map(async ([name, proj]) => {
    const root = rootOf(login, name, proj.secret);
    const [flat] = await redis([['HGETALL', `pages:${login}:${name}`]]);
    const pinned = (flat || []).filter((_, i) => i % 2 === 0);
    const pages = await Promise.all([...new Set([root, ...pinned])].slice(0, MAX_LISTED).map(async (p) => {
      const got = pinned.includes(p) ? await (await api('GET', `${base}/_lab/co/comments?page=${encodeURIComponent(p)}`, undefined, '', true, env)).json().catch(() => null) : null;
      const list = got?.comments || [];
      const rel = p.slice(root.length) || '/';
      return { url: `${base}${p}${p === root ? '/' : ''}`, title: rel === '/' ? name : rel.replace(/^\//, ''), file: '', path: rel, open: list.filter((c) => !c.parent && !c.resolved).length, done: list.filter((c) => !c.parent && c.resolved).length, last: list.map((c) => c.createdAt).sort().pop() || null, edited: proj.updated || proj.at };
    }));
    return { name, port: 0, here: here === root || here.startsWith(`${root}/`), mode: '', listening: null, pages, created: proj.at };
  }));
  return Response.json({ labs, parked: [], guest: true }, { headers });
}

// A link's secret (hosts.mjs SHORT): 11 of 36 small letters and digits, each from a random byte below 252 (36 × 7), so
// every one is as likely.
const ABC = 'abcdefghijklmnopqrstuvwxyz0123456789';
const newSecret = () => {
  let s = '';
  while (s.length < 11) for (const b of crypto.getRandomValues(new Uint8Array(16))) if (b < 252 && s.length < 11) s += ABC[b % 36];
  return s;
};

// The owner pages: projects, their pins, resolve and delete.
async function owner(request, env, url, redis) {
  const scheme = env.SCHEME || 'https';
  const coBase = `${scheme}://${env.CO_HOST}`;
  const notHere = () => page('Not here', '<p>Nothing at this address. <a href="/">colabit</a></p>', 404, NO_FRAME);
  const login = await signedIn(request, env, redis);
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
    const acct = await accountOf(redis, login, true);
    const name = String(form.get('name') || '').toLowerCase();
    // labit share's sign-in, said yes to: a key for that computer, handed to the command waiting on this computer.
    if (cli && request.method === 'POST') {
      if (!mayShare(env.SHARERS, acct.gid)) return page('Sign in labit · colabit', `<p class="co-signin lede">${esc(notInvited(login, env.CO_HOST, acct.gid))}</p>`, 403, NO_FRAME);
      const k = `co_${hex(crypto.getRandomValues(new Uint8Array(24)))}`;
      const h = await keyHash(k);
      // The browser carries a one-time code to the command, not the key: an address stays in the browser's history. The
      // command trades the code for the key (POST /api/key), once, within a minute.
      const code = hex(crypto.getRandomValues(new Uint8Array(16)));
      await redis([['SET', `key:${h}`, login], ['SET', `key:code:${code}`, JSON.stringify({ k, state: cli.state }), 'EX', '60']]);
      await changeAccount(redis, login, { op: 'key', hash: h, max: KEYS }); // the oldest go past the limit
      return go(`http://127.0.0.1:${cli.port}/done?${new URLSearchParams({ code, state: cli.state })}`);
    }
    // Sign out: in every browser signed in as this person (the count every sign-in carries goes up), not only this one.
    if (url.pathname === '/auth/logout') {
      await changeAccount(redis, login, { op: 'signout' });
      return go('/', { 'set-cookie': setCookie(SESSION, '', 0) });
    }
    if (url.pathname === '/keys/delete') {
      await changeAccount(redis, login, { op: 'nokeys' });
      return go('/');
    }
    if (url.pathname === '/projects/delete' && acct.projects[name]) {
      await dropShare(env, redis, login, name);
      return go('/');
    }
    return go('/');
  }

  const csrf = esc(await sign(env.SESSION_SECRET, { login, csrf: 1 }, 12 * 3600));
  if (cli) {
    const { gid } = await accountOf(redis, login);
    if (!mayShare(env.SHARERS, gid)) {
      const say = notInvited(login, env.CO_HOST, gid);
      // The command hears it (and says it in the browser too); one from before, only the browser.
      if (cli.tell) return go(`http://127.0.0.1:${cli.port}/done?${new URLSearchParams({ state: cli.state, refused: say })}`);
      return page('Sign in labit · colabit', `<p class="co-signin lede">${esc(say)}</p>`, 403, NO_FRAME);
    }
    return page(
      'Sign in labit · colabit',
      `<form method="post"><input type="hidden" name="csrf" value="${csrf}"><button class="lab-button go co-signin">Sign in labit as ${esc(login)}</button></form>`,
      200,
      NO_FRAME,
    );
  }
  if (url.pathname !== '/') return /^\/(p|projects)(\/|$)/.test(url.pathname) ? go('/') : notHere();
  // Signed in: the mark and one button, as the sign-in page (Leo, 7 Dec: "signout same as signin just signout"). What was
  // shared is ⌘K on any of its pages; sharing starts from the agent.
  return page('colabit', `<form method="post" action="/auth/logout"><input type="hidden" name="csrf" value="${csrf}"><button class="lab-button go co-signin">Sign out</button></form>`, 200, NO_FRAME);
}

// labit share's sign-in, last step: the command, back on this computer with the browser's one-time code and its own
// state, gets its key. Once: the code is gone as it is read.
async function keyForCode(request, redis) {
  if (request.method !== 'POST') return Response.json({ error: 'POST' }, { status: 405 });
  const b = await request.json().catch(() => null);
  if (!/^[a-f0-9]{32}$/.test(b?.code || '') || typeof b?.state !== 'string') return Response.json({ error: 'bad code' }, { status: 400 });
  const [raw] = await redis([['GET', `key:code:${b.code}`], ['DEL', `key:code:${b.code}`]]);
  let got = null;
  try {
    got = raw && JSON.parse(raw);
  } catch {}
  if (!got || got.state !== b.state) return Response.json({ error: 'That sign-in is old. Run labit share again.' }, { status: 404 });
  return Response.json({ key: got.k }, { headers: { 'cache-control': 'no-store' } });
}

/** labit share's sign-in asks: the port its command listens on (this computer) and the state it checks. */
function cliAsk(url) {
  const port = Number(url.searchParams.get('port'));
  const state = url.searchParams.get('state') || '';
  // tell: a labit share that takes a refusal back (refused=<what to say>), so it says so instead of waiting out its sign-in.
  return Number.isInteger(port) && port >= 1024 && port <= 65535 && /^[\w-]{16,64}$/.test(state) ? { port, state, tell: url.searchParams.get('tell') === '1' } : null;
}

// Pictures sent for a comment and never used: cleared each hour by the Worker's schedule (wrangler.jsonc crons), not
// by listing them on every upload.
async function clearStaged(env, now = Date.now()) {
  let cursor;
  let n = 0;
  do {
    const list = await env.FILES.list({ prefix: STAGED, cursor });
    const old = list.objects.filter((o) => now - o.uploaded.getTime() > 3600e3).map((o) => o.key);
    if (old.length) await env.FILES.delete(old);
    n += old.length;
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
  return n;
}

export default {
  async scheduled(event, env) {
    await clearStaged(env, event.scheduledTime);
  },
  async fetch(request, env) {
    const redis = durableRedis(env.STORE);
    useRedis(redis);
    const url = new URL(request.url);
    if (url.pathname === '/_lab/lab.css') return new Response(LAB_CSS, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
    if (url.pathname === '/_lab/favicon.svg') return new Response(FAVICON, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400' } });
    // Search engines stay out (and each page says noindex); the link previews of chats and posts come in, as some
    // (X's, LinkedIn's) ask robots.txt first and showed no card.
    if (url.pathname === '/robots.txt') return new Response(`${PREVIEWS.map((b) => `User-agent: ${b}\nAllow: /\n`).join('\n')}\nUser-agent: *\nDisallow: /\n`, { headers: { 'content-type': 'text/plain' } });
    if (url.pathname === '/_lab/og.png') return card(env, '_og/default-2.png', 'A shared page');
    if (url.host.toLowerCase() !== env.CO_HOST) return page('Not here', '<p>Nothing at this address.</p>', 404);
    // Cloudflare's rate limit (the POSTS binding, wrangler.jsonc): a burst of writes from one address is turned away here,
    // before any store or R2 work; the hourly counts (comments, pictures) stay behind it.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && url.pathname !== '/_lab/co/kept' && env.POSTS && !(await env.POSTS.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' })).success)
      return Response.json({ error: 'Too many at once. Wait a minute and try again.' }, { status: 429, headers: { 'access-control-allow-origin': '*', 'retry-after': '60' } });
    if (url.pathname === '/_lab/boardview.js') return script(BOARDVIEW_JS, url.searchParams.get('v') === CO_JS_V);
    if (url.pathname === '/_lab/api/image') return picture(request, env, redis);
    if (url.pathname === '/_lab/co/kept') return keep(request, redis);
    if (url.pathname === '/_lab/co/relink') return relink(request, env, redis);
    if (url.pathname === '/_lab/co/frame') return visitorFrame(request, env, redis, url);
    if (url.pathname.startsWith('/_lab/co/frame/')) return visitorPicture(env, url.pathname.slice('/_lab/co/frame/'.length));
    if (url.pathname === '/_lab/pics.js') return script(PICS_JS);
    if (url.pathname.startsWith('/_lab/attachments/')) return attachment(env, url.pathname.slice('/_lab/attachments/'.length));
    return url.pathname === '/_lab/co.js' ? script(CO_JS, url.searchParams.get('v') === CO_JS_V) : co(request, env, url, redis);
  },
};
