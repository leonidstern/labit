// How long a frame of a board takes while it is panned and zoomed: ten pages in a grid, drawn on the board's canvas from
// the lab's screenshots of them (board/draw.ts, lib/shots.ts), with WebGPU and with the 2D canvas, with and without 40 pins.
// Chromium and WebKit, headless. Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: node bench/boardfps.mjs (needs playwright, and Chrome for the screenshots; NODE_PATH can point at a node_modules that
// has playwright). Chromium is Chrome itself where it is installed (its headless WebGPU has the GPU; Playwright's own has
// SwiftShader, which can't show a WebGPU canvas: the board draws in 2D there, and the row says so).
//   ENGINES=chromium,webkit   GPUS=webgpu,2d   RATES=1,4 (Chromium CPU throttle)   REPS=3   LABEL=after (the results file's suffix)
//   BOARDS=pins (the board with pins only)   RASTER=0 (no traced run)
//
// "work" is one frame of a camera move on the page's main thread: from the start of its animation frame to the first task
// after it, so script, style, layout, paint and commit. Only frames the camera changed in are counted. A 120 Hz screen
// leaves 8.3 ms. Headless draws at 60 Hz, which changes how often a frame comes, not what one costs. Chromium also gives
// the renderer's own split per camera frame ("other" is task time that is not script, style or layout: mostly paint and
// commit) and, in a pass of its own, the time the raster threads spent painting tiles, which the main thread never shows.
// WebKit's clock steps in whole ms, so read its mean, not its p50.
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
const RATES = (process.env.RATES || '1,4').split(',').map(Number);
const SIZE = { width: 1440, height: 900 };
const Z = 0.4; // where each run starts: the dots all there, six frames or so in view
const BUDGET = 8.3;
const GPUS = (process.env.GPUS || 'webgpu,2d').split(',');

// ---------- the lab: ten pages (two of them never still, as the page: on the board each is its picture) ----------
const DIR = tmp('labit-boardfps-');
const PORT = claimPort(12400, 30);
const B = `http://localhost:${PORT}`;
const words = 'comments on pages read by your agent as plain text frames on one canvas you pan and zoom'.split(' ');
const line = (n, len) => Array.from({ length: len }, (_, i) => words[(n * 7 + i * 3) % words.length]).join(' ');
const hue = (n) => (n * 47) % 360;
const page = (n) => {
  const moving = n === 2 ? '<div class="spin"></div>' : n === 7 ? '<div class="pulse">live</div>' : '';
  const section = (s) => `<h2>Part ${s} of page ${n}</h2><p>${line(n + s, 40)}</p><div class="row">${[0, 1, 2].map((i) => `<div class="card" style="background:linear-gradient(${s * 40 + i * 70}deg,hsl(${hue(n + i)} 70% 70%),hsl(${hue(n + s + i * 2)} 60% 45%))"><b>${line(i + s, 3)}</b><span>${line(n + i, 12)}</span></div>`).join('')}</div>`;
  return `<!doctype html><meta charset="utf-8"><title>Page ${n}</title><style>
body{margin:32px;font:15px/1.55 system-ui,sans-serif;color:#222;background:#fff}h1{font-size:40px;margin:0 0 8px}h2{margin:28px 0 8px}
.row{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.card{height:130px;border-radius:12px;padding:14px;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.14);display:flex;flex-direction:column;justify-content:space-between}
.hero{height:180px;border-radius:16px;background:radial-gradient(circle at 30% 30%,hsl(${hue(n)} 80% 75%),transparent 60%),linear-gradient(120deg,hsl(${hue(n + 3)} 60% 55%),hsl(${hue(n + 5)} 60% 35%))}
.spin{position:fixed;right:60px;top:60px;width:120px;height:120px;border-radius:24px;background:conic-gradient(red,yellow,lime,cyan,blue,red);animation:spin 2s linear infinite}
.pulse{position:fixed;right:60px;top:60px;padding:20px 30px;border-radius:40px;background:#1f7a4d;color:#fff;animation:pulse 1.2s ease-in-out infinite alternate}
@keyframes spin{to{transform:rotate(1turn)}}@keyframes pulse{from{opacity:.3;transform:scale(.9)}to{opacity:1;transform:scale(1.1)}}</style>
<h1>Page ${n}</h1><p>${line(n, 30)}</p><div class="hero"></div>${section(1)}${section(2)}${moving}`;
};
for (let n = 0; n < 10; n++) fs.writeFileSync(path.join(DIR, `p${n}.html`), page(n));
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT, flags: { board: true } }));

const frames = Array.from({ length: 10 }, (_, n) => ({ id: `f${n}`, src: `/p${n}`, w: 1280, h: 800, x: (n % 5) * 1400, y: Math.floor(n / 5) * 1500, auto: false }));
// The camera that has the grid's middle in the view's middle at zoom Z (the board page reads it from its address).
const start = `#${Math.round(SIZE.width / 2 / Z - (4 * 1400 + 1280) / 2)},${Math.round(SIZE.height / 2 / Z - 1500)},${Z}`;

async function seed() {
  const token = JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8')).token;
  const headers = { 'content-type': 'application/json', origin: B, 'x-lab-admin': token };
  for (const name of ['fps', 'fpsbare']) {
    const res = await fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers, body: JSON.stringify({ v: 1, rev: 0, frames }) });
    if (!res.ok) throw new Error(`board ${name}: ${res.status} ${await res.text()}`);
  }
  for (let i = 0; i < 40; i++) {
    const [f, k] = [i % 10, Math.floor(i / 10)];
    const anchor = { kind: 'board', board: 'fps', frame: `f${f}`, fx: 120 + k * 300, fy: 110 + ((i * 97) % 560), selector: '', x: 0, y: 0, docX: 0, docY: 0, width: SIZE.width, height: SIZE.height };
    const res = await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers, body: JSON.stringify({ page: '/_board/fps', name: 'bench', text: `pin ${i + 1}: ${line(i, 8)}`, anchor }) });
    if (!res.ok) throw new Error(`pin ${i}: ${res.status} ${await res.text()}`);
  }
}

// ---------- in the page ----------
const PROBE = `(() => {
  const ch = new MessageChannel();
  let t0 = 0, last = '', on = true, from = 0;
  const key = () => { const c = window.__labBoard.camera(); return c.x + ',' + c.y + ',' + c.z; };
  const rows = [];
  let seen = 0;
  last = key();
  ch.port1.onmessage = () => {
    const work = performance.now() - t0;
    const k = key();
    seen++;
    if (k !== last) rows.push(work);
    last = k;
  };
  const tick = () => { if (!on) return; t0 = performance.now(); ch.port2.postMessage(0); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__fps = () => { on = false; return { rows, seen }; };
})()`;

/** Sends a wheel event every 8 ms or so for ms, its deltas from at(share of the run done). */
async function wheels(p, ms, at) {
  const t0 = Date.now();
  let next = t0;
  const sent = [];
  for (let i = 0; i < ms / 8; i++) {
    const [dx, dy] = at(i / (ms / 8));
    sent.push(p.mouse.wheel(dx, dy)); // not waited for: the browser waits for a frame, and half the frames would have no move
    next += 8;
    await sleep(Math.max(0, next - Date.now()));
  }
  await Promise.all(sent);
}
const SCENARIOS = {
  // right, left past the start, right again: it ends where it began and never reaches the board's edge
  pan: (p) => wheels(p, 1500, (k) => (k < 0.25 || k >= 0.75 ? [5, 2] : [-5, -2])),
  // in (to about 1.4) and out again
  zoom: async (p) => {
    await p.keyboard.down('Control');
    await wheels(p, 1500, (k) => [0, k < 0.5 ? -1.5 : 1.5]);
    await p.keyboard.up('Control');
  },
};

const state = (p) => p.evaluate(() => {
  const view = document.querySelector('[data-lab-board-view]')?.shadowRoot;
  const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot;
  const pins = r ? [...r.querySelectorAll('button.pin')] : [];
  const d = window.__labBoard?.drawn();
  const f = d?.frames || [];
  return { pins: pins.length, held: pins.filter((q) => q.hasAttribute('part')).length, frames: f.length, ready: f.filter((x) => x.w).length, gpu: d?.gpu || '', iframes: view ? view.querySelectorAll('iframe').length : 0 };
});

async function open(p, name, gpu) {
  await p.goto('about:blank'); // a new document each time: only the address's # would not load it again
  await p.goto(`${B}/_lab/board/${name}${gpu === '2d' ? '?gpu=2d' : ''}${start}`);
  await p.waitForFunction(() => window.__labBoard && [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 15000 });
  await p.mouse.move(SIZE.width / 2 + 40, SIZE.height / 2 + 30);
  for (let i = 0; i < 160; i++) { // (the first look takes the pages' pictures)
    await sleep(250);
    const s = await state(p);
    if (s.ready === s.frames && s.frames > 2 && (name !== 'fps' || s.pins >= 40)) break;
  }
  await sleep(1500);
  return state(p);
}

const METRICS = ['ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration', 'TaskDuration'];
const metrics = async (cdp) => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));

const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const f1 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(1));
const f2 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(2));

const rows = [];
const notes = [];
async function runEngine(eng) {
  const chrome = eng === 'chromium' && process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app');
  const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu'], ...(chrome && { channel: 'chrome' }) } : {});
  try {
    const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { try { localStorage.setItem('lab-name', 'bench'); localStorage.setItem('lab-on', '1'); } catch {} }); // (about:blank has none)
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    const cdp = eng === 'chromium' ? await ctx.newCDPSession(p) : null;
    await cdp?.send('Performance.enable');
    for (const rate of cdp ? RATES : [1]) {
      for (const gpu of GPUS) for (const [name, label] of [['fps', 'pins'], ['fpsbare', 'no pins']].filter(([, l]) => !process.env.BOARDS || process.env.BOARDS.split(',').includes(l))) {
        await cdp?.send('Emulation.setCPUThrottlingRate', { rate: 1 }); // loading is not measured
        const s = await open(p, name, gpu);
        const note = `${eng} ${gpu} ${label}: drawn with ${s.gpu || 'nothing'}, ${s.pins} pins (${s.held} held by the browser, the rest placed by script), ${s.ready}/${s.frames} pictures drawn, ${s.iframes} iframes`;
        if (!notes.includes(note)) notes.push(note);
        await cdp?.send('Emulation.setCPUThrottlingRate', { rate });
        for (const [scenario, run] of Object.entries(SCENARIOS)) {
          const work = [];
          const sum = Object.fromEntries(METRICS.map((m) => [m, 0]));
          for (let rep = 0; rep < REPS; rep++) {
            await p.evaluate(PROBE);
            const m0 = cdp && (await metrics(cdp));
            await run(p);
            await sleep(100);
            if (process.env.DEBUG) console.log('camera', await p.evaluate(() => window.__labBoard.camera()));
            const got = await p.evaluate(() => window.__fps());
            const m1 = cdp && (await metrics(cdp));
            if (cdp) for (const m of METRICS) sum[m] += (m1[m] - m0[m]) * 1000;
            work.push(...got.rows);
            await sleep(700); // rested: the frames woken and the layer let go
          }
          // Raster and paint, traced in a run of its own: tracing slows what it watches.
          let raster;
          if (cdp && process.env.RASTER !== '0') {
            await p.evaluate(PROBE);
            await browser.startTracing(p, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] });
            await run(p);
            const traced = (await p.evaluate(() => window.__fps())).rows.length;
            const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
            raster = events.filter((e) => e.name === 'RasterTask' && e.ph === 'X').reduce((n, e) => n + (e.dur || 0), 0) / 1000 / (traced || 1);
            await sleep(700);
          }
          const sorted = [...work].sort((a, b) => a - b);
          const n = work.length || 1;
          const row = { eng, gpu: s.gpu, rate, pins: label, scenario, frames: work.length, mean: work.reduce((a, b) => a + b, 0) / n, p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), max: sorted.at(-1), over: (100 * work.filter((w) => w > BUDGET).length) / n };
          if (cdp) {
            row.script = sum.ScriptDuration / n;
            row.style = sum.RecalcStyleDuration / n;
            row.layout = sum.LayoutDuration / n;
            row.task = sum.TaskDuration / n;
            row.other = row.task - row.script - row.style - row.layout;
            row.raster = raster;
          }
          rows.push(row);
          console.log(`${eng} ${s.gpu} ${rate}x ${label} ${scenario}: ${work.length} frames, p50 ${f1(row.p50)} ms, p95 ${f1(row.p95)} ms`);
        }
      }
    }
    await ctx.close();
  } finally {
    await browser.close();
  }
}

const server = startLab(DIR, labEnv({ LABIT_CHROME: undefined }), { stdio: 'ignore' }); // (the screenshots need Chrome)
try {
  await labUp(B);
  await seed();
  for (const eng of engines('chromium,webkit')) await runEngine(eng);
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}

const cols = [['engine', (r) => r.eng, 8], ['draw', (r) => r.gpu, 6], ['cpu', (r) => `${r.rate}x`, 3], ['pins', (r) => r.pins, 7], ['move', (r) => r.scenario, 5], ['frames', (r) => String(r.frames), 6], ['mean', (r) => f2(r.mean), 6], ['p50', (r) => f1(r.p50), 6], ['p95', (r) => f1(r.p95), 6], ['max', (r) => f1(r.max), 6], ['>8.3ms', (r) => `${f1(r.over)}%`, 6], ['script', (r) => f2(r.script), 6], ['style', (r) => f2(r.style), 6], ['layout', (r) => f2(r.layout), 6], ['other', (r) => f2(r.other), 6], ['task', (r) => f2(r.task), 6], ['raster', (r) => f2(r.raster), 6]];
const table = [cols.map(([h, , w]) => h.padEnd(w)).join('  '), ...rows.map((r) => cols.map(([, get, w]) => get(r).padEnd(w)).join('  '))].map((l) => l.trimEnd()).join('\n');
let commit = '';
try {
  commit = execSync('git log -1 --format=%h\\ %s', { cwd: HERE, encoding: 'utf8' }).trim();
  if (execSync('git status --porcelain -- ../src', { cwd: HERE, encoding: 'utf8' }).trim()) commit += ' + uncommitted changes in src';
} catch {}
const date = new Date().toLocaleDateString('sv'); // yyyy-mm-dd, this computer's day
const out = `board frame times, ${date}
code: ${commit}
machine: ${os.cpus()[0].model}, ${os.cpus().length} cores, load ${os.loadavg().map((n) => n.toFixed(1)).join(' ')}; window ${SIZE.width}×${SIZE.height} at 2x, headless; ${REPS} runs of 1.5 s each, pooled
ms per frame in which the camera moved. script … task: Chromium's renderer main thread per such frame; raster: its raster threads.

${table}

${notes.join('\n')}
`;
console.log(`\n${out}`);
fs.writeFileSync(path.join(HERE, 'results', `boardfps-${date}${process.env.LABEL ? `-${process.env.LABEL}` : ''}.txt`), out);
