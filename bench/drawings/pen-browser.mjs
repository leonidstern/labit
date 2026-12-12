// The pen's code in a real browser (Chromium, one page of a lab on a temp folder): trusted mouse moves are sent through the
// devtools protocol, four to a frame, so the browser folds them into one move with getCoalescedEvents, as it does for a
// pen's 240 a second; a scribble and a circle are drawn (hold D, drag), and what the lab saved is read back: how many
// coalesced places each move had, the points the drawing kept, its bytes.
//   node bench/drawings/pen-browser.mjs [repo root to run, default this one]   (build it first: npm run build)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..'));
const require = createRequire(import.meta.url);
let pw;
try { pw = require('playwright'); } catch { pw = require('playwright-core'); }
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'labit-penbrowser-'));
const PORT = 4400 + Math.floor(Math.random() * 90);
fs.writeFileSync(path.join(DIR, 'p.html'), '<!doctype html><meta charset="utf-8"><title>P</title><body style="height:1500px"><h1>A page to draw on</h1><p>Some words.</p>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'labit-penbrowser-home-'));
const lab = spawn('node', [path.join(ROOT, 'local.mjs'), '.', '--port', String(PORT), '--no-open', '--new'], { cwd: DIR, stdio: 'ignore', env: { ...process.env, LABIT_HOME: home, XDG_CONFIG_HOME: home, LABIT_EXIT_WITH_PARENT: '1' } });
process.on('exit', () => lab.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${PORT}/p`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await pw.chromium.launch();
const out = {};
try {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
  await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'bench'); localStorage.setItem('lab-on', '1'); });
  const p = await ctx.newPage();
  await p.goto(`http://localhost:${PORT}/p`);
  await p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 10000 });
  await new Promise((r) => setTimeout(r, 800));
  await p.evaluate(() => {
    window.__moves = [];
    document.addEventListener('pointermove', (e) => window.__moves.push({ t: e.timeStamp, x: e.pageX, y: e.pageY, co: e.getCoalescedEvents().map((m) => [m.timeStamp, m.pageX, m.pageY]), pr: e.getPredictedEvents().map((m) => [m.timeStamp, m.pageX, m.pageY]) }), true);
  });
  const cdp = await ctx.newCDPSession(p);
  const base = Date.now() / 1000;
  const t0 = performance.now();
  const send = (type, x, y, at = (performance.now() - t0) / 1000) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse', timestamp: base + at });
  const shapes = {
    scribble: (t) => [200 + 120 * t + 20 * Math.sin(2 * Math.PI * 3 * t), 300 + 60 * Math.sin(2 * Math.PI * 7 * t)],
    circle: (t) => [500 + 70 * Math.cos(2 * Math.PI * 2.5 * t), 350 + 70 * Math.sin(2 * Math.PI * 2.5 * t)],
  };
  const durations = { scribble: 1.2, circle: 0.8 };
  for (const [name, at] of Object.entries(shapes)) {
    await p.evaluate(() => (window.__moves = []));
    await p.keyboard.down('d');
    const [x0, y0] = at(0);
    await send('mouseMoved', x0, y0);
    await send('mousePressed', x0, y0);
    const T = durations[name];
    // The hand moves in real time: a frame's four places (a pen's 240 a second) are sent together, stamped with the times
    // the hand was there, and the browser takes them as one move holding the four.
    const start = performance.now();
    const t00 = (start - t0) / 1000;
    for (let f = 1; f / 60 <= T; f++) {
      const batch = [];
      for (let k = 1; k <= 4; k++) { const h = (f - 1) / 60 + k / 240; const [x, y] = at(h); batch.push(send('mouseMoved', Math.round(x), Math.round(y), t00 + h)); }
      await Promise.all(batch);
      await new Promise((r) => setTimeout(r, Math.max(0, start + (f * 1000) / 60 - performance.now())));
    }
    const [x1, y1] = at(T);
    await new Promise((r) => setTimeout(r, 20));
    await send('mouseReleased', Math.round(x1), Math.round(y1));
    await new Promise((r) => setTimeout(r, 1500));
    await p.keyboard.up('d');
    await new Promise((r) => setTimeout(r, 1500));
    const moves = await p.evaluate(() => window.__moves);
    const res = await (await fetch(`http://localhost:${PORT}/_lab/api/comments?page=/p`)).json();
    const list = (res.comments || res).filter((c) => c.anchor?.ink);
    const ink = list.at(-1)?.anchor.ink;
    // The browser's own prediction, against where the hand really got to at that time (the real places, joined by lines).
    const real = moves.flatMap((m) => m.co).sort((a, b) => a[0] - b[0]);
    const where = (t) => {
      if (t > real.at(-1)[0]) return null;
      let i = real.findIndex((r) => r[0] >= t);
      if (i < 1) return null;
      const [a, b] = [real[i - 1], real[i]];
      const u = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
    };
    // How far from the hand's place at that time, and from its path, is the line's end with a tail drawn: none, half of the
    // way to the browser's place, all of the way.
    const toPath = ([x, y]) => { let best = Infinity; for (let i = 1; i < real.length; i++) { const [a, b] = [real[i - 1], real[i]]; const dx = b[1] - a[1]; const dy = b[2] - a[2]; const l = dx * dx + dy * dy; const u = l ? Math.max(0, Math.min(1, ((x - a[1]) * dx + (y - a[2]) * dy) / l)) : 0; best = Math.min(best, Math.hypot(x - a[1] - u * dx, y - a[2] - u * dy)); } return best; };
    const errs = { 'no tail': [], 'half tail': [], 'whole tail': [], 'half tail, off the path': [], 'whole tail, off the path': [] };
    for (const m of moves) {
      const last = m.pr.at(-1);
      if (!last) continue;
      const w = where(last[0]);
      if (!w) continue;
      for (const [name, f] of [['no tail', 0], ['half tail', 0.5], ['whole tail', 1]]) {
        const q = [m.x + (last[1] - m.x) * f, m.y + (last[2] - m.y) * f];
        errs[name].push(Math.hypot(w[0] - q[0], w[1] - q[1]));
        if (f) errs[`${name}, off the path`].push(toPath(q));
      }
    }
    const pct = (a, q) => (a.length ? Math.round([...a].sort((x, y) => x - y)[Math.floor(a.length * q)] * 10) / 10 : null);
    out[name] = {
      moves: moves.length,
      coalescedPerMove: Math.round((moves.reduce((n, m) => n + m.co.length, 0) / moves.length) * 10) / 10,
      predictedPerMove: Math.round((moves.reduce((n, m) => n + m.pr.length, 0) / moves.length) * 10) / 10,
      predictedAheadMs: [...new Set(moves.flatMap((m) => m.pr.map(([t]) => Math.round(t - m.t))))].sort((a, b) => a - b),
      predictionErrorPx: Object.fromEntries(Object.entries(errs).map(([k, a]) => [k, { n: a.length, median: pct(a, 0.5), p95: pct(a, 0.95) }])),
      pointsKept: ink ? ink.pts[0].length / 2 : null,
      inkBytes: ink ? JSON.stringify(ink).length : null,
      drawings: list.length,
    };
  }
} finally {
  await browser.close();
  lab.kill();
  console.log(JSON.stringify(out, null, 1));
}
