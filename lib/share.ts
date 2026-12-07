// `labit share <page.html | folder> [--name "topic"]`: the page goes up to the hosted colabit (co.vc.cv, co/cf), as the
// OOZE lab's pages go up from the agent, and its link is printed, for anyone to open and pin comments on. Sharing again
// under the same name replaces the files; the link and its pins stay. The first time, this computer signs in: the
// browser opens co.vc.cv's GitHub sign-in, and the key it hands back to this command is kept in your config folder.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HOST = process.env.LABIT_CO_HOST || 'co.vc.cv';
const BASE = `${/^(localhost|127\.|[\w.-]+\.localhost)(:|$)/.test(HOST) ? 'http' : 'https'}://${HOST}`;
const KEYS = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'labit', 'co.json');
const SKIP = new Set(['node_modules', '.git', '.lab', '.DS_Store']);

const readKey = (): string => {
  try {
    return JSON.parse(fs.readFileSync(KEYS, 'utf8'))[HOST] || '';
  } catch {
    return '';
  }
};
const saveKey = (key: string) => {
  let all: Record<string, string> = {};
  try {
    all = JSON.parse(fs.readFileSync(KEYS, 'utf8'));
  } catch {}
  if (key) all[HOST] = key;
  else delete all[HOST];
  fs.mkdirSync(path.dirname(KEYS), { recursive: true });
  fs.writeFileSync(KEYS, JSON.stringify(all, null, 2), { mode: 0o600 });
};

// Sign-in: a one-off server on this computer for co.vc.cv to send the key back to, through the browser.
async function signIn(die: (m: string) => never): Promise<string> {
  const state = randomBytes(16).toString('hex');
  return new Promise((done) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url || '/', 'http://127.0.0.1');
      const key = u.searchParams.get('key') || '';
      if (u.pathname !== '/done' || u.searchParams.get('state') !== state || !key.startsWith('co_')) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><meta charset="utf-8"><title>labit</title><body style="font:16px system-ui;margin:3rem">Signed in. Back to your terminal.</body>');
      clearTimeout(timer);
      server.close();
      saveKey(key);
      done(key);
    });
    const timer = setTimeout(() => (server.close(), die('Sign-in timed out. Run labit share again.')), 10 * 60e3);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      const url = `${BASE}/auth/cli?port=${port}&state=${state}`;
      console.error(`Sign in to share (once on this computer): ${url}`);
      spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    });
  });
}

// What goes up: a page as the share's index.html, or a folder's files (no dot files, no node_modules).
function filesOf(src: string, die: (m: string) => never): [string, string][] {
  if (!fs.statSync(src).isDirectory()) {
    if (!/\.html?$/i.test(src)) die(`${src}: give an .html file, or a folder of pages`);
    return [['index.html', src]];
  }
  const out: [string, string][] = [];
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, r);
      else if (e.isFile()) out.push([r, full]);
    }
  };
  walk(src, '');
  if (!out.some(([r]) => r === 'index.html')) console.error(`${src} has no index.html: its link opens on nothing, so link a page inside it.`);
  return out;
}

// `labit unshare <name>`: the share's files and link go. Only with this computer's key (no sign-in for it).
export async function unshare(name: string, die: (m: string) => never): Promise<void> {
  const key = readKey();
  if (!key) die(`This computer hasn't shared anything on ${HOST} (no key). Delete it on ${BASE} instead.`);
  const res = await fetch(`${BASE}/api/share/${encodeURIComponent(name)}`, { method: 'DELETE', headers: { authorization: `Bearer ${key}` } }).catch((e) => die(`Could not reach ${HOST}: ${(e as Error).message}`));
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) die(body.error || `${HOST} answered ${res.status}`);
  console.log(`Deleted "${name}" from ${HOST}: its link opens on nothing now.`);
}

export async function share(src: string | undefined, name: string, die: (m: string) => never): Promise<void> {
  if (!src || !fs.existsSync(src)) die('Usage: labit share <page.html | folder> [--name "topic"]');
  const files = filesOf(path.resolve(src), die);
  if (!files.length) die(`${src}: nothing to share`);
  const send = async (key: string) => {
    const form = new FormData();
    for (const [rel, full] of files) form.append(`file:${rel}`, new Blob([fs.readFileSync(full)]), rel);
    return fetch(`${BASE}/api/share/${encodeURIComponent(name)}`, { method: 'PUT', headers: { authorization: `Bearer ${key}` }, body: form });
  };
  let key = readKey() || (await signIn(die));
  let res = await send(key).catch((e) => die(`Could not reach ${HOST}: ${(e as Error).message}`));
  if (res.status === 401) {
    saveKey(''); // signed out on co.vc.cv: sign in again, once
    key = await signIn(die);
    res = await send(key).catch((e) => die(`Could not reach ${HOST}: ${(e as Error).message}`));
  }
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !body.url) die(body.error || `${HOST} answered ${res.status}`);
  console.log(body.url);
  console.log(`Shared ${files.length} file${files.length === 1 ? '' : 's'} as "${name}". Anyone with the link pins comments; you see them on ${BASE}. Share again to update it, same link.`);
}
