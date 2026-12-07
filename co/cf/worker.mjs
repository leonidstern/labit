// The hosted colabit: colabit for anyone, with nothing to deploy, named as in the OOZE lab. All on one address:
//
//   co.vc.cv                                   sign in with GitHub, add projects (a site each), resolve and delete pins
//   co.vc.cv/<login>/<project>/<secret>/<page> the project's site as it is, with the widget on every page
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
import { okLogin, PROJECT, projectPath, siteOf, under } from './hosts.mjs';
import LAB_CSS from '../../src/lab.css';
import FAVICON from '../../public/_lab/favicon.svg';
import { authorizeUrl, cookie, DAY, loginFromCode, SESSION, setCookie, sign, unsign } from './auth.mjs';

const WIDGET = 'https://cdn.jsdelivr.net/gh/leonidstern/labit@latest/co/co.js';
const TAG = '<script src="/_lab/co.js" data-site="lab" defer></script>';
const MAX_PROJECTS = 20;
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
.co-row.done{opacity:.55}.co-line{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.co-add{display:grid;gap:10px}.co-add .co-line input{flex:1 1 12rem}
.co-hero{display:grid;gap:14px;padding:40px 0 8px}.co-hero h1{font-size:32px}`;
const page = (title, body, status = 200, headers = {}) =>
  new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<link rel="icon" href="/_lab/favicon.svg" type="image/svg+xml"><link rel="stylesheet" href="/_lab/lab.css"><style>${STYLE}</style>
<body class="lab"><main><a class="lab-brand" href="/">${MARK}colabit</a>${body}</main></body></html>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...headers } },
  );
const go = (location, headers = {}) => new Response(null, { status: 302, headers: { location, ...headers } });

/** What someone has: { projects: { <name>: { site, secret, at } } }. */
async function accountOf(redis, login) {
  const [raw] = await redis([['GET', `acct:${login}`]]);
  try {
    const a = raw ? JSON.parse(raw) : null;
    return a?.projects ? a : { projects: {} };
  } catch {
    return { projects: {} };
  }
}
const saveAccount = (redis, login, acct) => redis([['SET', `acct:${login}`, JSON.stringify(acct)]]);

/** The project a page belongs to, when its address names a real one with the right secret. */
async function projectOf(redis, pathname) {
  const p = projectPath(pathname);
  if (!p) return null;
  const proj = (await accountOf(redis, p.login)).projects[p.project];
  return proj && proj.secret === p.secret ? { ...p, site: proj.site } : null;
}

// The widget, from labit's latest release (as every colabit loads it).
async function widget() {
  const res = await fetch(WIDGET, { cf: { cacheTtl: 300 } });
  return new Response(res.body, { status: res.status, headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}

// colabit's API for a request made here: the pages as their addresses say (data-site "lab"), the visitor's address
// from Cloudflare (never a header they send), and the owner's key only when this Worker asks for it (the owner pages).
function api(method, url, body, ip, owner, env) {
  const headers = { 'content-type': 'application/json', 'x-co-site': 'lab', 'x-forwarded-for': ip || 'unknown' };
  if (owner) headers['x-lab-admin'] = env.LAB_COMMENTS_ADMIN_TOKEN;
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
  const res = await api('POST', url, text, ip, false, env);
  // The owner pages read the pages that have comments.
  if (res.status === 201) await redis([['HSET', `pages:${proj.login}:${proj.project}`, pagePath(body.page), '1']]);
  return res;
}

// A project's site, as it is, under its address: the widget on every page, the site's own links kept under the
// address, and nothing of the site (its cookies) that could reach past it.
async function proxy(request, proj, url) {
  // A sandboxed page is a nameless origin, so its own fetches, fonts and module scripts are cross-origin here: they are
  // answered for any origin, without credentials (no cookie of this address goes with them anyway).
  if (request.method === 'OPTIONS')
    return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-allow-headers': request.headers.get('access-control-request-headers') || '*', 'access-control-max-age': '86400' } });
  const target = new URL(proj.rest + url.search, proj.site);
  const keep = ['accept', 'accept-language', 'content-type', 'user-agent', 'if-none-match', 'if-modified-since', 'range'];
  const headers = new Headers();
  for (const h of keep) if (request.headers.get(h)) headers.set(h, request.headers.get(h));
  const sends = !['GET', 'HEAD'].includes(request.method);
  let res;
  try {
    res = await fetch(target, { method: request.method, headers, body: sends ? request.body : undefined, redirect: 'manual' });
  } catch {
    return page('Not reachable', `<p>${esc(proj.site)} did not answer.</p>`, 502);
  }
  const out = new Headers(res.headers);
  out.delete('set-cookie');
  out.set('x-robots-tag', 'noindex');
  out.append('content-security-policy', SANDBOX); // with any policy of the site's own: both apply
  out.set('access-control-allow-origin', '*');
  out.delete('access-control-allow-credentials');
  const loc = out.get('location');
  if (loc) {
    const to = new URL(loc, target);
    if (to.origin === proj.site) out.set('location', proj.prefix + to.pathname + to.search + to.hash);
  }
  const type = out.get('content-type') || '';
  const own = (v) => (v.startsWith(`${proj.site}/`) || v === proj.site ? v.slice(proj.site.length) || '/' : v);
  if (type.includes('text/css')) {
    // The stylesheet's own url(/…) (fonts, pictures) kept under the project's address too.
    out.delete('content-length');
    const css = (await res.text()).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => `url(${q}${under(own(u), proj.prefix)}${q})`);
    return new Response(css, { status: res.status, headers: out });
  }
  const shown = new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  if (!type.includes('text/html')) return shown;
  const fix = (attr) => ({ element: (e) => e.setAttribute(attr, under(own(e.getAttribute(attr)), proj.prefix)) });
  return new HTMLRewriter()
    .on('script[src*="/_lab/co.js"], script[src*="/_lab/comments.js"]', { element: (e) => e.remove() })
    .on('a[href], link[href]', fix('href'))
    .on('script[src], img[src], source[src], video[src], audio[src], iframe[src]', fix('src'))
    .on('form[action]', fix('action'))
    .on('body', { element: (e) => e.append(TAG, { html: true }) })
    .transform(shown);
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
    return go(authorizeUrl(env.GITHUB_CLIENT_ID, callback, state), { 'set-cookie': setCookie('co_state', state, 600) });
  }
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
    const headers = new Headers({ location: '/' });
    headers.append('set-cookie', setCookie(SESSION, await sign(env.SESSION_SECRET, { login, host: env.CO_HOST }, 30 * DAY), 30 * DAY));
    headers.append('set-cookie', setCookie('co_state', '', 0));
    return new Response(null, { status: 302, headers });
  }
  const proj = await projectOf(redis, url.pathname);
  if (proj) return proxy(request, proj, url);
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
  if (!login) {
    if (url.pathname !== '/') return /^\/(p|projects)(\/|$)/.test(url.pathname) ? go('/') : notHere();
    return page(
      'colabit',
      `<section class="co-hero"><h1>Comments on your site, for your agent</h1>
<p class="lede">labit's pins and threads on any site, with nothing to install. Add a project, share its link: anyone with it pins a comment on a spot, and your agent reads them.</p>
<p><a class="lab-button go" href="${coBase}/auth/login">Sign in with GitHub</a></p></section>`,
      200,
      NO_FRAME,
    );
  }

  // Every change is a form posted from this address, with a token only its own pages carry.
  if (request.method === 'POST') {
    const form = await request.formData();
    const token = await unsign(env.SESSION_SECRET, form.get('csrf'));
    const origin = request.headers.get('origin');
    if (!token?.csrf || token.login !== login || (origin && origin !== coBase)) return page('colabit', '<p>That form is old. <a href="/">Back</a></p>', 403, NO_FRAME);
    const acct = await accountOf(redis, login);
    const name = String(form.get('name') || '').toLowerCase();
    if (url.pathname === '/projects') {
      const site = siteOf(form.get('site'), [env.CO_HOST]);
      if (!PROJECT.test(name) || !site) return page('colabit', '<p>A project needs a short name (letters, digits, dashes) and the https address of its site. <a href="/">Back</a></p>', 400, NO_FRAME);
      if (!acct.projects[name] && Object.keys(acct.projects).length >= MAX_PROJECTS) return page('colabit', `<p>Up to ${MAX_PROJECTS} projects. <a href="/">Back</a></p>`, 400, NO_FRAME);
      acct.projects[name] = { site, secret: acct.projects[name]?.secret || newSecret(), at: acct.projects[name]?.at || new Date().toISOString() };
      await saveAccount(redis, login, acct);
      return go('/');
    }
    if (url.pathname === '/projects/delete' && acct.projects[name]) {
      delete acct.projects[name];
      await saveAccount(redis, login, acct);
      return go('/');
    }
    const act = /^\/p\/([^/]+)\/act$/.exec(url.pathname);
    if (act && acct.projects[act[1]]) {
      const proj = acct.projects[act[1]];
      const pg = String(form.get('page') || '');
      const action = String(form.get('action') || '');
      if (pg.startsWith(`/${login}/${act[1]}/${proj.secret}`) && ['resolve', 'reopen', 'delete'].includes(action))
        await api('POST', `https://${env.CO_HOST}/_lab/co/comments`, JSON.stringify({ page: pg, action, id: String(form.get('id') || '') }), '', true, env);
      return go(`/p/${act[1]}`);
    }
    return go('/');
  }

  const acct = await accountOf(redis, login);
  const csrf = esc(await sign(env.SESSION_SECRET, { login, csrf: 1 }, 12 * 3600));
  const linkOf = (name) => `${coBase}/${login}/${name}/${acct.projects[name].secret}/`;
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
      `<div><p class="lab-small"><a href="/">← Projects</a></p><h1>${esc(name)}</h1><p class="lede"><a href="${esc(linkOf(name))}">${esc(linkOf(name))}</a></p></div>
<div class="lab-box">${pins.length ? pins.map(row).join('') : '<p class="lab-muted">No comments yet. Share the link above.</p>'}</div>`,
      200,
      NO_FRAME,
    );
  }
  if (url.pathname !== '/') return /^\/(p|projects)(\/|$)/.test(url.pathname) ? go('/') : notHere();
  const names = Object.keys(acct.projects).sort();
  const project = (n) => `<div class="co-row"><div class="co-line"><b><a href="/p/${esc(n)}">${esc(n)}</a></b><span class="lab-muted lab-small">${esc(acct.projects[n].site)}</span></div>
<div><code>${esc(linkOf(n))}</code></div>
<form class="co-line" method="post" action="/projects/delete"><input type="hidden" name="csrf" value="${csrf}"><input type="hidden" name="name" value="${esc(n)}"><a class="lab-button quiet" href="/p/${esc(n)}">Comments</a><button class="lab-button quiet">Delete project</button></form></div>`;
  return page(
    'colabit',
    `<div><h1>Projects</h1><p class="lede">Signed in as ${esc(login)} · <a href="/auth/logout">Sign out</a></p></div>
${names.length ? `<div class="lab-box">${names.map(project).join('')}</div>` : ''}
<div><h2>Add a project</h2><form method="post" action="/projects" class="lab-box co-add"><input type="hidden" name="csrf" value="${csrf}">
<div class="co-line"><input name="name" required placeholder="name" pattern="[a-z0-9][a-z0-9\\-]*" style="flex:0 1 9rem"><input name="site" type="url" required placeholder="https://my-site.vercel.app"></div>
<p class="lab-muted lab-small">Its link shows the site as it is, with the comment widget on every page. Nothing to install. A site built under its link's path works best.</p><div><button class="lab-button go">Add</button></div></form></div>`,
    200,
    NO_FRAME,
  );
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
    return url.pathname === '/_lab/co.js' ? widget() : co(request, env, url, redis);
  },
};
