// The hosted colabit (co.vc.cv): colabit for anyone, with nothing to deploy. You sign in with GitHub, say which site
// is yours, and it is shown at <your login>.co.vc.cv with labit's pins on every page. Each person's site has its own
// address, so one person's pages can never act for someone visiting them on another's.
//
//   co.vc.cv                   sign in, set your site, open it as its owner
//   <login>.co.vc.cv/…         your site as it is, the widget added to every page; its comments API at /_lab/co/comments
//
// The comments API is colabit's own (co/api/comments.mjs), unchanged: its Redis commands go to Durable Objects
// (store.mjs). The owner's key never reaches a browser: this Worker adds it to a request only for the owner of that
// address (or an admin), as a signed cookie of that address says.
import { DurableObject } from 'cloudflare:workers';
import { GET, POST, OPTIONS, useRedis } from '../api/comments.mjs';
import { durableRedis, runCommands } from './store.mjs';
import { ownerOfHost, RESERVED, siteOf } from './hosts.mjs';
import { authorizeUrl, cookie, DAY, loginFromCode, SESSION, setCookie, sign, unsign } from './auth.mjs';

const WIDGET = 'https://cdn.jsdelivr.net/gh/leonidstern/labit@latest/co/co.js';
const TAG = '<script src="/_lab/co.js" data-site="lab" defer></script>';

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

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title, body, status = 200, headers = {}) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>body{font:16px/1.5 -apple-system,system-ui,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1.25rem;color:#111}a{color:inherit}
input{font:inherit;width:100%;padding:.5rem .6rem;border:1px solid #ccc;border-radius:8px;box-sizing:border-box}
button,.btn{font:inherit;padding:.5rem .9rem;border-radius:8px;border:0;background:#111;color:#fff;cursor:pointer;text-decoration:none;display:inline-block}
code{background:#f3f3f3;padding:.1rem .3rem;border-radius:4px}.muted{color:#666}form{margin:1.5rem 0}</style>
<body>${body}`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...headers } },
  );

const account = async (redis, login) => {
  const [raw] = await redis([['GET', `acct:${login}`]]);
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

const admins = (env) => new Set(String(env.ADMINS || '').toLowerCase().split(/[\s,]+/).filter(Boolean));

// The widget, from labit's latest release (as every colabit loads it).
const widget = async () => {
  const res = await fetch(WIDGET, { cf: { cacheTtl: 300 } });
  return new Response(res.body, { status: res.status, headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=300' } });
};

// The comments API for one person's address: their pages kept apart under their login (x-co-site), the visitor's
// address from Cloudflare (never a header they send), and the owner's key only for the owner.
async function comments(request, env, login, isOwner) {
  if (request.method === 'OPTIONS') return OPTIONS();
  const headers = { 'content-type': 'application/json', 'x-co-site': login, 'x-forwarded-for': request.headers.get('cf-connecting-ip') || 'unknown' };
  if (isOwner) headers['x-lab-admin'] = env.LAB_COMMENTS_ADMIN_TOKEN;
  const body = request.method === 'POST' ? await request.text() : undefined;
  const inner = new Request(request.url, { method: request.method, headers, body });
  return request.method === 'GET' ? GET(inner) : request.method === 'POST' ? POST(inner) : new Response('method', { status: 405 });
}

const local = (href, site) => (href.startsWith(`${site}/`) || href === site ? href.slice(site.length) || '/' : href);

// A person's site, as it is, with the widget on every page and nothing of the site that could reach past its address.
async function proxy(request, site, url) {
  const target = new URL(url.pathname + url.search, site);
  const keep = ['accept', 'accept-language', 'content-type', 'user-agent', 'if-none-match', 'if-modified-since', 'range'];
  const headers = new Headers();
  for (const h of keep) if (request.headers.get(h)) headers.set(h, request.headers.get(h));
  const sends = !['GET', 'HEAD'].includes(request.method);
  let res;
  try {
    res = await fetch(target, { method: request.method, headers, body: sends ? request.body : undefined, redirect: 'manual' });
  } catch {
    return page('Not reachable', `<p>${esc(site)} did not answer.</p>`, 502);
  }
  const out = new Headers(res.headers);
  out.delete('set-cookie'); // the site's cookies stay with the site: this address is the visitor's, not the site's
  out.set('x-robots-tag', 'noindex');
  const loc = out.get('location');
  if (loc) {
    const to = new URL(loc, target);
    if (to.origin === new URL(site).origin) out.set('location', to.pathname + to.search + to.hash);
  }
  const shown = new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  if (!(out.get('content-type') || '').includes('text/html')) return shown;
  return new HTMLRewriter()
    .on('script[src*="/_lab/co.js"], script[src*="/_lab/comments.js"]', { element: (e) => e.remove() })
    .on('body', { element: (e) => e.append(TAG, { html: true }) })
    // Links to the site's own address stay on this one, so a visitor keeps the pins as they click around.
    .on('a[href]', { element: (e) => e.setAttribute('href', local(e.getAttribute('href'), site)) })
    .transform(shown);
}

async function signedIn(request, env) {
  const s = await unsign(env.SESSION_SECRET, cookie(request, SESSION));
  return s?.login && (!s.host || s.host === new URL(request.url).host) ? s.login : null;
}

async function base(request, env, url, redis) {
  const callback = `https://${env.BASE_HOST}/auth/callback`;
  if (url.pathname === '/auth/login') {
    const state = crypto.randomUUID();
    return new Response(null, { status: 302, headers: { location: authorizeUrl(env.GITHUB_CLIENT_ID, callback, state), 'set-cookie': setCookie('co_state', state, 600) } });
  }
  if (url.pathname === '/auth/callback') {
    const state = url.searchParams.get('state');
    if (!state || state !== cookie(request, 'co_state')) return page('Sign in', '<p>That sign-in link is old. <a href="/auth/login">Try again</a>.</p>', 400);
    let login;
    try {
      login = await loginFromCode(env, url.searchParams.get('code'), callback);
    } catch (e) {
      return page('Sign in', `<p>GitHub sign-in failed: ${esc(e.message)}. <a href="/auth/login">Try again</a>.</p>`, 400);
    }
    if (RESERVED.has(login)) return page('Sign in', `<p>The name ${esc(login)} is kept for the service, so it can't have an address.</p>`, 403);
    const headers = new Headers({ location: '/' });
    headers.append('set-cookie', setCookie(SESSION, await sign(env.SESSION_SECRET, { login, host: env.BASE_HOST }, 30 * DAY), 30 * DAY));
    headers.append('set-cookie', setCookie('co_state', '', 0));
    return new Response(null, { status: 302, headers });
  }
  if (url.pathname === '/auth/logout') return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': setCookie(SESSION, '', 0) } });

  const login = await signedIn(request, env);
  // Open someone's address as its owner (or as an admin): a short signed hop that sets that address's own cookie.
  if (url.pathname === '/auth/hop') {
    const to = url.searchParams.get('to') || login;
    if (!login || (to !== login && !admins(env).has(login)) || !ownerOfHost(`${to}.${env.BASE_HOST}`, env.BASE_HOST)) return new Response(null, { status: 302, headers: { location: '/' } });
    const t = await sign(env.SESSION_SECRET, { login, host: `${to}.${env.BASE_HOST}`, hop: 1 }, 60);
    return new Response(null, { status: 302, headers: { location: `https://${to}.${env.BASE_HOST}/_colabit/hop?t=${encodeURIComponent(t)}` } });
  }
  if (url.pathname === '/me' && request.method === 'POST' && login) {
    const form = await request.formData();
    const site = siteOf(form.get('site'), env.BASE_HOST);
    if (!site) return page('Your site', '<p>That needs to be an https address of your site, like <code>https://my-site.vercel.app</code>. <a href="/">Back</a></p>', 400);
    await redis([['SET', `acct:${login}`, JSON.stringify({ site, at: new Date().toISOString() })]]);
    return new Response(null, { status: 303, headers: { location: '/' } });
  }
  if (url.pathname !== '/') return page('Not here', '<p>Nothing at this address. <a href="/">colabit</a></p>', 404);

  if (!login)
    return page(
      'colabit',
      `<h1>colabit</h1><p>Pins and comment threads on your site, for the people you work with. Sign in, say which site is yours, and share its address: anyone can pin a comment on any page, and your agent reads them.</p>
<p><a class="btn" href="/auth/login">Sign in with GitHub</a></p>`,
    );
  const acct = await account(redis, login);
  const addr = `https://${login}.${env.BASE_HOST}`;
  return page(
    'colabit',
    `<h1>Hi, ${esc(login)}</h1>
<p>Your address: <a href="${esc(addr)}">${esc(addr)}</a> ${acct ? '' : '<span class="muted">(set your site first)</span>'}</p>
<form method="post" action="/me"><label>Your site<br><input name="site" type="url" required placeholder="https://my-site.vercel.app" value="${esc(acct?.site || '')}"></label>
<p class="muted">Shown as it is at your address, with the comment widget added to every page. Nothing to install.</p><button>Save</button></form>
${acct ? `<p><a class="btn" href="/auth/hop">Open as its owner</a> <span class="muted">resolve and delete anyone's comments there</span></p>` : ''}
<p class="muted"><a href="/auth/logout">Sign out</a></p>`,
  );
}

async function person(request, env, url, redis, login) {
  if (url.pathname === '/_colabit/hop') {
    const hop = await unsign(env.SESSION_SECRET, url.searchParams.get('t'));
    if (!hop?.hop || hop.host !== url.host) return new Response(null, { status: 302, headers: { location: '/' } });
    return new Response(null, { status: 302, headers: { location: '/', 'set-cookie': setCookie(SESSION, await sign(env.SESSION_SECRET, { login: hop.login, host: url.host }, 30 * DAY), 30 * DAY) } });
  }
  const acct = await account(redis, login);
  if (!acct) return page('colabit', `<p>No site here yet. If this is you, <a href="https://${esc(env.BASE_HOST)}/">sign in and set it</a>.</p>`, 404);
  if (url.pathname === '/_lab/co/comments') {
    const who = await signedIn(request, env);
    return comments(request, env, login, who === login || (who !== null && admins(env).has(who)));
  }
  return proxy(request, acct.site, url);
}

export default {
  async fetch(request, env) {
    const redis = durableRedis(env.STORE);
    useRedis(redis);
    const url = new URL(request.url);
    if (url.pathname === '/_lab/co.js') return widget();
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
    const host = url.host.toLowerCase();
    if (host === env.BASE_HOST) return base(request, env, url, redis);
    const login = ownerOfHost(host, env.BASE_HOST);
    return login ? person(request, env, url, redis, login) : page('Not here', '<p>Nothing at this address.</p>', 404);
  },
};
