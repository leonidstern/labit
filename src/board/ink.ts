// The drawings on a board, drawn by the board itself with WebGPU (draw.ts INK), still or moving (Leo, 10 Dec: drawings at
// 50,000 strokes, "seamless"): the page laid out and painted every drawing's lines again at each step of a zoom (a second
// a frame) and once more when it stopped. Each drawing is the comment's own points, curved through as the page curves
// them (ink.ts there: Catmull-Rom), each piece as wide as the pen was there; one with no WebGPU stays the page's.
import type { InkPin } from '../widget/boardcam.ts';
import { inkOnScreen, type InkScene, type Renderer } from './draw.ts';
import { pinScale } from './camera.ts';
import type { Ctx, FramePin } from './state.ts';

type Ink = { pts: number[][]; w?: number[][] };
// A drawing's pieces: from point i - 1 to i a curve through them, its handles from the points either side, cut into
// straight pieces, each as wide as the pen was there (to the half px; 3 px with none) and given on: x0, y0, x1, y1 (0–1000
// of its area) and its width in px. A dot is a piece from its point to itself.
// Each curve is cut into as many pieces as keep them within CUT of it (Wang's bound: n straight pieces of a cubic stray
// at most 3/4 of its handles' bend over n² from it), so a tight turn gets as many as it needs (a cut by length, 1 to 4,
// strayed up to 10 px on a fast loop: bench/drawings/geometry.mjs). Then pieces in a row of the same width that one
// straight piece passes within JOIN of are drawn as that one (a straight run, a gentle curve drawn with many points):
// every point of the page's curve stays within CUT + JOIN of a piece, a quarter px on the board at 100 % (1 px at its
// most zoom, 400 %), whatever the area's size (px: the board's px a unit of it, its longer side over 1000).
const CUT = 0.06;
const JOIN = 0.19;
let [cutTo, joinTo] = [CUT, JOIN]; // (in the area's units: CUT and JOIN over its px a unit)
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
// The piece being grown: from (ax, ay) to the last point taken (lx, ly), at width aw; the cone of directions it may
// still end in, from (lox, loy) round to (hix, hiy) (open: any yet), and how far its furthest point is. Kept out here, not
// in a closure's variables: cutting took twice as long so (V8).
const grow = { ax: 0, ay: 0, lx: 0, ly: 0, aw: 0, far: 0, open: false, lox: 0, loy: 0, hix: 0, hiy: 0 };
// Whether the piece can end at (x, y), passing within JOIN of every point it took: if so it takes it (its cone narrowed).
function take(x: number, y: number) {
  const dx = x - grow.ax;
  const dy = y - grow.ay;
  const d2 = dx * dx + dy * dy;
  if (d2 < grow.far * grow.far) return false; // (back nearer its start than a point before: not on one straight piece)
  if (d2 <= joinTo * joinTo) return true; // (near its start: on any piece from it)
  if (grow.open && (grow.lox * dy - grow.loy * dx < 0 || dx * grow.hiy - dy * grow.hix < 0)) return false;
  // Its own cone: its direction turned JOIN's angle each way; the cone kept is what both allow.
  const d = Math.sqrt(d2);
  const sn = joinTo / d;
  const cs = Math.sqrt(1 - sn * sn);
  const ux = dx / d;
  const uy = dy / d;
  const l1x = ux * cs + uy * sn;
  const l1y = uy * cs - ux * sn;
  const h1x = ux * cs - uy * sn;
  const h1y = uy * cs + ux * sn;
  if (!grow.open || grow.lox * l1y - grow.loy * l1x > 0) {
    grow.lox = l1x;
    grow.loy = l1y;
  }
  if (!grow.open || h1x * grow.hiy - h1y * grow.hix > 0) {
    grow.hix = h1x;
    grow.hiy = h1y;
  }
  grow.far = d;
  grow.open = true;
  return true;
}
// A piece ends at the last point taken; the next starts there.
function anew(w: number) {
  put(grow.ax, grow.ay, grow.lx, grow.ly, grow.aw);
  grow.ax = grow.lx;
  grow.ay = grow.ly;
  grow.aw = w;
  grow.far = 0;
  grow.open = false;
}
/** A drawing cut into pieces, in `cut` (how many), px: the board's px a unit of its area. */
function pieces(ink: Ink, px: number) {
  used = 0;
  [cutTo, joinTo] = [CUT / px, JOIN / px];
  for (let s = 0; s < ink.pts.length; s++) {
    const p = ink.pts[s];
    const m = p.length >> 1;
    const w = ink.w?.[s]?.length === m ? ink.w[s] : null;
    if (m === 1) put(p[0], p[1], p[0], p[1], w ? Math.max(0.5, Math.round(w[0] / 5) / 2) : 3);
    if (m < 2) continue;
    Object.assign(grow, { ax: p[0], ay: p[1], lx: p[0], ly: p[1], aw: -1, far: 0, open: false });
    for (let i = 1; i < m; i++) {
      const [a, b, c, e] = [Math.max(0, i - 2) * 2, (i - 1) * 2, i * 2, Math.min(m - 1, i + 1) * 2];
      const [x0, y0, x3, y3] = [p[b], p[b + 1], p[c], p[c + 1]];
      const [x1, y1, x2, y2] = [x0 + (x3 - p[a]) / 6, y0 + (y3 - p[a + 1]) / 6, x3 - (p[e] - x0) / 6, y3 - (p[e + 1] - y0) / 6];
      const lw = w ? Math.max(0.5, Math.round((w[i - 1] + w[i]) / 10) / 2) : 3; // (as the page: to the half px; 3 px with none)
      if (lw !== grow.aw) {
        if (grow.aw > 0) anew(lw); // (a new width: a new piece, from where the last ends)
        else grow.aw = lw;
      }
      const [b1, b2, b3, b4] = [x0 - 2 * x1 + x2, y0 - 2 * y1 + y2, x1 - 2 * x2 + x3, y1 - 2 * y2 + y3];
      const n = Math.min(64, Math.ceil(Math.sqrt((0.75 * Math.sqrt(Math.max(b1 * b1 + b2 * b2, b3 * b3 + b4 * b4))) / cutTo)) || 1);
      // Its cut points by forward differences (the cubic's steps in t = 1/n, each from the last by three additions).
      const [h, h2, h3, cx, cy] = [1 / n, 1 / (n * n), 1 / (n * n * n), x3 - 3 * x2 + 3 * x1 - x0, y3 - 3 * y2 + 3 * y1 - y0];
      let [x, y, dx, dy] = [x0, y0, 3 * (x1 - x0) * h + 3 * b1 * h2 + cx * h3, 3 * (y1 - y0) * h + 3 * b2 * h2 + cy * h3];
      let [ddx, ddy] = [6 * b1 * h2 + 6 * cx * h3, 6 * b2 * h2 + 6 * cy * h3];
      for (let k = 1; k <= n; k++) {
        if (k < n) {
          x += dx;
          y += dy;
          dx += ddx;
          dy += ddy;
          ddx += 6 * cx * h3;
          ddy += 6 * cy * h3;
        } else [x, y] = [x3, y3]; // (its end exactly where the next curve starts)
        if (!take(x, y)) {
          anew(grow.aw);
          take(x, y);
        }
        grow.lx = x;
        grow.ly = y;
      }
    }
    put(grow.ax, grow.ay, grow.lx, grow.ly, grow.aw);
  }
  return used / 5;
}
// Its pieces as the GPU holds them, three 32-bit words each (12 bytes, half of five floats, so 100,000 strokes fit a
// GPU's usual 128 MB buffer): x0 and y0 in 16 bits each (−250 to 1250 of its area: a curve's handles pass its edges, to
// 1/40 of a unit), x1 and y1, and its place in the list (24 bits) with its width in quarter px (8 bits). Made once a
// drawing (cut for its area's size then), its place 0: it is written in as it is handed over (draw.ts INK reads them so).
const Q = 65535 / 1500;
const q16 = (v: number) => Math.max(0, Math.min(65535, Math.round((v + 250) * Q)));
const packed = new WeakMap<object, Uint32Array>();
function packOf(ink: Ink, px: number) {
  let out = packed.get(ink);
  if (out) return out;
  const n = pieces(ink, px);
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
  const n = pieces(ink, Math.max(bw, bh) / 1000);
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

/** What the renderer holds of the drawings (paint.ts): the drawings (their lines), how many pieces, each one's area on
 *  the board (in the board's px, with its colour and opacity) and the camera they were last drawn at; the drawings' pins
 *  being dragged (a live list) and each pin's place in the list. */
export type InkHeld = { moved?: number; settle?: ReturnType<typeof setTimeout>; inks: unknown[]; n?: number; board?: Float32Array; cam?: string; drag?: HTMLCollectionOf<Element>; dragOf?: Node; at?: WeakMap<Element, number>; seen?: Float32Array; seenAt?: string };

// A drawing's area on the board (board px, as the camera's 0,0 and zoom 1), its colour and opacity, at o in board.
function areaOf(b: Ctx, g: InkPin, board: Float32Array, o: number) {
  const p = b.spot(g.a as FramePin);
  if (!p.zone) return board.fill(0, o, o + 8);
  const { cam } = b;
  const [r, gr, bl] = rgb(g.color);
  board.set([(p.zone.left - scrollX - b.ox) / cam.z - cam.x, (p.zone.top - scrollY - b.oy) / cam.z - cam.y, p.zone.width / cam.z, p.zone.height / cam.z, r, gr, bl, g.alpha], o);
}

/** The board's drawings for this frame: their pieces handed to the renderer when the drawings changed (only the new ones
 *  when drawings were added, as a drawing is drawn), each one's area on the board, and the camera: the renderer puts the
 *  areas on the screen (a pan or zoom writes nothing a drawing). */
export function inkScene(b: Ctx, gl: Renderer, held: InkHeld): InkScene | undefined {
  const list = b.inks;
  if (!list?.length || !gl.ink) return;
  let kept = 0;
  while (kept < list.length && kept < held.inks.length && same(list[kept].ink as Ink, held.inks[kept] as Ink)) kept++;
  const changed = kept !== list.length || kept !== held.inks.length;
  // Added at the end (a new drawing; the lab's reply to a save): only those go to the GPU, after what it has. Else all.
  const from = changed && kept === held.inks.length && kept > 0 ? kept : 0;
  if (changed && gl.kind !== '2d') {
    const parts = list.slice(from).map((g) => {
      const z = b.spot(g.a as FramePin).zone; // (its area's size on the board: how fine to cut it)
      return packOf(g.ink as Ink, z ? Math.max(z.width, z.height) / b.cam.z / 1000 || 1 : 1);
    });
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
    held.n = at + add.length / 3;
  }
  if (changed) {
    held.inks = list.map((g) => g.ink); // (the canvas draws each drawing's own paths: nothing to hand over)
    held.at = new WeakMap(list.map((g, k) => [g.pin, k]));
  } else for (let i = 0; i < list.length; i++) held.inks[i] = list[i].ink; // (the same lines read again: the newest copy)
  // Each drawing's area on the board, worked out again when anything but the camera moved (a frame dragged, a picture taken
  // again, a pin moved), else held: a pan or zoom only moves them all, without asking each where it is (2,000 drawings a
  // frame). Drawings added at the end: only theirs (a stroke drawn on a board of 10,000 asked each of them again).
  const { cam } = b;
  const at = `${cam.x},${cam.y},${cam.z}`;
  const had = held.board;
  if (had && from && had.length === from * 8) {
    const board = new Float32Array(list.length * 8);
    board.set(had);
    for (let k = from; k < list.length; k++) areaOf(b, list[k], board, k * 8);
    held.board = board;
  } else if (!had || held.cam === at || changed || had.length !== list.length * 8) {
    const board = new Float32Array(list.length * 8);
    for (let k = 0; k < list.length; k++) areaOf(b, list[k], board, k * 8);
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
  // Drawn: none far out or before the board shows (as the pins: api.ts spot), not one being dragged (the page shows that
  // one's own lines as it goes: found in a live list of the pins being dragged, not by asking each pin); the GPU leaves out
  // what is off the screen.
  const layer = list[0].pin.parentNode as Element | null;
  if (layer && held.dragOf !== layer) [held.drag, held.dragOf] = [layer.getElementsByClassName('dragging'), layer];
  const dragged = held.drag?.length ? held.at?.get(held.drag[0]) : undefined;
  const board = held.board!;
  const scene: InkScene = { zones: board, z: cam.z, cam: { x: cam.x, y: cam.y }, on: Boolean(b.shown && pinScale(cam.z)), skip: dragged ?? -1 };
  // Where each is on the screen, for a hit test (api.ts inkNear): worked out when asked, once a camera.
  b.inkZones = () => {
    const key = `${at},${scene.on},${scene.skip}`;
    if (held.seen?.length === board.length && held.seenAt === key && held.board === board) return held.seen;
    const seen = held.seen?.length === board.length ? held.seen : new Float32Array(board.length);
    held.seenAt = key;
    held.seen = seen;
    inkOnScreen(scene, seen);
    return seen;
  };
  if (gl.kind !== '2d') return scene;
  const moving = performance.now() - (held.moved || 0) < 150;
  return { ...scene, moving, from: board, lines: (k: number) => pathsOf(list[k].ink as Ink, board[k * 8 + 2], board[k * 8 + 3]) };
}
/** Whether a drawing's lines pass within r px of a point (l, t: on the board's box), its area at x, y, w × h there. */
export function inkHit(ink: Ink, x: number, y: number, w: number, h: number, l: number, t: number, r: number) {
  // Its pieces as packed for the GPU (held: made once a drawing), read back in px from the area's corner less a quarter
  // (their 0 is −250 of 1000), squared distances, done at the first piece near enough.
  const s = packed.get(ink) || packOf(ink, 1); // (as cut for the GPU; the 2D canvas's, to a quarter unit: a hit is 16 px)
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
export const inkPieces = (ink: Ink, on: (x0: number, y0: number, x1: number, y1: number, lw: number) => void, px = 1) => {
  const n = pieces(ink, px);
  for (let i = 0; i < n * 5; i += 5) on(cut[i], cut[i + 1], cut[i + 2], cut[i + 3], cut[i + 4]);
};
export { packOf as inkPack };
