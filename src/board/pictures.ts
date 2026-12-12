// The frames' pictures: fetched, decoded at the size they are shown and handed to the renderer (draw.ts), near the view
// first. One part of a board (state.ts).
import { SAFARI, type Tex } from './draw.ts';
import { previewWidth } from '../../lib/images.mjs';
import { BIG } from './move.ts';
import type { Card, Ctx, Frame, Pic } from './state.ts';

// A picture, in a worker (its own source: String(job)): fetched, decoded at the width asked, no more px than most (bigger than
// the GPU takes in one texture, the renderer holds it in parts: draw.ts), and handed
// back as an ImageBitmap. Safari decoded on the page's own thread, 11 to 32 ms a picture, and a zoom decodes many (Leo,
// 5 Dec: "steel lagging on zoom without pins"). WebGPU copies it on the GPU (copyExternalImageToTexture): writing its
// pixels from the page in strips held Chrome's zoom frames up to 14 ms at 4x CPU, the bitmap 2.7 (bench/boardfps.mjs).
// A picture let go of before it came (its frame gone far from the view) is called off: its download stops ({ cancel: id }),
// and the answer says so (gone), so it isn't fetched again on the page's own thread.
// Asked for its pixels (raw: Safari's WebGPU, which takes them far faster than a bitmap: draw.ts upload), it hands back
// premultiplied RGBA, as copyExternalImageToTexture would have made it, the bitmap closed here.
type Px = { w: number; h: number; b?: ImageBitmap; px?: ArrayBuffer; s?: ImageBitmap[] };
const job = async ({ data }: MessageEvent) => {
  const asks: Map<number, AbortController> = ((self as unknown as { asks?: Map<number, AbortController> }).asks ||= new Map());
  if (data.cancel) return void asks.get(data.cancel)?.abort();
  const { id, url, w, most, raw, small } = data;
  const send = async (W: number, H: number, bm: ImageBitmap) => {
    // For the 2D canvas, its half, quarter and eighth too, made here (draw.ts plain: Chrome makes them on the page's thread).
    const s: ImageBitmap[] = [];
    if (small && Math.max(W, H) >= 256) for (let l = 1; l <= 3; l++) s.push(await createImageBitmap(bm, { resizeWidth: Math.max(1, Math.round(W / 2 ** l)), resizeHeight: Math.max(1, Math.round(H / 2 ** l)), resizeQuality: 'high' }));
    if (!raw) return (self as unknown as Worker).postMessage({ id, w: W, h: H, b: bm, s }, [bm, ...s]);
    const g = new OffscreenCanvas(W, H).getContext('2d')!;
    g.drawImage(bm, 0, 0);
    bm.close();
    const d = g.getImageData(0, 0, W, H).data;
    for (let i = 3; i < d.length; i += 4) {
      const al = d[i];
      if (al === 255) continue;
      d[i - 3] = (d[i - 3] * al + 127) / 255;
      d[i - 2] = (d[i - 2] * al + 127) / 255;
      d[i - 1] = (d[i - 1] * al + 127) / 255;
    }
    (self as unknown as Worker).postMessage({ id, w: W, h: H, px: d.buffer }, [d.buffer]);
  };
  const a = new AbortController();
  asks.set(id, a);
  try {
    const b = await (await fetch(url, { signal: a.signal })).blob();
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(b, { resizeWidth: w, resizeQuality: 'high' });
    } catch {
      bmp = await createImageBitmap(b);
    }
    const k = Math.min(1, Math.sqrt(most / (bmp.width * bmp.height)));
    const [W, H] = [Math.max(1, Math.floor(bmp.width * k)), Math.max(1, Math.floor(bmp.height * k))];
    if (k === 1) return await send(W, H, bmp);
    const o = new OffscreenCanvas(W, H);
    const g = o.getContext('2d')!;
    g.drawImage(bmp, 0, 0, W, H);
    bmp.close();
    await send(W, H, o.transferToImageBitmap());
  } catch {
    (self as unknown as Worker).postMessage({ id, gone: a.signal.aborted });
  } finally {
    asks.delete(id);
  }
};

// A picture is drawn at the size it is shown (Leo, 4 Dec: "Resize in the browser"): fetched, decoded off
// the main thread at the frame's width on the screen × devicePixelRatio (createImageBitmap's resize) and handed to the
// renderer, the full-size decode never kept (32 screenshots held whole at 2880 px were 150 megapixels, and Safari lagged:
// Leo, 4 Dec). A page's picture is the lab's screenshot of it, a pasted one its own file. Only a picture near the view has
// one (near, from wake()); one far off lets it go once the camera rests. Sizes go in steps, so a zoom decodes a picture
// again only now and then: a bigger one as soon as the zoom passes a step (the one there is scaled till it comes), a
// smaller one once the camera rests and it is under half the one drawn. Never over the picture's own width, nor over MOST px.
// Shown no wider than its preview (lib/images.mjs previewWidth: 160 to 320 px), a picture is its preview, fetched instead
// of the whole file: zoomed out on a phone, a shared board of 369 screenshots fetched 39 MB of full pictures for frames
// 30 px wide, and stood as empty outlines over 5G. Shown bigger, the picture itself, the preview drawn till it is there.
const STEPS = [256, 512, 1024, 1536, 2048, 3072, 4096];
const THUMB = 128;
const MOST = 40e6; // the most px of one decoded picture (160 MB): a 16384 px tall one is drawn 2441 wide at most
// A page's sharp strips (lib/shots.ts tiles): shown bigger than its picture can show it, the strips on the screen and near it
// are drawn over the picture, each decoded at the size it is shown, as a picture is; the rest let go once the camera rests.
// So a long page is as sharp as a short one at any zoom (Leo, 9 Dec: "why its live page why not webgpu?"), and only the
// strips in view are held (a 1280 × 15040 page at 90 % on a 2x screen: one or two of 2304 × 7373, not all four).
type Shot = NonNullable<Frame['shot']>;
const HIC = typeof CanvasRenderingContext2D !== 'undefined' && 'drawElementImage' in CanvasRenderingContext2D.prototype;
/** A page drawn as a picture by this browser, no screenshot: its HTML laid out in a canvas (layoutsubtree) and drawn with
 *  drawElementImage at w px wide; its scripts left out. null when it can't be. */
// A page that is one SVG of shapes the board can draw itself on the GPU (draw.ts SHAPES), each its own layer:
// rect, circle, ellipse (a rect with round ends), line and polyline (each segment a turned rect with round ends: icons),
// with a fill that is a colour or a two-stop linearGradient, a stroke and its width, opacity, a turn about a point, and a
// blur (filter → feGaussianBlur: shadows); and text (drawn into a picture of its words, laid over the shapes: textsOf).
// Anything else in it (paths, images, styles, groups): null, and the page is a picture as before.
let colorCtx: OffscreenCanvasRenderingContext2D | null = null;
let VARS: string[] | null = null; // (while a page is read: its variables' names, a var(--x) colour the -(index + 1) of x)
const rgbaOf = (c: string): [number, number, number, number] => {
  const vm = VARS && /^\s*var\(--([\w-]+)\)\s*$/.exec(c);
  if (vm && VARS) {
    let i = VARS.indexOf(vm[1]);
    if (i < 0) i = VARS.push(vm[1]) - 1;
    return [-(i + 1), 0, 0, 1];
  }
  colorCtx ||= new OffscreenCanvas(1, 1).getContext('2d')!;
  colorCtx.fillStyle = '#000';
  colorCtx.fillStyle = c.trim();
  const v = colorCtx.fillStyle;
  const m = /^#([0-9a-f]{6})$/i.exec(v) || null;
  if (m) return [...[0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255), 1] as [number, number, number, number];
  const r = /rgba?\(([^)]+)\)/.exec(v);
  const n = r ? r[1].split(',').map(Number) : [0, 0, 0, 1];
  return [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
};
// A page's words in its variables' colours: each keeps what it says (var(--x)), and takes the mode's value of it now
export const setWordVars = (words: Words[], v: Vars, mode = varMode()) => {
  for (const w of words) {
    const raw = (w.vf ??= JSON.stringify([w.fill, w.icon?.color, w.icon?.paths.map((q) => [q.fill, q.stroke])]));
    if (!raw.includes('var(')) continue;
    const [f, ic, ps] = JSON.parse(raw) as [string, string | undefined, [string | null, string | null][] | undefined];
    w.fill = resolveVars(f, v, mode);
    if (w.icon && ic) w.icon.color = resolveVars(ic, v, mode);
    w.icon?.paths.forEach((q, i) => { q.fill = ps?.[i][0] != null ? resolveVars(ps[i][0]!, v, mode) : q.fill; q.stroke = ps?.[i][1] != null ? resolveVars(ps[i][1]!, v, mode) : q.stroke; });
  }
};
// (img: a picture, drawn into the words' picture at its box, cut to its clip's rounded box; cl: the clip of the group it is in,
// frame px x, y, w, h, r: the GPU cuts its run to that box)
export type Words = { x: number; y: number; size: number; weight: string; fill: string; anchor: string; str: string; op: number; family: string; icon?: Icon; img?: { b?: ImageBitmap; w: number; h: number }; cl?: number[]; z?: number; vf?: string };
// (z: a picture drawn by the browser in among the shapes, after the first z of them: the shapes after it go over it)
const ICON_PAD = 6; // (px each side: a stroke may reach past its viewBox)
// An icon: a nested <svg x y width height viewBox> of paths, drawn into the words' picture (Path2D) as a word is.
type Icon = { w: number; h: number; vb: number[]; color: string; paths: { d: string; fill: string | null; stroke: string | null; sw: number; rule: string; cap: string; join: string; op: number; grad?: Lin }[] };
// A free shape's straight gradient, any angle, any stops (each its colour with its own see-through), from x1,y1 to x2,y2 in
// the shape's own px: drawn into the words' picture with it (Leo, 12 Dec: a chart's fill fading to nothing).
type Lin = { x1: number; y1: number; x2: number; y2: number; stops: [number, string][] };
// A shape's animation (an SVG <animate> or <animateTransform> in it, Leo 11 Dec: "drawing mockups and animations with gpu"):
// which of its floats it moves, their values at each key time, the easing between them, its timing.
export type Track = { at: number[]; vals: number[][]; times: number[]; ease: (number[] | null)[]; dur: number; begin: number; rep: number; freeze: boolean };
export type Shapes = { d: Float32Array; words: Words[]; anim: Track[]; wd: Float32Array; wanim: Track[]; refs: Uint32Array; places: Float32Array; vars?: Vars };
// (refs: what is drawn, in order, two u32 each: a shape of d and the place it is moved to (places: dx, dy floats; 0 is none).
// A component's shapes (a <symbol>, put by <use>s) are in d once and drawn at each of its places: Leo 11 Dec "do those")
// (vars: a page's colours by name, as CSS custom properties, in its modes: shapes in a var(--x) colour read it from a table
// on the GPU, so a mode's switch recolours them without a redraw)
export type Vars = { names: string[]; modes: Record<string, Record<string, string>> };
// the mode a board draws its frames' variables in: the system's (light or dark), as a page's prefers-color-scheme
export const varMode = () => (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
export const paletteOf = (v: Vars, mode = varMode()) => new Float32Array(Math.max(1, v.names.length) * 4).map((_, i) => rgbaOf(valueOf(v, v.names[i >> 2], mode) || '#000')[i & 3]);
const valueOf = (v: Vars, name: string | undefined, mode: string): string | undefined => (name ? v.modes[mode]?.[name] ?? v.modes.dark?.[name] ?? Object.values(v.modes)[0]?.[name] : undefined);
// a colour string with var(--x) in it, as its mode has it
export const resolveVars = (c: string, v: Vars | undefined, mode = varMode()) => (v && c.includes('var(') ? c.replace(/var\(--([\w-]+)\)/g, (m, n) => valueOf(v, n, mode) || '#000') : c); // (wd: each word's move and opacity, 3 floats: dx, dy, opacity; wanim: their animations)
const secs = (v: string | null, d = 0) => (!v ? d : /ms$/.test(v) ? parseFloat(v) / 1000 : /min$/.test(v) ? parseFloat(v) * 60 : parseFloat(v) || d);
// a cubic-bezier easing (keySplines), x in 0..1 → y
const bezier = ([x1, y1, x2, y2]: number[], x: number) => {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let [lo, hi, t] = [0, 1, x];
  for (let i = 0; i < 24; i++) ((t = (lo + hi) / 2), at(x1, x2, t) < x ? (lo = t) : (hi = t));
  return at(y1, y2, t);
};
// The shapes at time `ms` (since the frame came): each track's floats put where its key times say.
export const shapesAt = (base: Float32Array, anim: Track[], ms: number) => {
  const d = base.slice();
  const s = ms / 1000;
  for (const a of anim) {
    let t = s - a.begin;
    if (t < 0) continue;
    const loops = t / a.dur;
    if (loops >= a.rep) {
      if (!a.freeze) continue;
      t = a.dur;
    } else t %= a.dur;
    const p = Math.min(1, t / a.dur);
    let k = 0;
    while (k < a.times.length - 2 && p > a.times[k + 1]) k++;
    const span = a.times[k + 1] - a.times[k] || 1;
    let u = Math.min(1, Math.max(0, (p - a.times[k]) / span));
    if (a.ease[k]) u = bezier(a.ease[k]!, u);
    const [v0, v1] = [a.vals[k], a.vals[k + 1] || a.vals[k]];
    a.at.forEach((i, j) => (d[i] = v0[j] + (v1[j] - v0[j]) * u));
  }
  return d;
};
const SHN = 32; // floats a shape: draw.ts SH
// a path's box (the browser's own: a scratch svg, out of sight)
let scratch: SVGSVGElement | null = null;
const boxOf = (d: string): DOMRect | null => {
  if (!scratch) { scratch = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); scratch.setAttribute('style', 'position:fixed;left:-9999px;top:0;width:1px;height:1px;visibility:hidden'); document.body.append(scratch); }
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d); scratch.append(p);
  try { const b = p.getBBox(); return b.width || b.height ? b : null; } catch { return null; } finally { p.remove(); }
};
export const shapesOf = async (src: string, signal?: AbortSignal): Promise<Shapes | null> => {
  const res = await fetch(src, { signal });
  if (!res.ok) return null;
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const els = [...(doc.body?.children || [])].filter((n) => !/^(script|style|link|noscript|template)$/.test(n.localName));
  const svg = els.length === 1 && els[0].localName === 'svg' ? els[0] : null;
  if (!svg) return null;
  let vars: Vars | undefined;
  try { const m = JSON.parse(svg.getAttribute('data-vars') || 'null'); if (m) vars = { names: [], modes: m }; } catch { /* (no variables) */ }
  VARS = vars ? vars.names : null; // (from here, a var(--x) colour is read as x's place in the table: see rgbaOf)
  const grads = new Map<string, number[]>();
  // (a gradient the shader has: two colours, corner to corner. Any other, a pattern: the shape drawn by the browser)
  const fancy = new Set<string>();
  for (const g of svg.querySelectorAll('radialGradient, pattern')) fancy.add(g.id);
  for (const g of svg.querySelectorAll('linearGradient')) {
    const st = [...g.querySelectorAll('stop')];
    if (st.length < 1) continue;
    if (st.length > 2 || g.getAttribute('gradientTransform') || ['x1', 'y1', 'x2', 'y2'].some((a) => g.hasAttribute(a))) { fancy.add(g.id); continue; }
    grads.set(g.id, [...rgbaOf(st[0].getAttribute('stop-color') || '#000').slice(0, 3), ...rgbaOf(st.at(-1)!.getAttribute('stop-color') || '#000').slice(0, 3)]);
  }
  // (any straight gradient in the shape's own box, without a turn: a free shape (path, polygon) draws it itself, below)
  const lins = new Map<string, { at: number[]; stops: [number, string][] }>();
  for (const g of svg.querySelectorAll('linearGradient')) {
    if (g.getAttribute('gradientTransform') || g.getAttribute('gradientUnits') === 'userSpaceOnUse' || g.hasAttribute('href') || g.hasAttribute('xlink:href')) continue;
    const fr = (a: string, d: number) => { const v = g.getAttribute(a); return v == null ? d : /%$/.test(v) ? parseFloat(v) / 100 : Number(v) || 0; };
    const stops = [...g.querySelectorAll('stop')].map((st): [number, string] => {
      const o = st.getAttribute('offset') || '0', c = rgbaOf(st.getAttribute('stop-color') || '#000'), so = Number(st.getAttribute('stop-opacity') ?? 1);
      return [Math.min(1, Math.max(0, /%$/.test(o) ? parseFloat(o) / 100 : Number(o) || 0)), `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3] * so})`];
    });
    if (stops.length) lins.set(g.id, { at: [fr('x1', 0), fr('y1', 0), fr('x2', 1), fr('y2', 0)], stops });
  }
  const blurs = new Map<string, number>();
  for (const f of svg.querySelectorAll('filter')) blurs.set(f.id, Number(f.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')) || 0);
  // (a drop shadow: the shape again under it, moved, blurred, in the shadow's colour)
  const drops = new Map<string, { dx: number; dy: number; blur: number; color: string; op: number }>();
  for (const f of svg.querySelectorAll('filter')) {
    const d = f.querySelector('feDropShadow');
    if (d) drops.set(f.id, { dx: Number(d.getAttribute('dx') ?? 2), dy: Number(d.getAttribute('dy') ?? 2), blur: Number(d.getAttribute('stdDeviation') ?? 2), color: d.getAttribute('flood-color') || '#000', op: Number(d.getAttribute('flood-opacity') ?? 1) });
  }
  // (a clip: a group's clip-path, one rect or circle, as a rounded box x, y, w, h, r; its shapes cut to it on the GPU)
  const clips = new Map<string, number[]>();
  for (const c of svg.querySelectorAll('clipPath')) {
    const q = c.firstElementChild;
    const nn = (k: string) => Number(q?.getAttribute(k)) || 0;
    if (q?.localName === 'rect') clips.set(c.id, [nn('x'), nn('y'), nn('width'), nn('height'), nn('rx') || nn('ry')]);
    else if (q?.localName === 'circle') clips.set(c.id, [nn('cx') - nn('r'), nn('cy') - nn('r'), 2 * nn('r'), 2 * nn('r'), nn('r')]);
  }
  let CL: number[] | null = null; // (the clip the shapes now read are in)
  const refs: number[] = [];
  const places: number[] = [0, 0];
  let REC: number[] | null = null; // (a component's shapes being read: their indices kept, not drawn)
  const syms = new Map<string, number[]>();
  const emit = (...f: number[]) => { const si = out.length / SHN; out.push(...f); if (REC) REC.push(si); else refs.push(si, 0); };
  const loads: Promise<unknown>[] = [];
  const base = new URL(src, location.href);
  const out: number[] = [];
  const words: Words[] = [];
  const anim: Track[] = [];
  const wd: number[] = [];
  const wanim: Track[] = [];
  const num = (n: Element, k: string) => Number(n.getAttribute(k)) || 0;
  // one shape: its box, corners, turn (degrees, about its middle), fill, stroke and the rest from the element
  const put = (n: Element, x: number, y: number, w: number, h: number, r: number, deg: number, fillAttr?: string | null) => { // eslint-disable-line prefer-const
    const fill = fillAttr ?? n.getAttribute('fill') ?? '#000';
    const g = /^url\(#([^)]+)\)$/.exec(fill);
    const fa = g ? 1 : fill === 'none' ? 0 : rgbaOf(fill)[3];
    const cs = g ? grads.get(g[1]) || [0, 0, 0, 0, 0, 0] : fill === 'none' ? [0, 0, 0, 0, 0, 0] : [...rgbaOf(fill).slice(0, 3), ...rgbaOf(fill).slice(0, 3)];
    const sk = n.getAttribute('stroke');
    const sw = sk && sk !== 'none' ? Number(n.getAttribute('stroke-width') ?? 1) : 0;
    const sc = sw ? rgbaOf(sk!) : [0, 0, 0, 1];
    const op = Number(n.getAttribute('opacity') ?? 1); // (the whole shape's; the fill's and the stroke's own alphas below)
    const fid = /^url\(#([^)]+)\)$/.exec(n.getAttribute('filter') || '');
    // (no fill, a stroke only: the shape's own colour is the stroke's, the fill see-through: drawn as a ring)
    const ring = fill === 'none' && sw > 0;
    const drop = fid && drops.get(fid[1]);
    // (its corners: data-r="top-left top-right bottom-right bottom-left"; its dashes)
    const rr = (n.getAttribute('data-r') || '').split(/[\s,]+/).filter(Boolean).map(Number);
    if (rr.length === 4) r = rr[0];
    const corners = rr.length === 4 ? rr.slice(1) : [-1, -1, -1];
    const kind = 0;
    const da = (n.getAttribute('stroke-dasharray') || '').split(/[\s,]+/).filter(Boolean).map(Number);
    const tail = (k: number, dash = [0, 0]) => [...(CL ?? [0, 0, -1, -1, 0]), 0, ...dash, ...corners, k];
    if (drop) { const dc = rgbaOf(drop.color); emit(x + drop.dx, y + drop.dy, w, h, r, (deg * Math.PI) / 180, ...dc.slice(0, 3), ...dc.slice(0, 3), 0, 0, 0, 0, drop.blur, op * dc[3] * drop.op, 0, 0, ...tail(kind)); }
    const o = out.length;
    emit(x, y, w, h, r, (deg * Math.PI) / 180, ...cs, ...sc.slice(0, 3), sw, fid && !drop ? blurs.get(fid[1]) || 0 : 0, op, ring ? 1 : 1 - fa * Number(n.getAttribute('fill-opacity') ?? 1), sc[3] * Number(n.getAttribute('stroke-opacity') ?? 1), ...tail(kind, da.length ? [da[0], da[1] ?? da[0]] : [0, 0]));
    // its animations: each attribute as the floats it moves (a circle's centre and radius as its box)
    const circ = n.localName === 'circle';
    for (const m of n.children) {
      if (m.localName !== 'animate' && m.localName !== 'animateTransform') continue;
      const name = m.localName === 'animateTransform' ? m.getAttribute('type') || 'translate' : m.getAttribute('attributeName') || '';
      const raw = (m.getAttribute('values') || `${m.getAttribute('from') ?? ''};${m.getAttribute('to') ?? ''}`).split(';').map((v) => v.trim()).filter(Boolean);
      const nums = (v: string) => (v.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
      const map: Record<string, [number[], (v: string) => number[]]> = circ
        ? { cx: [[0], (v) => [+v - w / 2]], cy: [[1], (v) => [+v - h / 2]], r: [[0, 1, 2, 3, 4], (v) => [x + w / 2 - +v, y + h / 2 - +v, 2 * +v, 2 * +v, +v]] }
        : { x: [[0], (v) => [+v]], y: [[1], (v) => [+v]], width: [[2], (v) => [+v]], height: [[3], (v) => [+v]], rx: [[4], (v) => [+v]] };
      Object.assign(map, {
        opacity: [[17], (v: string) => [+v]],
        fill: [[6, 7, 8, 9, 10, 11, 18], (v: string) => { const c = rgbaOf(v); return [c[0], c[1], c[2], c[0], c[1], c[2], 1 - c[3]]; }],
        stroke: [[12, 13, 14], (v: string) => rgbaOf(v).slice(0, 3)],
        'stroke-width': [[15], (v: string) => [+v]],
        rotate: [[5], (v: string) => [(nums(v)[0] * Math.PI) / 180]],
        scale: [[0, 1, 2, 3, 4], (v: string) => { const k = nums(v)[0]; return [x + (w * (1 - k)) / 2, y + (h * (1 - k)) / 2, w * k, h * k, r * k]; }],
      });
      const how = map[name];
      if (!how || raw.length < 2) continue;
      const kt = m.getAttribute('keyTimes')?.split(';').map(Number);
      const times = kt?.length === raw.length ? kt : raw.map((_, i) => i / (raw.length - 1));
      const sp = m.getAttribute('calcMode') === 'spline' ? (m.getAttribute('keySplines') || '').split(';').map((q) => q.trim().split(/[\s,]+/).map(Number)) : [];
      const rc = m.getAttribute('repeatCount');
      anim.push({ at: how[0].map((i) => o + i), vals: raw.map(how[1]), times, ease: times.slice(1).map((_, i) => (sp[i]?.length === 4 ? sp[i] : null)), dur: secs(m.getAttribute('dur'), 1), begin: secs(m.getAttribute('begin')), rep: rc === 'indefinite' ? Infinity : Number(rc) || 1, freeze: m.getAttribute('fill') === 'freeze' });
    }
  };
  // ---- what the shader does not draw (a turned group, a gradient of many colours, a blur of what is behind, any other
  // SVG it doesn't know): drawn by the browser into a picture of its box, in among the shapes where it is (z)
  const NS = 'http://www.w3.org/2000/svg';
  const pathOf = (n: Element) => { const p: number[] = []; for (let e: Element = n; e !== svg && e.parentElement; e = e.parentElement) p.unshift([...e.parentElement.children].indexOf(e)); return p; };
  const at = (root: Element, p: number[]) => p.reduce<Element | undefined>((e, i) => e?.children[i], root);
  let liveSvg: Element | null = null;
  const boxIn = (n: Element) => {
    if (!liveSvg) {
      const hold = document.createElement('div');
      hold.setAttribute('style', 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none');
      liveSvg = svg.cloneNode(true) as Element;
      hold.append(liveSvg);
      document.body.append(hold);
    }
    const e = at(liveSvg, pathOf(n));
    if (!e) return null;
    const [a, b] = [e.getBoundingClientRect(), liveSvg.getBoundingClientRect()];
    return a.width || a.height ? { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height } : null;
  };
  const DEFS = 'linearGradient, radialGradient, pattern, filter, clipPath, mask, marker, symbol';
  const inline = async (root: Element) => { // (an SVG drawn as an image loads nothing: its pictures as data)
    for (const im of root.querySelectorAll('image')) {
      const h = im.getAttribute('href') || im.getAttribute('xlink:href');
      if (!h || h.startsWith('data:')) continue;
      const bl = await (await fetch(new URL(h, base), { signal })).blob();
      im.setAttribute('href', await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsDataURL(bl); }));
    }
  };
  const K = 4;
  const drawn = async (n: Element, how: string, [bx, by, bw, bh]: number[]): Promise<ImageBitmap> => {
    const k = Math.min(K, 2048 / Math.max(bw, bh, 1));
    const cv = new OffscreenCanvas(Math.max(1, Math.ceil(bw * k)), Math.max(1, Math.ceil(bh * k)));
    const g = cv.getContext('2d')!;
    const root = document.createElementNS(NS, 'svg');
    root.setAttribute('xmlns', NS);
    root.setAttribute('width', String(cv.width)); root.setAttribute('height', String(cv.height));
    root.setAttribute('viewBox', `${bx} ${by} ${bw} ${bh}`);
    for (const d of svg.querySelectorAll(DEFS)) if (!d.parentElement?.closest(DEFS)) root.append(d.cloneNode(true));
    if (vars) { const st = document.createElementNS(NS, 'style'); const m = varMode(); st.textContent = `svg{${vars.names.concat(Object.keys(vars.modes.dark || {})).map((q) => `--${q}:${valueOf(vars!, q, m)}`).join(';')}}`; root.append(st); }
    if (how === 'self') root.append(n.cloneNode(true));
    else { // (what is under it in its box, blurred, then it: a frosted one)
      const before = svg.cloneNode(true) as Element;
      let e = at(before, pathOf(n))!;
      for (let q: Element = e; q !== before; q = q.parentElement!) while (q.nextElementSibling) q.nextElementSibling.remove();
      e.remove();
      const under = document.createElementNS(NS, 'g');
      under.append(...before.childNodes);
      {
        const f = document.createElementNS(NS, 'filter');
        f.id = '__behind'; f.setAttribute('x', '-50%'); f.setAttribute('y', '-50%'); f.setAttribute('width', '200%'); f.setAttribute('height', '200%');
        f.innerHTML = `<feGaussianBlur stdDeviation="${Number(n.getAttribute('data-backdrop')) / 2 || 5}"/>`;
        root.append(f);
        const cut = document.createElementNS(NS, 'clipPath'); cut.id = '__box';
        e = n.cloneNode(true) as Element;
        cut.innerHTML = `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${Number(n.getAttribute('rx')) || 0}"/>`;
        root.append(cut);
        const gg = document.createElementNS(NS, 'g'); gg.setAttribute('clip-path', 'url(#__box)');
        under.setAttribute('filter', 'url(#__behind)');
        gg.append(under); root.append(gg, e);
      }
    }
    for (const fo of root.querySelectorAll('foreignObject')) fo.remove(); // (HTML in an SVG image taints the picture: none)
    await inline(root);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
    try {
      const im = new Image(); im.src = url; await im.decode();
      g.drawImage(im, 0, 0, cv.width, cv.height);
      return cv.transferToImageBitmap();
    } finally { URL.revokeObjectURL(url); }
  };
  const pieceOf = (n: Element): string | null => {
    const k = n.localName;
    const url = (a: string) => /^url\(#([^)]+)\)$/.exec(n.getAttribute(a) || '')?.[1];
    if (n.hasAttribute('data-backdrop')) return 'backdrop';
    if (k === 'g' && n.getAttribute('transform')) return 'self';
    if (n.hasAttribute('mask')) return 'self';
    const cp = url('clip-path');
    if (cp && !clips.has(cp)) return 'self';
    if ((k === 'path' || k === 'polygon') && !url('stroke') && lins.has(url('fill') || '')) return null; // (it draws its own: below)
    if ([url('fill'), url('stroke')].some((id) => id && fancy.has(id))) return 'self';
    if (k !== 'g' && n.getAttribute('transform') && !/^\s*rotate\([^)]*\)\s*$/.test(n.getAttribute('transform')!)) return 'self';
    return null;
  };
  const piece = (n: Element, how: string) => {
    const bb = boxIn(n);
    if (!bb) return;
    const pad = how === 'self' ? 16 : 0;
    const box = [bb.x - pad, bb.y - pad, bb.w + 2 * pad, bb.h + 2 * pad];
    const iw: Words = { x: box[0], y: box[1], size: 0, weight: '400', fill: '#000', anchor: 'start', str: '', op: 1, family: '', img: { w: box[2], h: box[3] }, z: refs.length / 2, ...(CL ? { cl: CL } : {}) };
    words.push(iw);
    wd.push(0, 0, 1);
    loads.push(drawn(n, how, box).then((b) => (iw.img!.b = b), (e) => console.warn('labit board: a piece the browser draws failed', how, e)));
  };
  // ---- a text that wraps (a foreignObject data-text, its div's words and spans): its lines worked out here, each run a word
  const mt = new OffscreenCanvas(1, 1).getContext('2d')!;
  const wrap = (n: Element) => {
    const [x, y, W] = [num(n, 'x'), num(n, 'y'), num(n, 'width') || 300];
    const size = Number(n.getAttribute('data-size')) || 14, lh = Number(n.getAttribute('data-lh')) || Math.round(size * 1.35);
    const base = { weight: n.getAttribute('data-weight') || '400', fill: n.getAttribute('data-color') || '#fff' };
    const family = n.getAttribute('data-family') || 'system-ui, -apple-system, sans-serif';
    const toks: { s: string; weight: string; fill: string }[] = [];
    const read = (e: Node, st: typeof base) => {
      for (const c of e.childNodes) {
        if (c.nodeType === 3) for (const w of (c.textContent || '').split(/(?<=\s)/)) { if (w) toks.push({ s: w, ...st }); }
        else if (c instanceof Element) { const cs = (c as HTMLElement).style; read(c, { weight: cs?.fontWeight || (c.localName === 'b' || c.localName === 'strong' ? '700' : st.weight), fill: cs?.color || st.fill }); }
      }
    };
    read(n, base);
    const lines: (typeof toks)[] = [[]];
    let used = 0;
    for (const t of toks) {
      mt.font = `${t.weight} ${size}px ${family}`;
      const tw = mt.measureText(t.s.trimEnd()).width;
      if (used + tw > W && lines.at(-1)!.length) { lines.push([]); used = 0; }
      lines.at(-1)!.push(t);
      used += mt.measureText(t.s).width;
    }
    // (data-lines N: no more lines than that, the last ending in "…" where it was cut: CSS line-clamp)
    const L = Number(n.getAttribute('data-lines')) || 0;
    if (L && lines.length > L) {
      lines.length = L;
      const ln = lines[L - 1];
      const wOf = () => ln.reduce((a, t) => { mt.font = `${t.weight} ${size}px ${family}`; return a + mt.measureText(t.s).width; }, 0);
      ln.push({ ...ln.at(-1)!, s: '…' });
      while (ln.length > 1 && wOf() > W) {
        const t = ln[ln.length - 2];
        t.s = t.s.trimEnd().slice(0, -1);
        if (!t.s) ln.splice(ln.length - 2, 1);
      }
      const t = ln[ln.length - 2];
      if (t) t.s = t.s.trimEnd();
    }
    lines.forEach((ln, i) => {
      let cx = x;
      const by = y + i * lh + lh / 2 + size * 0.35;
      for (let j = 0; j < ln.length; ) { // (one run: the words in a row of one style)
        let s2 = '';
        const st = ln[j];
        while (j < ln.length && ln[j].weight === st.weight && ln[j].fill === st.fill) s2 += ln[j++].s;
        const str = j === ln.length ? s2.trimEnd() : s2;
        words.push({ x: cx, y: by, size, weight: st.weight, fill: st.fill, anchor: 'start', str, op: 1, family, ...(CL ? { cl: CL } : {}) });
        wd.push(0, 0, 1);
        mt.font = `${st.weight} ${size}px ${family}`;
        cx += mt.measureText(s2).width;
      }
    });
  };
  const turn = (n: Element) => Number(/rotate\(\s*(-?[\d.]+)/.exec(n.getAttribute('transform') || '')?.[1] || 0);
  const walk = (kids: Iterable<Element>): boolean => {
  for (const n of kids) {
    const k = n.localName;
    if (k === 'defs' || k === 'title' || k === 'desc' || k === 'clipPath' || k === 'filter' || k === 'linearGradient' || k === 'radialGradient' || k === 'pattern' || k === 'mask' || k === 'style' || k === 'symbol') continue;
    if (k === 'use') { // a component: its shapes read once, drawn again at each place it is put
      const id = (n.getAttribute('href') || n.getAttribute('xlink:href') || '').replace(/^#/, '');
      let sym = syms.get(id);
      if (!sym) {
        const def = [...svg.querySelectorAll('symbol')].find((q) => q.id === id);
        if (!def || REC) return false;
        const nw = words.length;
        REC = [];
        const ok = walk(def.children);
        sym = REC;
        REC = null;
        if (!ok || words.length !== nw) return false; // (a component's own shapes only: its words are the page's, outside it)
        syms.set(id, sym);
      }
      places.push(num(n, 'x'), num(n, 'y'));
      for (const si of sym) refs.push(si, places.length / 2 - 1);
      continue;
    }
    const how = pieceOf(n);
    if (how) { piece(n, how); continue; }
    if (k === 'foreignObject' && n.hasAttribute('data-text')) { wrap(n); continue; }
    if (k === 'g') { // a group: its shapes, cut to its clip (inside an outer clip: the inner one)
      const was = CL;
      const cid = /^url\(#([^)]+)\)$/.exec(n.getAttribute('clip-path') || '');
      if (cid && clips.get(cid[1])) CL = clips.get(cid[1])!;
      const ok = walk(n.children);
      CL = was;
      if (!ok) return false;
      continue;
    }
    if (k === 'image') { // a picture: loaded, then drawn into the words' picture
      const href = n.getAttribute('href') || n.getAttribute('xlink:href');
      if (!href) continue;
      const iw: Words = { x: num(n, 'x'), y: num(n, 'y'), size: 0, weight: '400', fill: '#000', anchor: 'start', str: '', op: Number(n.getAttribute('opacity') ?? 1), family: '', img: { w: num(n, 'width'), h: num(n, 'height') }, ...(CL ? { cl: CL } : {}) };
      words.push(iw);
      wd.push(0, 0, 1);
      loads.push(fetch(new URL(href, base), { signal }).then((r) => r.blob()).then((bl) => createImageBitmap(bl)).then((b) => (iw.img!.b = b), () => {}));
      continue;
    }
    if (k === 'path' && n.hasAttribute('data-box')) { // a box with its own corners (each its radius, or smooth): the shader's
      const [bx, by, bw, bh] = n.getAttribute('data-box')!.split(/[\s,]+/).map(Number);
      put(n, bx, by, bw, bh, 0, 0);
      continue;
    }
    if (k === 'path' || k === 'polygon') { // a free shape: drawn as an icon is, its box its own
      const d = k === 'path' ? n.getAttribute('d') || '' : 'M' + (n.getAttribute('points') || '').trim() + 'Z';
      const sk = n.getAttribute('stroke');
      const sw = sk && sk !== 'none' ? Number(n.getAttribute('stroke-width') ?? 1) : 0;
      const bb = boxOf(d);
      if (!bb) continue;
      const [bx, by, bw, bh] = [bb.x - sw, bb.y - sw, bb.width + 2 * sw, bb.height + 2 * sw];
      const gl = lins.get(/^url\(#([^)]+)\)$/.exec(n.getAttribute('fill') || '')?.[1] || '');
      const grad: Lin | undefined = gl && { x1: bb.x + gl.at[0] * bb.width, y1: bb.y + gl.at[1] * bb.height, x2: bb.x + gl.at[2] * bb.width, y2: bb.y + gl.at[3] * bb.height, stops: gl.stops };
      words.push({ x: bx, y: by, size: bh, weight: '400', fill: '#000', anchor: 'start', str: '', op: Number(n.getAttribute('opacity') ?? 1), family: '', icon: { w: bw, h: bh, vb: [bx, by, bw, bh], color: n.getAttribute('fill') || '#000', paths: [{ d, fill: n.getAttribute('fill') ?? '#000', stroke: sk, sw, rule: n.getAttribute('fill-rule') || 'nonzero', cap: n.getAttribute('stroke-linecap') || 'butt', join: n.getAttribute('stroke-linejoin') || 'miter', op: 1, ...(grad ? { grad } : {}) }] }, ...(CL ? { cl: CL } : {}) });
      wd.push(0, 0, 1);
      continue;
    }
    if (k === 'rect') put(n, num(n, 'x'), num(n, 'y'), num(n, 'width'), num(n, 'height'), num(n, 'rx') || num(n, 'ry'), turn(n));
    else if (k === 'circle') put(n, num(n, 'cx') - num(n, 'r'), num(n, 'cy') - num(n, 'r'), num(n, 'r') * 2, num(n, 'r') * 2, num(n, 'r'), 0);
    else if (k === 'ellipse') put(n, num(n, 'cx') - num(n, 'rx'), num(n, 'cy') - num(n, 'ry'), num(n, 'rx') * 2, num(n, 'ry') * 2, Math.min(num(n, 'rx'), num(n, 'ry')), 0);
    else if (k === 'line' || k === 'polyline') {
      const pts = k === 'line' ? [num(n, 'x1'), num(n, 'y1'), num(n, 'x2'), num(n, 'y2')] : (n.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
      const sw = Number(n.getAttribute('stroke-width') ?? 1);
      const col = n.getAttribute('stroke') || '#000';
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const [x1, y1, x2, y2] = pts.slice(i, i + 4);
        const len = Math.hypot(x2 - x1, y2 - y1) + sw; // (round caps: half the width past each end)
        const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
        const lineEl = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
        if (n.getAttribute('opacity')) lineEl.setAttribute('opacity', n.getAttribute('opacity')!);
        put(lineEl, cx - len / 2, cy - sw / 2, len, sw, sw / 2, (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI, col);
      }
    } else if (k === 'text') {
      const st = (a: string, d: string) => n.getAttribute(a) || (n as SVGElement).style?.getPropertyValue(a) || d;
      const [wx, wy] = [num(n, 'x'), num(n, 'y')];
      // its animations (fade, move): its 3 floats, each word's own; an animated opacity is the word's whole opacity
      const o = wd.length;
      let fades = false;
      for (const m of n.children) {
        if (m.localName !== 'animate' && m.localName !== 'animateTransform') continue;
        const name = m.localName === 'animateTransform' ? m.getAttribute('type') || 'translate' : m.getAttribute('attributeName') || '';
        const raw = (m.getAttribute('values') || `${m.getAttribute('from') ?? ''};${m.getAttribute('to') ?? ''}`).split(';').map((v) => v.trim()).filter(Boolean);
        const how: Record<string, [number[], (v: string) => number[]]> = { x: [[0], (v) => [+v - wx]], y: [[1], (v) => [+v - wy]], opacity: [[2], (v) => [+v]], translate: [[0, 1], (v) => { const q = (v.match(/-?[\d.]+/g) || []).map(Number); return [q[0] || 0, q[1] || 0]; }] };
        if (!how[name] || raw.length < 2) continue;
        fades ||= name === 'opacity';
        const kt = m.getAttribute('keyTimes')?.split(';').map(Number);
        const times = kt?.length === raw.length ? kt : raw.map((_, i) => i / (raw.length - 1));
        const sp = m.getAttribute('calcMode') === 'spline' ? (m.getAttribute('keySplines') || '').split(';').map((q) => q.trim().split(/[\s,]+/).map(Number)) : [];
        const rc = m.getAttribute('repeatCount');
        wanim.push({ at: how[name][0].map((i) => o + i), vals: raw.map(how[name][1]), times, ease: times.slice(1).map((_, i) => (sp[i]?.length === 4 ? sp[i] : null)), dur: secs(m.getAttribute('dur'), 1), begin: secs(m.getAttribute('begin')), rep: rc === 'indefinite' ? Infinity : Number(rc) || 1, freeze: m.getAttribute('fill') === 'freeze' });
      }
      wd.push(0, 0, 1);
      // (data-max: no wider than that, cut with "…": CSS text-overflow: ellipsis)
      let str = n.textContent || '';
      const mx = Number(n.getAttribute('data-max')) || 0;
      if (mx) {
        mt.font = `${st('font-weight', '400')} ${st('font-size', '16').replace('px', '')}px ${st('font-family', 'system-ui')}`;
        if (mt.measureText(str).width > mx) { while (str && mt.measureText(str + '…').width > mx) str = str.slice(0, -1); str = str.trimEnd() + '…'; }
      }
      words.push({ x: wx, y: wy, size: Number(st('font-size', '16').replace('px', '')), weight: st('font-weight', '400'), fill: st('fill', '#000'), anchor: st('text-anchor', 'start'), str, op: fades ? 1 : Number(st('opacity', '1')), family: st('font-family', 'system-ui, -apple-system, sans-serif'), ...(CL ? { cl: CL } : {}) });
    } else if (k === 'svg') {
      const vb = (n.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
      const [w, h] = [num(n, 'width'), num(n, 'height')];
      if (vb.length !== 4 || !w || !h) return false;
      const paths = [...n.querySelectorAll('path')].map((q) => ({ d: q.getAttribute('d') || '', fill: q.getAttribute('fill'), stroke: q.getAttribute('stroke'), sw: Number(q.getAttribute('stroke-width') ?? 1), rule: q.getAttribute('fill-rule') || 'nonzero', cap: q.getAttribute('stroke-linecap') || 'butt', join: q.getAttribute('stroke-linejoin') || 'miter', op: Number(q.getAttribute('opacity') ?? 1) }));
      wd.push(0, 0, 1);
      words.push({ x: num(n, 'x'), y: num(n, 'y'), size: h, weight: '400', fill: '#000', anchor: 'start', str: '', op: Number(n.getAttribute('opacity') ?? 1), family: '', icon: { w, h, vb, paths, color: n.getAttribute('color') || '#fff' }, ...(CL ? { cl: CL } : {}) });
    } else return false;
  }
  return true;
  };
  let ok = false;
  try { ok = walk(svg.children); } finally { VARS = null; }
  (liveSvg as Element | null)?.parentElement?.remove();
  if (!ok) return null;
  if (vars) setWordVars(words, vars);
  await Promise.all(loads);
  return { d: new Float32Array(out), words, anim, wd: new Float32Array(wd), wanim, refs: new Uint32Array(refs), places: new Float32Array(places), vars };
};
// A frame's words, drawn once into a picture at `k` px a frame px (sharp until zoomed past it), each run its own place in it:
// where each sits in the frame (x, y, w, h, frame px) and in the picture (u0, v0, u1, v1).
// (demo) sdf: the words' letters as a distance field (alpha: how far a pixel is from a letter's edge, 0.5 on it), drawn by the
// GPU sharp at any zoom in their own colour (Item.sdf); the icons as they were, premultiplied. ?text=bitmap: the old way.
const SPREAD = 8; // (px of the atlas each side of an edge the distance reaches)
// The distance field, worked out in a worker (the main thread keeps painting: Leo 11 Dec, "atlas made off the main thread").
// One source as text, so the worker and the fallback run the same code: each cell's alpha → its distance to an edge.
const FIELD_JS = `function field(px, W, cells, S) {
  const edt = (g, w, h) => {
    const n = Math.max(w, h), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    const one = (len) => {
      let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
      for (let q = 1; q < len; q++) {
        let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
        k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
      }
      for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; d[q] = (q - v[j]) * (q - v[j]) + f[v[j]]; }
    };
    for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = g[y * w + x]; one(h); for (let y = 0; y < h; y++) g[y * w + x] = d[y]; }
    for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = g[y * w + x]; one(w); for (let x = 0; x < w; x++) g[y * w + x] = d[x]; }
  };
  for (const [x0, y0, w, h, keep] of cells) {
    if (keep) { // (a picture or a many-coloured icon: premultiplied, as the GPU blends it)
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const o = (y * W + x) * 4, a = px[o + 3] / 255; px[o] *= a; px[o + 1] *= a; px[o + 2] *= a; }
      continue;
    }
    const N = w * h, outer = new Float64Array(N), inner = new Float64Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const a = px[((y0 + y) * W + x0 + x) * 4 + 3] / 255, i = y * w + x;
      outer[i] = a >= 1 ? 0 : a <= 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2; // (a part-covered pixel: the edge is inside it)
      inner[i] = a <= 0 ? 0 : a >= 1 ? 1e20 : Math.max(0, a - 0.5) ** 2;
    }
    edt(outer, w, h); edt(inner, w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, o = ((y0 + y) * W + x0 + x) * 4, dist = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
      px[o + 3] = Math.max(0, Math.min(255, Math.round(255 * (0.5 - dist / (2 * S)))));
      px[o] = px[o + 1] = px[o + 2] = px[o + 3]; // (premultiplied: a far pixel adds nothing where a neighbour's edge samples it)
    }
  }
  return px;
}`;
let fieldWorker: Worker | null | undefined;
let fieldN = 0;
const fieldOf = (px: Uint8ClampedArray, W: number, cells: number[][]): Promise<Uint8ClampedArray> => {
  if (fieldWorker === undefined) {
    try { fieldWorker = new Worker(URL.createObjectURL(new Blob([`${FIELD_JS}\nonmessage = (e) => { const { id, px, W, cells, S } = e.data; field(px, W, cells, S); postMessage({ id, px }, [px.buffer]); };`], { type: 'text/javascript' }))); }
    catch { fieldWorker = null; }
  }
  if (!fieldWorker) return Promise.resolve(new Function('px', 'W', 'cells', 'S', `${FIELD_JS}; return field(px, W, cells, S);`)(px, W, cells, SPREAD));
  const id = ++fieldN, w = fieldWorker;
  return new Promise((ok) => {
    const on = (e: MessageEvent) => { if (e.data.id !== id) return; w.removeEventListener('message', on); ok(e.data.px); };
    w.addEventListener('message', on);
    w.postMessage({ id, px, W, cells, S: SPREAD }, [px.buffer]);
  });
};
// (an icon whose paths are all one colour: a distance field in that colour, as letters; else a picture as before)
const oneColour = (ic: Icon): string | null => {
  if (ic.paths.some((q) => q.grad)) return null;
  const cs = new Set(ic.paths.flatMap((q) => [q.fill, q.stroke].filter((v) => v && v !== 'none').map((v) => (v === 'currentColor' ? ic.color : v!))));
  if (ic.paths.some((q) => q.fill == null && !q.stroke)) cs.add(ic.color);
  return cs.size === 1 ? [...cs][0] : null;
};
const SDF = !/[?&]text=bitmap\b/.test(typeof location === 'undefined' ? '' : location.search);
export const textsOf = async (words: Words[], k = 4, sdf = SDF): Promise<{ bitmap: ImageBitmap | { data: Uint8Array; width: number; height: number }; items: { x: number; y: number; w: number; h: number; uv: readonly [number, number, number, number]; str: string; sdf?: [number, number, number, number]; cl?: number[]; z?: number }[] } | null> => {
  words = words.filter((w) => !w.img || w.img.b); // (a picture that did not load: none)
  if (!words.length) return null;
  const m = new OffscreenCanvas(1, 1).getContext('2d')!;
  const runs = words.map((w) => {
    if (w.img) return { w, pw: Math.max(1, Math.ceil(w.img.w * k)) + 4, ph: Math.max(1, Math.ceil(w.img.h * k)) + 4, asc: 0, pad: 2 }; // (2 px clear round it: no neighbour bleeds in)
    if (w.icon) { const ip = sdf && oneColour(w.icon) ? Math.max(ICON_PAD, SPREAD + 2) : ICON_PAD; return { w, pw: Math.ceil(w.icon.w * k) + 2 * ip, ph: Math.ceil(w.icon.h * k) + 2 * ip, asc: 0, pad: ip }; }
    // (its width as the page has it, at its own size: drawn k times bigger, a system font turns to its display cut, narrower;
    // the letters spaced out to the page's width. A wrapped line's runs had gaps between them: Leo 11 Dec)
    m.font = `${w.weight} ${w.size}px ${w.family}`;
    const w1 = m.measureText(w.str).width * k;
    m.font = `${w.weight} ${w.size * k}px ${w.family}`;
    const t0 = m.measureText(w.str);
    const ls = w.str.length > 1 ? (w1 - t0.width) / w.str.length : 0;
    const t = { width: Math.max(w1, t0.width), fontBoundingBoxAscent: t0.fontBoundingBoxAscent, fontBoundingBoxDescent: t0.fontBoundingBoxDescent };
    const [asc, desc] = [t.fontBoundingBoxAscent ?? w.size * k * 0.8, t.fontBoundingBoxDescent ?? w.size * k * 0.2];
    const pad = sdf ? SPREAD + 2 : 2;
    return { w, pw: Math.ceil(t.width) + 2 * pad, ph: Math.ceil(asc + desc) + 2 * pad, asc, pad, ls };
  });
  // As square as it packs (a page of many words in one narrow strip ran past 4096 and lost the rest: Leo, 11 Dec, a trade
  // page's order panel with no words on it)
  const area = runs.reduce((s, r) => s + r.pw * r.ph, 0);
  const width = Math.min(4096, Math.max(...runs.map((r) => r.pw), Math.ceil(Math.sqrt(area) * 1.15)));
  let [x, y, row] = [0, 0, 0];
  const at = runs.map((r) => {
    if (x + r.pw > width) [x, y, row] = [0, y + row, 0];
    const p = { x, y };
    x += r.pw;
    row = Math.max(row, r.ph);
    return p;
  });
  // Still more than a picture holds: drawn less sharp, never cut
  if (y + row > 4096 && k > 1) return textsOf(words, Math.max(1, k * Math.sqrt(4096 / (y + row)) * 0.95), sdf);
  const height = Math.min(4096, y + row);
  const cv = new OffscreenCanvas(width, height);
  const g = cv.getContext('2d')!;
  const items = runs.map((r, i) => {
    const { w } = r;
    const cl = w.cl ? { cl: w.cl } : {};
    if (w.img) { // a picture, cut to its clip's rounded box (an avatar's circle)
      g.save();
      g.beginPath();
      g.rect(at[i].x, at[i].y, r.pw, r.ph);
      g.clip();
      const [ix, iy, iw, ih] = [at[i].x + r.pad, at[i].y + r.pad, r.pw - 2 * r.pad, r.ph - 2 * r.pad];
      if (w.cl) { g.beginPath(); g.roundRect(ix + (w.cl[0] - w.x) * k, iy + (w.cl[1] - w.y) * k, w.cl[2] * k, w.cl[3] * k, w.cl[4] * k); g.clip(); }
      g.globalAlpha = w.op;
      // (as the page's own: covering its box, the middle of the picture kept)
      const b = w.img.b!, sc = Math.max(iw / b.width, ih / b.height), [sw, sh] = [iw / sc, ih / sc];
      g.drawImage(b, (b.width - sw) / 2, (b.height - sh) / 2, sw, sh, ix, iy, iw, ih);
      g.restore();
      return { x: w.x - r.pad / k, y: w.y - r.pad / k, w: r.pw / k, h: r.ph / k, uv: [at[i].x / width, at[i].y / height, (at[i].x + r.pw) / width, (at[i].y + r.ph) / height] as const, str: '', ...cl, ...(w.z != null ? { z: w.z } : {}) };
    }
    if (w.icon) {
      const ic = w.icon;
      g.save();
      g.beginPath();
      g.rect(at[i].x, at[i].y, r.pw, r.ph); // (stay in its own cell of the picture)
      g.clip();
      g.globalAlpha = w.op;
      g.translate(at[i].x + r.pad, at[i].y + r.pad);
      g.scale((k * ic.w) / ic.vb[2], (k * ic.h) / ic.vb[3]);
      g.translate(-ic.vb[0], -ic.vb[1]);
      const one = sdf && oneColour(ic);
      for (const q of ic.paths) {
        const p2 = new Path2D(q.d);
        const c = (v: string | null) => (one ? '#fff' : v === 'currentColor' ? ic.color : v);
        g.globalAlpha = one ? q.op : w.op * q.op;
        if (q.grad) { const lg = g.createLinearGradient(q.grad.x1, q.grad.y1, q.grad.x2, q.grad.y2); for (const [o, sc] of q.grad.stops) lg.addColorStop(o, sc); g.fillStyle = lg; g.fill(p2, q.rule as CanvasFillRule); }
        else if (q.fill !== 'none' && !(q.fill == null && q.stroke)) ((g.fillStyle = c(q.fill) || ic.color), g.fill(p2, q.rule as CanvasFillRule));
        if (q.stroke && q.stroke !== 'none') ((g.strokeStyle = c(q.stroke)!), (g.lineWidth = q.sw), (g.lineCap = q.cap as CanvasLineCap), (g.lineJoin = q.join as CanvasLineJoin), g.stroke(p2));
      }
      g.restore();
      const col = one ? ((c) => [c[0], c[1], c[2], c[3] * w.op] as [number, number, number, number])(rgbaOf(one)) : undefined;
      return { x: w.x - r.pad / k, y: w.y - r.pad / k, w: r.pw / k, h: r.ph / k, uv: [at[i].x / width, at[i].y / height, (at[i].x + r.pw) / width, (at[i].y + r.ph) / height] as const, str: '', ...(col ? { sdf: col } : {}), ...cl };
    }
    g.font = `${w.weight} ${w.size * k}px ${w.family}`;
    g.fillStyle = sdf ? '#fff' : w.fill;
    g.globalAlpha = sdf ? 1 : w.op;
    g.textBaseline = 'alphabetic';
    (g as unknown as { letterSpacing: string }).letterSpacing = `${r.ls || 0}px`;
    g.fillText(w.str, at[i].x + r.pad, at[i].y + r.pad + r.asc);
    (g as unknown as { letterSpacing: string }).letterSpacing = '0px';
    const tw = (r.pw - 2 * r.pad) / k;
    const fx = w.anchor === 'middle' ? w.x - tw / 2 : w.anchor === 'end' ? w.x - tw : w.x;
    const col = sdf ? ((c) => [c[0], c[1], c[2], c[3] * w.op] as [number, number, number, number])(rgbaOf(w.fill)) : undefined;
    return { x: fx - r.pad / k, y: w.y - (r.asc + r.pad) / k, w: r.pw / k, h: r.ph / k, uv: [at[i].x / width, at[i].y / height, (at[i].x + r.pw) / width, (at[i].y + r.ph) / height] as const, str: w.str, ...(col ? { sdf: col } : {}), ...cl };
  });
  if (!sdf) return { bitmap: cv.transferToImageBitmap(), items };
  // the letters' cells become distances; the icons' pixels premultiplied (uploaded as they are, not by the browser)
  const cells = runs.map((r, i) => [at[i].x, at[i].y, r.pw, r.ph, r.w.img || (r.w.icon && !oneColour(r.w.icon)) ? 1 : 0]);
  const px = await fieldOf(g.getImageData(0, 0, width, height).data, width, cells);
  return { bitmap: { data: new Uint8Array(px.buffer), width, height }, items };
};
// ?draw=pictures: every page as a picture, never its shapes (to race the two).
const NO_SHAPES = /[?&]draw=pictures\b/.test(location.search) || localStorage.getItem("lab-draw") === "pictures";

// A page without HTML-in-Canvas (Safari, Firefox), and no shot of it: drawn by the browser as an SVG image holding the
// page in a foreignObject, its stylesheets inlined (an image loads nothing of its own). Laid out and painted by the
// browser, at the size asked; its scripts don't run and pictures it links don't come (an image of a page can't fetch).
const foreignPicture = async (doc: Document, src: string, fw: number, fh: number, k: number, signal: AbortSignal): Promise<ImageBitmap | null> => {
  for (const n of doc.querySelectorAll('script, noscript, template')) n.remove();
  const sheets = await Promise.all([...doc.querySelectorAll('link[rel~="stylesheet"][href]')].map(async (l) => {
    const r = await fetch(new URL(l.getAttribute('href')!, new URL(src, location.href)), { signal }).catch(() => null);
    l.remove();
    return r?.ok ? r.text() : '';
  }));
  const css = [...sheets, ...[...doc.querySelectorAll('style')].map((n) => (n.remove(), n.textContent || ''))].join('\n').replace(/(^|[\s,{}])(:root|html|body)(?=[\s,{.:#\[])/g, '$1.lab-fo');
  const wrap = document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
  wrap.setAttribute('class', 'lab-fo');
  wrap.setAttribute('style', `width:${fw}px;height:${fh}px;overflow:hidden;background:#fff;margin:0;transform:scale(${k});transform-origin:0 0`); // (scaled by CSS: WebKit doesn't scale a foreignObject by the SVG's viewBox)
  const style = document.createElementNS('http://www.w3.org/1999/xhtml', 'style');
  style.textContent = css;
  wrap.append(style, ...[...doc.body.childNodes].map((n) => document.importNode(n, true)));
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(fw * k)}" height="${Math.round(fh * k)}" ><foreignObject x="0" y="0" width="${Math.round(fw * k)}" height="${Math.round(fh * k)}">${new XMLSerializer().serializeToString(wrap)}</foreignObject></svg>`;
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const o = new OffscreenCanvas(Math.round(fw * k), Math.round(fh * k));
    o.getContext('2d')!.drawImage(img, 0, 0);
    return o.transferToImageBitmap();
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
};
const livePicture = async (src: string, fw: number, fh: number, w: number, signal: AbortSignal, plain = false): Promise<ImageBitmap | null> => {
  const res = await fetch(src, { signal });
  if (!res.ok) return null;
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const k = w / fw;
  // A page that is one SVG (its layers: a rect, a path… each): drawn from it as vectors at the size asked, no layout, no
  // screenshot, so sharp at any zoom.
  // (the lab's own widget script, added to every page it serves, is not part of the page)
  const els = [...(doc.body?.children || [])].filter((n) => !/^(script|style|link|noscript|template)$/.test(n.localName));
  const svg = els.length === 1 && els[0].localName === 'svg' ? (els[0] as SVGSVGElement) : null;
  if (svg) {
    const [vw, vh] = [Number(svg.getAttribute('width')) || fw, Number(svg.getAttribute('height')) || fh];
    if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('width', String(Math.round(vw * k)));
    svg.setAttribute('height', String(Math.round(vh * k)));
    const img = new Image();
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    try {
      img.src = url;
      await img.decode();
      const o = new OffscreenCanvas(Math.round(w), Math.round(fh * k));
      const g = o.getContext('2d')!;
      g.fillStyle = '#fff';
      g.fillRect(0, 0, o.width, o.height);
      g.drawImage(img, 0, 0);
      return o.transferToImageBitmap();
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  // Other browsers: the page drawn through an SVG's foreignObject, on the 2D board only. Such a picture is "cross-origin"
  // to WebGPU (Safari: copyExternalImageToTexture refuses it, and its pixels can't be read): there it needs a shot.
  if (!HIC) return plain ? foreignPicture(doc, src, fw, fh, k, signal) : null;
  for (const n of doc.querySelectorAll('script')) n.remove();
  const cv = document.createElement('canvas');
  cv.setAttribute('layoutsubtree', ''); // (Chrome)
  cv.setAttribute('content', 'drawable'); // (and what drawElementImage asks of it)
  [cv.width, cv.height] = [Math.round(w), Math.round(fh * k)];
  cv.style.cssText = `position:fixed;left:0;top:0;width:${fw}px;height:${fh}px;opacity:0;pointer-events:none;z-index:-1`;
  const host = document.createElement('div');
  host.setAttribute('drawable', '');
  host.style.cssText = `display:block;width:${fw}px;height:${fh}px;overflow:hidden;background:#fff`;
  const css = [...doc.querySelectorAll('style')].map((n) => n.textContent!.replace(/\b(html|body)\b/g, ':host')).join('\n');
  host.attachShadow({ mode: 'open' }).innerHTML = `<style>${css}</style>${doc.body.innerHTML}`;
  cv.append(host);
  document.body.append(cv);
  try {
    const g = cv.getContext('2d')!;
    const drawn = await new Promise<boolean>((ok) => {
      const t = setTimeout(() => ok(false), 4000);
      (cv as HTMLCanvasElement & { onpaint: (() => void) | null }).onpaint = () => {
        clearTimeout(t);
        try {
          g.setTransform(k, 0, 0, k, 0, 0);
          (g as unknown as { drawElementImage: (e: Element, x: number, y: number) => void }).drawElementImage(host, 0, 0);
          ok(true);
        } catch {
          ok(false);
        }
      };
      (cv as unknown as { requestPaint?: () => void }).requestPaint?.();
    });
    return drawn ? await createImageBitmap(cv) : null;
  } finally {
    cv.remove();
  }
};
const strip = (s: Shot, n: number): Src => {
  const t = s.tiles!;
  return { url: `/_lab/shot/${s.key}-${n}?v=${s.v}`, small: '', pw: 0, iw: Math.round(s.w * t.s), ih: Math.round(Math.min(t.sh, s.h - n * t.sh) * t.s) };
};
/** A picture with the frame it is in (a card, or one of its page's strips): where it is says how soon it is fetched. */
type Placed = Pic & { f: Frame; vid?: HTMLVideoElement };
type Src = { url: string; small: string; pw: number; iw: number; ih: number }; // url: the picture (and which one it is), small: its preview, pw wide
const picOf = (f: Frame): Src | null => {
  if (f.kind === 'image') {
    const [iw, ih] = [f.iw || 0, f.ih || 0];
    return { url: `${f.src}${f.v ? `?v=${f.v}` : ''}`, small: f.previewSrc || `${f.src}?preview${f.v ? `&v=${f.v}` : ''}`, pw: previewWidth(iw, ih), iw, ih }; // (v: when the picture was written: a new one is fetched anew)
  }
  const s = f.shot;
  // No picture of the page (a lab without a Chrome to take them: LABIT_CHROME=none): the page itself, drawn by this browser
  // (one SVG: its shapes or vectors, in any browser; HTML-in-Canvas for the rest, where it has it: livePicture below).
  if (!s && f.src && !f.video) return { url: `live:${f.src}${f.v ? `?v=${f.v}` : ''}`, small: '', pw: 0, iw: f.w * 2, ih: f.h * 2 };
  return s ? { url: `/_lab/shot/${s.key}?v=${s.v}`, small: s.preview || `/_lab/shot/${s.key}?preview&v=${s.v}`, pw: previewWidth(s.iw, s.ih), iw: s.iw, ih: s.ih } : null;
};

export function pictures(b: Ctx) {
  // A big board's pictures far out are held THUMB wide (the finest tile draws a frame 72 px wide): 30 000 at their 320 px
  // previews were 9 GB on the GPU; at 128, 1.4 GB (Leo, 11 Dec).
  const thumbs = () => (b.cards?.length ?? 0) > BIG;
  const widthFor = (fw: number, p: Src, k = 1) => {
    const need = fw * b.cam.z * devicePixelRatio * k;
    if (p.pw && need <= THUMB && thumbs()) return Math.min(THUMB, p.pw);
    if (need <= p.pw) return p.pw; // (its preview is sharp enough)
    const s = STEPS.find((n) => n >= need) ?? STEPS[STEPS.length - 1];
    const most = p.iw && p.ih ? Math.floor(Math.sqrt((MOST * p.iw) / p.ih)) : s;
    return Math.max(1, Math.min(p.iw || s, s, most));
  };
  // The worker, while it works: none where a page's rules forbid one (its pictures are decoded here then, as before).
  let worker: Worker | null = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([`onmessage=${String(job)}`], { type: 'text/javascript' })));
  } catch {}
  const replies = new Map<number, (p: Px | 'gone' | null) => void>();
  let asks = 0;
  const asked = new WeakMap<Pic, number>(); // a frame's picture the worker fetches now (its ask), to call off when let go of
  if (worker) {
    worker.onmessage = ({ data }) => (replies.get(data.id)?.(data.b || data.px ? data : data.gone ? 'gone' : null), replies.delete(data.id));
    worker.onerror = () => {
      worker = null;
      for (const f of replies.values()) f(null);
      replies.clear();
    };
  }
  const inWorker = (c: Pic, url: string, w: number, raw: boolean, small: boolean) =>
    new Promise<Px | 'gone' | null>((ok) => {
      if (!worker) return ok(null);
      const id = ++asks;
      asked.set(c, id);
      replies.set(id, (p) => (asked.get(c) === id && asked.delete(c), ok(p)));
      worker.postMessage({ id, url: new URL(url, location.href).href, w, most: MOST, raw, small });
    });
  // Pictures that came, put on the GPU at the start of a frame, 3 ms of them a frame at most (one at least): a zoom out
  // brings hundreds at once, and taking them all as they came held a 120 Hz screen's frames (8.3 ms) up to 30 ms.
  const arrived: (() => void)[] = [];
  let taking = 0;
  const take = () => {
    taking = 0;
    const t0 = performance.now();
    do arrived.shift()!();
    while (arrived.length && performance.now() - t0 < 3);
    if (arrived.length) taking = requestAnimationFrame(take);
  };
  const later = (f: () => void) => {
    arrived.push(f);
    taking ||= requestAnimationFrame(take);
  };
  let decoding = 0; // pictures being fetched and decoded (six at a time: over wifi, 60 pictures came in 0.7 s, not 1.3)
  // The ones waiting for a turn. A turn goes to the one nearest the middle of the view as it is then, the ones in the view
  // before the ones around it, and a far frame's small one after all of those: the newest first fetched frames the view had
  // already left (a zoom or a pan asks as it goes), and board order fetched off-screen frames before the ones in view
  // (a shared board over slow internet, 9 Dec). One let go of meanwhile (far, or asked again) is skipped.
  const waiting: { c: Placed; job: number; far: boolean; go: () => void }[] = [];
  const rank = (c: Placed, far: boolean) => {
    const { cam, view } = b;
    const f = c.f;
    const [l, t, w, h] = [(f.x + cam.x) * cam.z, (f.y + cam.y) * cam.z, f.w * cam.z, f.h * cam.z];
    const off = l > view.w || t > view.h || l + w < 0 || t + h < 0;
    return (far ? 2e9 : off ? 1e9 : 0) + Math.hypot(l + w / 2 - view.w / 2, t + h / 2 - view.h / 2);
  };
  const next = () => {
    let at = -1;
    let best = Infinity;
    for (let i = waiting.length - 1; i >= 0; i--) {
      const q = waiting[i];
      if (q.c.job !== q.job) {
        waiting.splice(i, 1);
        if (at > i) at--; // (the best one found so far was after it: one place nearer now; it took the one after it, or none)
        continue;
      }
      const r = rank(q.c, q.far);
      if (r < best) [best, at] = [r, i];
    }
    if (at >= 0) waiting.splice(at, 1)[0].go();
  };
  let jobs = 0;
  const release = (c: Pic & { strips?: Pic[] }) => {
    for (const st of c.strips || []) release(st);
    const id = asked.get(c);
    if (id) worker?.postMessage({ cancel: id }); // (on its way: its download stops)
    asked.delete(c);
    b.gl?.drop(c.tex);
    c.tex = c.v = c.from = undefined;
    c.at = c.job = 0;
    if ('shp' in c) {
      b.gl?.dropShapes?.((c as Card).shp);
      b.gl?.drop((c as Card).words?.tex);
      (c as Card).shp = (c as Card).shpV = (c as Card).shpData = (c as Card).words = undefined;
    }
  };
  // url says which picture it is (c.v, c.wantV); from is what is fetched: its preview when it is drawn no wider than that.
  const paintPicture = (c: Placed, p: Src, w: number, far = false) => {
    const url = p.url;
    const from = p.pw && w <= p.pw ? p.small : url;
    const job = (c.job = ++jobs);
    c.want = w;
    c.wantV = url;
    const r = b.gl!;
    let held = true; // its turn among the three: given up as soon as it is decoded
    const free = () => held && ((held = false), decoding--, next());
    // Still worth showing: the one asked for last, or an earlier one sharper than the one there (a fast zoom asks again at
    // each step, and each was thrown away for the next: blurred till the zoom stopped, Leo 5 Dec "blur on fast zoom in").
    const useful = () => b.gl === r && (far || Boolean(c.near)) && (c.job === job || (w > (c.at || 0) && c.wantV === url));
    const run = async () => {
      try {
        if (c.job !== job || b.signal.aborted || b.gl !== r) return;
        if (from.startsWith('live:')) {
          const bm = await livePicture(from.slice(5), c.f.w, c.f.h, w, b.signal, r.kind === '2d');
          // None this browser can make (an HTML page in Safari's WebGPU, no shot): its live page shows instead, zoomed in (live.ts)
          if ((c as Card).box?.classList.toggle('nopic', !bm)) b.live.pick();
          if (!bm) return;
          if (!useful()) return void bm.close();
          return later(() => (useful() && b.gl === r ? show(r.texture(bm)) : bm.close()));
        }
        const px = await inWorker(c, from, w, SAFARI && r.kind === 'webgpu', r.kind === '2d');
        if (px === 'gone') return;
        if (px?.b || px?.px) {
          const off = () => (px.b?.close(), px.s?.forEach((m) => m.close()));
          if (!useful()) return void off();
          return later(() => {
            if (!useful() || b.gl !== r) return void off();
            show(r.texture(px.b || { width: px.w, height: px.h, data: new Uint8Array(px.px!) }, px.s));
          });
        }
        let res = await fetch(from, { signal: b.signal });
        if (!res.ok && from !== url) res = await fetch(url, { signal: b.signal }); // (no preview there: the picture itself)
        const blob = res.ok ? await res.blob() : null;
        if (!blob || !useful()) return;
        let bmp: ImageBitmap;
        try {
          bmp = await createImageBitmap(blob, { resizeWidth: w, resizeQuality: 'high' }); // (its own shape, kept)
        } catch {
          bmp = await createImageBitmap(blob); // (no resize here: made smaller below if the renderer can't take it whole)
        }
        if (!useful()) return void bmp.close();
        let pic: ImageBitmap | HTMLCanvasElement = bmp;
        if (bmp.width * bmp.height > MOST) {
          const k = Math.sqrt(MOST / (bmp.width * bmp.height));
          pic = Object.assign(document.createElement('canvas'), { width: Math.floor(bmp.width * k), height: Math.floor(bmp.height * k) });
          pic.getContext('2d')?.drawImage(bmp, 0, 0, pic.width, pic.height);
          bmp.close();
        }
        show(r.texture(pic));
      } catch (e) {
        if (c.job === job) c.job = 0;
        if (!b.signal.aborted) console.warn('[lab] picture', e);
      } finally {
        free();
      }
    };
    const show = (t: Tex) => {
      r.drop(c.tex); // (the one there stayed on the screen till now)
      c.tex = t;
      c.at = w;
      c.v = url;
      c.from = from;
      if (c.job === job) c.job = 0;
      b.paint();
      if (c.f.video && !c.vid) b.videos(); // (its video waited for its poster)
    };
    const go = () => (decoding++, void run());
    if (decoding < 6) go();
    else waiting.push({ c, job, far, go });
  };
  // A page's picture far from the view is still there, small (small: its width, 256 px or less), so a pan never shows an
  // empty frame, only one getting sharper (Leo, 5 Dec: "and loading/lazyloading"): asked for once the camera rests, after
  // the near ones; a sharp one far off is made small again.
  // ask: the width asked for when one is (zooming in, a step ahead: ahead); want, the one the screen needs now, says when.
  // rich: the width it is kept at once the camera rests, in the view: twice what the screen needs, so a zoom in up to 2x
  // starts sharp and stays sharp while the sharper one comes (Leo, 9 Dec: "no blur on zoom retina pictures quality").
  const keep = (c: Placed, near: boolean | undefined, p: Src, want: number, settled: boolean, small = 0, ask = want, rich = want) => {
    const url = p.url;
    c.near = near;
    if (!near) {
      if (!settled) return;
      if (!small) return void ((c.tex || c.job) && release(c));
      const has = c.job ? c.want || 0 : c.at || 0;
      if (has !== small || (c.job ? c.wantV : c.v) !== url) paintPicture(c, p, small, true);
      return;
    }
    const have = c.job ? c.want || 0 : c.at || 0;
    if (!have) return paintPicture(c, p, ask); // nothing there yet: at once, moving or not
    // Written again since (a page saved, its screenshot taken anew): drawn again at any size, the old one on the screen till then.
    // A sharper one is asked for mid-zoom, as soon as the one there is a step too small (Leo, 5 Dec: "zoom sometimes is
    // blurry"); a smaller one only once the camera rests.
    const old = (c.job ? c.wantV : c.v) !== url;
    if (want > have) paintPicture(c, p, Math.max(want, ask, settled ? rich : 0));
    // Bigger than it is shown: it is drawn from its own smaller copies (draw.ts: WebGPU's mips, the 2D canvas's half, quarter
    // and eighth), as clean as one decoded at that size, so it is kept, not fetched and decoded again each time a zoom out
    // rests (Leo, 10 Dec); only one far bigger than needed (4x and over 1024 px) is made smaller, for memory.
    else if (settled && (old || rich > have || (have > 1024 && rich * 4 <= have) || (rich <= THUMB && have > THUMB && thumbs()))) paintPicture(c, p, rich);
  };
  // A page's strips: near the view while its picture is shown bigger than it can show (see strip above).
  const sharpen = (c: Card, settled: boolean, ahead: number) => {
    const s = c.f.kind !== 'image' ? c.f.shot : undefined;
    const t = s?.tiles;
    if (!s || !t) {
      if (c.strips) for (const p of c.strips.splice(0)) release(p);
      return;
    }
    if (c.strips?.length !== t.n) {
      for (const p of c.strips || []) release(p);
      c.strips = Array.from({ length: t.n }, (): Placed => ({ f: c.f }));
    }
    const { cam, view } = b;
    const big = Boolean(c.near) && c.f.w * cam.z * devicePixelRatio > s.iw * 1.05;
    const k = (c.f.w / s.w) * cam.z; // screen px per page px
    const top = (c.f.y + cam.y) * cam.z;
    const my = Math.max(200, view.h / 2);
    c.strips.forEach((st, n) => {
      const p = strip(s, n);
      const [y0, y1] = [top + n * t.sh * k, top + (n * t.sh + Math.min(t.sh, s.h - n * t.sh)) * k];
      keep(Object.assign(st, { f: c.f }), big && y1 > -my && y0 < view.h + my, p, widthFor(c.f.w, p), settled, 0, widthFor(c.f.w, p, ahead));
    });
  };
  // ahead: zooming in, a step ahead of the zoom, so the sharper one is there as it gets there (move.ts paintCam).
  const pictureOf = (c: Card, settled: boolean, ahead = 1) => {
    // Far from the view mid-move: nothing to do till the camera rests (keep and sharpen do nothing then). Asked of every
    // frame on each frame of a zoom, it was 3 ms of the frame with 8000 frames on the board (Leo, 11 Dec).
    if (!settled && !c.near) return;
    // Mid-move a picture is only ever made sharper (keep): one already as sharp as the screen needs has nothing to do. Far
    // out every frame of a big board is near the view, and each one's sizes were worked out again on every frame.
    if (!settled && c.f.kind === 'image') {
      const have = c.job ? c.want || 0 : c.at || 0;
      if (have && c.f.w * b.cam.z * devicePixelRatio <= have) return;
    }
    const p = picOf(c.f);
    if (!p || !b.gl) return;
    const { cam, view } = b;
    const f = c.f;
    const [l, t] = [(f.x + cam.x) * cam.z, (f.y + cam.y) * cam.z];
    const seen = Boolean(view) && l < view.w && t < view.h && l + f.w * cam.z > 0 && t + f.h * cam.z > 0; // (no view: a test's board)
    // A page of shapes: drawn from them on the GPU, sharp at any zoom, no picture.
    const gl = b.gl;
    if (!NO_SHAPES && gl.shapes && (p.url.startsWith('live:') || (f.src && !f.video && f.kind !== 'image'))) {
      if (c.shpV !== p.url && !c.shpBusy) {
        c.shpBusy = true;
        const url = p.url;
        shapesOf(url.startsWith('live:') ? url.slice(5).split('?')[0] : f.src!).then(
          (d) => {
            c.shpBusy = false;
            if (b.gl !== gl) return;
            c.shpV = url;
            if (!d) return void b.paint(); // (not shapes: its picture, on the next paint)
            gl.dropShapes?.(c.shp);
            c.shp = gl.shapes!(d.d, d.refs, d.places, d.vars ? paletteOf(d.vars) : undefined);
            c.shpVars = d.vars;
            c.shpWords = d.words;
            c.shpData = d.d;
            c.shpAnim = d.anim.length ? d.anim : undefined;
            c.wordsAt = d.wanim.length ? { base: d.wd, anim: d.wanim } : undefined;
            c.shpT0 = performance.now();
            // (its words: the field worked out off the main thread; drawn when it comes, unless the frame moved on)
            void textsOf(d.words).then((t) => {
              if (b.gl !== gl || c.shpV !== url) return;
              gl.drop(c.words?.tex);
              c.words = t ? { tex: gl.texture(t.bitmap), items: t.items } : undefined;
              b.paint();
            });
            (window as unknown as { __shapesAt?: Record<string, number> }).__shapesAt ||= {};
            (window as unknown as { __shapesAt: Record<string, number> }).__shapesAt[c.f.id] = performance.now();
            b.paint();
          },
          () => (c.shpBusy = false),
        );
      }
      if (c.shp || c.shpBusy || c.shpV !== p.url) return;
      // A page that is not shapes (the browser's own HTML): its live page in an iframe at every zoom, never a picture of it
      // (Leo, 11 Dec: "use iframe for browser html why u do screenshots")
      if (!(c as Card).box?.classList.contains('nopic')) ((c as Card).box?.classList.add('nopic'), b.live.pick());
      return;
    }
    const want = widthFor(f.w, p);
    keep(c, c.near, p, want, settled, (thumbs() && p.pw && Math.min(THUMB, p.pw)) || p.pw || Math.min(STEPS[0], p.iw || STEPS[0]), widthFor(f.w, p, ahead), seen ? widthFor(f.w, p, 2) : want);
    sharpen(c, settled, ahead);
  };
  // The system's light or dark switched: each page with variables takes its mode's colours: the shapes' table on the GPU
  // rewritten (nothing redrawn), the words drawn again in theirs
  const modeQ = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
  const onMode = () => {
    for (const c of b.cards as Card[]) {
      if (!c.shp || !c.shpVars || !b.gl?.setPalette) continue;
      b.gl.setPalette(c.shp, paletteOf(c.shpVars));
      if (!c.shpWords?.some((w) => w.vf?.includes('var('))) continue;
      setWordVars(c.shpWords, c.shpVars);
      const gl = b.gl, v = c.shpV;
      void textsOf(c.shpWords).then((t) => {
        if (b.gl !== gl || c.shpV !== v || !t) return;
        gl.drop(c.words?.tex);
        c.words = { tex: gl.texture(t.bitmap), items: t.items };
        b.paint();
      });
    }
    b.paint();
  };
  modeQ?.addEventListener('change', onMode);
  b.signal.addEventListener('abort', () => modeQ?.removeEventListener('change', onMode));
  return { release, pictureOf, stop: () => worker?.terminate() };
}
