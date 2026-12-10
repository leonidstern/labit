// A board of 32 big pictures (2880 px wide WebP, as screenshots at 2x are): how long it takes to show the ones in view,
// how many full-size pictures the browser fetched for that, and how long a frame takes while it is panned and zoomed.
// Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: node bench/boardimages.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//   ENGINES=webkit,chromium   REPS=3   LABEL=after (the results file's suffix)
//   FROM=<project>/.lab/boards/<name>.json: a real board instead (copied, with its pictures and previews, into the bench's lab)
//
// "shown" is from the board page's start to the first frame in which every picture in view has a decoded picture on it.
// "full" is how many of the pictures themselves (not their previews) the page fetched by then, and "MB" all it fetched.
// "work" is one frame of a camera move on the main thread (as bench/boardfps.mjs measures it).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { claimPort } from '../test/browser/port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, stopLab, sleep } from '../test/browser/harness.mjs';

const pw = playwright();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPS = Number(process.env.REPS || 3);
const SIZE = { width: 1440, height: 900 };
const N = 32;
const BUDGET = 8.3;

const DIR = tmp('labit-boardimages-');
const PORT = claimPort(12440, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const FROM = process.env.FROM;
const NAME = FROM ? path.basename(FROM, '.json') : 'imgs';
if (FROM) {
  const to = path.join(DIR, '.lab', 'boards');
  fs.mkdirSync(to, { recursive: true });
  fs.cpSync(FROM, path.join(to, `${NAME}.json`));
  fs.cpSync(FROM.replace(/\.json$/, ''), path.join(to, NAME), { recursive: true });
}

// 32 pictures drawn in Chromium (it writes WebP): bands, boxes and fine text, so they weigh what a screenshot does.
async function pictures(browser) {
  const p = await browser.newPage();
  const out = await p.evaluate(async (n) => {
    const all = [];
    for (let i = 0; i < n; i++) {
      const h = [1720, 1160, 1800, 1720][i % 4];
      const cv = Object.assign(document.createElement('canvas'), { width: 2880, height: h });
      const g = cv.getContext('2d');
      g.fillStyle = `hsl(${(i * 47) % 360} 30% 14%)`;
      g.fillRect(0, 0, 2880, h);
      for (let k = 0; k < 400; k++) {
        g.fillStyle = `hsl(${(i * 47 + k * 13) % 360} ${40 + (k % 40)}% ${30 + (k % 50)}%)`;
        g.fillRect((k * 197) % 2800, (k * 89) % (h - 40), 40 + ((k * 31) % 300), 12 + ((k * 7) % 60));
      }
      g.font = '22px system-ui';
      g.fillStyle = '#ddd';
      for (let y = 30; y < h; y += 28) g.fillText(`track ${i}.${y} · region · clip · automation · ${'▮'.repeat((y / 28) % 40)}`, 20 + ((y * 3) % 900), y);
      const blob = await new Promise((r) => cv.toBlob(r, 'image/webp', 0.9));
      all.push(await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); }));
    }
    return all;
  }, N);
  await p.close();
  return out.map((s) => Buffer.from(s, 'base64'));
}

async function seed(browser) {
  if (FROM) {
    const b = JSON.parse(fs.readFileSync(FROM, 'utf8'));
    const p = await browser.newPage({ viewport: SIZE }); // previews still to make (a new size): made as on any open, waited for
    await p.goto(`${B}/_lab/board/${NAME}`);
    for (let i = 0; i < 300; i++) {
      const now = await (await fetch(`${B}/_lab/api/board?name=${NAME}`)).json();
      if (now.frames.every((f) => f.kind !== 'image' || (f.pv?.length || 0) >= [2048, 1024, 512, 256, 128].filter((s) => s < Math.max(f.iw, f.ih)).length - (now.previews === 'lab' ? 0 : 1))) break;
      await sleep(200);
    }
    await p.close();
    return b.frames.filter((f) => f.kind === 'image').reduce((n, f) => n + fs.statSync(path.join(FROM.replace(/\.json$/, ''), f.file)).size, 0);
  }
  const token = JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8')).token;
  const pics = await pictures(browser);
  for (const [i, bytes] of pics.entries()) {
    const res = await fetch(`${B}/_lab/api/image?board=imgs&page=/x&x=${(i % 4) * 1520}&y=${Math.floor(i / 4) * 1060}&corner=1`, { method: 'POST', headers: { 'content-type': 'image/webp', origin: B, 'x-lab-admin': token }, body: bytes });
    if (!res.ok) throw new Error(`picture ${i}: ${res.status} ${await res.text()}`);
  }
  // Their previews, where the build makes them (by the lab or the page that shows the board): waited for, as a board that has had them a while.
  const p = await browser.newPage({ viewport: SIZE });
  await p.addInitScript(() => localStorage.setItem('lab-on', '0'));
  await p.goto(`${B}/_lab/board/imgs`);
  for (let i = 0; i < 600; i++) {
    const b = await (await fetch(`${B}/_lab/api/board?name=imgs`)).json();
    if (b.frames.every((f) => f.pv?.length) || (i > 10 && !('pv' in b.frames[0]) && !b.previews)) break; // (none, with no preview files)
    if (i === 599) throw new Error('previews never came');
    await sleep(200);
  }
  await p.close();
  return pics.reduce((n, b) => n + b.length, 0);
}

const SHOWN = `(() => new Promise((done) => {
  const t0 = performance.now();
  const tick = () => {
    const root = document.querySelector('[data-lab-board-view]')?.shadowRoot;
    const fs = root ? [...root.querySelectorAll('#lab-board .f.i')] : [];
    const inView = fs.filter((f) => { const r = f.getBoundingClientRect(); return r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; });
    const ok = inView.length && inView.every((f) => [...f.querySelectorAll('img')].some((im) => im.getAttribute('src') && im.complete && im.naturalWidth > 0 && im.style.visibility !== 'hidden') || [...f.querySelectorAll('canvas')].some((cv) => cv.width > 0));
    if (ok) return done({ at: performance.now(), inView: inView.length });
    if (performance.now() - t0 > 30000) return done({ at: NaN, inView: inView.length });
    requestAnimationFrame(tick);
  };
  tick();
}))()`;
const FETCHED = String.raw`(() => { const root = document.querySelector('[data-lab-board-view]')?.shadowRoot; const held = root ? ([...root.querySelectorAll('#lab-board .f.i img')].filter((im) => im.getAttribute('src') && im.complete).reduce((n, im) => n + im.naturalWidth * im.naturalHeight, 0) + [...root.querySelectorAll('#lab-board .f.i canvas')].reduce((n, cv) => n + cv.width * cv.height, 0)) / 1e6 : 0; const r = performance.getEntriesByType('resource').filter((e) => e.name.includes('/_lab/board/${NAME}/')); return { full: r.filter((e) => !/-p\d+$/.test(e.name)).length, previews: r.filter((e) => /-p\d+$/.test(e.name)).length, mb: r.reduce((n, e) => n + (e.encodedBodySize || e.transferSize || 0), 0) / 1048576, held }; })()`;

const PROBE = `(() => {
  const ch = new MessageChannel();
  let t0 = 0, on = true;
  const key = () => { const c = window.__labBoard.camera(); return c.x + ',' + c.y + ',' + c.z; };
  const rows = [];
  let last = key();
  const gaps = [];
  let prev = 0;
  ch.port1.onmessage = () => { const work = performance.now() - t0; const k = key(); if (k !== last) rows.push(work); last = k; };
  const tick = (t) => { if (!on) return; if (prev) gaps.push(t - prev); prev = t; t0 = performance.now(); ch.port2.postMessage(0); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__fps = () => { on = false; return { rows, gaps }; };
})()`;
async function wheels(p, ms, at) {
  let next = Date.now();
  const sent = [];
  for (let i = 0; i < ms / 8; i++) {
    sent.push(p.mouse.wheel(...at(i / (ms / 8))));
    next += 8;
    await sleep(Math.max(0, next - Date.now()));
  }
  await Promise.all(sent);
}
const MOVES = {
  pan: (p) => wheels(p, 1500, (k) => (k < 0.25 || k >= 0.75 ? [6, 4] : [-6, -4])),
  zoom: async (p) => {
    await p.keyboard.down('Control');
    await wheels(p, 1500, (k) => [0, k < 0.5 ? -1.5 : 1.5]);
    await p.keyboard.up('Control');
  },
};
// Where each view starts: the whole board fitted, and zoomed in on its first row (2x: the 1024 previews are too small there).
const VIEWS = { fitted: '', 'zoom 0.6': `#${Math.round(-20)},${Math.round(-40)},0.6` };

const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const f1 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(1));
const rows = [];
async function runEngine(eng) {
  const browser = await pw[eng].launch(eng === 'chromium' && !process.env.BUNDLED ? { channel: 'chrome' } : {}); // (real Chrome: Playwright's own Chromium draws in software, its numbers say nothing of the GPU; BUNDLED=1 for it)
  try {
    for (const [view, hash] of Object.entries(VIEWS)) {
      const shown = [];
      const fetched = [];
      const rested = [];
      const work = { pan: [], zoom: [] };
      const gaps = { pan: [], zoom: [] };
      for (let rep = 0; rep < REPS; rep++) {
        const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2 }); // a cold cache each time
        await ctx.addInitScript(() => { try { localStorage.setItem('lab-on', '0'); } catch {} });
        const p = await ctx.newPage();
        p.on('pageerror', (e) => console.log('pageerror', e.message));
        await p.goto(`${B}/_lab/board/${NAME}${process.env.GPU ? `?gpu=${process.env.GPU}` : ""}${hash}`, { waitUntil: 'commit' });
        const s = await p.evaluate(SHOWN);
        shown.push(s.at);
        fetched.push(await p.evaluate(FETCHED));
        await p.waitForFunction(() => window.__labBoard, null, { timeout: 15000 });
        await p.mouse.move(SIZE.width / 2, SIZE.height / 2);
        await sleep(2500); // rested: the pictures in view loaded
        rested.push(await p.evaluate(FETCHED));
        for (const [move, run] of Object.entries(MOVES)) {
          await p.evaluate(PROBE);
          await run(p);
          await sleep(100);
          const got = await p.evaluate(() => window.__fps());
          work[move].push(...got.rows);
          gaps[move].push(...got.gaps);
          await sleep(800);
        }
        await ctx.close();
      }
      const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
      for (const move of Object.keys(MOVES)) {
        const w = [...work[move]].sort((a, b) => a - b);
        const g = [...gaps[move]].sort((a, b) => a - b);
        const row = { gap95: pct(g, 0.95), gapMax: g.at(-1), long: (100 * g.filter((x) => x > 25).length) / (g.length || 1), held: mean(rested.map((f) => f.held)), eng, view, move, shown: mean(shown), full: mean(fetched.map((f) => f.full)), mb: mean(fetched.map((f) => f.mb)), fullRested: mean(rested.map((f) => f.full)), mbRested: mean(rested.map((f) => f.mb)), frames: w.length, mean: mean(w), p95: pct(w, 0.95), max: w.at(-1), over: (100 * w.filter((x) => x > BUDGET).length) / (w.length || 1) };
        rows.push(row);
        console.log(`${eng} ${view} ${move}: shown ${f1(row.shown)} ms, ${f1(row.full)} full pictures, ${f1(row.mb)} MB; ${w.length} frames, mean ${f1(row.mean)} ms, p95 ${f1(row.p95)} ms`);
      }
    }
  } finally {
    await browser.close();
  }
}

const server = startLab(DIR, labEnv(), { stdio: 'ignore' });
let total = 0;
try {
  await labUp(B);
  const maker = await pw.chromium.launch();
  try {
    total = await seed(maker);
  } finally {
    await maker.close();
  }
  for (const eng of engines('webkit,chromium')) await runEngine(eng);
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}

const cols = [['engine', (r) => r.eng, 8], ['view', (r) => r.view, 8], ['move', (r) => r.move, 4], ['shown ms', (r) => f1(r.shown), 8], ['full', (r) => f1(r.full), 4], ['MB', (r) => f1(r.mb), 5], ['full 2.5s', (r) => f1(r.fullRested), 9], ['MB 2.5s', (r) => f1(r.mbRested), 7], ['frames', (r) => String(r.frames), 6], ['mean', (r) => f1(r.mean), 5], ['p95', (r) => f1(r.p95), 5], ['max', (r) => f1(r.max), 5], ['>8.3ms', (r) => `${f1(r.over)}%`, 6], ['gap p95', (r) => f1(r.gap95), 7], ['gap max', (r) => f1(r.gapMax), 7], ['>25ms', (r) => `${f1(r.long)}%`, 6], ['decoded MP', (r) => f1(r.held), 10]];
const table = [cols.map(([h, , w]) => h.padEnd(w)).join('  '), ...rows.map((r) => cols.map(([, get, w]) => get(r).padEnd(w)).join('  '))].map((l) => l.trimEnd()).join('\n');
let commit = '';
try {
  commit = execSync('git log -1 --format=%h\\ %s', { cwd: HERE, encoding: 'utf8' }).trim();
  if (execSync('git status --porcelain -- ../src ../local.mjs ../lib', { cwd: HERE, encoding: 'utf8' }).trim()) commit += ' + uncommitted changes';
} catch {}
const date = new Date().toLocaleDateString('sv');
const out = `board pictures, ${date}
code: ${commit}
machine: ${os.cpus()[0].model}, ${os.cpus().length} cores, load ${os.loadavg().map((n) => n.toFixed(1)).join(' ')}; window ${SIZE.width}×${SIZE.height} at 2x, headless; ${REPS} cold loads per view, 1.5 s per move
${N} pictures of 2880 px, ${(total / 1048576).toFixed(1)} MB in all. shown: until every picture in view is drawn; full: pictures fetched at full size by then; MB: all fetched by then; the same 2.5 s after the page started, the camera still.
mean … max: ms of main-thread work per frame in which the camera moved. gap: ms between animation frames while moving (a late frame is a dropped one; 16.7 at 60 Hz). decoded MP: megapixels of the pictures the page holds loaded at rest (×4 bytes each when decoded).

${table}
`;
console.log(`\n${out}`);
fs.writeFileSync(path.join(HERE, 'results', `boardimages-${date}${process.env.LABEL ? `-${process.env.LABEL}` : ''}.txt`), out);
