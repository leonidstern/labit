// How well the pen's line follows the hand, with no browser: made-up hand movements (a slow handwriting, a fast scribble,
// a straight line, a circle, a box with corners; a mouse at 125 Hz with whole-px places, a pen at 240 Hz with a little
// sensor noise and pressure) are sent the way a browser sends them (one move a frame, 60 Hz, holding the device's
// samples since the last frame as its coalesced moves) through the pen's code (src/widget/pen.ts and the loop in
// src/widget/drag.ts, copied in `run` below), and what comes out is measured against the hand's real path:
//   points kept, bytes the saved drawing takes, script time a move, how far the drawn line is from the real path (mean and
//   worst), how far the line's tip is behind the pen (px, ms), and how rough a slow straight line is.
//   node bench/drawings/pen-bench.mjs [strokes a case, default 40] [--only name,name] [--json]
// Made-up hands, so numbers compare variants with each other; the real pen's noise and speed are not in them (the model
// is in `device` below). At most 10,000 strokes in all.
import { readInk, inkAnchor } from '../../src/widget/draw.ts';
import { penMove } from '../../src/widget/pen.ts';

globalThis.document = { querySelector: () => null, createElementNS: () => ({}), elementsFromPoint: () => [], documentElement: {}, body: {} };
globalThis.window = globalThis;
globalThis.Text = class Text {};
const argv = process.argv.slice(2);
const N = Math.min(500, Number(argv.find((a) => /^\d+$/.test(a))) || 40);
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1].split(',') : null;
let seed = 1;
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

// ---- the hand: where it is at ms t (a clean path, no noise)
export const HANDS = {
  // Cursive loops moving right: 60–300 px a second.
  handwriting: () => {
    const [x0, y0, vx, A, B, f] = [100 + rnd() * 200, 200 + rnd() * 200, 40 + rnd() * 50, 7 + rnd() * 4, 10 + rnd() * 6, 2.2 + rnd()];
    return { T: 3000, at: (t) => ({ x: x0 + (vx * t) / 1000 + A * Math.cos(2 * Math.PI * f * (t / 1000)), y: y0 + B * Math.sin(2 * Math.PI * f * (t / 1000)) }) };
  },
  // A fast zigzag over a note: up to 2,500 px a second.
  scribble: () => {
    const [x0, y0, f, B] = [100 + rnd() * 200, 200 + rnd() * 200, 5 + rnd() * 3, 40 + rnd() * 30];
    return { T: 1200, at: (t) => ({ x: x0 + 120 * (t / 1000) + 20 * Math.sin(2 * Math.PI * (f / 2) * (t / 1000)), y: y0 + B * Math.sin(2 * Math.PI * f * (t / 1000)) }) };
  },
  // A straight line at 600 px a second.
  line: () => {
    const [x0, y0, a] = [100 + rnd() * 200, 200 + rnd() * 200, (rnd() - 0.5) * 1.2];
    return { T: 1000, at: (t) => ({ x: x0 + Math.cos(a) * 0.6 * t, y: y0 + Math.sin(a) * 0.6 * t }) };
  },
  // A slow straight line, 40 px a second: where a hand's shake shows.
  slowline: () => {
    const [x0, y0, a] = [100 + rnd() * 200, 200 + rnd() * 200, (rnd() - 0.5) * 1.2];
    return { T: 4000, at: (t) => ({ x: x0 + Math.cos(a) * 0.04 * t, y: y0 + Math.sin(a) * 0.04 * t }) };
  },
  // A circle of 70 px drawn twice round in 0.8 s.
  circle: () => {
    const [x0, y0, ph] = [200 + rnd() * 200, 300 + rnd() * 100, rnd() * 6.28];
    return { T: 800, at: (t) => ({ x: x0 + 70 * Math.cos(ph + 2 * Math.PI * 2.5 * (t / 1000)), y: y0 + 70 * Math.sin(ph + 2 * Math.PI * 2.5 * (t / 1000)) }) };
  },
  // A box of 120 × 80 px: the hand slows into each corner and goes again (a smoothstep a side).
  box: () => {
    const [x0, y0] = [100 + rnd() * 200, 200 + rnd() * 200];
    const c = [[0, 0], [120, 0], [120, 80], [0, 80], [0, 0]].map(([x, y]) => [x0 + x, y0 + y]);
    const side = 180;
    const ease = (u) => u * u * (3 - 2 * u);
    return { T: side * 4, corners: c.slice(1, 4), at: (t) => { const k = Math.min(3, Math.floor(t / side)); const u = ease(Math.min(1, (t - k * side) / side)); return { x: c[k][0] + (c[k + 1][0] - c[k][0]) * u, y: c[k][1] + (c[k + 1][1] - c[k][1]) * u }; } };
  },
};
// ---- the device: its samples (ms, place, pressure) over the hand's path
export const DEVICES = {
  mouse: { hz: 125, pen: false, noise: 0, whole: true },
  pen: { hz: 240, pen: true, noise: 0.15, whole: false },
};
export const device = (hand, dev) => {
  const out = [];
  const dt = 1000 / dev.hz;
  const t0 = rnd() * dt;
  for (let t = t0; t <= hand.T; t += dt) {
    const p = hand.at(t);
    let [x, y] = [p.x + dev.noise * gauss(), p.y + dev.noise * gauss()];
    if (dev.whole) [x, y] = [Math.round(x), Math.round(y)];
    out.push({ t, x, y, p: dev.pen ? Math.max(0.05, 0.3 + 0.4 * Math.abs(Math.sin(t / 450)) + 0.02 * gauss()) : 0.5 });
  }
  return out;
};
// ---- the browser: one move at each frame, with the device's samples since the last one as its coalesced moves
export const frames = (all, fhz) => {
  const out = [];
  const samples = all.slice(1); // the first sample is the press
  out.press = all[0];
  const fdt = 1000 / fhz;
  let at = 0;
  const ph = rnd() * fdt;
  for (let tf = ph; at < samples.length; tf += fdt) {
    const co = [];
    while (at < samples.length && samples[at].t <= tf) co.push(samples[at++]);
    if (co.length) out.push({ tf, ...co.at(-1), co });
  }
  return out;
};

// ---- the pipelines: events in, the stroke's points out (and the tip after each event)
const hyp = Math.hypot;
// What drag.ts did before pen.ts: one place a move, the last of those the device made since the frame.
function oldStep(S, q, e) {
  const { x, y } = e;
  const now = e.t;
  const r = S.at;
  const speed = r ? hyp(x - r.x, y - r.y) / Math.max(1, now - (S.t || now - 16)) : 0;
  S.t = now;
  const want = e.pen && e.p > 0 ? 1.5 + e.p * 4 : Math.max(1.6, Math.min(5, 5 - speed * 1.8));
  const w = q?.w ? (q.w + want) / 2 : want;
  const turn = q && r && hyp(r.x - q.x, r.y - q.y) > 2 ? Math.atan2(y - r.y, x - r.x) - Math.atan2(r.y - q.y, r.x - q.x) : 0;
  const sharp = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.9;
  const k = !q || sharp ? 1 : Math.min(1, 0.7 + speed * 0.3);
  const from = sharp ? r : q;
  S.at = { x, y };
  const out = [];
  if (sharp) out.push({ x: r.x, y: r.y, w });
  out.push({ x: from ? from.x + (x - from.x) * k : x, y: from ? from.y + (y - from.y) * k : y, w });
  return out;
}
const places = (e, all) => (all && e.co.length ? e.co : [e]).map((m) => ({ x: m.x, y: m.y, t: m.t, pen: e.pen, p: m.p }));
const shipped = (all) => (S, q, e) => penMove(S, q, places(e, all));
export const VARIANTS = { old: { step: oldStep }, 'new, no coalesced': { step: shipped(false) }, new: { step: shipped(true) } };

// The stroke as drag.ts builds it: the press, then each move from the one that is 3 px away, then the lift's catch-up.
function run(v, events, dev) {
  const S = { at: null, t: 0 };
  const st = [{ x: events.press.x, y: events.press.y }];
  const tips = [];
  let active = false;
  let cpu = 0;
  let moves = 0;
  const x0 = events.press.x;
  const y0 = events.press.y;
  for (const e of events) {
    if (!active && hyp(e.x - x0, e.y - y0) > 3) active = true;
    if (!active) continue;
    const t0 = performance.now();
    st.push(...v.step(S, st.at(-1), { ...e, pen: dev.pen }));
    moves++;
    cpu += performance.now() - t0;
    tips.push({ tf: e.tf, tip: st.at(-1) });
  }
  const last = st.at(-1);
  if (S.at && hyp(S.at.x - last.x, S.at.y - last.y) > 0.5) st.push({ ...S.at, w: last.w });
  return { st, tips, cpu, moves };
}

// ---- measuring
const r1 = (v) => Math.round(v * 10) / 10;
// The drawn line as the saved drawing draws it: Catmull-Rom curves through the points kept to a tenth (ink.ts curve()).
function drawn(st) {
  const pts = st.map((p) => [r1(p.x), r1(p.y)]);
  const n = pts.length;
  const P = (k) => pts[Math.max(0, Math.min(n - 1, k))];
  const out = [pts[0]];
  for (let i = 0; i < n - 1; i++) {
    const [a, b, c, e] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    const c1 = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const c2 = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    const k = Math.max(2, Math.min(12, Math.ceil(hyp(c[0] - b[0], c[1] - b[1]) / 2)));
    for (let j = 1; j <= k; j++) {
      const u = j / k;
      const m = 1 - u;
      out.push([m * m * m * b[0] + 3 * m * m * u * c1[0] + 3 * m * u * u * c2[0] + u * u * u * c[0], m * m * m * b[1] + 3 * m * m * u * c1[1] + 3 * m * u * u * c2[1] + u * u * u * c[1]]);
    }
  }
  return out;
}
// Distance from a point to the nearest piece of a polyline (a grid of its pieces, 8 px cells).
function near(line) {
  const cell = 8;
  const g = new Map();
  const key = (i, j) => i * 100003 + j;
  const seg = (a, b) => {
    const k = Math.max(1, Math.ceil(hyp(b[0] - a[0], b[1] - a[1]) / cell));
    return [a, b, k];
  };
  const segs = [];
  for (let i = 1; i < line.length; i++) {
    const [a, b, k] = seg(line[i - 1], line[i]);
    segs.push([a, b]);
    const seen = new Set();
    for (let j = 0; j <= k; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / k;
      const y = a[1] + ((b[1] - a[1]) * j) / k;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const c = key(Math.floor(x / cell) + di, Math.floor(y / cell) + dj);
        if (seen.has(c)) continue;
        seen.add(c);
        if (!g.has(c)) g.set(c, []);
        g.get(c).push(i - 1);
      }
    }
  }
  const to = (p, [a, b]) => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = dx * dx + dy * dy;
    const u = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
    return hyp(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy);
  };
  return (p) => {
    const list = g.get(key(Math.floor(p[0] / cell), Math.floor(p[1] / cell)));
    let best = Infinity;
    if (list) for (const i of list) best = Math.min(best, to(p, segs[i]));
    if (best < cell) return best;
    for (const s of segs) best = Math.min(best, to(p, s)); // none near: look at all
    return best;
  };
}
const stats = (a) => {
  if (!a.length) return { mean: 0, p99: 0, max: 0 };
  const s = [...a].sort((x, y) => x - y);
  return { mean: a.reduce((x, y) => x + y, 0) / a.length, p99: s[Math.floor(s.length * 0.99)], max: s.at(-1) };
};

function measure(hand, dev, res, fhz, events) {
  const { st, tips } = res;
  const line = drawn(st);
  // The hand's path over the time the line covers, every ms.
  const tStart = events.press.t;
  const tEnd = tips.at(-1)?.tf ?? hand.T;
  const truth = [];
  for (let t = Math.max(0, tStart); t <= Math.min(hand.T, tEnd); t += 1) {
    const p = hand.at(t);
    truth.push([p.x, p.y]);
  }
  const toLine = near(line);
  const toTruth = near(truth);
  const a = truth.filter((_, i) => i % 2 === 0).map(toLine); // the real path to the line
  const b = line.filter((_, i) => i % 2 === 0).map(toTruth); // the line to the real path
  const A = stats(a);
  const B = stats(b);
  // The tip's lag: how far the line's end is from where the pen is at the frame, and how long ago the pen was there.
  const lagPx = [];
  const lagMs = [];
  for (const { tf, tip } of tips) {
    const t = Math.min(hand.T, tf);
    const p = hand.at(t);
    lagPx.push(hyp(p.x - tip.x, p.y - tip.y));
    let best = Infinity;
    let bt = t;
    for (let u = t; u >= Math.max(0, t - 120); u -= 1) {
      const q = hand.at(u);
      const d = hyp(q.x - tip.x, q.y - tip.y);
      if (d < best) [best, bt] = [d, u];
    }
    lagMs.push(t - bt);
  }
  const corner = hand.corners ? mean(hand.corners.map((c) => toLine(c))) : undefined; // how far the line's turns are from the hand's
  // The width the pen should have at each frame (the hand's true speed, or its true pressure, through the same map) against
  // the one at the line's end: how far it is, rms px.
  const ideal = (t) => (dev.pen ? 1.5 + 4 * (0.3 + 0.4 * Math.abs(Math.sin(t / 450))) : Math.max(1.6, Math.min(5, 5 - (hyp(hand.at(t + 2).x - hand.at(t - 2).x, hand.at(t + 2).y - hand.at(t - 2).y) / 4) * 1.8)));
  const wErr = Math.sqrt(mean(tips.filter(({ tf }) => tf > 40 && tf < hand.T - 40).map(({ tf, tip }) => (tip.w - ideal(tf)) ** 2)));
  const mid = (a) => a.slice(Math.floor(a.length * 0.1), Math.ceil(a.length * 0.9));
  return { fit: (A.mean + B.mean) / 2, fitWorst: Math.max(A.max, B.max), fitP99: Math.max(A.p99, B.p99), fitMax: Math.max(A.max, B.max), wErr, corner, lagPx: stats(mid(lagPx)).mean, lagMs: stats(mid(lagMs)).mean };
}
// A slow straight line's shake: how far the kept points are from the real line (rms), the line's own turning
// (the mean angle between one piece and the next, deg).
// How often the pen's width changes by a step (to the half px, as it is drawn) along the stroke, per 100 points: each is a
// new piece of line, and a visible step in its thickness.
const widthSteps = (st) => {
  let n = 0;
  for (let i = 2; i < st.length; i++) if (Math.round(((st[i].w + st[i - 1].w) / 2) * 2) !== Math.round(((st[i - 1].w + st[i - 2].w) / 2) * 2)) n++;
  return (n * 100) / Math.max(1, st.length - 2);
};
function roughness(hand, res) {
  const pts = res.st.slice(2, -2);
  if (pts.length < 5) return { rms: 0, turn: 0 };
  const a = hand.at(0);
  const b = hand.at(hand.T);
  const d = hyp(b.x - a.x, b.y - a.y);
  const dev = pts.map((p) => ((b.y - a.y) * p.x - (b.x - a.x) * p.y + b.x * a.y - b.y * a.x) / d);
  let turn = 0;
  for (let i = 2; i < pts.length; i++) {
    let t = Math.abs(Math.atan2(pts[i].y - pts[i - 1].y, pts[i].x - pts[i - 1].x) - Math.atan2(pts[i - 1].y - pts[i - 2].y, pts[i - 1].x - pts[i - 2].x));
    if (t > Math.PI) t = 2 * Math.PI - t;
    turn += (t * 180) / Math.PI;
  }
  return { rms: Math.sqrt(dev.reduce((x, y) => x + y * y, 0) / dev.length), turn: turn / (pts.length - 2) };
}
// What the saved drawing takes: the lines as readInk keeps them (long ones thinned), the comment's ink as inkAnchor
// makes it, and the time both took.
function commit(st) {
  const t0 = performance.now();
  const read = readInk([st.map((p) => ({ ...p }))], () => 'x');
  const anchor = inkAnchor(read, 24, () => ({}));
  const ms = performance.now() - t0;
  return { points: anchor.ink.pts[0].length / 2, bytes: JSON.stringify(anchor.ink).length, ms };
}

// ---- the cases
const CASES = [
  ['handwriting', 'pen'],
  ['handwriting', 'mouse'],
  ['scribble', 'pen'],
  ['scribble', 'mouse'],
  ['line', 'mouse'],
  ['circle', 'pen'],
  ['circle', 'mouse'],
  ['box', 'mouse'],
  ['slowline', 'pen'],
  ['slowline', 'mouse'],
];
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
export function bench(variants, { fhz = 60, n = N } = {}) {
  const table = [];
  for (const [h, d] of CASES) {
    if (only && !only.includes(`${h}/${d}`) && !only.includes(h)) continue;
    const row = { case: `${h}/${d}` };
    const rows = Object.fromEntries(Object.keys(variants).map((k) => [k, []]));
    seed = 7;
    for (let i = 0; i < n; i++) {
      const hand = HANDS[h]();
      const dev = DEVICES[d];
      const events = frames(device(hand, dev), fhz);
      for (const [name, v] of Object.entries(variants)) {
        const res = run(v, events, dev);
        const m = measure(hand, dev, res, fhz, events);
        const c = commit(res.st);
        rows[name].push({ ...m, ...(h === 'slowline' ? roughness(hand, res) : {}), wsteps: widthSteps(res.st), wmean: mean(res.st.slice(1).map((p) => p.w)), kept: res.st.length, moves: res.moves, cpuUs: (res.cpu * 1000) / Math.max(1, res.moves), bytes: c.bytes, sent: c.points, commitMs: c.ms });
      }
    }
    for (const [name, a] of Object.entries(rows)) row[name] = Object.fromEntries(Object.keys(a[0]).map((k) => [k, mean(a.map((r) => r[k]))]));
    table.push(row);
  }
  return table;
}
const f = (v, d = 2) => (v === undefined ? '' : Number(v).toFixed(d));
export function print(table) {
  for (const row of table) {
    console.log(`\n${row.case}`);
    const names = Object.keys(row).filter((k) => k !== 'case');
    const cols = [['points kept', 'kept', 0], ['bytes sent', 'bytes', 0], ['events/stroke', 'moves', 0], ['us/event', 'cpuUs', 1], ['commit ms', 'commitMs', 2], ['line err mean px', 'fit', 2], ['err p99 px', 'fitP99', 2], ['err worst px', 'fitWorst', 2], ['tip lag px', 'lagPx', 2], ['tip lag ms', 'lagMs', 1], ['corner px', 'corner', 2], ['shake rms px', 'rms', 2], ['width err px', 'wErr', 2], ['width steps/100pt', 'wsteps', 1], ['mean width px', 'wmean', 2], ['turn deg/pt', 'turn', 1]];
    console.log(`  ${'variant'.padEnd(14)}${cols.map((c) => c[0].padStart(18)).join('')}`);
    for (const n of names) console.log(`  ${n.padEnd(14)}${cols.map(([, k, d]) => (row[n][k] === undefined ? ''.padStart(18) : f(row[n][k], d).padStart(18))).join('')}`);
  }
}
// A predicted tail (getPredictedEvents): the browser's own predictions are not made in headless, so a stand-in is used, the
// pen's last two places carried on in a straight line for H ms (cut by `damp`). A frame's ink shows about D ms after
// the move (the browser's next paint), so the tail is judged against where the hand is then: how far the line's end is
// from it with and without the tail, and how far the tail goes off the hand's real path (false ink, gone a frame
// later) at the worst and on average.
export function predicted({ H = 16.7, D = 16.7, damp = 1, n = N, fhz = 60 } = {}) {
  const out = [];
  for (const [h, d] of CASES) {
    if (only && !only.includes(`${h}/${d}`) && !only.includes(h)) continue;
    seed = 7;
    const acc = { without: [], withTail: [], off: [], offMax: [] };
    for (let i = 0; i < n; i++) {
      const hand = HANDS[h]();
      const dev = DEVICES[d];
      const events = frames(device(hand, dev), fhz);
      const res = run(VARIANTS.new, events, dev);
      // the hand's path, for how far a point is from it
      const path = [];
      for (let t = 0; t <= hand.T + 40; t += 1) { const q = hand.at(t); path.push([q.x, q.y]); }
      const toPath = near(path);
      const mid = res.tips.slice(Math.floor(res.tips.length * 0.1), Math.ceil(res.tips.length * 0.9));
      const base = events.findIndex((e) => e.tf === res.tips[0].tf);
      res.tips.forEach(({ tf, tip }, k) => {
        const e = events[base + k];
        const e0 = events[base + k - 1];
        if (!e0 || !mid.includes(res.tips[k]) || tf + D > hand.T) return;
        const dt = Math.max(1, e.t - e0.t);
        const f = (damp * H) / dt;
        const q = { x: e.x + (e.x - e0.x) * f, y: e.y + (e.y - e0.y) * f };
        const then = hand.at(tf + D);
        acc.without.push(hyp(then.x - tip.x, then.y - tip.y));
        acc.withTail.push(hyp(then.x - q.x, then.y - q.y));
        const off = toPath([q.x, q.y]);
        acc.off.push(off);
      });
    }
    const m = (a) => mean(a);
    const sorted = [...acc.off].sort((a, b) => a - b);
    out.push({ case: `${h}/${d}`, without: m(acc.without), withTail: m(acc.withTail), off: m(acc.off), offP95: sorted[Math.floor(sorted.length * 0.95)], offMax: sorted.at(-1) });
  }
  return out;
}
if (import.meta.url === `file://${process.argv[1]}` && argv.includes('--predict')) {
  for (const [H, damp] of [[16.7, 1], [16.7, 0.5], [8, 1]]) {
    console.log(`\ntail of H=${H} ms, ${damp * 100}% of it drawn: line's end to the hand a frame later (px), and the tail's false ink (px from the real path)`);
    for (const r of predicted({ H, damp })) console.log(`  ${r.case.padEnd(18)} end-to-hand ${r.without.toFixed(2)} -> ${r.withTail.toFixed(2)}   tail off the path: mean ${r.off.toFixed(2)}, p95 ${r.offP95.toFixed(2)}, worst ${r.offMax.toFixed(2)}`);
  }
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const t = bench(VARIANTS);
  if (argv.includes('--json')) console.log(JSON.stringify(t, null, 1));
  else print(t);
}
