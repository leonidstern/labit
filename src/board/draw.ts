// What a board draws, on one canvas under its frames' boxes: the dots, each frame's white page and picture, the title cards,
// the outlines and the frames' names. WebGPU where the browser has it (Safari 26 and up, Chrome, Firefox), else the canvas's
// own 2D drawing (an older iPhone): the same items either way. Pins and comment cards stay elements on top (the widget's).
// Everything is in the screen's px (CSS px of the board's box): mount.ts works out where each frame is from the camera, and
// one frame of the camera is one write of the items and one draw (Leo, 5 Dec: boards drawn by the GPU, at 120 fps).

/** A picture the renderer holds: a page's, a pasted one's, or a name's. One bigger than the GPU takes (max) is held in parts,
 *  each its px x, y, w, h of the whole, and drawn part by part (expand): squeezed into one, a long page was blurred at every
 *  zoom (Leo, 9 Dec). */
export type Tex = { w: number; h: number; id: number; parts?: Part[] };
/** A frame's shapes on the GPU (WebGPU only): one rounded box a layer, drawn from them at any zoom (pictures.ts shapesOf). */
export type Shp = { id: number; n: number };
type Part = { x: number; y: number; w: number; h: number; t: Tex };
// An item's parts as the GPU reads them, when it has none of its own.
const NO_CLIP = [-1e9, -1e9, 1e9, 1e9] as const;
const ALL_UV = [0, 0, 1, 1] as const;
const NONE = [0, 0, 0, 0] as const;
const put = (d: Float32Array, o: number, v: readonly number[] | undefined, or: readonly number[]) => {
  const a = v || or;
  d[o] = a[0];
  d[o + 1] = a[1];
  d[o + 2] = a[2];
  d[o + 3] = a[3];
  return o + 4;
};
/** A picture's pixels, premultiplied RGBA (pictures.ts, for Safari's WebGPU): written to its texture, never copied from a bitmap. */
type Raw = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };
/** Safari (WebKit, not a Chromium browser that says so too): its WebGPU takes pixels far faster than a bitmap or a canvas. */
export const SAFARI = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|FxiOS|OPR/.test(navigator.userAgent);
/** RGBA as a canvas gives it, made premultiplied (as copyExternalImageToTexture makes it), in place. */
function premultiply(d: Uint8Array | Uint8ClampedArray) {
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    if (a === 255) continue;
    d[i - 3] = (d[i - 3] * a + 127) / 255;
    d[i - 2] = (d[i - 2] * a + 127) / 255;
    d[i - 1] = (d[i - 1] * a + 127) / 255;
  }
}
export type RGBA = readonly [number, number, number, number]; // 0..1, not premultiplied
/** One rectangle: filled, a picture (uv: the part of it, 0..1), and a line inside its edge, lw px wide; clip: l, t, r, b. */
export type Item = { x: number; y: number; w: number; h: number; clip?: readonly [number, number, number, number]; fill?: RGBA; tex?: Tex; uv?: readonly [number, number, number, number]; alpha?: number; line?: RGBA; lw?: number; vid?: HTMLVideoElement | HTMLCanvasElement; shp?: Shp; sk?: number; sdf?: RGBA; shFrom?: number; shN?: number }; // (shp: a frame's shapes, drawn at x, y, sk screen px a frame px) // (vid: a video's current frame, in place of tex; in 2D, drawn at its size: videos.ts)
/** A frame drawn: the box's size and px ratio, its background, the dots (where the board's 0,0 is and its zoom) and the items, back to front. */
type Scene = { w: number; h: number; dpr: number; bg: RGBA; dots?: { x: number; y: number; z: number; grid: number; color: RGBA }; items: Item[]; ink?: InkScene };
/** Drawings' lines over everything (board/ink.ts): zones, two vec4f a drawing (its area on the screen, its colour and how
 *  see-through it is; 0: not drawn). The lines are the renderer's (ink). */
export type InkScene = { zones: Float32Array };
export type Renderer = {
  kind: 'webgpu' | '2d';
  canvas: HTMLCanvasElement;
  /** The longest side of one texture here: a picture bigger than that is held in parts. */
  max: number;
  /** Takes the picture, of any size (an ImageBitmap is closed once it is on the GPU). */
  texture: (src: ImageBitmap | HTMLCanvasElement | Raw, smaller?: ImageBitmap[]) => Tex;
  drop: (t: Tex | undefined) => void;
  /** WebGPU: a frame's shapes, SH floats a shape (above SHAPES). */
  shapes?: (d: Float32Array, refs?: Uint32Array, places?: Float32Array, pal?: Float32Array) => Shp;
  setPalette?: (s: Shp, pal: Float32Array) => void;
  dropShapes?: (s: Shp | undefined) => void;
  updateShapes?: (s: Shp, d: Float32Array) => void;
  /** WebGPU: an empty picture of w × h, and a part of a canvas written into one at x, y (the words' atlas: glyphs.ts). */
  area?: (w: number, h: number) => Tex;
  write?: (t: Tex, src: HTMLCanvasElement, x: number, y: number, w: number, h: number) => void;
  draw: (s: Scene) => void;
  /** The items drawn into a picture of w × h of their own (into: the one it was, drawn again), on a clear one: a part of the
   *  board far out, drawn once and then as one picture (tiles.ts). */
  bake?: (items: Item[], w: number, h: number, into?: Tex, add?: boolean) => Tex; // (add: over what it has, not cleared first)
  /** Drawings' lines, six floats a segment (x0, y0, x1, y1 in 0–1000 of its drawing's area, its width in px, its drawing): WebGPU only. */
  ink?: (segs: Float32Array) => boolean;
  destroy: () => void;
};

const newCanvas = () => {
  const c = document.createElement('canvas');
  c.className = 'gl';
  c.setAttribute('aria-hidden', 'true');
  return c;
};
const css = (c: RGBA) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3]})`;
const size = (cv: HTMLCanvasElement, s: Scene) => {
  const [w, h] = [Math.max(1, Math.round(s.w * s.dpr)), Math.max(1, Math.round(s.h * s.dpr))];
  if (cv.width !== w) cv.width = w;
  if (cv.height !== h) cv.height = h;
};
let ids = 0;
// A picture w × h cut into parts no side over max, left to right, top to bottom.
const grid = (w: number, h: number, max: number) => {
  const out: { x: number; y: number; w: number; h: number }[] = [];
  for (let y = 0; y < h; y += max) for (let x = 0; x < w; x += max) out.push({ x, y, w: Math.min(max, w - x), h: Math.min(max, h - y) });
  return out;
};
// The items as drawn: one whose picture is in parts becomes one item per part it shows (its fill and line first, alone), each
// that part's share of the item's place and of its uv.
const expand = (items: Item[]) => {
  if (!items.some((it) => it.tex?.parts)) return items;
  return items.flatMap((it) => {
    const t = it.tex;
    if (!t?.parts) return [it];
    const [u0, v0, u1, v1] = it.uv || [0, 0, 1, 1];
    const out: Item[] = it.fill || it.line ? [{ ...it, tex: undefined, uv: undefined }] : [];
    for (const p of t.parts) {
      const [pu0, pv0, pu1, pv1] = [p.x / t.w, p.y / t.h, (p.x + p.w) / t.w, (p.y + p.h) / t.h];
      const [a0, b0, a1, b1] = [Math.max(u0, pu0), Math.max(v0, pv0), Math.min(u1, pu1), Math.min(v1, pv1)];
      if (a1 <= a0 || b1 <= b0) continue;
      const [x0, y0] = [it.x + ((a0 - u0) / (u1 - u0)) * it.w, it.y + ((b0 - v0) / (v1 - v0)) * it.h];
      const [x1, y1] = [it.x + ((a1 - u0) / (u1 - u0)) * it.w, it.y + ((b1 - v0) / (v1 - v0)) * it.h];
      out.push({ ...it, x: x0, y: y0, w: x1 - x0, h: y1 - y0, fill: undefined, line: undefined, tex: p.t, uv: [(a0 - pu0) / (pu1 - pu0), (b0 - pv0) / (pv1 - pv0), (a1 - pu0) / (pu1 - pu0), (b1 - pv0) / (pv1 - pv0)] });
    }
    return out;
  });
};

// ---------- WebGPU ----------
// One pipeline, one draw per item (a few hundred at most): the item's place comes from a storage buffer by its instance, its
// picture from its own bind group. The fragment is the item's fill, its picture over that, its line over both, cut to its clip.
// The dots are an item of their own (misc.y = 2): each pixel finds the nearest point of the grid, so they cost one pass.
const WGSL = `struct U { view: vec2f, dpr: f32, z: f32, cam: vec2f, grid: f32, pad: f32 };
struct It { rect: vec4f, clip: vec4f, uv: vec4f, fill: vec4f, line: vec4f, misc: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> items: array<It>;
@group(1) @binding(0) var tex: texture_2d<f32>;
@group(1) @binding(1) var smp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) uv: vec2f, @location(2) @interpolate(flat) i: u32 };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
let c = vec2f(f32(v & 1u), f32(v >> 1u));
let it = items[i];
let p = it.rect.xy + c * it.rect.zw;
var o: V;
o.pos = vec4f(p / u.view * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
o.p = p;
o.uv = mix(it.uv.xy, it.uv.zw, c);
o.i = i;
return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
let it = items[v.i];
let t = textureSample(tex, smp, v.uv); // (its smaller copies when shown small: mips)
let fw = max(fwidth(t.a), 0.0001); // (how much the distance changes over a screen pixel: the edge's softness, before any discard)
if (v.p.x < it.clip.x || v.p.y < it.clip.y || v.p.x > it.clip.z || v.p.y > it.clip.w) { discard; }
var c = vec4f(it.fill.rgb * it.fill.a, it.fill.a);
if (it.misc.y == 3.0) { // (demo) letters as a distance field: their edge (0.5) one screen pixel soft, at any zoom
let a = smoothstep(0.5 - fw * 0.7, 0.5 + fw * 0.7, t.a) * it.misc.z * it.fill.a;
return vec4f(it.fill.rgb * a, a);
}
if (it.misc.y == 2.0) {
let g = round((v.p / u.z - u.cam) / u.grid) * u.grid;
let d = length(v.p - (g + u.cam) * u.z);
let a = clamp((0.75 - d) * u.dpr + 0.5, 0.0, 1.0) * it.line.a;
return vec4f(it.line.rgb * a, a);
}
if (it.misc.y == 1.0) {
let s = t * it.misc.z;
c = s + c * (1.0 - s.a);
}
if (it.misc.x > 0.0) {
let e = min(min(v.p.x - it.rect.x, it.rect.x + it.rect.z - v.p.x), min(v.p.y - it.rect.y, it.rect.y + it.rect.w - v.p.y));
let k = clamp((it.misc.x - e) * u.dpr + 0.5, 0.0, 1.0) * it.line.a;
c = vec4f(it.line.rgb * k, k) + c * (1.0 - k);
}
return c;
}`;
const FLOATS = 24; // an item: six vec4f
// A frame's shapes: an instance a shape, its quad turned with it (a bit bigger, for the soft edge), each pixel its rounded
// box's distance (soft over one screen px) and its gradient along the box's diagonal, as an SVG objectBoundingBox one.
// SH floats a shape (five vec4f): x, y, w, h | corner radius, turn (radians), colour 1 rgb… | …colour 2 rgb | stroke rgb, its
// width (on the edge, half in and half out, as SVG's) | blur (a soft edge that wide: shadows), opacity, -, - | its clip: a
// rounded box x, y, w (less than 0: none), h | its radius, its stroke's place (-1 inside, 0 on, 1 outside the edge), dash, gap |
// its corners top right, bottom right, bottom left (less than 0: as the first), its kind (+1 smooth corners, +2 an inner
// shadow: the colour inside, where the shape moved by colour 2's first two floats does not reach, blurred over blur px).
export const SH = 32;
const SHAPES = `struct U { view: vec2f, dpr: f32, k: f32, org: vec2f, pad: vec2f, clip: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> sh: array<vec4f>;
@group(0) @binding(2) var<storage, read> rf: array<vec2u>;
@group(0) @binding(3) var<storage, read> pl: array<vec2f>;
@group(0) @binding(4) var<storage, read> pal: array<vec4f>;
// a colour: its own, or (r less than 0) the page's variable -(r + 1), from the table
fn pc(c: vec3f) -> vec4f { if (c.x < 0.0) { return pal[u32(-c.x) - 1u]; } return vec4f(c, 1.0); }
struct V { @builtin(position) pos: vec4f, @location(0) l: vec2f, @location(5) @interpolate(flat) i: u32, @location(1) @interpolate(flat) hr: vec4f, @location(2) @interpolate(flat) c0: vec3f, @location(3) @interpolate(flat) c1: vec3f, @location(4) t: f32, @location(6) @interpolate(flat) st: vec4f, @location(7) @interpolate(flat) bo: vec4f, @location(8) w: vec2f, @location(9) @interpolate(flat) cb: vec4f, @location(10) @interpolate(flat) cx: vec4f, @location(11) @interpolate(flat) rs: vec4f, @location(12) @interpolate(flat) kd: u32 };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) ii: u32) -> V {
// (what is drawn: a shape and the place it is moved to; a component's shapes are kept once, drawn at each of its places)
let rq = rf[ii]; let i = rq.x; let mv = pl[rq.y];
var a = sh[i * 8u]; let b = sh[i * 8u + 1u]; let c = sh[i * 8u + 2u]; var s = sh[i * 8u + 3u]; var e = sh[i * 8u + 4u]; var f = sh[i * 8u + 5u]; let g = sh[i * 8u + 6u]; let h = sh[i * 8u + 7u];
a = vec4f(a.xy + mv, a.zw);
if (f.z >= 0.0) { f = vec4f(f.xy + mv, f.zw); }
let kd0 = u32(max(h.w, 0.0));
let k0 = pc(vec3f(b.z, b.w, c.x));
let k1 = select(pc(c.yzw), vec4f(c.yzw, 1.0), (kd0 & 2u) == 2u); // (an inner shadow's colour 2: its move, not a colour)
let ks = pc(s.rgb);
s = vec4f(ks.rgb, s.w);
e = vec4f(e.x, e.y, 1.0 - (1.0 - e.z) * k0.a, e.w * ks.a); // (a variable's alpha: the fill's and the stroke's)
let half = a.zw * 0.5;
var o: V;
// (the quad: the shape, its stroke's outer part, its blur, and a px for the soft edge)
let grow = s.w * (0.5 + 0.5 * max(g.y, 0.0)) + e.x * 1.5 + 1.5 / (u.k * u.dpr);
let q = (vec2f(f32(v & 1u), f32(v >> 1u)) * 2.0 - 1.0) * (half + vec2f(grow));
let r = b.y; let cs = cos(r); let sn = sin(r);
let w = a.xy + half + vec2f(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
let p = u.org + w * u.k;
let ctr = u.org + (a.xy + half) * u.k;
let out = ctr.x < u.clip.x || ctr.y < u.clip.y || ctr.x > u.clip.z || ctr.y > u.clip.w;
o.pos = select(vec4f(p / u.view * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), vec4f(0.0), out);
o.l = q;
o.i = ii;
o.hr = vec4f(half, b.x, u.k * u.dpr);
o.c0 = k0.rgb; o.c1 = k1.rgb;
o.t = (q.x / max(a.z, 1e-3) + q.y / max(a.w, 1e-3)) * 0.5 + 0.5;
o.st = s; o.bo = e;
o.w = w; o.cb = f; o.cx = g;
// (its four corners: top left, top right, bottom right, bottom left; each no more than half its short side)
let m = min(half.x, half.y);
o.rs = vec4f(min(b.x, m), min(select(h.x, b.x, h.x < 0.0), m), min(select(h.y, b.x, h.y < 0.0), m), min(select(h.z, b.x, h.z < 0.0), m));
o.kd = u32(max(h.w, 0.0));
o.rs = select(o.rs, -o.rs, (o.kd & 1u) == 1u); // (smooth corners: their radii negative, as a flag)
return o;
}
// a rounded box's distance at p (from its middle): each corner its own radius; a negative one a smooth corner (a superellipse)
fn rbox(p: vec2f, half: vec2f, rs: vec4f) -> f32 {
var r = select(select(rs.w, rs.z, p.x > 0.0), select(rs.x, rs.y, p.x > 0.0), p.y < 0.0);
let sm = r < 0.0;
r = abs(r);
if (sm) { r = min(r * 1.28, min(half.x, half.y)); }
let q = abs(p) - half + vec2f(r);
let k = max(q, vec2f(0.0));
var len = length(k);
if (sm && r > 0.0) { let z = k / r; len = r * pow(pow(z.x, 2.6) + pow(z.y, 2.6), 1.0 / 2.6); }
return len + min(max(q.x, q.y), 0.0) - r;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
let d = rbox(v.l, v.hr.xy, v.rs); // frame px outside the shape (less than 0: in it)
let px = 1.0 / v.hr.w; // a screen px, in frame px
let soft = max(v.bo.x, px); // blur: the edge spread over that many frame px
if ((v.kd & 2u) == 2u) {
// an inner shadow: inside the shape, where the shape moved by (dx, dy) does not reach, soft over the blur
let ins = clamp(0.5 - d / px, 0.0, 1.0);
let d2 = rbox(v.l - v.c1.xy, v.hr.xy, v.rs);
let cov = clamp(0.5 - d2 / soft, 0.0, 1.0);
let a = ins * (1.0 - cov) * (1.0 - v.bo.z) * v.bo.y;
return vec4f(v.c0 * a, a);
}
let fill = clamp(0.5 - d / soft, 0.0, 1.0) * (1.0 - v.bo.z); // (bo.z: how see-through the fill is; 1: none, a ring)
var col = mix(v.c0, v.c1, clamp(v.t, 0.0, 1.0)) * fill;
var al = fill;
if (v.st.w > 0.0) { // the stroke over the fill: its band, on the edge, inside it or outside it
let off = v.cx.y * v.st.w * 0.5;
var sa = clamp(0.5 - (abs(d - off) - v.st.w * 0.5) / px, 0.0, 1.0) * v.bo.w; // (bo.w: the stroke's alpha)
if (v.cx.z > 0.0) { // dashes: along the side it is nearest
let along = select(v.l.x + v.hr.x, v.l.y + v.hr.y, abs(v.l.x) / v.hr.x > abs(v.l.y) / v.hr.y);
let per = v.cx.z + max(v.cx.w, 0.0);
let f2 = along - floor(along / per) * per;
sa = sa * clamp((v.cx.z - f2) / px + 0.5, 0.0, 1.0);
}
col = v.st.rgb * sa + col * (1.0 - sa);
al = sa + al * (1.0 - sa);
}
var op = v.bo.y;
if (v.cb.z >= 0.0) { // cut to its clip's rounded box
let ch = v.cb.zw * 0.5; let cr = min(v.cx.x, min(ch.x, ch.y));
let cq = abs(v.w - v.cb.xy - ch) - ch + vec2f(cr);
let cd = length(max(cq, vec2f(0.0))) + min(max(cq.x, cq.y), 0.0) - cr;
op = op * clamp(0.5 - cd / px, 0.0, 1.0);
}
return vec4f(col * op, al * op);
}`;
// A picture's smaller copies (mips), each half the one before, made on the GPU from it: one triangle over the whole of the
// smaller one, each pixel the four under it averaged (a linear sample between them).
const MIP = `@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var smp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) v: u32) -> V {
let c = vec2f(f32((v << 1u) & 2u), f32(v & 2u));
var o: V;
o.pos = vec4f(c * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
o.uv = c;
return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSampleLevel(src, smp, v.uv, 0.0); }`;
// Drawings' lines (board/ink.ts): a quad a segment, round at its ends, its width in screen px whatever the zoom (as the
// page's non-scaling stroke), each drawing's area, colour and opacity from zones. Drawn into a picture of their own with
// max (a line over another of the same drawing doesn't darken: the page draws a drawing under one opacity), laid over the
// board as an item.
const INK = `struct U { view: vec2f, dpr: f32 };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> segs: array<f32>;
@group(0) @binding(2) var<storage, read> zones: array<vec4f>;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) a: vec2f, @location(2) @interpolate(flat) b: vec2f, @location(3) @interpolate(flat) r: f32, @location(4) @interpolate(flat) c: vec4f };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
let o = i * 6u;
let k = u32(segs[o + 5u]) * 2u;
let z = zones[k];
var out: V;
out.c = zones[k + 1u];
let a = z.xy + vec2f(segs[o], segs[o + 1u]) * 0.001 * z.zw;
let b = z.xy + vec2f(segs[o + 2u], segs[o + 3u]) * 0.001 * z.zw;
let r = segs[o + 4u] * 0.5;
let l = length(b - a);
let d = select(vec2f(1.0, 0.0), (b - a) / l, l > 0.0001);
let e = r + 1.0;
let p = select(a - d * e, b + d * e, (v & 1u) == 1u) + vec2f(-d.y, d.x) * e * (f32(v >> 1u) * 2.0 - 1.0);
out.pos = select(vec4f(2.0, 2.0, 0.0, 1.0), vec4f(p / u.view * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0), out.c.a > 0.0);
out.p = p;
out.a = a;
out.b = b;
out.r = r;
return out;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
let pa = v.p - v.a;
let ba = v.b - v.a;
let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.000001), 0.0, 1.0);
let k = clamp((v.r - length(pa - ba * h)) * u.dpr + 0.5, 0.0, 1.0);
if (k <= 0.0) { discard; }
return vec4f(v.c.rgb * k, k) * v.c.a;
}`;

type GPU = { requestAdapter: (o?: object) => Promise<any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
// (the WebGPU constants, by value: the names are not in every browser's type list)
const USAGE = { uniform: 0x40, storage: 0x80, copyDst: 0x8, texBind: 0x4, texCopyDst: 0x2, attach: 0x10 };

// mock/page-board-zoom (Leo, 11 Dec: "120 fps"): the GPU made ready while the page is idle (prewarm), so the first zoom out
// to the board has no long frame for it: the device asked for, its shaders compiled (the same pipelines made on the same
// device later come from its cache). Taken by the first board that draws.
let warm: Promise<{ adapter: any; device: any } | null> | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
export function prewarm() {
  const gpu = (navigator as unknown as { gpu?: GPU & { getPreferredCanvasFormat: () => string } }).gpu;
  if (warm || !gpu) return;
  warm = gpu.requestAdapter({ powerPreference: 'high-performance' }).then(async (adapter) => {
    if (!adapter) return null;
    const device = await adapter.requestDevice();
    const module = device.createShaderModule({ code: WGSL });
    const blend = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
    await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: gpu.getPreferredCanvasFormat(), blend }] }, primitive: { topology: 'triangle-strip' } }).catch(() => {});
    return { adapter, device };
  }).catch(() => null);
}
async function webgpu(lost: () => void): Promise<Renderer | null> {
  const gpu = (navigator as unknown as { gpu?: GPU }).gpu;
  if (!gpu) return null;
  const w = warm && (await warm);
  warm = null;
  const adapter = w?.adapter || (await gpu.requestAdapter({ powerPreference: 'high-performance' }));
  if (!adapter) return null;
  const device = w?.device || (await adapter.requestDevice());
  const canvas = newCanvas();
  const ctx = canvas.getContext('webgpu') as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!ctx) return (device.destroy(), null);
  const format = (navigator as unknown as { gpu: { getPreferredCanvasFormat: () => string } }).gpu.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });
  let gone = false;
  // A driver reset, the GPU process gone, or a GPU that takes no picture (SwiftShader: Chrome with no GPU): the board
  // draws with 2D from then on. Once, and after the current call, so the board is not torn down under it.
  const fail = (why: unknown) => {
    if (gone) return;
    gone = true;
    console.warn('[lab] board: WebGPU stopped, drawing in 2D', why);
    queueMicrotask(lost);
  };
  device.lost.then((info: { reason?: string }) => (info.reason === 'destroyed' ? (gone = true) : fail(info.reason)));
  const module = device.createShaderModule({ code: WGSL });
  const blend = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
  // (its groups' layouts by hand, not 'auto': the screen's pipeline and the tiles' (bake, into rgba8unorm) share every
  // picture's bind group)
  const g0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 3, buffer: { type: 'uniform' } }, { binding: 1, visibility: 3, buffer: { type: 'read-only-storage' } }] });
  const g1 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 2, texture: { sampleType: 'float' } }, { binding: 1, visibility: 2, sampler: { type: 'filtering' } }] });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [g0, g1] });
  const pipeline = device.createRenderPipeline({
    layout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format, blend }] },
    primitive: { topology: 'triangle-strip' },
  });
  let bakePipe: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  // Videos: the same shader with an external texture, imported from the <video> on each draw (never copied).
  const vpipe = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module: device.createShaderModule({ code: WGSL.replace('texture_2d<f32>', 'texture_external').replace('textureSample(tex, smp, v.uv)', 'textureSampleBaseClampToEdge(tex, smp, v.uv)') }), entryPoint: 'fs', targets: [{ format, blend }] },
    primitive: { topology: 'triangle-strip' },
  });
  let vshared: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  const shModule = device.createShaderModule({ code: SHAPES });
  const shPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: shModule, entryPoint: 'vs' }, fragment: { module: shModule, entryPoint: 'fs', targets: [{ format, blend }] }, primitive: { topology: 'triangle-strip' } });
  const shHeld = new Map<number, { buf: any; uni: any; group: any; n: number; more?: any[] }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  // A picture shown smaller than it is reads its smaller copies, blended between two (Leo, 10 Dec: zoomed out, screens
  // shimmered, as each pixel on the screen took one of many in the picture).
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
  const mipModule = device.createShaderModule({ code: MIP });
  const mipPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: mipModule, entryPoint: 'vs' }, fragment: { module: mipModule, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] }, primitive: { topology: 'triangle-list' } });
  const mipSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const levels = (w: number, h: number) => Math.floor(Math.log2(Math.max(w, h))) + 1;
  // Each smaller copy drawn from the one before it, in one command list for the picture.
  const mips = (t: any, n: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (n < 2) return;
    const enc = device.createCommandEncoder();
    for (let l = 1; l < n; l++) {
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: t.createView({ baseMipLevel: l, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
      pass.setPipeline(mipPipe);
      pass.setBindGroup(0, device.createBindGroup({ layout: mipPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: t.createView({ baseMipLevel: l - 1, mipLevelCount: 1 }) }, { binding: 1, resource: mipSampler }] }));
      pass.draw(3);
      pass.end();
    }
    device.queue.submit([enc.finish()]);
  };
  const uniform = device.createBuffer({ size: 32, usage: USAGE.uniform | USAGE.copyDst });
  let cap = 0;
  let store: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let shared: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let data = new Float32Array(0);
  const room = (n: number) => {
    if (n <= cap) return;
    cap = Math.max(64, 2 ** Math.ceil(Math.log2(n)));
    store?.destroy();
    store = device.createBuffer({ size: cap * FLOATS * 4, usage: USAGE.storage | USAGE.copyDst });
    data = new Float32Array(cap * FLOATS);
    [shared, vshared] = [g0, vpipe.getBindGroupLayout(0)].map((l) => device.createBindGroup({ layout: l, entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: store } }] }));
  };
  // The items as the GPU reads them, six vec4f each.
  // (written in place: a new array for each of 800 items a frame was garbage Safari stopped to collect mid-zoom)
  const fillData = (list: Item[]) => {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const dot = (it as { dot?: boolean }).dot;
      let o = i * FLOATS;
      data[o++] = it.x;
      data[o++] = it.y;
      data[o++] = it.w;
      data[o++] = it.h;
      o = put(data, o, it.clip, NO_CLIP);
      o = put(data, o, it.uv, ALL_UV);
      o = put(data, o, it.sdf || it.fill, NONE);
      o = put(data, o, it.line, NONE);
      data[o++] = it.line && !dot ? it.lw || 1 : 0;
      data[o++] = dot ? 2 : it.sdf ? 3 : it.tex || it.vid ? 1 : 0;
      data[o++] = it.alpha ?? 1;
      data[o] = 0;
    }
  };
  // Items one after another on the same picture are one draw (a name's letters all read the atlas; far out, a tile's pictures).
  const drawList = (pass: any, list: Item[], from0 = 0, sv?: { w: number; h: number; dpr: number }) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let bound = -1;
    let from = 0;
    let n = 0;
    for (let i = from0; i < list.length; i++) {
      const it = list[i];
      // A frame's shapes (SHAPES): their own pipeline, one instance a shape, at the frame's place and zoom (on the screen only)
      if (it.shp) {
        const sh = sv && shHeld.get(it.shp.id);
        if (!sh) continue;
        if (n) pass.draw(4, n, 0, from);
        n = 0;
        const cl = it.clip || NO_CLIP;
        device.queue.writeBuffer(sh.uni, 0, new Float32Array([sv.w, sv.h, sv.dpr, it.sk || 1, it.x, it.y, 0, 0, cl[0], cl[1], cl[2], cl[3]]));
        pass.setPipeline(shPipe);
        pass.setBindGroup(0, sh.group);
        pass.draw(4, Math.min(it.shN ?? sh.n, sh.n - (it.shFrom || 0)), 0, it.shFrom || 0); // (a range of them: a picture goes between)
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, shared);
        bound = -1;
        continue;
      }
      if (it.vid) {
        if (n) pass.draw(4, n, 0, from);
        n = 0;
        try {
          const ext = device.importExternalTexture({ source: it.vid as HTMLVideoElement });
          pass.setPipeline(vpipe);
          pass.setBindGroup(0, vshared);
          pass.setBindGroup(1, device.createBindGroup({ layout: vpipe.getBindGroupLayout(1), entries: [{ binding: 0, resource: ext }, { binding: 1, resource: sampler }] }));
          pass.draw(4, 1, 0, i);
        } catch {}
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, shared);
        bound = -1;
        continue;
      }
      const id = it.tex ? it.tex.id : white.id;
      if (id === bound && n && from + n === i) {
        n++;
        continue;
      }
      const h = held.get(id);
      if (n) pass.draw(4, n, 0, from);
      n = 0;
      if (!h) continue; // (a picture dropped meanwhile)
      if (id !== bound) {
        pass.setBindGroup(1, h.group);
        bound = id;
      }
      from = i;
      n = 1;
    }
    if (n) pass.draw(4, n, 0, from);
  };
  const held = new Map<number, { t: any; group: any }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const make = (w: number, h: number, mipLevelCount = 1) => device.createTexture({ size: [w, h], format: 'rgba8unorm', mipLevelCount, usage: USAGE.texBind | USAGE.texCopyDst | USAGE.attach });
  const hold = (t: any, w: number, h: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const group = device.createBindGroup({ layout: g1, entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: sampler }] });
    const id = ++ids;
    held.set(id, { t, group });
    return { w, h, id };
  };
  const max = Math.min(8192, adapter.limits?.maxTextureDimension2D || 8192);
  // One texture of the picture's part at x, y, w × h.
  const part = (src: ImageBitmap | HTMLCanvasElement | Raw, x: number, y: number, w: number, h: number) => {
    // A picture gets its smaller copies; a canvas of ours (a name, a pin while a zoom goes) is drawn at its own size: none.
    const n = 'getContext' in src ? 1 : levels(w, h);
    const t = make(w, h, n);
    // Its pixels: queued as they are. Safari's copyExternalImageToTexture waits on its GPU process, 0.2 ms a picture and now
    // and then 20 to 40 ms, small or big; a zoom out that brought 300 pictures held frames up to 55 ms (Leo, 9 Dec: "120fps").
    if ('data' in src) device.queue.writeTexture({ texture: t }, src.data, { offset: (y * src.width + x) * 4, bytesPerRow: src.width * 4 }, [w, h]);
    // A canvas of ours (a frame's name, a pin while a zoom goes) in Safari: its pixels too, premultiplied.
    else if (SAFARI && 'getContext' in src && src.getContext('2d')) {
      const d = src.getContext('2d')!.getImageData(x, y, w, h).data;
      premultiply(d);
      device.queue.writeTexture({ texture: t }, d, { bytesPerRow: w * 4 }, [w, h]);
    } else {
      try {
        device.queue.copyExternalImageToTexture({ source: src, origin: { x, y } }, { texture: t, premultipliedAlpha: true }, [w, h]);
      } catch (e) {
        fail(e);
      }
    }
    mips(t, n);
    return hold(t, w, h);
  };
  const upload = (src: ImageBitmap | HTMLCanvasElement | Raw | null): Tex => {
    const [w, h] = src ? [Math.max(1, src.width), Math.max(1, src.height)] : [1, 1];
    let out: Tex;
    if (!src) {
      const t = make(1, 1);
      device.queue.writeTexture({ texture: t }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
      out = hold(t, 1, 1);
    } else if (w <= max && h <= max) out = part(src, 0, 0, w, h);
    else out = { w, h, id: ++ids, parts: grid(w, h, max).map((r) => ({ ...r, t: part(src, r.x, r.y, r.w, r.h) })) };
    if (src && 'close' in src) src.close();
    return out;
  };
  const white = upload(null); // (an item with no picture samples this)
  // Drawings' lines (INK): their pipeline made the first time a zoom has some, their segments kept till the next ones.
  let inkPipe: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let segs: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let zoneBuf: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let inkGroup: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  let segN = 0;
  let zoneCap = 0;
  let inkTex: Tex | null = null;
  const inkTo = (w: number, h: number) => {
    if (inkTex?.w === w && inkTex.h === h) return inkTex;
    if (inkTex) {
      held.get(inkTex.id)?.t.destroy();
      held.delete(inkTex.id);
    }
    return (inkTex = hold(make(w, h), w, h));
  };
  const storeBuf = (data: ArrayBufferView, min: number) => {
    const b = device.createBuffer({ size: Math.max(min, Math.ceil(data.byteLength / 16) * 16), usage: USAGE.storage | USAGE.copyDst });
    if (data.byteLength) device.queue.writeBuffer(b, 0, data);
    return b;
  };
  // (refs: two u32 a drawn shape, its shape and its place; none given: each shape once, where it is. pal: the variables' colours)
  const shapes = (d: Float32Array, refs?: Uint32Array, places?: Float32Array, pal?: Float32Array) => {
    const buf = storeBuf(d, SH * 4);
    const rf = refs || new Uint32Array(d.length / SH * 2).map((_, i) => (i & 1 ? 0 : i >> 1));
    const rbuf = storeBuf(rf, 8);
    const pbuf = storeBuf(places || new Float32Array(2), 8);
    const cbuf = storeBuf(pal || new Float32Array(4), 16);
    const uni = device.createBuffer({ size: 48, usage: USAGE.uniform | USAGE.copyDst });
    const group = device.createBindGroup({ layout: shPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uni } }, { binding: 1, resource: { buffer: buf } }, { binding: 2, resource: { buffer: rbuf } }, { binding: 3, resource: { buffer: pbuf } }, { binding: 4, resource: { buffer: cbuf } }] });
    const id = ++ids;
    shHeld.set(id, { buf, uni, group, n: rf.length / 2, more: [rbuf, pbuf, cbuf] });
    return { id, n: rf.length / 2 };
  };
  // a mode's switch: the variables' colours written again, nothing else (the shapes keep pointing at the table)
  const setPalette = (x: Shp, pal: Float32Array) => {
    const h = shHeld.get(x.id);
    if (h?.more && pal.byteLength <= h.more[2].size) device.queue.writeBuffer(h.more[2], 0, pal);
  };
  const updateShapes = (x: Shp, d: Float32Array) => {
    const h = shHeld.get(x.id);
    if (h) device.queue.writeBuffer(h.buf, 0, d);
  };
  const dropShapes = (x?: Shp) => {
    const h = x && shHeld.get(x.id);
    if (!h) return;
    shHeld.delete(x!.id);
    h.buf.destroy();
    h.uni.destroy();
    h.more?.forEach((q) => q.destroy());
  };
  return {
    kind: 'webgpu',
    shapes,
    setPalette,
    dropShapes,
    updateShapes,
    canvas,
    max,
    texture: upload,
    area: (w, h) => hold(make(w, h), w, h),
    write: (t, src, x, y, w, h) => {
      const tx = held.get(t.id)?.t;
      if (!tx || gone || w < 1 || h < 1) return;
      // Safari: its pixels, as for a canvas of ours (part above); else copied on the GPU.
      if (SAFARI) {
        const d = src.getContext('2d')!.getImageData(x, y, w, h).data;
        premultiply(d);
        device.queue.writeTexture({ texture: tx, origin: { x, y } }, d, { bytesPerRow: w * 4 }, [w, h]);
        return;
      }
      try {
        device.queue.copyExternalImageToTexture({ source: src, origin: { x, y } }, { texture: tx, origin: { x, y }, premultipliedAlpha: true }, [w, h]);
      } catch (e) {
        fail(e);
      }
    },
    ink: (lines) => {
      if (gone || lines.byteLength > (device.limits?.maxStorageBufferBindingSize || 134217728)) return false;
      if (!inkPipe) {
        const m = device.createShaderModule({ code: INK });
        const max = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
        inkPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend: { color: max, alpha: max } }] }, primitive: { topology: 'triangle-strip' } });
      }
      segs?.destroy();
      segs = device.createBuffer({ size: Math.max(16, lines.byteLength), usage: USAGE.storage | USAGE.copyDst });
      device.queue.writeBuffer(segs, 0, lines);
      segN = lines.length / 6;
      inkGroup = null;
      return true;
    },
    drop: (t) => {
      for (const p of t?.parts || []) {
        held.get(p.t.id)?.t.destroy();
        held.delete(p.t.id);
      }
      const h = t && held.get(t.id);
      if (!h || t!.id === white.id) return;
      held.delete(t!.id);
      h.t.destroy();
    },
    draw: (s) => {
      if (gone) return;
      size(canvas, s);
      const items = expand(s.items);
      const ink = s.ink && segN && inkPipe ? s.ink : null;
      if (ink) {
        if (ink.zones.byteLength > zoneCap) {
          zoneBuf?.destroy();
          zoneCap = 2 ** Math.ceil(Math.log2(ink.zones.byteLength));
          zoneBuf = device.createBuffer({ size: zoneCap, usage: USAGE.storage | USAGE.copyDst });
          inkGroup = null;
        }
        device.queue.writeBuffer(zoneBuf, 0, ink.zones);
        inkGroup ||= device.createBindGroup({ layout: inkPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: segs } }, { binding: 2, resource: { buffer: zoneBuf } }] });
        items.push({ x: 0, y: 0, w: s.w, h: s.h, tex: inkTo(canvas.width, canvas.height) });
      }
      const list = s.dots ? [{ x: 0, y: 0, w: s.w, h: s.h, line: s.dots.color, dot: true } as Item & { dot?: boolean }, ...items] : items;
      room(list.length);
      fillData(list);
      const d = s.dots;
      device.queue.writeBuffer(uniform, 0, new Float32Array([s.w, s.h, s.dpr, d?.z || 1, d?.x || 0, d?.y || 0, d?.grid || 1, 0]));
      device.queue.writeBuffer(store, 0, data, 0, list.length * FLOATS);
      const enc = device.createCommandEncoder();
      if (ink) {
        const ip = enc.beginRenderPass({ colorAttachments: [{ view: held.get(inkTex!.id)!.t.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] });
        ip.setPipeline(inkPipe);
        ip.setBindGroup(0, inkGroup);
        ip.draw(4, segN);
        ip.end();
      }
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: s.bg[0], g: s.bg[1], b: s.bg[2], a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, shared);
      drawList(pass, list, 0, s);
      pass.end();
      device.queue.submit([enc.finish()]);
    },
    bake: (items, w, h, into, add) => {
      const had = into && held.get(into.id);
      const t = had ? had.t : make(w, h, levels(w, h));
      const out = had ? into! : hold(t, w, h);
      if (gone) return out;
      bakePipe ||= device.createRenderPipeline({ layout, vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend }] }, primitive: { topology: 'triangle-strip' } });
      const list = expand(items).filter((it) => !it.vid);
      room(list.length);
      fillData(list);
      // (the same buffers as the screen's: each write is queued before the draw that reads it, and the screen's comes after)
      device.queue.writeBuffer(uniform, 0, new Float32Array([w, h, 1, 1, 0, 0, 1, 0]));
      device.queue.writeBuffer(store, 0, data, 0, list.length * FLOATS);
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: add && had ? 'load' : 'clear', storeOp: 'store' }] });
      pass.setPipeline(bakePipe);
      pass.setBindGroup(0, shared);
      drawList(pass, list);
      pass.end();
      device.queue.submit([enc.finish()]);
      mips(t, t.mipLevelCount || levels(w, h));
      return out;
    },
    destroy: () => {
      gone = true;
      segs?.destroy();
      zoneBuf?.destroy();
      for (const h of held.values()) h.t.destroy();
      for (const h of shHeld.values()) (h.buf.destroy(), h.uni.destroy());
      held.clear();
      device.destroy();
      canvas.remove();
    },
  };
}

// ---------- the 2D canvas ----------
// The same items with the canvas's own calls. The dots are one fill of a pattern whose tile is drawn again when the zoom
// changes (a 64 px tile, scaled: a dot stays its own size on the screen).
function plain(): Renderer {
  const canvas = newCanvas();
  const x = canvas.getContext('2d', { alpha: false })!;
  const held = new Map<number, ImageBitmap | HTMLCanvasElement>();
  const tile = Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const tx = tile.getContext('2d')!;
  let tileFor = '';
  let pattern: CanvasPattern | null = null;
  const max = 8192; // (Safari's canvas takes bigger, but a picture's part is no bigger than the GPU's)
  // A picture's half, quarter and eighth (WebGPU's mipmaps, here): each made once, the first time it is drawn that small,
  // one at a time (Chrome makes them on the page's thread: all three for each picture as it came hitched a zoom). Drawn
  // much smaller than it is, the canvas sampled the whole picture sparsely each frame: zoomed out it shimmered, and
  // pictures.ts decoded it again smaller once the camera rested (Leo, 10 Dec). Our own canvases (names) have none.
  const smaller = new Map<number, (ImageBitmap | 'making' | undefined)[]>();
  let making = false;
  const keep = (src: ImageBitmap | HTMLCanvasElement, made?: ImageBitmap[]) => {
    const id = ++ids;
    held.set(id, src);
    if (!('getContext' in src) && Math.max(src.width, src.height) >= 256) smaller.set(id, made?.length ? made : []); // (made: by the pictures' worker)
    return { w: src.width, h: src.height, id };
  };
  // The smallest of a picture's copies still as big as it is drawn (k: screen px per its px); the one wanted made if not there.
  const nearest = (id: number, src: ImageBitmap, k: number) => {
    const ls = k <= 0.5 && smaller.get(id);
    if (!ls) return src;
    let l = Math.min(3, Math.floor(-Math.log2(k)));
    if (!ls[l - 1] && !making) {
      making = true;
      ls[l - 1] = 'making';
      const [w, h] = [Math.max(1, Math.round(src.width / 2 ** l)), Math.max(1, Math.round(src.height / 2 ** l))];
      const done = (bm?: ImageBitmap) => {
        making = false;
        if (smaller.get(id) === ls) ls[l - 1] = bm;
        else bm?.close();
      };
      createImageBitmap(src, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' }).then(done, () => done());
    }
    while (l > 0 && !(ls[l - 1] instanceof ImageBitmap)) l--;
    return l ? (ls[l - 1] as ImageBitmap) : src;
  };
  const letGo = (t: Tex) => {
    const src = held.get(t.id);
    if (!src) return;
    held.delete(t.id);
    for (const bm of smaller.get(t.id) || []) if (bm instanceof ImageBitmap) bm.close();
    smaller.delete(t.id);
    if ('close' in src) src.close();
    else Object.assign(src, { width: 0, height: 0 });
  };
  // The items with the canvas's own calls (the screen's, or a tile's: bake).
  const paintItems = (x: CanvasRenderingContext2D, items: Item[], dpr: number) => {
    for (const it of expand(items)) {
      const src = it.vid || (it.tex && held.get(it.tex.id));
      if (it.tex && !src) continue;
      // Cut to its clip only where it reaches past it: a save, a clip and a restore for every item was 6 ms of a frame
      // with 2000 pictures on the screen (Leo, 11 Dec: "laggy on canvas, on webgpu it's ok"); a picture whole in its
      // frame needs none.
      const c = it.clip;
      const cut = c && (it.x < c[0] || it.y < c[1] || it.x + it.w > c[2] || it.y + it.h > c[3]);
      if (cut) {
        x.save();
        x.beginPath();
        x.rect(c[0], c[1], c[2] - c[0], c[3] - c[1]);
        x.clip();
      }
      if (it.fill) {
        x.fillStyle = css(it.fill);
        x.fillRect(it.x, it.y, it.w, it.h);
      }
      if (src) {
        const uv = it.uv || [0, 0, 1, 1];
        x.globalAlpha = it.alpha ?? 1;
        if (it.vid) x.drawImage(it.vid, it.x, it.y, it.w, it.h);
        else {
          const k = (it.w * dpr) / ((uv[2] - uv[0]) * src.width);
          const from = nearest(it.tex!.id, src as ImageBitmap, k);
          x.drawImage(from, uv[0] * from.width, uv[1] * from.height, (uv[2] - uv[0]) * from.width, (uv[3] - uv[1]) * from.height, it.x, it.y, it.w, it.h);
        }
        x.globalAlpha = 1;
      }
      if (it.line) {
        const lw = it.lw || 1;
        x.strokeStyle = css(it.line);
        x.lineWidth = lw;
        x.strokeRect(it.x + lw / 2, it.y + lw / 2, it.w - lw, it.h - lw);
      }
      if (cut) x.restore();
    }
  };
  return {
    kind: '2d',
    canvas,
    max,
    texture: (src, made) => {
      if ('data' in src) throw new Error('2d: a picture, not its pixels'); // (only WebGPU asks for pixels: pictures.ts)
      if (src.width <= max && src.height <= max) return keep(src, made);
      for (const m of made || []) m.close();
      // In parts, as the GPU holds one (each part drawn into a canvas of its own).
      const parts = grid(src.width, src.height, max).map((r) => {
        const cv = Object.assign(document.createElement('canvas'), { width: r.w, height: r.h });
        cv.getContext('2d')?.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
        return { ...r, t: keep(cv) };
      });
      const [w, h] = [src.width, src.height];
      if ('close' in src) src.close();
      return { w, h, id: ++ids, parts };
    },
    drop: (t) => {
      if (!t) return;
      for (const p of t.parts || []) letGo(p.t);
      letGo(t);
    },
    draw: (s) => {
      size(canvas, s);
      x.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      x.globalAlpha = 1;
      x.fillStyle = css(s.bg);
      x.fillRect(0, 0, s.w, s.h);
      const d = s.dots;
      if (d && d.color[3] > 0) {
        const step = d.grid * d.z;
        const key = `${step.toFixed(3)} ${d.color.join()}`;
        if (key !== tileFor) {
          tileFor = key;
          tx.clearRect(0, 0, 64, 64);
          tx.fillStyle = css(d.color);
          tx.beginPath();
          tx.arc(32, 32, (0.75 * 64) / step, 0, Math.PI * 2);
          tx.fill();
          pattern = x.createPattern(tile, 'repeat');
        }
        const k = step / 64;
        const at = (c: number) => ((((c * d.z) % step) + step) % step) - step / 2;
        pattern?.setTransform(new DOMMatrix([k, 0, 0, k, at(d.x), at(d.y)]));
        x.fillStyle = pattern || 'transparent';
        x.fillRect(0, 0, s.w, s.h);
      }
      paintItems(x, s.items, s.dpr);
    },
    bake: (items, w, h, into, add) => {
      const had = into && held.get(into.id);
      const cv = had && !('close' in had) ? had : Object.assign(document.createElement('canvas'), { width: w, height: h });
      const c = cv.getContext('2d')!;
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (!add || !had) c.clearRect(0, 0, w, h);
      paintItems(c, items.filter((it) => !it.vid), 1);
      return had ? into! : keep(cv);
    },
    destroy: () => {
      for (const src of held.values()) if ('close' in src) src.close();
      for (const ls of smaller.values()) for (const bm of ls) if (bm instanceof ImageBitmap) bm.close();
      held.clear();
      smaller.clear();
      canvas.remove();
    },
  };
}

/** The board's renderer: WebGPU unless asked for 2D (want) or the browser has none, or it fails to start within 1.5 s.
 *  lost: the GPU went away while drawing; the caller makes a new one (2D). */
export async function renderer(want: string | null, lost: () => void): Promise<Renderer> {
  if (want !== '2d') {
    try {
      const starting = webgpu(lost);
      const r = await Promise.race([starting, new Promise<null>((ok) => setTimeout(() => ok(null), 1500))]);
      if (r) return r;
      void starting.then((late) => late?.destroy(), () => {}); // (one that comes after all is let go)
    } catch (e) {
      console.warn('[lab] board: no WebGPU, drawing in 2D', e);
    }
  }
  return plain();
}
