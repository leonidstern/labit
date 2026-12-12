// The board's drawing geometry (src/board/ink.ts), no browser: made-up drawings as a pointer lays them down (handwriting,
// printed letters, scribbles, long straight lines, rings, arrows, dots; half with pen widths), then for each: how many
// pieces the GPU draws (one instance each) and their bytes, how long packing takes, how long a hit test near it takes,
// and how far the pieces stray from the curve the page draws (the exact Catmull-Rom → Bezier, sampled finely), in the
// area's units (0–1000) and in screen px at 100 % (× 4 at the board's most zoom). Light: a few seconds, one thread.
//   node bench/drawings/geometry.mjs [path to an ink.ts, default this repo's] [--strokes 8000] [--seed 1]
//   [--real <a lab's .lab/comments/*.json>...]: its drawings instead (their areas taken as 1000 px square)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
const file = args.find((a) => a.endsWith('.ts')) || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'board', 'ink.ts');
const { inkPieces: pieces, inkPack: packOf, inkHit } = await import(path.resolve(file));
const STROKES = opt('--strokes', 8000);
let seed = opt('--seed', 1) >>> 0;
const rnd = () => ((seed = (seed + 0x6d2b79f5) >>> 0), (((seed ^ (seed >>> 15)) * (1 | seed)) >>> 0) / 4294967296); // (a rough mulberry)
const R = (a, b) => a + (b - a) * rnd();

// ---- made-up drawings, in px, as the pointer gives them --------------------------------------------------------------
// A path laid down 1 px at a step, walked at the hand's speed (slow at its ends), a point every pointer event.
function walk(f, len, hz, speed) {
  const dense = [];
  const steps = Math.max(2, Math.ceil(len));
  for (let i = 0; i <= steps; i++) dense.push(f(i / steps));
  const out = [dense[0]];
  let at = 0, d = 0, s = 0;
  for (let i = 1; i < dense.length; i++) {
    const seg = Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
    d += seg;
    s += seg;
    const u = Math.min(1, s / Math.max(1, len));
    const v = (speed * (0.25 + 0.75 * Math.sin(Math.PI * u))) / hz; // px an event
    if (d >= Math.max(0.5, v)) {
      out.push(dense[i]);
      d = 0;
    }
    at = i;
  }
  if (out[out.length - 1] !== dense[at]) out.push(dense[at]);
  return out;
}
const jit = (p, a) => [p[0] + R(-a, a), p[1] + R(-a, a)];
// The widget's thinning (src/widget/draw.ts thin): a line of more than 500 points, cut to 500 by a growing tolerance.
function cut(s, eps) {
  if (s.length < 3) return s;
  const [a, b] = [s[0], s[s.length - 1]];
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let max = 0, at = 0;
  for (let i = 1; i < s.length - 1; i++) {
    const h = d < 1 ? Math.hypot(s[i][0] - a[0], s[i][1] - a[1]) : Math.abs((b[1] - a[1]) * s[i][0] - (b[0] - a[0]) * s[i][1] + b[0] * a[1] - b[1] * a[0]) / d;
    if (h > max) [max, at] = [h, i];
  }
  return max <= eps ? [a, b] : [...cut(s.slice(0, at + 1), eps).slice(0, -1), ...cut(s.slice(at), eps)];
}
const thin = (s) => {
  if (s.length <= 500) return s;
  let eps = 0.5, c = cut(s, eps);
  while (c.length > 500) c = cut(s, (eps *= 1.5));
  return c;
};
const mouse = () => (rnd() < 0.5 ? 60 : 120);
const KINDS = {
  // Cursive: loops along a line (a trochoid), a word a stroke.
  cursive: (x, y) => {
    const out = [];
    for (let wd = 0, n = 1 + Math.floor(R(0, 4)); wd < n; wd++) {
      const [L, k, a, b] = [R(60, 220), Math.floor(R(3, 9)), 0, R(8, 18)];
      const amp = (L / k / (2 * Math.PI)) * R(0.8, 2.2);
      const x0 = x + wd * 240;
      out.push(walk((u) => [x0 + u * L - amp * Math.sin(2 * Math.PI * u * k) + a, y + b * Math.cos(2 * Math.PI * u * k) + u * R(-1, 1)], L * 3, mouse(), R(150, 600)));
    }
    return out;
  },
  // Printed letters: short strokes, lines and small arcs.
  printed: (x, y) => {
    const out = [];
    for (let i = 0, n = Math.floor(R(8, 30)); i < n; i++) {
      const [cx, cy, s] = [x + (i >> 1) * 14 + R(-2, 2), y + R(-3, 3), R(5, 22)];
      if (rnd() < 0.5) {
        const [a, b] = [R(0, 6.3), R(1, 4)];
        out.push(walk((u) => [cx + s * 0.5 * Math.cos(a + b * u), cy + s * 0.5 * Math.sin(a + b * u)], s * 2, mouse(), R(60, 250)));
      } else {
        const a = R(0, 6.3);
        out.push(walk((u) => jit([cx + s * u * Math.cos(a), cy + s * u * Math.sin(a)], 0.2), s, mouse(), R(60, 250)));
      }
    }
    return out;
  },
  // A scribble: a fast smooth wander (often past 500 points: thinned).
  scribble: (x, y) => {
    const f = Array.from({ length: 6 }, () => [R(1, 9), R(0, 6.3), R(20, 120)]);
    const len = R(800, 4000);
    return [walk((u) => [x + f[0][2] * Math.sin(f[0][0] * u * 6 + f[0][1]) + f[1][2] * Math.sin(f[1][0] * u * 3 + f[1][1]) + u * R(0, 2), y + f[2][2] * Math.sin(f[2][0] * u * 6 + f[2][1]) + f[3][2] * Math.sin(f[3][0] * u * 3 + f[3][1])], len, mouse(), R(400, 2000))];
  },
  // A long straight line by hand: a slight bow and a tremor.
  straight: (x, y) => {
    const [L, a, bow] = [R(100, 1000), R(0, 6.3), R(-6, 6)];
    return [walk((u) => jit([x + L * u * Math.cos(a) - bow * Math.sin(Math.PI * u) * Math.sin(a), y + L * u * Math.sin(a) + bow * Math.sin(Math.PI * u) * Math.cos(a)], 0.3), L, mouse(), R(300, 1500))];
  },
  // A ring round something: a wobbly ellipse, a little over a turn.
  ring: (x, y) => {
    const [rx, ry, t, ph] = [R(40, 300), R(25, 200), R(1, 1.25), R(0, 6.3)];
    return [walk((u) => [x + rx * (1 + 0.04 * Math.sin(7 * u)) * Math.cos(ph + 2 * Math.PI * t * u), y + ry * Math.sin(ph + 2 * Math.PI * t * u)], 2 * Math.PI * Math.max(rx, ry) * t, mouse(), R(300, 1200))];
  },
  // An arrow: its line and the head's two strokes.
  arrow: (x, y) => {
    const [L, a] = [R(60, 500), R(0, 6.3)];
    const tip = [x + L * Math.cos(a), y + L * Math.sin(a)];
    const head = (k) => walk((u) => [tip[0] - 14 * u * Math.cos(a + k), tip[1] - 14 * u * Math.sin(a + k)], 14, 60, 200);
    return [walk((u) => jit([x + L * u * Math.cos(a), y + L * u * Math.sin(a) + 3 * Math.sin(Math.PI * u)], 0.3), L, mouse(), R(300, 1200)), head(0.5), head(-0.5)];
  },
  dots: (x, y) => Array.from({ length: Math.floor(R(1, 6)) }, (_, i) => [[x + i * 18 + R(-3, 3), y + R(-3, 3)]]),
};
const MIX = [['cursive', 3], ['printed', 2], ['scribble', 1], ['straight', 2], ['ring', 2], ['arrow', 2], ['dots', 1]];
const pick = () => {
  let r = rnd() * MIX.reduce((n, [, w]) => n + w, 0);
  for (const [k, w] of MIX) if ((r -= w) < 0) return k;
  return 'dots';
};
// A drawing as the lab keeps it: its area (the box round its lines, 24 px at least) and the lines as 0–1000 of it to a tenth.
const drawings = [];
let strokes = 0;
const real = args.includes('--real') ? args.filter((a) => a.endsWith('.json')) : [];
for (const f of real) {
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o.pts) && Array.isArray(o.pts[0])) {
      drawings.push({ kind: 'real', ink: { pts: o.pts, ...(o.w ? { w: o.w } : {}) }, W: 1000, H: 1000 });
      strokes += o.pts.length;
    } else Object.values(o).forEach(walk);
  };
  walk(JSON.parse(fs.readFileSync(f, 'utf8')));
}
while (!real.length && strokes < STROKES) {
  const kind = pick();
  const lines = KINDS[kind](0, 0).map(thin);
  const pen = rnd() < 0.5;
  const xs = lines.flat().map((p) => p[0]), ys = lines.flat().map((p) => p[1]);
  let [l, t, r, b] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (r - l < 24) [l, r] = [(l + r) / 2 - 12, (l + r) / 2 + 12];
  if (b - t < 24) [t, b] = [(t + b) / 2 - 12, (t + b) / 2 + 12];
  const fit = (v, a, c) => Math.min(1000, Math.max(0, Math.round(((v - a) / (c - a)) * 10000) / 10));
  const pts = lines.map((s) => s.flatMap((p) => [fit(p[0], l, r), fit(p[1], t, b)]));
  const w = pen ? lines.map((s) => { const f = R(0, 6.3), g = R(0.01, 0.1); return s.map((_, i) => Math.round(R(15, 25) + 20 * (1 + Math.sin(f + i * g)))); }) : undefined;
  drawings.push({ kind, ink: { pts, ...(w ? { w } : {}) }, W: r - l, H: b - t });
  strokes += pts.length;
}

// ---- how far the pieces stray from the page's curve ------------------------------------------------------------------
const SAMPLES = 16; // a span sampled 16 times
function strayOf(d) {
  let max = 0, sum = 0, n = 0, maxPx = 0, sumPx = 0;
  const [kx, ky] = [d.W / 1000, d.H / 1000];
  d.ink.pts.forEach((p, s) => {
    const m = p.length >> 1;
    if (m < 2) return;
    const seg = [];
    pieces({ pts: [p], w: d.ink.w ? [d.ink.w[s]] : undefined }, (x0, y0, x1, y1) => seg.push(x0, y0, x1, y1), Math.max(d.W, d.H) / 1000);
    const P = (k) => Math.max(0, Math.min(m - 1, k)) * 2;
    // Where along the line each piece starts (its length so far): a sample of the curve is matched to the pieces near the
    // same length along, so a loop's crossing is not taken for the place it belongs to.
    const N = seg.length / 4;
    const run = new Float64Array(N + 1);
    for (let o = 0; o < N; o++) run[o + 1] = run[o] + Math.hypot(seg[o * 4 + 2] - seg[o * 4], seg[o * 4 + 3] - seg[o * 4 + 1]);
    const first = (v) => { let lo = 0, hi = N; while (lo < hi) { const mid = (lo + hi) >> 1; if (run[mid + 1] < v) lo = mid + 1; else hi = mid; } return lo; };
    let along = 0, px = p[0], py = p[1];
    for (let i = 1; i < m; i++) {
      const [a, b, c, e] = [P(i - 2), P(i - 1), P(i), P(i + 1)];
      const q = [p[b], p[b + 1], p[b] + (p[c] - p[a]) / 6, p[b + 1] + (p[c + 1] - p[a + 1]) / 6, p[c] - (p[e] - p[b]) / 6, p[c + 1] - (p[e + 1] - p[b + 1]) / 6, p[c], p[c + 1]];
      for (let k = 0; k <= SAMPLES; k++) {
        const t = k / SAMPLES, u = 1 - t;
        const X = u * u * u * q[0] + 3 * u * u * t * q[2] + 3 * u * t * t * q[4] + t * t * t * q[6];
        const Y = u * u * u * q[1] + 3 * u * u * t * q[3] + 3 * u * t * t * q[5] + t * t * t * q[7];
        along += Math.hypot(X - px, Y - py);
        [px, py] = [X, Y];
        const slack = 10 + 0.05 * along;
        let best = Infinity, bx = 0, by = 0;
        for (let o = Math.min(N - 1, first(along - slack)); o < N && run[o] <= along + slack; o++) {
          const [x0, y0, x1, y1] = [seg[o * 4], seg[o * 4 + 1], seg[o * 4 + 2], seg[o * 4 + 3]];
          const [dx, dy] = [x1 - x0, y1 - y0];
          const h = Math.max(0, Math.min(1, ((X - x0) * dx + (Y - y0) * dy) / (dx * dx + dy * dy || 1)));
          const [ex, ey] = [X - x0 - dx * h, Y - y0 - dy * h];
          const dd = ex * ex + ey * ey;
          if (dd < best) [best, bx, by] = [dd, ex, ey];
        }
        const e = Math.sqrt(best), ep = Math.hypot(bx * kx, by * ky);
        if (e > max) max = e;
        if (ep > maxPx) maxPx = ep;
        sum += e;
        sumPx += ep;
        n++;
      }
    }
  });
  return { max, sum, n, maxPx, sumPx };
}

// ---- a hit test's answer by the exact curve (finely cut), to count the pieces' wrong answers ----------------------------
function truthHit(d, x, y, l, t, r) {
  let hit = false;
  d.ink.pts.forEach((p, s) => {
    const m = p.length >> 1;
    const w = d.ink.w?.[s];
    const P = (k) => Math.max(0, Math.min(m - 1, k)) * 2;
    if (m === 1) hit ||= Math.hypot(l - x - (p[0] * d.W) / 1000, t - y - (p[1] * d.H) / 1000) <= r + (w ? Math.max(0.5, Math.round(w[0] / 5) / 2) : 3) / 2;
    for (let i = 1; i < m && !hit; i++) {
      const [a, b, c, e] = [P(i - 2), P(i - 1), P(i), P(i + 1)];
      const q = [p[b], p[b + 1], p[b] + (p[c] - p[a]) / 6, p[b + 1] + (p[c + 1] - p[a + 1]) / 6, p[c] - (p[e] - p[b]) / 6, p[c + 1] - (p[e + 1] - p[b + 1]) / 6, p[c], p[c + 1]];
      const lw = w ? Math.max(0.5, Math.round((w[i - 1] + w[i]) / 10) / 2) : 3;
      for (let k = 0; k <= 64; k++) {
        const tt = k / 64, u = 1 - tt;
        const X = x + ((u * u * u * q[0] + 3 * u * u * tt * q[2] + 3 * u * tt * tt * q[4] + tt * tt * tt * q[6]) * d.W) / 1000;
        const Y = y + ((u * u * u * q[1] + 3 * u * u * tt * q[3] + 3 * u * tt * tt * q[5] + tt * tt * tt * q[7]) * d.H) / 1000;
        if (Math.hypot(l - X, t - Y) <= r + lw / 2) { hit = true; break; }
      }
    }
  });
  return hit;
}

// ---- the run ----------------------------------------------------------------------------------------------------------
const copy = () => drawings.map((d) => ({ pts: d.ink.pts, ...(d.ink.w ? { w: d.ink.w } : {}) })); // new objects: no held packs
const px = (d) => Math.max(d.W, d.H) / 1000; // (the area's px a unit, at 100 %)
let packMs = Infinity, words = 0;
for (let rep = 0; rep < 5; rep++) {
  const inks = copy();
  const t0 = performance.now();
  words = 0;
  for (let k = 0; k < inks.length; k++) words += packOf(inks[k], px(drawings[k])).length;
  packMs = Math.min(packMs, performance.now() - t0);
}
const pieceN = words / 3;
const points = drawings.reduce((n, d) => n + d.ink.pts.reduce((m, p) => m + p.length / 2, 0), 0);
// stray
let max = 0, sum = 0, n = 0, maxPx = 0, sumPx = 0;
const byKind = {};
for (const d of drawings) {
  const s = strayOf(d);
  [max, maxPx] = [Math.max(max, s.max), Math.max(maxPx, s.maxPx)];
  [sum, n, sumPx] = [sum + s.sum, n + s.n, sumPx + s.sumPx];
  const k = (byKind[d.kind] ||= { drawings: 0, strokes: 0, pieces: 0, maxPx: 0 });
  k.drawings++;
  k.strokes += d.ink.pts.length;
  k.pieces += packOf(d.ink, px(d)).length / 3;
  k.maxPx = Math.max(k.maxPx, s.maxPx);
}
// hit tests: points in and round each drawing's area (16 px, as the board asks), the area at 100 %
const Q = [];
drawings.forEach((d, k) => { for (let i = 0; i < 4; i++) Q.push([d, R(-16, d.W + 16), R(-16, d.H + 16), k]); });
const inks = copy();
let hitMs = Infinity, hits = 0;
for (let rep = 0; rep < 3; rep++) {
  hits = 0;
  const t0 = performance.now();
  for (let i = 0; i < Q.length; i++) { const [d, l, t, k] = Q[i]; if (inkHit(inks[k], 0, 0, d.W, d.H, l, t, 16)) hits++; }
  hitMs = Math.min(hitMs, performance.now() - t0);
}
let wrong = 0;
for (const [d, l, t] of Q) if (truthHit(d, 0, 0, l, t, 16) !== inkHit(d.ink, 0, 0, d.W, d.H, l, t, 16)) wrong++;
const f = (v, k = 2) => v.toFixed(k);
console.log(`ink.ts: ${path.relative(process.cwd(), path.resolve(file)) || file}`);
console.log(`drawings ${drawings.length}, strokes ${strokes}, points ${points}`);
console.log(`pieces ${pieceN} (${f(pieceN / strokes, 1)} a stroke, ${f(pieceN / points, 3)} a point), bytes ${words * 4} (${f((words * 4) / strokes, 1)} a stroke)`);
console.log(`pack ${f(packMs)} ms (${f((packMs * 1000) / strokes)} µs a stroke)`);
console.log(`hit ${f((hitMs * 1000) / Q.length)} µs a query (${Q.length} queries, ${hits} hits, ${wrong} differ from the exact curve)`);
console.log(`stray from the page's curve: max ${f(maxPx, 3)} px, mean ${f(sumPx / n, 4)} px at 100 % (max ${f(max, 3)}, mean ${f(sum / n, 4)} units of 1000)`);
console.log('by kind: ' + Object.entries(byKind).map(([k, v]) => `${k} ${f(v.pieces / v.strokes, 1)}/stroke max ${f(v.maxPx, 2)}px`).join(', '));
