// `labit share <page.html | folder> [--name "topic"]` (or `--board <name>`, a board of this folder's lab): the page goes up to the hosted colabit (co.vc.cv, co/cf), as the
// OOZE lab's pages go up from the agent, and its link is printed, for anyone to open and pin comments on. Sharing again
// under the same name replaces the files; the link and its pins stay. The first time, this computer signs in: the
// browser opens co.vc.cv's GitHub sign-in, and the key it hands back to this command is kept in your config folder.
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { type Board, type Frame, addImage, imageFile, place, read as readBoard } from './board.ts';
import { imageInfo } from './images.mjs';
import { findLab } from './labcall.ts';

const HOST = process.env.LABIT_CO_HOST || 'co.vc.cv';
const BASE = `${/^(localhost|127\.[\d.]+|[\w.-]+\.localhost)(:|$)/.test(HOST) ? 'http' : 'https'}://${HOST}`; // (http on this computer only)
const KEYS = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'labit', 'co.json');
const SKIP = new Set(['node_modules', '.git', '.lab', '.DS_Store']);
// The names co.vc.cv takes (co/cf/hosts.mjs okFile, less its length cap): letters of any script and the marks people use.
const FILE_NAME = /^[\p{L}\p{N}\p{M}_@~+-][\p{L}\p{N}\p{M}_@~+ .()\-,'&!=[\]$]*(\/[\p{L}\p{N}\p{M}_@~+-][\p{L}\p{N}\p{M}_@~+ .()\-,'&!=[\]$]*)*$/u;
// What each share last sent (its files' MD5s, by name): sharing again sends only what changed.
const SENT = path.join(path.dirname(KEYS), 'co-sent.json');
type Sent = Record<string, Record<string, Record<string, string>>>; // host → share → path → MD5
const readSent = (): Sent => {
  try {
    return JSON.parse(fs.readFileSync(SENT, 'utf8'));
  } catch {
    return {};
  }
};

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
      const code = u.searchParams.get('code') || '';
      // co.vc.cv said no (sharing is invite-only): said in the browser and here, not waited out.
      const no = u.searchParams.get('refused');
      if (no && u.searchParams.get('state') === state) return void res.end(no, () => die(no));
      if (u.pathname !== '/done' || u.searchParams.get('state') !== state || !/^[a-f0-9]{32}$/.test(code)) return void res.writeHead(404).end();
      // The browser brought a one-time code; the key itself comes straight from co.vc.cv, never through an address.
      void fetch(`${BASE}/api/key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, state }) })
        .then((r) => r.json() as Promise<{ key?: string; error?: string }>)
        .then((got) => {
          if (!got.key?.startsWith('co_')) throw new Error(got.error || 'no key');
          res.writeHead(302, { location: `${BASE}/auth/done` }).end(); // co.vc.cv's own page says so, in its look
          clearTimeout(timer);
          server.close();
          saveKey(got.key);
          done(got.key);
        })
        .catch((e) => res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' }).end(`Sign-in didn't finish: ${e.message}. Run labit share again.`));
    });
    const timer = setTimeout(() => (server.close(), die('Sign-in timed out. Run labit share again.')), 10 * 60e3);
    server.listen(0, '127.0.0.1', () => {
      const port = (server.address() as { port: number }).port;
      const url = `${BASE}/auth/cli?port=${port}&state=${state}&tell=1`;
      console.error(`Sign in to share (once on this computer): ${url}`);
      spawn(process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open', [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
    });
  });
}

const escHtml = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// A board goes up as the board itself: the lab's own board view (boardview.js, served by co.vc.cv), over the board as the
// lab answers it (frames placed, each page's picture), its pictures beside it. Panned and zoomed as in the lab; nothing
// a visitor moves is kept (the board's writes are refused there, so it says only the owner can). With the lab running the
// pages' pictures come too; without it, only the pasted pictures.
async function boardFiles(root: string, name: string, die: (m: string) => never): Promise<[string, string | Buffer][]> {
  const lab = findLab(root);
  type F = Frame & { shot?: { key: string } };
  let b: (Board & { frames: F[] }) | null = null;
  if (lab) {
    const res = await fetch(`http://127.0.0.1:${lab.server.port}/_lab/api/board?name=${encodeURIComponent(name)}`, { headers: { host: `localhost:${lab.server.port}` } }).catch(() => null);
    if (res?.ok) b = (await res.json()) as typeof b;
  }
  if (!b) {
    const got = readBoard(root, name);
    if (!got) die(`No board "${name}" in ${root}. Run this in the lab's folder.`);
    b = place(got) as typeof b;
    console.error('The lab is not running here: only pasted pictures go up, not the pages\' pictures. Start the lab and share again for those.');
  }
  const out: [string, string | Buffer][] = [];
  const pics: Record<string, string> = {};
  // A video frame's clip: a share is static files, so the view gets its address (videoSrc) instead of asking `<src>?video`.
  const clips: Record<string, string> = {};
  for (const f of b!.frames) {
    if (f.kind === 'image' && f.file && fs.existsSync(imageFile(root, name, f.file))) {
      out.push([`f/${f.file}`, imageFile(root, name, f.file)]);
      pics[f.id] = f.file;
      const video = (f as { video?: string }).video;
      if (video && fs.existsSync(imageFile(root, name, video))) {
        out.push([`f/${video}`, imageFile(root, name, video)]);
        clips[f.id] = video;
      }
    }
    const shot = f.shot?.key && /^[a-f0-9]{16}$/.test(f.shot.key) && path.join(lab?.dir || root, '.lab/shots', `${f.shot.key}.webp`);
    if (shot && fs.existsSync(shot)) out.push([`shots/${f.shot!.key}.webp`, shot]);
    else delete f.shot;
    if (f.shot) delete (f.shot as { tiles?: unknown }).tiles; // (its sharp strips stay on the computer: a share draws the picture alone, as before)
  }
  // Each picture's preview, made by the lab (local.mjs previewOf), as p/<frame id or shot key>.webp: the view draws it
  // while the frame is small (src/board/pictures.ts). One the lab can't make (no browser there) isn't sent: the view
  // fetches the picture itself then.
  const previews: Record<string, string> = {};
  if (lab) {
    const smallOf = async (at: string, as: string) => {
      const res = await fetch(`http://127.0.0.1:${lab.server.port}${at}`, { headers: { host: `localhost:${lab.server.port}` } }).catch(() => null);
      if (!res?.ok || !res.headers.get('x-lab-preview')) return;
      out.push([`p/${as}.webp`, Buffer.from(await res.arrayBuffer())]);
      previews[as] = `p/${as}.webp`;
    };
    // Eight at a time: a board of 369 asked all at once got 44 of them back with no preview (and sent none for those).
    const asks = (b!.frames as F[]).map((f) => () =>
      pics[f.id] ? smallOf(`/_lab/board/${encodeURIComponent(name)}/${f.id}?preview`, f.id) : f.shot ? smallOf(`/_lab/shot/${f.shot.key}?preview`, f.shot.key) : null);
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let ask; (ask = asks.shift()); ) await ask();
    }));
  }
  const { home: _h, status: _s, of: _o, ...rest } = b as Board & { home?: unknown; status?: unknown };
  out.push(['board.json', Buffer.from(JSON.stringify({ ...rest, exists: true, shots: false }))]);
  // The view asks the lab's addresses (/_lab/api/board, /_lab/shot/<key>, /_lab/pages): here they are this share's files.
  // A picture's address is made in a worker from the key, so the key itself walks back up to this share's folder.
  // The board and its pasted pictures are asked for at once, as the page starts, not after the board view has loaded.
  const shim = `(()=>{const P=location.pathname.replace(/[^/]*$/,''),F=window.fetch.bind(window),I=${JSON.stringify(pics)},C=${JSON.stringify(clips)},S=${JSON.stringify(previews)},V=()=>F('/_lab/co/frame?page='+encodeURIComponent(P),{cache:'no-store'}).then(r=>r.ok?r.json():null,()=>null);
let pre=[F(P+'board.json',{cache:'no-cache'}),V()];
window.fetch=async(u,o)=>{const p=new URL(typeof u==='string'?u:u.url||String(u),location.href),m=((o&&o.method)||(u&&u.method)||'GET').toUpperCase();
if(p.pathname==='/_lab/pages')return new Response('{"pages":[]}',{headers:{'content-type':'application/json'}});
if(p.pathname==='/_lab/api/shot')return new Response('{}',{status:403});
if(p.pathname==='/_lab/api/image'&&p.searchParams.has('board'))return F('/_lab/co/frame?page='+encodeURIComponent(P)+'&'+p.search.slice(1),o);
if(p.pathname!=='/_lab/api/board')return F(u,o);
if(m==='PUT'){const n=JSON.parse(o.body),was=new Map((window.__coWas||[]).map(f=>[f.id,f])),moves=[],gone=[];let theirs=false;
for(const f of n.frames){const w=was.get(f.id);if(!w)continue;const ch=w.state==='archived'?false:f.x!==w.x||f.y!==w.y||f.state==='archived';if(!ch)continue;if(w.guestHere){f.state==='archived'?gone.push(f.id):moves.push({id:f.id,x:f.x,y:f.y})}else theirs=true}
if(moves.length||gone.length){const r=await F('/_lab/co/frame?page='+encodeURIComponent(P),{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({moves,gone})});if(!r.ok)return r}
return theirs?new Response('{}',{status:403}):new Response('{}',{headers:{'content-type':'application/json'}})}
if(m!=='GET')return new Response('{}',{status:403});
const[q,w]=pre||[F(P+'board.json',{cache:'no-cache'}),V()];pre=null;const r=await q;if(!r.ok)return r;const b=await r.json();
const v=await w;if(v)b.frames.push(...v.frames.map(f=>({...f,v:0,guestHere:1,label:'pasted here'})));
for(const f of b.frames){f.label=f.label||f.src;if(I[f.id])f.src=P+'f/'+I[f.id];if(C[f.id])f.videoSrc=P+'f/'+C[f.id];if(S[f.id])f.previewSrc=P+S[f.id]+(f.v?'?v='+f.v:'');if(f.shot){const at=P+'shots/'+f.shot.key+'.webp';if(S[f.shot.key])f.shot.preview=P+S[f.shot.key]+'?v='+f.shot.v;f.shot.key='../..'+at;if(f.kind!=='image')f.src=at}}
window.__coWas=b.frames.map(f=>({id:f.id,x:f.x,y:f.y,state:f.state,guestHere:f.guestHere}));return new Response(JSON.stringify(b),{headers:{'content-type':'application/json'}})}})()`;
  out.unshift(['index.html', Buffer.from(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"><title>${escHtml(b!.title || name)}</title><style>html,body{margin:0;height:100%;overflow:hidden;overscroll-behavior:none;background:#f7f7f7}@media (prefers-color-scheme:dark){html,body{background:#1b1b1a}}</style></head><body><script>${shim}</script><script type="module">import{own}from"/_lab/boardview.js";own(${JSON.stringify(name)},{view:true})</script></body></html>`)]);
  return out;
}

// What goes up: a page as the share's index.html, or a folder's files (no dot files, no node_modules).
function filesOf(src: string, die: (m: string) => never): [string, string][] {
  if (!fs.statSync(src).isDirectory()) {
    if (!/\.html?$/i.test(src)) die(`${src}: give an .html file, or a folder of pages`);
    return [['index.html', src]];
  }
  const out: [string, string][] = [];
  const odd: string[] = [];
  const seen = new Set<string>();
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue;
      const full = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      // A link to a file or folder (a site's shared assets often are) goes as what it points to; a loop of links once.
      let st: fs.Stats;
      try {
        st = e.isSymbolicLink() ? fs.statSync(full) : (e as unknown as fs.Stats);
      } catch {
        continue; // (a link to nothing)
      }
      if (st.isDirectory()) {
        const real = fs.realpathSync(full);
        if (seen.has(real)) continue;
        seen.add(real);
        walk(full, r);
      } else if (st.isFile()) {
        const name = r.normalize('NFC'); // (a Mac may spell é as e and its accent: links spell it as one letter)
        if (FILE_NAME.test(name)) out.push([name, full]);
        else odd.push(r);
      }
    }
  };
  seen.add(fs.realpathSync(src));
  walk(src, '');
  // (A name co.vc.cv takes no link to, as # or % or " in it: left out and said, not the whole share refused.)
  if (odd.length) console.error(`Left out, as their names can't be in a link: ${odd.slice(0, 5).join(', ')}${odd.length > 5 ? ` and ${odd.length - 5} more` : ''}`);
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
  const sent = readSent();
  if (sent[HOST]?.[name]) {
    delete sent[HOST][name];
    fs.writeFileSync(SENT, JSON.stringify(sent));
  }
  console.log(`Deleted "${name}" from ${HOST}: its link opens on nothing now.`);
}

// `labit pins <name>`: the pins on a share, as text an agent reads (every page with open pins). With `resolve <id>`,
// `reopen <id>` or `reply <id> "…"`, answers one as the share's owner.
export async function pins(name: string, act: string[], die: (m: string) => never): Promise<void> {
  const key = readKey();
  if (!key) die(`This computer hasn't shared anything on ${HOST} (no key): share from the computer that shared "${name}".`);
  const [what, id, ...words] = act;
  const send = what ? { id, ...(what === 'reply' ? { reply: words.join(' ') } : { action: what }) } : null;
  if (send && (!['resolve', 'reopen', 'reply'].includes(what) || !id || (what === 'reply' && !words.length))) die(`Usage: labit pins ${name} [resolve <id> | reopen <id> | reply <id> "text"]`);
  const res = await fetch(`${BASE}/api/share/${encodeURIComponent(name)}/pins`, { method: send ? 'POST' : 'GET', headers: { authorization: `Bearer ${key}`, ...(send && { 'content-type': 'application/json' }) }, ...(send && { body: JSON.stringify(send) }) }).catch((e) => die(`Could not reach ${HOST}: ${(e as Error).message}`));
  const text = await res.text();
  if (!res.ok) die((() => { try { return JSON.parse(text).error; } catch { return text; } })() || `${HOST} answered ${res.status}`);
  console.log(send ? `${what === 'reply' ? 'Replied to' : what === 'resolve' ? 'Resolved' : 'Reopened'} ${id} on "${name}".` : text);
}

// The pictures visitors put on the shared board (co.vc.cv keeps them beside the share): each becomes a frame of the board
// here, where it was put, marked as a guest's, and goes from co.vc.cv once it is in. Before the board goes up, so the
// share has them as its own. Nothing to do on a computer that never shared.
async function takeIn(root: string, board: string, name: string): Promise<void> {
  const key = readKey();
  if (!key) return;
  const auth = { authorization: `Bearer ${key}` };
  const res = await fetch(`${BASE}/api/share/${encodeURIComponent(name)}/frames`, { headers: auth }).catch(() => null);
  if (!res?.ok) return;
  const { frames } = (await res.json()) as { frames: (Frame & { file: string })[] };
  const done: string[] = [];
  for (const f of frames) {
    const pic = await fetch(`${BASE}${f.src}`).then((r) => (r.ok ? r.arrayBuffer() : null), () => null);
    const bytes = pic && Buffer.from(pic);
    const info = bytes && imageInfo(bytes);
    const b = info && readBoard(root, board);
    if (!b) continue;
    const added = addImage(root, b, bytes, info, { x: f.x || 0, y: f.y || 0, corner: true }, { guest: true, width: f.w });
    if ('error' in added) {
      console.error(`A visitor's picture stays on ${HOST}: ${added.error}`);
      break;
    }
    done.push(f.id);
  }
  if (!done.length) return;
  await fetch(`${BASE}/api/share/${encodeURIComponent(name)}/frames?ids=${done.join(',')}`, { method: 'DELETE', headers: auth }).catch(() => null);
  console.log(`Took ${done.length} picture${done.length === 1 ? '' : 's'} visitors put on the shared board into "${board}".`);
}

export async function share(src: string | undefined, name: string, die: (m: string) => never, board?: { root: string; name: string }): Promise<void> {
  if (!board && (!src || !fs.existsSync(src))) die('Usage: labit share <page.html | folder> [--name "topic"], or labit share --board <name>');
  if (board && !process.env.LABIT_CO_LEAVE_PASTED) await takeIn(board.root, board.name, name); // (left on co.vc.cv when set: a share that only updates the page)
  const files: [string, string | Buffer][] = board ? await boardFiles(board.root, board.name, die) : filesOf(path.resolve(src!), die);
  if (!files.length) die(`${src}: nothing to share`);
  const read = files.map(([rel, from]) => {
    const bytes = typeof from === 'string' ? fs.readFileSync(from) : from;
    return { rel, bytes, md5: createHash('md5').update(bytes).digest('hex') };
  });
  const before = readSent()[HOST]?.[name] || {};
  // A file the last share sent as it is now goes by its MD5 alone; co.vc.cv keeps its copy (or answers 409: all again).
  const send = async (key: string, all = false) => {
    const form = new FormData();
    for (const f of read) {
      if (!all && before[f.rel] === f.md5) form.append(`same:${f.rel}`, f.md5);
      else form.append(`file:${f.rel}`, new Blob([new Uint8Array(f.bytes)]), f.rel);
    }
    return fetch(`${BASE}/api/share/${encodeURIComponent(name)}`, { method: 'PUT', headers: { authorization: `Bearer ${key}` }, body: form });
  };
  const reach = (p: Promise<Response>) => p.catch((e) => die(`Could not reach ${HOST}: ${(e as Error).message}`));
  let key = readKey() || (await signIn(die));
  let res = await reach(send(key));
  if (res.status === 401) {
    saveKey(''); // signed out on co.vc.cv: sign in again, once
    key = await signIn(die);
    res = await reach(send(key));
  }
  if (res.status === 409) res = await reach(send(key, true));
  const body = (await res.json().catch(() => ({}))) as { url?: string; error?: string; sent?: number };
  if (!res.ok || !body.url) die(body.error || `${HOST} answered ${res.status}`);
  const sent = readSent();
  (sent[HOST] ??= {})[name] = Object.fromEntries(read.map((f) => [f.rel, f.md5]));
  fs.mkdirSync(path.dirname(SENT), { recursive: true });
  fs.writeFileSync(SENT, JSON.stringify(sent));
  console.log(body.url);
  const kept = body.sent !== undefined && body.sent < files.length ? ` (${body.sent} changed, sent; the rest as they were)` : '';
  console.log(`Shared ${files.length} file${files.length === 1 ? '' : 's'}${kept} as "${name}". Anyone with the link pins comments; you see them on ${BASE}. Share again to update it, same link.`);
}
