// The board's words drawn from one picture of their letters (an atlas), on WebGPU: each letter drawn once, at the screen's
// size, and every name, row name and title card is its letters put where the canvas's own text would put them (Leo, 10 Dec:
// "and 2"). Before, each name was a picture of its own: a canvas, its text, a texture, and in Safari a read back of its
// pixels (in a worker, as it stalled the page up to 25 ms); a zoom that cut 400 names anew made 400 of them. Now a new name
// costs its letters' places, measured once, and a letter not drawn yet. The 2D canvas keeps a picture a name (paint.ts).
import type { Item, Renderer, Tex } from '../gpu/draw.ts';

export type Line = { t: string; font: string; lh: number; gap?: number };
/** Words as letters: each one's place (css px, from the words' top left), size, and part of the atlas (uv). */
export type Run = { w: number; h: number; tex: Tex; cells: { x: number; y: number; w: number; h: number; uv: readonly [number, number, number, number] }[] };

const SIDE = 2048; // the atlas, in device px
const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter() : null;
const letters = (t: string) => (seg ? [...seg.segment(t)].map((s) => s.segment) : [...t]);

export function atlas(gl: Renderer & Required<Pick<Renderer, 'area' | 'write'>>) {
  const cv = document.createElement('canvas');
  [cv.width, cv.height] = [SIDE, SIDE];
  const x = cv.getContext('2d', { willReadFrequently: true })!;
  x.textBaseline = 'middle';
  const tex = gl.area(SIDE, SIDE);
  type Glyph = { x: number; y: number; w: number; h: number; left: number; dpr: number };
  let glyphs = new Map<string, Glyph>();
  let [cx, cy, rowH] = [1, 1, 0];
  let dirty: [number, number, number, number] | null = null;
  let full = false;
  // One letter, drawn into the atlas at the screen's size (its own px: crisp, no scaling), with a px of room round it.
  const glyph = (ch: string, font: string, color: string, lh: number, dpr: number): Glyph | null => {
    const key = `${dpr}|${font}|${color}|${ch}`;
    const had = glyphs.get(key);
    if (had) return had;
    x.font = font;
    const m = x.measureText(ch);
    const left = Math.max(0, m.actualBoundingBoxLeft || 0);
    const w = Math.ceil((left + Math.max(m.width, m.actualBoundingBoxRight || 0)) * dpr) + 2;
    const h = Math.ceil(lh * dpr);
    if (cx + w + 1 > SIDE) [cx, cy, rowH] = [1, cy + rowH + 1, 0];
    if (cy + h + 1 > SIDE) return ((full = true), null); // (cleared and drawn again in the next paint: reset)
    const g = { x: cx, y: cy, w, h, left, dpr };
    x.save();
    x.setTransform(dpr, 0, 0, dpr, cx + 1, cy);
    x.fillStyle = color;
    x.fillText(ch, left, lh / 2);
    x.restore();
    dirty = dirty ? [Math.min(dirty[0], cx), Math.min(dirty[1], cy), Math.max(dirty[2], cx + w), Math.max(dirty[3], cy + h)] : [cx, cy, cx + w, cy + h];
    cx += w + 1;
    rowH = Math.max(rowH, h);
    glyphs.set(key, g);
    return g;
  };
  // Where each letter starts: the width of the words before it, as the canvas measures them (so kerning is kept).
  const starts = new Map<string, number[]>();
  const placesOf = (t: string, font: string, ls: string[]) => {
    const key = `${font}|${t}`;
    let out = starts.get(key);
    if (out) return out;
    x.font = font;
    out = [];
    let pre = '';
    for (const l of ls) {
      out.push(pre ? x.measureText(pre).width : 0);
      pre += l;
    }
    out.push(x.measureText(t).width);
    if (starts.size > 4000) starts.clear();
    starts.set(key, out);
    return out;
  };
  /** The words' letters, laid out as the canvas would draw them in lines; null when the atlas filled up (made again next time). */
  const run = (lines: Line[], color: string): Run | null => {
    const dpr = devicePixelRatio || 1;
    const cells: Run['cells'] = [];
    let [w, y] = [1, 0];
    for (const l of lines) {
      const ls = letters(l.t);
      const xs = placesOf(l.t, l.font, ls);
      w = Math.max(w, xs[ls.length]);
      for (let i = 0; i < ls.length; i++) {
        if (!ls[i].trim()) continue;
        const g = glyph(ls[i], l.font, color, l.lh, dpr);
        if (!g) return null;
        // (on a whole device px: a letter between two would be drawn soft)
        const gx = Math.round((xs[i] - g.left) * dpr - 1) / dpr;
        cells.push({ x: gx, y, w: g.w / dpr, h: g.h / dpr, uv: [g.x / SIDE, g.y / SIDE, (g.x + g.w) / SIDE, (g.y + g.h) / SIDE] });
      }
      y += l.lh + (l.gap || 0);
    }
    return { w: Math.min(2048, Math.ceil(w) + 2), h: y, tex, cells };
  };
  /** Its letters as items at x, y (css px of the board's box). */
  const items = (r: Run, ox: number, oy: number, extra: Partial<Item>, out: Item[]) => {
    for (const a of r.cells) out.push({ x: ox + a.x, y: oy + a.y, w: a.w, h: a.h, tex: r.tex, uv: a.uv, ...extra });
  };
  /** The letters drawn since the last paint, sent to the GPU; true when the atlas filled and was cleared (every run is made again). */
  const flush = () => {
    if (full) {
      x.clearRect(0, 0, SIDE, SIDE);
      glyphs = new Map();
      [cx, cy, rowH, full, dirty] = [1, 1, 0, false, [0, 0, SIDE, SIDE]];
      gl.write(tex, cv, 0, 0, SIDE, SIDE);
      dirty = null;
      return true;
    }
    if (dirty) gl.write(tex, cv, dirty[0], dirty[1], dirty[2] - dirty[0], dirty[3] - dirty[1]);
    dirty = null;
    return false;
  };
  return { run, items, flush, drop: () => gl.drop(tex) };
}
