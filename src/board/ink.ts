// The drawings on a board, drawn by the board itself with WebGPU (draw.ts INK), still or moving (Leo, 10 Dec: drawings at
// 50,000 strokes, "seamless"): the page laid out and painted every drawing's lines again at each step of a zoom (a second
// a frame) and once more when it stopped. Each drawing is the comment's own points, curved through as the page curves
// them (ink.ts there: Catmull-Rom), each piece as wide as the pen was there; one with no WebGPU stays the page's.
import type { InkPin } from '../widget/boardcam.ts';
import type { InkScene, Renderer } from './draw.ts';
import { pinScale } from './camera.ts';
import type { Ctx, FramePin } from './state.ts';

type Ink = { pts: number[][]; w?: number[][] };
// A drawing's pieces: from point i - 1 to i a curve through them, its handles from the points either side, cut into
// straight pieces, each as wide as the pen was there (to the half px; 3 px with none) and given on: x0, y0, x1, y1 (0–1000
// of its area) and its width in px. A dot is a piece from its point to itself.
// Each curve is cut into as many pieces as keep them within CUT of it (Wang's bound: n straight pieces of a cubic stray
// at most 3/4 of its handles' bend over n² from it), so a tight turn gets as many as it needs (a cut by length, 1 to 4,
// strayed up to 88 of 1000 on a fast loop: bench/drawings/geometry.mjs). Then pieces in a row of the same width that one
// straight piece passes within JOIN of are drawn as that one (a straight run, a gentle curve drawn with many points):
// every point of the page's curve stays within CUT + JOIN (0.45 of 1000, under half a px on a 1000 px area) of a piece.
const CUT = 0.1;
const JOIN = 0.35;
// The pieces are written into one list, five numbers a piece (x0, y0, x1, y1, width), grown as needed and used again by
// the next drawing: a drawing's are read out of it before another is cut.
let cut = new Float64Array(5 * 4096);
let used = 0;
const put = (x0: number, y0: number, x1: number, y1: number, lw: number) => {
  if (used + 5 > cut.length) {
    const more = new Float64Array(cut.length * 2);
    more.set(cut);
    cut = more;
  }
  cut[used] = x0;
  cut[used + 1] = y0;
  cut[used + 2] = x1;
  cut[used + 3] = y1;
  cut[used + 4] = lw;
  used += 5;
};
// The piece being grown (g): from (ax, ay) to the last point taken (lx, ly), at width aw; the cone of directions it may
// still end in, from (lox, loy) round to (hix, hiy) (open: any yet), and how far its furthest point is. Kept out here, not
// in a closure's variables: cutting took twice as long so (V8).
const g = { ax: 0, ay: 0, lx: 0, ly: 0, aw: 0, far: 0, open: false, lox: 0, loy: 0, hix: 0, hiy: 0 };
// Whether the piece can end at (x, y), passing within JOIN of every point it took: if so it takes it (its cone narrowed).
function take(x: number, y: number) {
  const dx = x - g.ax;
  const dy = y - g.ay;
  const d2 = dx * dx + dy * dy;
  if (d2 < g.far * g.far) return false; // (back nearer its start than a point before: not on one straight piece)
  if (d2 <= JOIN * JOIN) return true; // (near its start: on any piece from it)
  if (g.open && (g.lox * dy - g.loy * dx < 0 || dx * g.hiy - dy * g.hix < 0)) return false;
  // Its own cone: its direction turned JOIN's angle each way; the cone kept is what both allow.
  const d = Math.sqrt(d2);
  const sn = JOIN / d;
  const cs = Math.sqrt(1 - sn * sn);
  const ux = dx / d;
  const uy = dy / d;
  const l1x = ux * cs + uy * sn;
  const l1y = uy * cs - ux * sn;
  const h1x = ux * cs - uy * sn;
  const h1y = uy * cs + ux * sn;
  if (!g.open || g.lox * l1y - g.loy * l1x > 0) {
    g.lox = l1x;
    g.loy = l1y;
  }
  if (!g.open || h1x * g.hiy - h1y * g.hix > 0) {
    g.hix = h1x;
    g.hiy = h1y;
  }
  g.far = d;
  g.open = true;
  return true;
}
// A piece ends at the last point taken; the next starts there.
function anew(w: number) {
  put(g.ax, g.ay, g.lx, g.ly, g.aw);
  g.ax = g.lx;
  g.ay = g.ly;
  g.aw = w;
  g.far = 0;
  g.open = false;
}
/** A drawing cut into pieces, in `cut` (how many). */
function pieces(ink: Ink) {
  used = 0;
  for (let s = 0; s < ink.pts.length; s++) {
    const p = ink.pts[s];
    const m = p.length >> 1;
    const w = ink.w?.[s]?.length === m ? ink.w[s] : null;
    if (m === 1) put(p[0], p[1], p[0], p[1], w ? Math.max(0.5, Math.round(w[0] / 5) / 2) : 3);
    if (m < 2) continue;
    Object.assign(g, { ax: p[0], ay: p[1], lx: p[0], ly: p[1], aw: -1, far: 0, open: false });
    for (let i = 1; i < m; i++) {
      const [a, b, c, e] = [Math.max(0, i - 2) * 2, (i - 1) * 2, i * 2, Math.min(m - 1, i + 1) * 2];
      const [x0, y0, x3, y3] = [p[b], p[b + 1], p[c], p[c + 1]];
      const [x1, y1, x2, y2] = [x0 + (x3 - p[a]) / 6, y0 + (y3 - p[a + 1]) / 6, x3 - (p[e] - x0) / 6, y3 - (p[e + 1] - y0) / 6];
      const lw = w ? Math.max(0.5, Math.round((w[i - 1] + w[i]) / 10) / 2) : 3; // (as the page: to the half px; 3 px with none)
      if (lw !== g.aw) {
        if (g.aw > 0) anew(lw); // (a new width: a new piece, from where the last ends)
        else g.aw = lw;
      }
      const [b1, b2, b3, b4] = [x0 - 2 * x1 + x2, y0 - 2 * y1 + y2, x1 - 2 * x2 + x3, y1 - 2 * y2 + y3];
      const n = Math.min(64, Math.ceil(Math.sqrt((0.75 * Math.sqrt(Math.max(b1 * b1 + b2 * b2, b3 * b3 + b4 * b4))) / CUT)) || 1);
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        const u = 1 - t;
        const [f0, f1, f2, f3] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
        const x = f0 * x0 + f1 * x1 + f2 * x2 + f3 * x3;
        const y = f0 * y0 + f1 * y1 + f2 * y2 + f3 * y3;
        if (!take(x, y)) {
          anew(g.aw);
          take(x, y);
        }
        g.lx = x;
        g.ly = y;
      }
    }
    put(g.ax, g.ay, g.lx, g.ly, g.aw);
  }
  return used / 5;
}
// Its pieces as the GPU holds them, three 32-bit words each (12 bytes, half of five floats, so 100,000 strokes fit a
// GPU's usual 128 MB buffer): x0 and y0 in 16 bits each (−250 to 1250 of its area: a curve's handles pass its edges, to
// 1/40 of a unit), x1 and y1, and its place in the list (24 bits) with its width in quarter px (8 bits). Made once a
// drawing, its place 0: it is written in as it is handed over (draw.ts INK reads them so).
const Q = 65535 / 1500;
const q16 = (v: number) => Math.max(0, Math.min(65535, Math.round((v + 250) * Q)));
const packed = new WeakMap<object, Uint32Array>();
function packOf(ink: Ink) {
  let out = packed.get(ink);
  if (out) return out;
  const n = pieces(ink);
  out = new Uint32Array(n * 3);
  for (let i = 0, o = 0; i < n * 5; i += 5, o += 3) {
    out[o] = (q16(cut[i]) | (q16(cut[i + 1]) << 16)) >>> 0;
    out[o + 1] = (q16(cut[i + 2]) | (q16(cut[i + 3]) << 16)) >>> 0;
    out[o + 2] = Math.max(1, Math.min(255, Math.round(cut[i + 4] * 4)));
  }
  packed.set(ink, out);
  return out;
}
// Its pieces as the 2D canvas draws them (no WebGPU): in the board's px from its area's corner (the area bw × bh), one
// path a width. Made again only if its area's size changed.
const paths = new WeakMap<object, { bw: number; bh: number; list: [number, Path2D][] }>();
function pathsOf(ink: Ink, bw: number, bh: number) {
  const had = paths.get(ink);
  if (had && Math.abs(had.bw - bw) < 0.01 && Math.abs(had.bh - bh) < 0.01) return had.list;
  const by = new Map<number, Path2D>();
  const [kx, ky] = [bw / 1000, bh / 1000];
  const n = pieces(ink);
  for (let i = 0; i < n * 5; i += 5) {
    let p = by.get(cut[i + 4]);
    if (!p) by.set(cut[i + 4], (p = new Path2D()));
    p.moveTo(cut[i] * kx, cut[i + 1] * ky);
    p.lineTo(cut[i + 2] * kx, cut[i + 3] * ky);
  }
  const list = [...by];
  paths.set(ink, { bw, bh, list });
  return list;
}
// The same lines, read again from the lab (a save, a reload of the comments): the same drawing, its pieces held already.
const same = (a: Ink, b: Ink) => a === b || (a.pts.length === b.pts.length && a.pts.every((p, i) => { const o = b.pts[i]; return p.length === o.length && p[0] === o[0] && p[1] === o[1] && p[p.length - 1] === o[o.length - 1]; }) && (a.w?.length || 0) === (b.w?.length || 0));

// A CSS colour as the page gives it (#rrggbb, or rgb(…)), 0..1; the pen's red when it is neither.
const rgb = (c: string) => {
  const h = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})/i.exec(c);
  return (h ? h.slice(1).map((v) => parseInt(v, 16)) : (c.match(/[\d.]+/g) || [229, 72, 77]).slice(0, 3).map(Number)).map((v) => Number(v) / 255);
};

/** What the renderer holds of the drawings (paint.ts): the drawings (their lines), how many pieces, and each one's area on
 *  the board (in the board's px, at the camera it was worked out at, with its colour and opacity). */
export type InkHeld = { moved?: number; settle?: ReturnType<typeof setTimeout>; inks: unknown[]; n?: number; board?: Float32Array; cam?: string };

/** The board's drawings for this frame: their pieces handed to the renderer when the drawings changed (only the new ones
 *  when drawings were added, as a drawing is drawn), and where each is on the screen. */
export function inkScene(b: Ctx, gl: Renderer, held: InkHeld): InkScene | undefined {
  const list = b.inks;
  if (!list?.length || !gl.ink) return;
  let kept = 0;
  while (kept < list.length && kept < held.inks.length && same(list[kept].ink as Ink, held.inks[kept] as Ink)) kept++;
  const changed = kept !== list.length || kept !== held.inks.length;
  if (changed && gl.kind === '2d') {
    held.inks = list.map((g) => g.ink); // (the canvas draws each drawing's own paths: nothing to hand over)
    held.board = undefined;
  } else if (changed) {
    // Added at the end (a new drawing; the lab's reply to a save): only those go to the GPU, after what it has. Else all.
    const from = kept === held.inks.length && kept > 0 ? kept : 0;
    const parts = list.slice(from).map((g) => packOf(g.ink as Ink));
    const add = new Uint32Array(parts.reduce((n, s) => n + s.length, 0));
    let o = 0;
    parts.forEach((s, j) => {
      add.set(s, o);
      const k = (from + j) << 8;
      for (let i = o + 2; i < o + s.length; i += 3) add[i] |= k;
      o += s.length;
    });
    const at = from ? held.n || 0 : 0;
    if (!gl.ink(add, at)) {
      held.inks = [];
      held.n = 0;
      return;
    }
    held.inks = list.map((g) => g.ink);
    held.n = at + add.length / 3;
    held.board = undefined;
  } else for (let i = 0; i < list.length; i++) held.inks[i] = list[i].ink; // (the same lines read again: the newest copy)
  // Each drawing's area on the board, worked out again when anything but the camera moved (a frame dragged, a picture taken
  // again, a pin moved), else held: a pan or zoom only moves them all, without asking each where it is (2,000 drawings a frame).
  const { cam } = b;
  const at = `${cam.x},${cam.y},${cam.z}`;
  if (!held.board || held.cam === at || held.board.length !== list.length * 8) {
    const board = new Float32Array(list.length * 8);
    list.forEach((g: InkPin, k) => {
      const p = b.spot(g.a as FramePin);
      if (!p.zone) return;
      const [r, gr, bl] = rgb(g.color);
      board.set([(p.zone.left - scrollX - b.ox) / cam.z - cam.x, (p.zone.top - scrollY - b.oy) / cam.z - cam.y, p.zone.width / cam.z, p.zone.height / cam.z, r, gr, bl, g.alpha], k * 8);
    });
    held.board = board;
  }
  // A pan or zoom going on (the camera moved in the last 150 ms): the 2D canvas moves the lines it drew, and draws them
  // again once the camera rests (a paint then).
  if (held.cam !== at) {
    held.moved = performance.now();
    if (gl.kind === '2d') {
      clearTimeout(held.settle);
      held.settle = setTimeout(() => b.paint(), 160);
    }
  }
  held.cam = at;
  // On the screen now: none far out or before the board shows (as the pins: api.ts spot), not one being dragged (the page
  // shows that one's own lines as it goes); the GPU leaves out what is off the screen.
  const board = held.board;
  const zones = new Float32Array(board.length);
  if (b.shown && pinScale(cam.z)) {
    for (let k = 0; k < list.length; k++) {
      const o = k * 8;
      if (!board[o + 7] || list[k].pin.classList.contains('dragging')) continue;
      zones.set(board.subarray(o, o + 8), o);
      for (let j = 0; j < 4; j++) zones[o + j] = (board[o + j] + (j ? (j < 2 ? cam.y : 0) : cam.x)) * cam.z;
    }
  }
  b.inkZones = zones;
  if (gl.kind !== '2d') return { zones };
  const moving = performance.now() - (held.moved || 0) < 150;
  return { zones, z: cam.z, cam: { x: cam.x, y: cam.y }, moving, from: board, lines: (k: number) => pathsOf(list[k].ink as Ink, board[k * 8 + 2], board[k * 8 + 3]) };
}

/** Whether a drawing's lines pass within r px of a point (l, t: on the board's box), its area at x, y, w × h there. */
export function inkHit(ink: Ink, x: number, y: number, w: number, h: number, l: number, t: number, r: number) {
  // Its pieces as packed for the GPU (held: made once a drawing), read back in px from the area's corner less a quarter
  // (their 0 is −250 of 1000), squared distances, done at the first piece near enough.
  const s = packOf(ink);
  const [kx, ky, px, py] = [w / 1000 / Q, h / 1000 / Q, l - x + w / 4, t - y + h / 4];
  for (let i = 0; i < s.length; i += 3) {
    const [ax, ay, bx, by] = [(s[i] & 0xffff) * kx, (s[i] >>> 16) * ky, (s[i + 1] & 0xffff) * kx, (s[i + 1] >>> 16) * ky];
    const [dx, dy, ex, ey] = [bx - ax, by - ay, px - ax, py - ay];
    const k = Math.max(0, Math.min(1, (ex * dx + ey * dy) / (dx * dx + dy * dy || 1)));
    const [fx, fy, rr] = [ex - dx * k, ey - dy * k, r + (s[i + 2] & 0xff) / 8];
    if (fx * fx + fy * fy <= rr * rr) return true;
  }
  return false;
}
// (for the geometry bench: bench/drawings/geometry.mjs)
export const inkPieces = (ink: Ink, on: (x0: number, y0: number, x1: number, y1: number, lw: number) => void) => {
  const n = pieces(ink);
  for (let i = 0; i < n * 5; i += 5) on(cut[i], cut[i + 1], cut[i + 2], cut[i + 3], cut[i + 4]);
};
export { packOf as inkPack };
