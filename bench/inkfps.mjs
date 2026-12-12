// What drawings on a board cost: N hand-drawn strokes (one drawing each, as the pen saves them) put on a board of ten frames,
// then panned and zoomed, and one more added. Chromium only (Chrome itself where it is installed: its headless WebGPU has the
// GPU). Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: node bench/inkfps.mjs (needs playwright; NODE_PATH can point at a node_modules that has it)
//   INK=1000,10000 (strokes to put on the board)   ADD=0 (not the add-one-stroke part)   ORDER=frame (strokes saved frame by frame, not spread over all ten)   REPS=2   LABEL=after (the results file's suffix)   GPU=2d (the canvas)
//
// "work" is one frame of a camera move on the page's main thread (as boardfps.mjs). "gpu" is how long the GPU took over the
// board's draw: from the queue's submit till its work is done (an empty submit costs 'idle' ms and is not taken off), per
// camera frame. "calls" are the WebGPU calls the page made per camera frame. "load" is the time from the page's address to
// the strokes' pieces being on the GPU; "add" the main thread's time, and the bytes written, when one stroke was added.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { claimPort } from '../test/browser/port.mjs';
import { playwright, tmp, labEnv, startLab, labUp, stopLab, sleep } from '../test/browser/harness.mjs';

const pw = playwright();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPS = Number(process.env.REPS || 2);
const COUNTS = (process.env.INK || '1000,10000').split(',').map(Number);
const SIZE = { width: 1440, height: 900 };
const Z = 0.4;
const GPU = process.env.GPU || 'webgpu';
const PORT = claimPort(12500, 30);
const B = `http://localhost:${PORT}`;

// ---------- the lab: ten plain pages on a board, with the strokes ----------
let seed = 12345;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const page = (n) => `<!doctype html><meta charset="utf-8"><title>Page ${n}</title><body style="margin:32px;font:18px system-ui;background:hsl(${n * 36} 40% 96%)"><h1>Page ${n}</h1><p>${'words on a page '.repeat(40)}</p>`;
const frames = Array.from({ length: 10 }, (_, n) => ({ id: `f${n}`, src: `/p${n}`, w: 1280, h: 800, x: (n % 5) * 1400, y: Math.floor(n / 5) * 1500, auto: false }));
const start = `#${Math.round(SIZE.width / 2 / Z - (4 * 1400 + 1280) / 2)},${Math.round(SIZE.height / 2 / Z - 1500)},${Z}`;
// A stroke as a pen leaves it: 30–90 points, a turning heading, a width that swells (tenths of a px, as the lab keeps it).
function stroke() {
  const m = 30 + Math.floor(rnd() * 60);
  let [x, y, h] = [100 + rnd() * 800, 100 + rnd() * 800, rnd() * 6.28];
  const pts = [];
  const w = [];
  for (let i = 0; i < m; i++) {
    pts.push(Math.round(Math.max(0, Math.min(1000, x)) * 10) / 10, Math.round(Math.max(0, Math.min(1000, y)) * 10) / 10);
    w.push(Math.round(20 + 25 * Math.abs(Math.sin(i / 9 + h))));
    h += (rnd() - 0.5) * 0.7;
    x += Math.cos(h) * (8 + rnd() * 14);
    y += Math.sin(h) * (8 + rnd() * 14);
  }
  return { pts: [pts], w: [w] };
}
const anchor = (k, f = k % 10) => {
  const zw = 0.04 + rnd() * 0.1;
  const zh = zw * 1.3;
  const fx = Math.round(rnd() * (1 - zw) * 1280);
  const fy = Math.round(rnd() * (1 - zh) * 800);
  const s = stroke();
  const fr = frames[f];
  return { selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1200, height: 800, kind: 'board', board: 'ink', frame: `f${f}`, page: `/p${f}`, fx, fy, fw: 1280, fh: 800, zw, zh, pinX: 1, pinY: 1, docW: Math.round(zw * 1280), docH: Math.round(zh * 800), bx: fr.x + fx, by: fr.y + fy, ink: { mark: 'scribble', ...s, whole: true } };
};
let DIR = '';
const token = () => JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8')).token;
const headers = () => ({ 'content-type': 'application/json', origin: B, 'x-lab-admin': token() });
const post = (a) => fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: headers(), body: JSON.stringify({ page: '/_board/ink', name: 'bench', text: 'scribble', anchor: a }) });
// A lab folder with the board and n strokes: written straight into the lab's store (10,000 posts rewrite its file each time).
function folder(n) {
  seed = 12345;
  DIR = tmp('labit-inkfps-');
  for (let k = 0; k < 10; k++) fs.writeFileSync(path.join(DIR, `p${k}.html`), page(k));
  fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT, flags: { board: true } }));
  fs.mkdirSync(path.join(DIR, '.lab/comments'), { recursive: true });
  const comments = {};
  for (let k = 0; k < n; k++) {
    const id = `b${String(k).padStart(11, '0')}`;
    comments[id] = { v: 2, id, parent: null, name: 'bench', text: 'scribble', createdAt: new Date(1.78e12 + k * 1000).toISOString(), resolved: false, anchor: anchor(k, process.env.ORDER === 'frame' ? Math.floor((k * 10) / n) : k % 10), from: 'this computer', num: k + 1 };
  }
  fs.writeFileSync(path.join(DIR, '.lab/comments/_5fboard_2fink.json'), JSON.stringify({ v: 2, page: '/_board/ink', comments }));
}

// ---------- in the page: the WebGPU calls counted, the GPU's time over the board's draw ----------
const SPY = `(() => {
  const S = (window.__spy = { calls: {}, bytes: 0, gpu: [], big: [], on: false });
  const n = (k) => { if (S.on) S.calls[k] = (S.calls[k] || 0) + 1; };
  const wrap = (proto, name, f) => { const o = proto[name]; proto[name] = function (...a) { return f.call(this, o, a); }; };
  if (!window.GPUQueue) return;
  // The GPU's own clock over each render pass of a frame (timestamp queries), the pass that draws the strokes told by its draw of many instances.
  const raw = { createBuffer: GPUDevice.prototype.createBuffer, createQuerySet: GPUDevice.prototype.createQuerySet };
  const encs = new WeakMap(); const infos = new WeakMap(); S.ts = []; S.pend = [];
  wrap(GPUAdapter.prototype, 'requestDevice', function (o, a) { const d = a[0] || {}; const f = [...(d.requiredFeatures || [])]; if (this.features.has('timestamp-query') && !f.includes('timestamp-query')) f.push('timestamp-query'); a[0] = { ...d, requiredFeatures: f }; return o.apply(this, a); });
  wrap(GPUDevice.prototype, 'createCommandEncoder', function (o, a) { n('createCommandEncoder'); const e = o.apply(this, a); encs.set(e, { dev: this, passes: [], qs: null }); return e; });
  wrap(GPUCommandEncoder.prototype, 'beginRenderPass', function (o, a) {
    const st = encs.get(this);
    if (!S.on || !st || !st.dev.features.has('timestamp-query') || st.passes.length >= 4) return o.apply(this, a);
    st.qs ||= raw.createQuerySet.call(st.dev, { type: 'timestamp', count: 8 });
    const idx = st.passes.length * 2;
    const pass = o.call(this, { ...a[0], timestampWrites: { querySet: st.qs, beginningOfPassWriteIndex: idx, endOfPassWriteIndex: idx + 1 } });
    const info = { idx, ink: false }; st.passes.push(info); infos.set(pass, info);
    return pass;
  });
  wrap(GPUCommandEncoder.prototype, 'finish', function (o, a) {
    const st = encs.get(this);
    if (st?.qs && st.passes.length) {
      const buf = raw.createBuffer.call(st.dev, { size: 64, usage: 0x200 | 0x4 });
      const rb = raw.createBuffer.call(st.dev, { size: 64, usage: 0x1 | 0x8 });
      this.resolveQuerySet(st.qs, 0, st.passes.length * 2, buf, 0);
      this.copyBufferToBuffer(buf, 0, rb, 0, 64);
      S.pend.push({ rb, passes: st.passes, qs: st.qs, buf });
    }
    return o.apply(this, a);
  });
  wrap(GPUQueue.prototype, 'writeBuffer', function (o, a) {
    const b = a[3] === undefined ? a[2].byteLength : a[3] * (a[2].BYTES_PER_ELEMENT || 1);
    n('writeBuffer'); if (S.on) S.bytes += b;
    const t = performance.now(); const r = o.apply(this, a);
    if (b > 100000) S.big.push([performance.now(), b, performance.now() - t]);
    return r;
  });
  wrap(GPUQueue.prototype, 'writeTexture', function (o, a) { n('writeTexture'); return o.apply(this, a); });
  wrap(GPUQueue.prototype, 'submit', function (o, a) {
    const t = performance.now(); const r = o.apply(this, a); n('submit');
    if (S.on) this.onSubmittedWorkDone().then(() => S.gpu.push(performance.now() - t));
    for (const q of S.pend.splice(0)) q.rb.mapAsync(1).then(() => { const v = new BigInt64Array(q.rb.getMappedRange().slice(0)); q.rb.unmap(); const ps = q.passes.map((p) => ({ ink: p.ink, ms: Number(v[p.idx + 1] - v[p.idx]) / 1e6 })); S.ts.push(ps); q.rb.destroy(); q.buf.destroy(); q.qs.destroy(); }).catch(() => {});
    return r;
  });
  for (const k of ['createBindGroup', 'createBuffer', 'createTexture', 'createRenderPipeline', 'createShaderModule', 'createCommandEncoder']) wrap(GPUDevice.prototype, k, function (o, a) { n(k); return o.apply(this, a); });
  for (const k of ['draw', 'setBindGroup', 'setPipeline']) wrap(GPURenderPassEncoder.prototype, k, function (o, a) { n(k); if (k === 'draw' && a[1] >= 500) { const inf = infos.get(this); if (inf) inf.ink = true; n('inkdraw'); if (S.on) S.inst = (S.inst || 0) + a[1]; } return o.apply(this, a); });
})()`;
const PROBE = `(() => {
  const ch = new MessageChannel();
  let t0 = 0, last = '', on = true;
  const key = () => { const c = window.__labBoard.camera(); return c.x + ',' + c.y + ',' + c.z; };
  const rows = [];
  last = key();
  ch.port1.onmessage = () => { const work = performance.now() - t0; const k = key(); if (k !== last) rows.push(work); last = k; };
  const tick = () => { if (!on) return; t0 = performance.now(); ch.port2.postMessage(0); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  window.__fps = () => { on = false; return { rows }; };
})()`;
async function wheels(p, ms, at) {
  const t0 = Date.now();
  let next = t0;
  const sent = [];
  for (let i = 0; i < ms / 8; i++) {
    const [dx, dy] = at(i / (ms / 8));
    sent.push(p.mouse.wheel(dx, dy));
    next += 8;
    await sleep(Math.max(0, next - Date.now()));
  }
  await Promise.all(sent);
}
const SCENARIOS = {
  pan: (p) => wheels(p, 1500, (k) => (k < 0.25 || k >= 0.75 ? [5, 2] : [-5, -2])),
  // in (to about 1.4: most strokes are off the screen) and out again
  zoom: async (p) => {
    await p.keyboard.down('Control');
    await wheels(p, 1500, (k) => [0, k < 0.5 ? -1.5 : 1.5]);
    await p.keyboard.up('Control');
  },
};
// A pan with the board zoomed in about 3x first (most strokes off the screen): the in-zoom is not measured. Last, it stays in.
const IN = async (p) => {
  await p.keyboard.down('Control');
  await wheels(p, 1000, () => [0, -2]);
  await p.keyboard.up('Control');
  await sleep(600);
};
const PREP = { 'pan in': IN };
SCENARIOS['pan in'] = SCENARIOS.pan;
const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? NaN;
const f1 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(1));
const f2 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(2));
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

const rows = [];
const adds = [];
const notes = [];
const chrome = process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app');
let browser;
try {
  browser = await pw.chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'], ...(chrome && { channel: 'chrome' }) });
  for (const count of COUNTS) {
    folder(count);
    const have = count;
    const server = startLab(DIR, labEnv({ LABIT_CHROME: undefined }), { stdio: 'ignore' });
    try {
    await labUp(B);
    {
      const res = await fetch(`${B}/_lab/api/board?name=ink`, { method: 'PUT', headers: headers(), body: JSON.stringify({ v: 1, rev: 0, frames }) });
      if (!res.ok) throw new Error(`board: ${res.status}`);
    }
    const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { try { localStorage.setItem('lab-name', 'bench'); localStorage.setItem('lab-on', '1'); } catch {} });
    await ctx.addInitScript(SPY);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Performance.enable');
    const t0 = Date.now();
    await p.goto(`${B}/_lab/board/ink${GPU === '2d' ? '?gpu=2d' : ''}${start}`);
    await p.waitForFunction(() => window.__labBoard && [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 30000 });
    await p.mouse.move(SIZE.width / 2 + 40, SIZE.height / 2 + 30);
    let shown = 0;
    for (let i = 0; i < 240; i++) {
      await sleep(250);
      const s = await p.evaluate(() => { const d = window.__labBoard.drawn(); return { ready: d.frames.filter((x) => x.w).length, frames: d.frames.length, inks: d.inks.length, gpu: d.gpu }; });
      shown = s.inks;
      if (s.ready === s.frames && s.frames > 2 && (count === 0 || s.inks > 0)) { notes.push(`${count} strokes: drawn with ${s.gpu}, ${s.inks} on the screen at the start, ${s.frames} frames`); break; }
    }
    await sleep(2000);
    const load = await p.evaluate(() => { const b = window.__spy.big; return b.length ? { at: b[0][0], ms: b.reduce((n, x) => n + x[2], 0), mb: b.reduce((n, x) => n + x[1], 0) / 1048576 } : null; });
    const loadMs = load ? load.at - 0 : NaN; // (performance.now() of the page: since its start)
    // Idle cost of a submit: one frame with the camera still (the board draws on a nudge only), taken as 'idle'.
    for (const [scenario, run] of Object.entries(SCENARIOS)) {
      if (PREP[scenario]) await PREP[scenario](p);
      const work = [];
      const gpu = [];
      const inkPass = [];
      const framePass = [];
      const sum = { script: 0, task: 0 };
      const calls = {};
      let bytes = 0;
      let spyInst = 0;
      let rest = 0;
      let nf = 0;
      for (let rep = 0; rep < REPS; rep++) {
        await p.evaluate(PROBE);
        await p.evaluate(() => { const s = window.__spy; s.calls = {}; s.bytes = 0; s.gpu = []; s.ts = []; s.inst = 0; s.on = true; });
        const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
        await run(p);
        await sleep(150);
        const got = await p.evaluate(() => window.__fps());
        const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
        const spy = await p.evaluate(() => { const s = window.__spy; s.on = false; return { calls: s.calls, bytes: s.bytes, gpu: s.gpu, ts: s.ts, inst: s.inst || 0 }; });
        sum.script += (m1.ScriptDuration - m0.ScriptDuration) * 1000;
        sum.task += (m1.TaskDuration - m0.TaskDuration) * 1000;
        work.push(...got.rows);
        nf += got.rows.length;
        gpu.push(...spy.gpu);
        for (const ps of spy.ts) { const i = ps.filter((x) => x.ink).reduce((q, x) => q + x.ms, 0); inkPass.push(i); framePass.push(ps.reduce((q, x) => q + x.ms, 0)); }
        bytes += spy.bytes;
        spyInst += spy.inst;
        for (const [k, v] of Object.entries(spy.calls)) calls[k] = (calls[k] || 0) + v;
        const r0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
        await sleep(700); // (rested: a 2D canvas draws the strokes again once the camera stops)
        const r1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
        rest += (r1.TaskDuration - r0.TaskDuration) * 1000;
      }
      const sorted = [...work].sort((a, b) => a - b);
      const gs = [...gpu].sort((a, b) => a - b);
      const per = (k) => (calls[k] || 0) / (nf || 1);
      rows.push({ rest: rest / REPS, count, scenario, frames: nf, mean: mean(work), p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), max: sorted.at(-1), script: sum.script / (nf || 1), task: sum.task / (nf || 1), gpuMean: mean(gpu), inkP50: pct([...inkPass].sort((a, b) => a - b), 0.5), inkP95: pct([...inkPass].sort((a, b) => a - b), 0.95), passP50: pct([...framePass].sort((a, b) => a - b), 0.5), gpuP50: pct(gs, 0.5), gpuP95: pct(gs, 0.95), kb: bytes / 1024 / (nf || 1), wb: per('writeBuffer'), bg: per('createBindGroup'), buf: per('createBuffer'), tex: per('createTexture'), draws: per('draw'), ink: per('inkdraw'), inst: spyInst / (nf || 1), submits: per('submit') });
      console.log(`${count} ${scenario}: ${nf} frames, work p50 ${f1(pct(sorted, 0.5))} p95 ${f1(pct(sorted, 0.95))} ms, gpu p50 ${f1(pct(gs, 0.5))} p95 ${f1(pct(gs, 0.95))} ms`);
    }
    // One stroke added to the board while it is open: what the page writes to the GPU, and how long its main thread takes.
    for (let i = 0; i < (process.env.ADD === '0' ? 0 : 3); i++) {
      await p.evaluate(() => { const s = window.__spy; s.big = []; s.calls = {}; s.bytes = 0; s.on = true; window.__lt = []; try { new PerformanceObserver((l) => window.__lt.push(...l.getEntries().map((e) => e.duration))).observe({ entryTypes: ['longtask'] }); } catch {} });
      const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      const r = await post(anchor(have + i));
      if (!r.ok) throw new Error('add: ' + r.status);
      await sleep(2500);
      const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      const a = await p.evaluate(() => { const s = window.__spy; s.on = false; return { big: s.big, kb: s.bytes / 1024, calls: s.calls, lt: window.__lt }; });
      adds.push({ count, task: (m1.TaskDuration - m0.TaskDuration) * 1000, script: (m1.ScriptDuration - m0.ScriptDuration) * 1000, kb: a.kb, wb: a.calls.writeBuffer || 0, buf: a.calls.createBuffer || 0, bigMs: a.big.reduce((n, x) => n + x[2], 0), lt: a.lt.reduce((n, x) => Math.max(n, x), 0) });
    }
    if (rows.length) rows.at(-1).load = loadMs;
    notes.push(`${count} strokes: the pieces went to the GPU ${f1(loadMs)} ms after the page began (${load ? f1(load.mb) : '-'} MB written in ${load ? f1(load.ms) : '-'} ms of calls)`);
    await ctx.close();
    } finally {
      await stopLab(server);
      fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
    }
  }
} finally {
  await browser?.close();
}

const cols = [['strokes', (r) => String(r.count), 7], ['move', (r) => r.scenario, 5], ['frames', (r) => String(r.frames), 6], ['work p50', (r) => f2(r.p50), 8], ['p95', (r) => f2(r.p95), 6], ['max', (r) => f1(r.max), 6], ['script', (r) => f2(r.script), 6], ['task', (r) => f2(r.task), 6], ['ink pass p50', (r) => f2(r.inkP50), 12], ['ink p95', (r) => f2(r.inkP95), 7], ['passes p50', (r) => f2(r.passP50), 10], ['rest ms', (r) => f1(r.rest), 7], ['gpu p50', (r) => f2(r.gpuP50), 7], ['gpu p95', (r) => f2(r.gpuP95), 7], ['gpu mean', (r) => f2(r.gpuMean), 8], ['KB/frame', (r) => f1(r.kb), 8], ['writes', (r) => f1(r.wb), 6], ['bindgrp', (r) => f2(r.bg), 7], ['draws', (r) => f1(r.draws), 6], ['ink draws', (r) => f1(r.ink), 9], ['instances', (r) => String(Math.round(r.inst)), 9]];
const table = [cols.map(([h, , w]) => h.padEnd(w)).join('  '), ...rows.map((r) => cols.map(([, get, w]) => get(r).padEnd(w)).join('  '))].map((l) => l.trimEnd()).join('\n');
const addTable = ['strokes  main task ms  script ms  KB written  writes  new buffers  big write ms  longest task ms', ...adds.map((a) => `${String(a.count).padEnd(7)}  ${f1(a.task).padEnd(12)}  ${f1(a.script).padEnd(9)}  ${f1(a.kb).padEnd(10)}  ${String(a.wb).padEnd(6)}  ${String(a.buf).padEnd(11)}  ${f2(a.bigMs).padEnd(12)}  ${f1(a.lt)}`)].join('\n');
let commit = '';
try {
  commit = execSync('git log -1 --format=%h\\ %s', { cwd: HERE, encoding: 'utf8' }).trim();
  if (execSync('git status --porcelain -- ../src', { cwd: HERE, encoding: 'utf8' }).trim()) commit += ' + uncommitted changes in src';
} catch {}
const date = new Date().toLocaleDateString('sv');
const out = `drawings on a board, ${date}
code: ${commit}
machine: ${os.cpus()[0].model}, ${os.cpus().length} cores, load ${os.loadavg().map((n) => n.toFixed(1)).join(' ')}; window ${SIZE.width}×${SIZE.height} at 2x, headless Chromium (${GPU}); ${REPS} runs of 1.5 s each, pooled
work/script/task: main thread ms per frame in which the camera moved; gpu: ms from the queue's submit till its work is done, per frame.

${table}

One stroke added to the open board:
${addTable}

${notes.join('\n')}
`;
console.log(`\n${out}`);
fs.mkdirSync(path.join(HERE, 'results'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'results', `inkfps-${date}${process.env.LABEL ? `-${process.env.LABEL}` : ''}.txt`), out);
