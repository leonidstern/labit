// The drawings on a board, drawn by the board itself with WebGPU (draw.ts INK), still or moving (Leo, 10 Dec: drawings at
// 50,000 strokes, "seamless"): the page laid out and painted every drawing's lines again at each step of a zoom (a second
// a frame) and once more when it stopped. Each drawing is the comment's own points, curved through as the page curves
// them (ink.ts there: Catmull-Rom), each piece as wide as the pen was there; one with no WebGPU stays the page's.
import type { InkPin } from '../widget/boardcam.ts';
import type { InkScene, Renderer } from './draw.ts';
import type { Ctx, FramePin } from './state.ts';

type Ink = { pts: number[][]; w?: number[][] };
// A drawing's segments, six floats each: x0, y0, x1, y1 (0–1000 of its area), its width in px, and its place in the list
// (written as they are put together). Made once a drawing.
const made = new WeakMap<object, Float32Array>();
export function segsOf(ink: Ink) {
  let out = made.get(ink);
  if (out) return out;
  const all: number[] = [];
  for (const [s, p] of ink.pts.entries()) {
    const m = p.length >> 1;
    const w = ink.w?.[s]?.length === m ? ink.w[s] : null;
    const P = (k: number) => Math.max(0, Math.min(m - 1, k)) * 2;
    if (m === 1) all.push(p[0], p[1], p[0], p[1], w ? Math.max(0.5, Math.round(w[0] / 5) / 2) : 3, 0); // a dot
    // From point i - 1 to i: a curve through them, its handles from the points either side, cut into a few straight pieces.
    for (let i = 1; i < m; i++) {
      const [a, b, c, e] = [P(i - 2), P(i - 1), P(i), P(i + 1)];
      const pts = [p[b], p[b + 1], p[b] + (p[c] - p[a]) / 6, p[b + 1] + (p[c + 1] - p[a + 1]) / 6, p[c] - (p[e] - p[b]) / 6, p[c + 1] - (p[e + 1] - p[b + 1]) / 6, p[c], p[c + 1]];
      const lw = w ? Math.max(0.5, Math.round((w[i - 1] + w[i]) / 10) / 2) : 3; // (as the page: to the half px; 3 px with none)
      const n = Math.max(1, Math.min(4, Math.round(Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1]) / 25)));
      let [x, y] = [pts[0], pts[1]];
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const [u, t2, u2] = [1 - t, t * t, (1 - t) * (1 - t)];
        const nx = u2 * u * pts[0] + 3 * u2 * t * pts[2] + 3 * u * t2 * pts[4] + t2 * t * pts[6];
        const ny = u2 * u * pts[1] + 3 * u2 * t * pts[3] + 3 * u * t2 * pts[5] + t2 * t * pts[7];
        all.push(x, y, nx, ny, lw, 0);
        [x, y] = [nx, ny];
      }
    }
  }
  made.set(ink, (out = new Float32Array(all)));
  return out;
}

// A CSS colour as the page gives it (#rrggbb, or rgb(…)), 0..1; the pen's red when it is neither.
const rgb = (c: string) => {
  const h = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(c);
  return (h ? h.slice(1).map((v) => parseInt(v, 16)) : (c.match(/[\d.]+/g) || [229, 72, 77]).slice(0, 3).map(Number)).map((v) => Number(v) / 255);
};

/** The board's drawings for this frame: their segments handed to the renderer when the drawings changed, and where each is. */
export function inkScene(b: Ctx, gl: Renderer, held: { inks: unknown[] }): InkScene | undefined {
  const list = b.inks;
  if (!list?.length || !gl.ink) return;
  if (list.length !== held.inks.length || list.some((g, i) => g.ink !== held.inks[i])) {
    const parts = list.map((g) => segsOf(g.ink as Ink));
    const all = new Float32Array(parts.reduce((n, s) => n + s.length, 0));
    let o = 0;
    parts.forEach((s, k) => {
      all.set(s, o);
      for (let i = o + 5; i < o + s.length; i += 6) all[i] = k;
      o += s.length;
    });
    held.inks = gl.ink(all) ? list.map((g) => g.ink) : [];
    if (!held.inks.length) return;
  }
  const zones = new Float32Array(list.length * 8);
  list.forEach((g: InkPin, k) => {
    // (not drawn: off the board's box, or being dragged: the page shows that one's own lines as it goes)
    const p = b.spot(g.a as FramePin);
    if (!p.zone || p.clipped || g.pin.classList.contains('dragging')) return;
    const [r, gr, bl] = rgb(g.color);
    zones.set([p.zone.left - scrollX - b.ox, p.zone.top - scrollY - b.oy, p.zone.width, p.zone.height, r, gr, bl, g.alpha], k * 8);
  });
  b.inkZones = zones;
  return { zones };
}

/** Whether a drawing's lines pass within r px of a point (l, t: on the board's box), its area at x, y, w × h there. */
export function inkHit(ink: Ink, x: number, y: number, w: number, h: number, l: number, t: number, r: number) {
  const s = segsOf(ink);
  const [kx, ky] = [w / 1000, h / 1000];
  for (let i = 0; i < s.length; i += 6) {
    const [ax, ay, bx, by] = [x + s[i] * kx, y + s[i + 1] * ky, x + s[i + 2] * kx, y + s[i + 3] * ky];
    const [dx, dy] = [bx - ax, by - ay];
    const k = Math.max(0, Math.min(1, ((l - ax) * dx + (t - ay) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(l - ax - dx * k, t - ay - dy * k) <= r + s[i + 4] / 2) return true;
  }
  return false;
}
