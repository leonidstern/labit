// node flow-profile.mjs <file.lay> --board <url> [--frame a] [--out dir] [--at 0.1,0.25,0.45,0.7]
// A flow's whole profile, every step written down: the machine and browser it ran on, the time lay takes to make the
// board's file and the HTML twin, the time the board takes to read it, put it on the GPU and draw its words, frame gaps
// over one loop and what the moves cost a frame, and each step of the flow on the board beside the twin at the same instant
// (screenshots and how many pixels match). Writes <out>/profile.json, <out>/profile.html and <out>/frames/.
// --board: a labit board whose frame (--frame, a) plays this flow's .flow.html (the GPU drawer of labit's lay-gpu branch);
// it reads the board's own clock back (window.__animT), so the twin is seeked to the time the board drew.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { flowOf, boardSvg, twinHtml } from './flow.mjs';

const { chromium } = await import('playwright-core').catch(() => import('playwright')).catch(() => { throw new Error('lay: needs playwright-core or playwright (npm i -D playwright-core)'); });
const here = path.dirname(new URL(import.meta.url).pathname);
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const boardUrl = opt('board');
if (!file || !boardUrl) throw new Error('node flow-profile.mjs <file.lay> --board <url of a labit board playing its .flow.html> [--frame a] [--out dir]');
const FRAME = opt('frame', 'a');
const AT = opt('at', '0.1,0.25,0.45,0.7').split(',').map(Number);
const name = path.basename(file, '.lay');
const dest = path.resolve(opt('out', path.join(path.dirname(file), `${name}.profile`)));
// (written in a folder of its own beside it, then put in its place at once: a lab serving the folder takes a page's picture
// again for each file written in it, and a board open on another device then got a new picture every second through the
// run, Leo's Safari nearly hung, 12 Dec)
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'lay-profile-'));
fs.mkdirSync(path.join(out, 'frames'), { recursive: true });
const FLAGS = ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--use-angle=metal'];
const r1 = (v) => Math.round(v * 10) / 10, r2 = (v) => Math.round(v * 100) / 100;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const log = (s) => console.log(s);

// ── 1. the machine
const git = (...a) => { try { return execFileSync('git', ['-C', here, ...a], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const env = {
  when: new Date().toISOString(),
  machine: { os: `${os.type()} ${os.release()}`, arch: os.arch(), cpu: os.cpus()[0]?.model, cores: os.cpus().length, memory_gb: Math.round(os.totalmem() / 2 ** 30), load: os.loadavg().map(r2) },
  node: process.version,
  lay: { commit: git('rev-parse', '--short', 'HEAD'), branch: git('rev-parse', '--abbrev-ref', 'HEAD'), changed: git('status', '--porcelain', '--', '.').split('\n').filter(Boolean).length },
  browser: { flags: FLAGS, headless: true, viewport_board: '700×1000', viewport_twin: '390×844', dpr: 2 },
  board: { url: boardUrl, frame: FRAME },
};
log(`machine: ${env.machine.cpu}, ${env.machine.cores} cores, ${env.machine.memory_gb} GB · node ${env.node} · lay ${env.lay.commit}`);

// ── 2. making the files: lay lays out the screens, the timeline, the board's SVG, the HTML twin (first run, then 5 more)
const src = fs.readFileSync(file, 'utf8');
const base = path.dirname(path.resolve(file));
const make = () => {
  const t0 = performance.now();
  const fl = flowOf(src, base);
  const t1 = performance.now();
  const svg = boardSvg(fl);
  const t2 = performance.now();
  const web = twinHtml(fl);
  const t3 = performance.now();
  return { fl, svg, web, ms: { lay: fl.ms.lay, timeline: fl.ms.timeline, board_svg: t2 - t1, twin_html: t3 - t2, total: t3 - t0 } };
};
const first = make();
const runs = Array.from({ length: 5 }, () => make().ms);
const { fl, svg, web } = first;
const pick = (k) => ({ first: r1(first.ms[k]), median: r1(median(runs.map((m) => m[k]))) });
const outBase = path.join(out, name);
fs.writeFileSync(`${outBase}.flow.html`, svg);
fs.writeFileSync(`${outBase}.flow.web.html`, web);
const flowJson = { name: fl.F.name, w: fl.W, h: fl.H, seconds: fl.T, keys: fl.times.length, steps: fl.steps };
fs.writeFileSync(`${outBase}.flow.json`, JSON.stringify(flowJson, null, 1));
const build = {
  file: path.relative(process.cwd(), file), lines: src.split('\n').length, screens: fl.screens, steps: fl.steps.length, seconds: r2(fl.T), keys: fl.times.length, layers: fl.layers.length,
  board_kb: Math.round(svg.length / 1024), twin_kb: Math.round(web.length / 1024),
  ms: { lay: pick('lay'), timeline: pick('timeline'), board_svg: pick('board_svg'), twin_html: pick('twin_html'), total: pick('total') },
};
log(`made: ${build.steps} steps, ${build.seconds} s, ${build.keys} keys, ${build.layers} layers · board ${build.board_kb} KB, twin ${build.twin_kb} KB · ${build.ms.total.first} ms first, ${build.ms.total.median} ms after`);

const b = await chromium.launch({ args: FLAGS });
env.browser.chromium = b.version();
const frameOf = (u) => { const m = /#board=([^&]+)/.exec(u); return m && new URL(`/_lab/board/${m[1]}/${FRAME}`, u).href; };
// (the board plays this file? its frame's source against the one made here)
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 10);
try { const got = await (await fetch(frameOf(boardUrl))).text(); const body = svg.slice(svg.indexOf('<style>')); env.board.plays = { file: hash(got), made_here: hash(svg), same: got.includes(body) }; } /* (the lab adds its own tags to the head) */ catch (e) { env.board.plays = { error: String(e.message) }; }
if (env.board.plays.same === false) log(`! the board's frame ${FRAME} is not the file made here (${env.board.plays.file} vs ${env.board.plays.made_here}): copy ${outBase}.flow.html into it`);

// ── 3. the board making it: asked for, read into shapes, on the GPU, its words drawn (real clock, from the page's start)
const create = [];
for (let n = 0; n < 3; n++) {
  const pg = await (await b.newContext({ viewport: { width: 700, height: 1000 } })).newPage();
  await pg.goto(boardUrl);
  await pg.waitForFunction((f) => window.__boardT?.[f]?.drawn, FRAME, { timeout: 30000 });
  const t = await pg.evaluate(async (f) => {
    const a = await navigator.gpu?.requestAdapter();
    return { ...window.__boardT[f], dom: performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd, gpu_adapter: a?.info ? { vendor: a.info.vendor, architecture: a.info.architecture, device: a.info.device, description: a.info.description } : null };
  }, FRAME);
  if (!n) env.browser.gpu = t.gpu_adapter;
  create.push({ page_ready: t.dom, asked: t.asked, read: t.read - t.asked, on_gpu: t.gpu - t.read, words: t.drawn - t.gpu, first_full_draw: t.drawn, shapes: t.shapes, word_runs: t.words, moves: t.moves });
  await pg.context().close();
}
const boardMake = Object.fromEntries(['page_ready', 'asked', 'read', 'on_gpu', 'words', 'first_full_draw'].map((k) => [k, { first: r1(create[0][k]), median: r1(median(create.map((c) => c[k]))) }]));
Object.assign(boardMake, { shapes: create[0].shapes, word_runs: create[0].word_runs, moves: create[0].moves, runs: create.length });
log(`board made it: read ${boardMake.read.median} ms, on the GPU ${boardMake.on_gpu.median} ms, words ${boardMake.words.median} ms · first full draw ${boardMake.first_full_draw.median} ms after the page started (${boardMake.shapes} shapes, ${boardMake.moves} moves)`);

// ── 4. playing it: frame gaps over one loop (real clock), and what the moves cost the board each frame
const pp = await (await b.newContext({ viewport: { width: 700, height: 1000 } })).newPage();
await pp.goto(boardUrl);
await pp.waitForFunction((f) => window.__wordsAt?.[f], FRAME, { timeout: 30000 });
const play = await pp.evaluate(async ([ms, f]) => {
  const gaps = [], cost = []; let last = performance.now();
  await new Promise((done) => { const t0 = last; const step = (t) => { gaps.push(t - last); const a = window.__animT?.[f]; if (a) cost.push(a[2]); last = t; if (t - t0 < ms) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); });
  gaps.shift();
  const q = (a, k) => +a[Math.min(a.length - 1, Math.floor(a.length * k))].toFixed(2);
  gaps.sort((a, b) => a - b); cost.sort((a, b) => a - b);
  return { seconds: +(ms / 1000).toFixed(2), frames: gaps.length, gap_ms: { p50: q(gaps, 0.5), p95: q(gaps, 0.95), p99: q(gaps, 0.99), max: +gaps.at(-1).toFixed(1) }, over_20ms: gaps.filter((g) => g > 20).length, moves_ms: { p50: q(cost, 0.5), p99: q(cost, 0.99), max: +cost.at(-1).toFixed(2) } };
}, [fl.T * 1000, FRAME]);
await pp.context().close();
log(`played ${play.seconds} s: ${play.frames} frames, gaps p50 ${play.gap_ms.p50} / p95 ${play.gap_ms.p95} / max ${play.gap_ms.max} ms, ${play.over_20ms} over 20 ms · moves ${play.moves_ms.p50} ms a frame (max ${play.moves_ms.max})`);

// ── 5. each step: the board and the twin at the same instant (held before it, then AT of the way through its spring)
const T = fl.T * 1000;
const pt = await b.newPage({ viewport: { width: fl.W, height: fl.H }, deviceScaleFactor: 2 });
await pt.goto(`file://${outBase}.flow.web.html`); await pt.waitForTimeout(400);
const pb = await (await b.newContext({ viewport: { width: 700, height: 1000 }, deviceScaleFactor: 2 })).newPage();
await pb.clock.install();
await pb.goto(boardUrl);
for (let i = 0; i < 100 && !(await pb.evaluate((f) => window.__wordsAt?.[f], FRAME)); i++) { await pb.clock.runFor(100); await pb.waitForTimeout(100); }
await pb.clock.runFor(500); await pb.waitForTimeout(500);
await pb.clock.pauseAt((await pb.evaluate(() => Date.now())) + 1000); // (time stands still between shots: the board draws only when run)
await pb.clock.runFor(100);
const dp = await b.newPage();
// (where the frame is on the board: its black, the screen's ratio)
const full = (await pb.screenshot()).toString('base64');
const rect = await dp.evaluate(async ([s, ratio]) => {
  const i = new Image(); await new Promise((ok) => { i.onload = ok; i.src = 'data:image/png;base64,' + s; });
  const c = new OffscreenCanvas(i.width, i.height), x = c.getContext('2d'); x.drawImage(i, 0, 0);
  const d = x.getImageData(0, 0, i.width, i.height).data;
  let [l, t, r] = [1e9, 1e9, -1];
  for (let y = 0; y < i.height; y++) for (let X = 0; X < i.width; X++) { const k = (y * i.width + X) * 4; if (d[k] < 6 && d[k + 1] < 6 && d[k + 2] < 6) { l = Math.min(l, X); r = Math.max(r, X); t = Math.min(t, y); } }
  return { x: l / 2, y: t / 2, width: (r - l + 1) / 2, height: ((r - l + 1) / 2) * ratio };
}, [full, fl.H / fl.W]);
const cmp = (a, g) => dp.evaluate(async ([a, g, W, H]) => {
  const load = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = 'data:image/png;base64,' + s; });
  const [A, G] = await Promise.all([load(a), load(g)]);
  const px = (im) => { const c = new OffscreenCanvas(W, H), x = c.getContext('2d'); x.drawImage(im, 0, 0, W, H); return x.getImageData(0, 0, W, H).data; };
  const [p, q] = [px(A), px(G)];
  let off = 0, sum = 0;
  for (let i = 0; i < p.length; i += 4) { const d = Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])); sum += d; if (d > 40) off++; }
  return { match: +(100 - (off / (W * H)) * 100).toFixed(2), mean: +(sum / (W * H)).toFixed(2) };
}, [a, g, fl.W, fl.H]);
const steps = [];
for (const [i, s] of fl.steps.entries()) {
  const shots = [];
  for (const [k, f] of [['held', null], ...AT.map((f) => ['moving', f])]) {
    const t = f == null ? Math.max(0, s.start - 0.3) : s.start + f * s.settle;
    const [now, t0] = await pb.evaluate((fr) => [performance.now(), window.__animT[fr][1]], FRAME);
    const loop = Math.ceil((now - t0 - t * 1000) / T);
    await pb.clock.runFor(Math.max(1, Math.ceil(t0 + loop * T + t * 1000 - now)));
    await pb.waitForTimeout(80);
    const g = await pb.screenshot({ clip: rect });
    const [drawnAt, s0] = await pb.evaluate((fr) => window.__animT[fr], FRAME);
    const tb = ((((drawnAt - s0) % T) + T) % T) / 1000; // (the time the board drew)
    await pt.evaluate((x) => window.__flow.seek(x), tb); await pt.waitForTimeout(20);
    const a = await pt.screenshot();
    const id = `${String(i + 1).padStart(2, '0')}-${s.step}-${f == null ? 'held' : f}`;
    fs.writeFileSync(path.join(out, 'frames', `${id}-board.png`), g);
    fs.writeFileSync(path.join(out, 'frames', `${id}-twin.png`), a);
    shots.push({ kind: k, at: f, t: r2(tb * 1000) / 1000, id, ...(await cmp(a.toString('base64'), g.toString('base64'))) });
  }
  const mv = shots.filter((x) => x.kind === 'moving');
  steps.push({ n: i + 1, step: s.step, from: s.from, to: s.to, line: s.line, start: r2(s.start), settle: r2(s.settle), spring: s.spring, held: shots[0].match, moving_avg: r2(mv.reduce((q, x) => q + x.match, 0) / mv.length), moving_min: Math.min(...mv.map((x) => x.match)), shots });
  log(`${String(i + 1).padStart(2)} ${s.step.padEnd(8)} held ${shots[0].match}%  moving ${steps.at(-1).moving_avg}% (min ${steps.at(-1).moving_min}%)`);
}
await b.close();
const all = steps.flatMap((s) => s.shots), held = all.filter((x) => x.kind === 'held'), moving = all.filter((x) => x.kind === 'moving');
const avg = (a) => r2(a.reduce((q, x) => q + x.match, 0) / a.length);
const match = { held: { frames: held.length, avg: avg(held), min: Math.min(...held.map((x) => x.match)) }, moving: { frames: moving.length, avg: avg(moving), min: Math.min(...moving.map((x) => x.match)) }, rule: 'a pixel matches when no channel is more than 40/255 apart' };
log(`match: held ${match.held.avg}% (min ${match.held.min}) · moving ${match.moving.avg}% (min ${match.moving.min})`);

const profile = { name: fl.F.name, env, build, board: boardMake, play, match, steps };
fs.writeFileSync(path.join(out, 'profile.json'), JSON.stringify(profile, null, 1));

// ── the page: every step above, in order, with its numbers and the shots (lab.css when a lab serves it)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const rows = (o) => Object.entries(o).map(([k, v]) => `<tr><th>${esc(k.replace(/_/g, ' '))}</th><td>${esc(typeof v === 'object' && v ? (v.first != null ? `${v.first} first · ${v.median} median` : JSON.stringify(v)) : v)}</td></tr>`).join('');
const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>${esc(fl.F.name)}: flow profile</title>
<link rel="stylesheet" href="/_lab/lab.css">
<style>body{font:14px/1.45 -apple-system,system-ui,sans-serif;margin:0;padding:24px;max-width:1100px}h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:28px 0 8px}
table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:5px 10px 5px 0;border-bottom:1px solid rgba(127,127,127,.2);vertical-align:top;font-variant-numeric:tabular-nums}th{font-weight:500;opacity:.65;width:220px}
.step{margin:18px 0 26px}.shots{display:flex;gap:10px;overflow-x:auto;padding-bottom:6px}.shot{flex:none;font-size:12px}.shot img{width:120px;display:block;border-radius:6px}.pair{display:flex;gap:4px}.muted{opacity:.6}</style>
<h1>${esc(fl.F.name)}: flow profile</h1>
<div class="muted">${esc(env.when)} · ${esc(build.file)} · one command: <code>node packages/lay/flow-profile.mjs ${esc(build.file)} --board &lt;board url&gt;</code></div>
<h2>1. Environment</h2><table>${rows({ machine: `${env.machine.cpu} · ${env.machine.cores} cores · ${env.machine.memory_gb} GB · ${env.machine.os} ${env.machine.arch}`, load_average: env.machine.load.join(' / '), node: env.node, lay: `${env.lay.commit} (${env.lay.branch})${env.lay.changed ? ` + ${env.lay.changed} changed files` : ''}`, chromium: `${env.browser.chromium}, headless`, flags: env.browser.flags.join(' '), gpu: env.browser.gpu ? [env.browser.gpu.vendor, env.browser.gpu.architecture, env.browser.gpu.description].filter(Boolean).join(' · ') : 'none (2D fallback)', board: `${env.board.url} frame ${env.board.frame}`, board_plays_this_file: env.board.plays.same ? 'yes' : JSON.stringify(env.board.plays) })}</table>
<h2>2. Making the files (lay, on the CPU)</h2><table>${rows({ screens: build.screens, steps: build.steps, loop: `${build.seconds} s`, keys: build.keys, layers: build.layers, board_file: `${build.board_kb} KB`, html_twin: `${build.twin_kb} KB`, lay_layout_ms: build.ms.lay, timeline_ms: build.ms.timeline, board_svg_ms: build.ms.board_svg, twin_html_ms: build.ms.twin_html, total_ms: build.ms.total })}</table>
<h2>3. The board making it (ms, ${boardMake.runs} loads)</h2><table>${rows({ page_ready: boardMake.page_ready, frame_asked_for: boardMake.asked, read_into_shapes: boardMake.read, on_the_GPU: boardMake.on_gpu, words_drawn: boardMake.words, first_full_draw: boardMake.first_full_draw, shapes: boardMake.shapes, word_runs: boardMake.word_runs, moves: boardMake.moves })}</table>
<div class="muted">page ready, asked and first full draw: from the page's start; read, on the GPU and words: each from the one before.</div>
<h2>4. Playing it (one loop, real clock)</h2><table>${rows({ frames: play.frames, frame_gap_ms: `p50 ${play.gap_ms.p50} · p95 ${play.gap_ms.p95} · p99 ${play.gap_ms.p99} · max ${play.gap_ms.max}`, gaps_over_20_ms: play.over_20ms, moves_cost_a_frame_ms: `p50 ${play.moves_ms.p50} · p99 ${play.moves_ms.p99} · max ${play.moves_ms.max}` })}</table>
<h2>5. Board vs HTML twin</h2><table>${rows({ held: `${match.held.avg}% avg · ${match.held.min}% min · ${match.held.frames} frames`, moving: `${match.moving.avg}% avg · ${match.moving.min}% min · ${match.moving.frames} frames`, rule: match.rule })}</table>
<h2>6. Every step</h2>
${steps.map((s) => `<div class="step"><b>${s.n}. ${esc(s.step)}</b> ${esc(s.from)}${s.to ? ` → ${esc(s.to)}` : ''} <span class="muted">· line ${s.line} · starts ${s.start} s · settles in ${s.settle} s · spring ${esc(JSON.stringify(s.spring))} · held ${s.held}% · moving ${s.moving_avg}% (min ${s.moving_min}%)</span>
<div class="shots">${s.shots.map((x) => `<div class="shot"><div class="pair"><img loading="lazy" src="frames/${x.id}-board.png"><img loading="lazy" src="frames/${x.id}-twin.png"></div>${x.kind === 'held' ? 'held' : `${x.at * 100}%`} · ${x.t.toFixed(3)} s · ${x.match}%</div>`).join('')}</div></div>`).join('')}
<div class="muted">Each pair: the GPU board (left), the HTML twin (right), at the time the board drew.</div>
`;
fs.writeFileSync(path.join(out, 'profile.html'), page);
fs.rmSync(dest, { recursive: true, force: true });
try { fs.renameSync(out, dest); } catch { fs.cpSync(out, dest, { recursive: true }); fs.rmSync(out, { recursive: true, force: true }); }
log(`profile: ${path.join(dest, 'profile.html')}`);
