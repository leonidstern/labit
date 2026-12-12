// How long a save takes to show on a board: a lab with N pages sharing one stylesheet, all on one board; the board opened in
// real Chrome (Playwright's own draws in software), every picture there; then a save of the stylesheet (every page) or of
// one page, timed per frame till the board draws its new picture (window.__labBoard.drawn: a frame's picture address).
// Also how long a live frame's page takes to show it (zoomed in on one frame).
// Run: NODE_PATH=<playwright> node bench/boardsave.mjs   (N=12, CHANNEL=chrome; ZOOM=1: zoomed in on the first frame;
// ONLY=1: one page saved REPS=10 times, timed in the board's page each frame, median and p95)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = +(process.env.N || 12);
const PORT = +(process.env.PORT || 4397);
const B = `http://localhost:${PORT}`;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'labit-boardsave-'));
fs.writeFileSync(path.join(DIR, 'site.css'), 'body{margin:0;font:16px/1.5 system-ui;background:#fff}main{padding:40px}.card{background:#eef;padding:24px;border-radius:12px;margin:16px 0}\n');
fs.writeFileSync(path.join(DIR, 'cards.css'), '.card{border:1px solid #ccd}\n'); // (used by the first quarter of the pages)
for (let i = 0; i < N; i++) fs.writeFileSync(path.join(DIR, `p${i}.html`), `<!doctype html><meta charset="utf-8"><title>p${i}</title><link rel="stylesheet" href="site.css">${i < N / 4 ? '<link rel="stylesheet" href="cards.css">' : ''}<main><h1>Page ${i}</h1>${'<div class="card">A card with some words in it.</div>'.repeat(6)}</main>`);
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const env = { ...process.env, PORT: '', LABIT_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'labit-bs-home-')), XDG_CONFIG_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'labit-bs-cfg-')), LABIT_NO_UPDATE_CHECK: '1', LABIT_EXIT_WITH_PARENT: '1' };
const lab = spawn(process.execPath, [path.join(ROOT, 'local.mjs'), '--new', '--no-open'], { cwd: DIR, env, stdio: 'ignore' });
process.on('exit', () => lab.exitCode === null && lab.kill());
for (let i = 0; i < 100; i++) { try { await fetch(B + '/'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
const frames = Array.from({ length: N }, (_, i) => ({ id: `f${i}`, src: `/p${i}`, w: 800, h: 600, x: (i % 4) * 860, y: Math.floor(i / 4) * 660 }));
await fetch(`${B}/_lab/api/board?name=save`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) });
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const p = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
  await p.goto(`${B}/p0#board=save`);
  const pics = () => p.evaluate(() => Object.fromEntries((window.__labBoard?.drawn().frames || []).map((f) => [f.id, f.pic])));
  const t0 = Date.now();
  for (let i = 0; i < +(process.env.FIRST || 600); i++) { const v = await pics(); if (Object.values(v).filter(Boolean).length === N) break; await sleep(100); }
  console.log(String(JSON.stringify(await p.evaluate(() => ({ u: location.href, b: Boolean(window.__labBoard), d: window.__labBoard?.drawn() })))).slice(0, 600));
  console.log(`first pictures: ${((Date.now() - t0) / 1000).toFixed(1)} s for ${N}`);
  if (process.env.ZOOM) {
    // zoomed in on the first frame: its page loads live under the picture
    await p.evaluate((f) => window.__labBoard.look({ frame: f, fx: 400, fy: 300 }), process.env.FRAME || 'f0');
    await sleep(2500);
  }
  await sleep(1500);
  const time = async (what, save) => {
    const before = await pics();
    const liveV = () => p.evaluate(() => [...document.querySelectorAll('iframe.live'), ...[...document.querySelectorAll('*')].flatMap((n) => (n.shadowRoot ? [...n.shadowRoot.querySelectorAll('iframe.live')] : []))].map((f) => { try { return f.contentDocument?.querySelector('h1') ? getComputedStyle(f.contentDocument.body).backgroundColor + '|' + f.contentDocument.querySelector('h1').textContent : 'x'; } catch { return 'x'; } }));
    const liveBefore = process.env.ZOOM ? String(await liveV()) : '';
    const s = Date.now();
    save();
    const done = {};
    let live = null;
    for (let i = 0; i < 1200 && Object.keys(done).length < N; i++) {
      const v = await pics();
      for (const [id, pic] of Object.entries(v)) if (!done[id] && pic && pic !== before[id]) done[id] = Date.now() - s;
      if (process.env.ZOOM && live === null && (process.env.ONLY ? String(await liveV()) !== liveBefore : (await liveV()).some((c) => c.startsWith('rgb(255, 240, 240)')))) live = Date.now() - s;
      if (Object.keys(done).length && Date.now() - s - Math.max(...Object.values(done)) > 2500) break; // (nothing more for 2.5 s: the rest kept their pictures)
      await sleep(25);
    }
    const ts = Object.values(done).sort((a, b) => a - b);
    if (process.env.ONLY) return { first: ts[0], live };
    console.log(`${what}: ${ts.length} frames changed; first ${ts[0]} ms, median ${ts[Math.floor(ts.length / 2)]} ms, last ${ts.at(-1)} ms${process.env.ZOOM ? `; live page ${live} ms` : ''}`);
  };
  if (process.env.ONLY) {
    // One page saved REPS times (each a new word), the time till its new picture is drawn (and its live page, ZOOM=1).
    const q = (a, f) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))];
    const pics = [], lives = [];
    // Watched in the page each frame (the board's picture of f0, the live page's heading), on the same clock as the save.
    const timeIn = async (save, want) => {
      await p.evaluate((want) => {
        const live = () => [...document.querySelectorAll('iframe.live'), ...[...document.querySelectorAll('*')].flatMap((n) => (n.shadowRoot ? [...n.shadowRoot.querySelectorAll('iframe.live')] : []))].map((f) => { try { return f.contentDocument?.querySelector('h1')?.textContent || ''; } catch { return ''; } }).join();
        const pic = () => (window.__labBoard?.drawn().frames || []).find((f) => f.id === 'f0')?.pic;
        const w = (window.__t = { pic: pic(), live: live(), at: {} });
        const tick = () => {
          if (!w.at.pic && pic() !== w.pic) w.at.pic = Date.now();
          if (!w.at.live && live().includes(want)) w.at.live = Date.now();
          if (!w.at.pic || !w.at.live) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, want);
      const s = Date.now();
      save();
      for (let i = 0; i < 200; i++) { const at = await p.evaluate(() => window.__t.at); if (at.pic && (at.live || !process.env.ZOOM || i > 60)) return { first: at.pic - s, live: at.live ? at.live - s : null }; await sleep(50); }
      return {};
    };
    for (let i = 0; i < +(process.env.REPS || 10); i++) {
      const r = await timeIn(() => fs.writeFileSync(path.join(DIR, 'p0.html'), fs.readFileSync(path.join(DIR, 'p0.html'), 'utf8').replace(/<h1>[^<]*/, `<h1>Page zero ${i}.`)), `Page zero ${i}.`);
      if (r.first != null) pics.push(r.first);
      if (r.live != null) lives.push(r.live);
      await sleep(600);
    }
    console.log(`one page x${pics.length}: picture median ${q(pics, 0.5)} ms, p95 ${q(pics, 0.95)} ms${lives.length ? `; live page median ${q(lives, 0.5)} ms, p95 ${q(lives, 0.95)} ms` : ''}`);
    process.exit(0);
  }
  await time('stylesheet', () => fs.appendFileSync(path.join(DIR, 'site.css'), 'body{background:#fff0f0}\n'));
  await sleep(2000);
  await time('a stylesheet a quarter of them use', () => fs.appendFileSync(path.join(DIR, 'cards.css'), '.card{border-color:#c00}\n'));
  await sleep(2000);
  await time('one page', () => fs.writeFileSync(path.join(DIR, 'p3.html'), fs.readFileSync(path.join(DIR, 'p3.html'), 'utf8').replace('Page 3', 'Page three')));
} finally {
  await browser.close();
  lab.kill();
}
