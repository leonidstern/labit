// The board's drawing pieces (src/board/ink.ts): every point of the curve the page draws (Catmull-Rom → Bezier, as
// src/widget/ink.ts) stays within a quarter px of a piece on the board at 100 % (a quarter unit of 1000 on a 1000 px area,
// more on a smaller one), a straight line is one piece, a dot is a dot, a pen keeps its widths, and a hit test answers as
// the curve does.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { inkPieces, inkPack, inkHit } = await import('../src/board/ink.ts');
const all = (ink, px) => {
  const out = [];
  inkPieces(ink, (x0, y0, x1, y1, lw) => out.push([x0, y0, x1, y1, lw]), px);
  return out;
};
// The page's curve from point i to i + 1, at t.
const curveAt = (p, i, t) => {
  const m = p.length >> 1;
  const P = (k) => Math.max(0, Math.min(m - 1, k)) * 2;
  const [a, b, c, e] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
  const q = [p[b], p[b + 1], p[b] + (p[c] - p[a]) / 6, p[b + 1] + (p[c + 1] - p[a + 1]) / 6, p[c] - (p[e] - p[b]) / 6, p[c + 1] - (p[e + 1] - p[b + 1]) / 6, p[c], p[c + 1]];
  const u = 1 - t;
  return [0, 1].map((j) => u * u * u * q[j] + 3 * u * u * t * q[2 + j] + 3 * u * t * t * q[4 + j] + t * t * t * q[6 + j]);
};
const near = (segs, [x, y]) => Math.min(...segs.map(([x0, y0, x1, y1]) => {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const h = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - x0 - dx * h, y - y0 - dy * h);
}));

test('board ink: the pieces stay within a quarter px of the page curve, tight loops too', () => {
  // A fast loopy stroke (few points, sharp turns: the old cut by length strayed tens of units here) and a slow wavy one.
  const fast = [];
  for (let i = 0; i < 40; i++) fast.push(500 + 300 * Math.sin(i * 0.9) + i * 3, 500 + 200 * Math.cos(i * 1.7));
  const slow = [];
  for (let i = 0; i < 400; i++) slow.push(100 + i * 2, 500 + 40 * Math.sin(i / 20) + (i % 2) * 0.1);
  for (const p of [fast, slow]) {
    const segs = all({ pts: [p] });
    let worst = 0;
    for (let i = 0; i < p.length / 2 - 1; i++) for (let k = 0; k <= 20; k++) worst = Math.max(worst, near(segs, curveAt(p, i, k / 20)));
    assert.ok(worst <= 0.25, `strays ${worst}`);
    // the pieces run end to end from the first point to the last
    assert.deepEqual(segs[0].slice(0, 2), p.slice(0, 2));
    assert.deepEqual(segs.at(-1).slice(2, 4), p.slice(-2));
    for (let j = 1; j < segs.length; j++) assert.deepEqual(segs[j].slice(0, 2), segs[j - 1].slice(2, 4));
  }
  // On an area of 200 px (a unit a fifth of a px): within 1.25 units, in fewer pieces.
  const small = all({ pts: [fast] }, 0.2);
  let worst = 0;
  for (let i = 0; i < fast.length / 2 - 1; i++) for (let k = 0; k <= 20; k++) worst = Math.max(worst, near(small, curveAt(fast, i, k / 20)));
  assert.ok(worst <= 1.25 && small.length < all({ pts: [fast] }).length * 0.6, `${worst}, ${small.length}`);
  // The slow one is mostly gentle: far fewer pieces than points.
  assert.ok(all({ pts: [slow] }).length < slow.length / 4);
});

test('board ink: a straight line is one piece, a dot is a dot, a pen keeps its widths', () => {
  const line = [];
  for (let i = 0; i <= 100; i++) line.push(100 + i * 8, 200 + i * 4);
  assert.deepEqual(all({ pts: [line] }), [[100, 200, 900, 600, 3]]);
  assert.deepEqual(all({ pts: [[300, 300]], w: [[15]] }), [[300, 300, 300, 300, 1.5]]);
  assert.deepEqual(all({ pts: [[300, 300, 300, 300, 300, 300]] }), [[300, 300, 300, 300, 3]]);
  // a pen thin then thick along a straight line: a piece a width (the span where it changed between), end to end
  const w = Array.from({ length: 101 }, (_, i) => (i < 50 ? 20 : 60));
  const segs = all({ pts: [line], w: [w] });
  assert.deepEqual(segs, [[100, 200, 492, 396, 2], [492, 396, 500, 400, 4], [500, 400, 900, 600, 6]]);
  // packed: three words a piece
  assert.equal(inkPack({ pts: [line], w: [w] }).length, 9);
});

test('board ink: a hit test answers as the curve does', () => {
  const p = [];
  for (let i = 0; i < 60; i++) p.push(500 + 400 * Math.cos(i / 9), 500 + 400 * Math.sin(i / 9));
  const ink = { pts: [p] };
  const [W, H] = [800, 600];
  for (let n = 0; n < 400; n++) {
    const [l, t] = [Math.random() * (W + 40) - 20, Math.random() * (H + 40) - 20];
    let d = Infinity;
    for (let i = 0; i < 59; i++) for (let k = 0; k <= 40; k++) { const [x, y] = curveAt(p, i, k / 40); d = Math.min(d, Math.hypot((x * W) / 1000 - l, (y * H) / 1000 - t)); }
    if (Math.abs(d - 17.5) < 0.5) continue; // (on the edge: half a unit either way)
    assert.equal(inkHit(ink, 0, 0, W, H, l, t, 16), d <= 17.5, `${l}, ${t}: ${d}`);
  }
});
