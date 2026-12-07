// `labit share <page.html | folder> [--name "topic"]` (or `--board <name>`, a board of this folder's lab): the page goes up to the hosted colabit (co.vc.cv, co/cf), as the
// OOZE lab's pages go up from the agent, and its link is printed, for anyone to open and pin comments on. Sharing again
// under the same name replaces the files; the link and its pins stay. The first time, this computer signs in: the
// browser opens co.vc.cv's GitHub sign-in, and the key it hands back to this command is kept in your config folder.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { frameFile, imageFile, place, read as readBoard } from './board.ts';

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
      res.writeHead(302, { location: `${BASE}/auth/done` }).end(); // co.vc.cv's own page says so, in its look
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

const escHtml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A board goes up as one still page: its frames where the board has them (pictures as pictures, its own pages in frames
// of their own, each with the widget), scaled to the window. Pins go on the frames as on any page. No moving frames.
function boardFiles(root: string, name: string, die: (m: string) => never): [string, string | Buffer][] {
  const b = readBoard(root, name);
  if (!b) die(`No board "${name}" in ${root}. Run this in the lab's folder.`);
  const frames = place(b).frames.filter((f) => f.state !== 'archived' && Number.isFinite(f.x) && Number.isFinite(f.y));
  if (!frames.length) die(`Board "${name}" has no frames.`);
  const x0 = Math.min(...frames.map((f) => f.x!)), y0 = Math.min(...frames.map((f) => f.y!)) - 40;
  const W = Math.max(...frames.map((f) => f.x! + f.w)) - x0, H = Math.max(...frames.map((f) => f.y! + f.h)) - y0;
  const out: [string, string | Buffer][] = [];
  const cells = frames.map((f) => {
    const at = `left:${f.x! - x0}px;top:${f.y! - y0}px;width:${f.w}px;height:${f.h}px`;
    const label = `<div class="l" style="left:${f.x! - x0}px;top:${f.y! - y0 - 34}px;width:${f.w}px">${escHtml(f.label || f.id)}</div>`;
    if (f.kind === 'image' && f.file) {
      out.push([`f/${f.file}`, imageFile(root, name, f.file)]);
      return `${label}<img class="f" id="frame-${f.id}" src="f/${f.file}" alt="${escHtml(f.label || '')}" style="${at}">`;
    }
    const own = frameFile(root, name, f.id);
    if (f.src.startsWith(`/_lab/board/${name}/`) && fs.existsSync(own)) {
      out.push([`f/${f.id}.html`, own]);
      return `${label}<iframe class="f" id="frame-${f.id}" src="f/${f.id}.html" style="${at}"></iframe>`;
    }
    return `${label}<div class="f gone" style="${at}">${escHtml(f.src)} lives in the lab, not on the board</div>`;
  });
  const title = escHtml(b.title || name);
  out.unshift(['index.html', Buffer.from(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;background:#ececec;font:14px/1.3 system-ui,-apple-system,sans-serif;color:#141414}h1{font-size:15px;font-weight:600;margin:16px 24px}
#board{position:relative;width:${W}px;height:${H}px;margin:0 24px 48px;zoom:var(--z,1)}.f{position:absolute;border:0;background:#fff;border-radius:8px;box-shadow:0 1px 3px rgb(0 0 0/.12)}
.l{position:absolute;font-size:22px;color:#555;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gone{display:grid;place-items:center;color:#888}</style></head>
<body><h1>${title}</h1><div id="board">${cells.join('\n')}</div>
<script>const fit=()=>document.getElementById('board').style.setProperty('--z',Math.min(1,Math.max(.3,(innerWidth-48)/${W})));fit();addEventListener('resize',fit)</script></body></html>`)]);
  return out;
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

export async function share(src: string | undefined, name: string, die: (m: string) => never, board?: { root: string; name: string }): Promise<void> {
  if (!board && (!src || !fs.existsSync(src))) die('Usage: labit share <page.html | folder> [--name "topic"], or labit share --board <name>');
  const files: [string, string | Buffer][] = board ? boardFiles(board.root, board.name, die) : filesOf(path.resolve(src!), die);
  if (!files.length) die(`${src}: nothing to share`);
  const send = async (key: string) => {
    const form = new FormData();
    for (const [rel, from] of files) form.append(`file:${rel}`, new Blob([new Uint8Array(typeof from === 'string' ? fs.readFileSync(from) : from)]), rel);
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
