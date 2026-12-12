// lay's GPU drawer: a page of shapes (shapes.ts) drawn on WebGPU, each shape worked out per pixel (its rounded box, stroke,
// gradient, soft edge), and items over and under them: a filled box, a picture, the words' distance field. The engine only
// (Leo, 12 Dec: "remove board only things from engine"): labit's board adds its own (dots, drawings, videos, big pictures
// in parts, their smaller copies, pictures baked, a 2D fallback) in board/draw.ts, through what `gpu` hands it (`own`).

/** A picture held on the GPU. */
export type Tex = { w: number; h: number; id: number };
/** A frame's shapes on the GPU: one instance a shape, drawn from them at any zoom (shapes.ts shapesOf). */
export type Shp = { id: number; n: number };
export type RGBA = readonly [number, number, number, number]; // 0..1, not premultiplied
/** One rectangle: filled, a picture (uv: the part of it, 0..1), a line inside its edge lw px wide, clip: l, t, r, b; or a
 *  frame's shapes (shp), drawn at x, y, sk screen px a frame px; sdf: the words' distance field in that colour. kind: an
 *  add-on's own kind of item (misc.y in the shader: 2 and up; 1 a picture it binds itself). */
export type Item = { x: number; y: number; w: number; h: number; clip?: readonly [number, number, number, number]; fill?: RGBA; tex?: Tex; uv?: readonly [number, number, number, number]; alpha?: number; line?: RGBA; lw?: number; shp?: Shp; sk?: number; sdf?: RGBA; shFrom?: number; shN?: number; kind?: number };
/** A frame drawn: the canvas's size and px ratio, its background and the items, back to front. u: four floats an add-on's
 *  items read (u.z, u.cam, u.grid). */
export type Scene = { w: number; h: number; dpr: number; bg: RGBA; items: Item[]; u?: readonly [number, number, number, number] };
/** A picture's pixels, premultiplied RGBA: written to its texture, never copied from a bitmap. */
export type Raw = { width: number; height: number; data: Uint8Array | Uint8ClampedArray };
export type Src = ImageBitmap | HTMLCanvasElement | Raw;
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
/** Safari (WebKit, not a Chromium browser that says so too): its WebGPU takes pixels far faster than a bitmap or a canvas. */
export const SAFARI = typeof navigator !== 'undefined' && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|FxiOS|OPR/.test(navigator.userAgent);
/** RGBA as a canvas gives it, made premultiplied (as copyExternalImageToTexture makes it), in place. */
export function premultiply(d: Uint8Array | Uint8ClampedArray) {
  for (let i = 3; i < d.length; i += 4) {
    const a = d[i];
    if (a === 255) continue;
    d[i - 3] = (d[i - 3] * a + 127) / 255;
    d[i - 2] = (d[i - 2] * a + 127) / 255;
    d[i - 1] = (d[i - 1] * a + 127) / 255;
  }
}
/** The canvas as many px as the scene asks. */
export const fitCanvas = (cv: HTMLCanvasElement, s: { w: number; h: number; dpr: number }) => {
  const [w, h] = [Math.max(1, Math.round(s.w * s.dpr)), Math.max(1, Math.round(s.h * s.dpr))];
  if (cv.width !== w) cv.width = w;
  if (cv.height !== h) cv.height = h;
};
let ids = 0;
/** A new picture's id: an add-on's own pictures take theirs from here too, so none is taken twice. */
export const newId = () => ++ids;

// ---------- the items ----------
// One pipeline, one draw per item (a few hundred at most): the item's place comes from a storage buffer by its instance, its
// picture from its own bind group. The fragment is the item's fill, its picture over that, its line over both, cut to its
// clip. An add-on's own kinds of item go where it says EXTRA (gpu's wgsl).
const ITEMS = `struct U { view: vec2f, dpr: f32, z: f32, cam: vec2f, grid: f32, pad: f32 };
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
let t = textureSample(tex, smp, v.uv); // (its smaller copies when shown small, when it has them)
let fw = max(fwidth(t.a), 0.0001); // (how much the distance changes over a screen pixel: the edge's softness, before any discard)
if (v.p.x < it.clip.x || v.p.y < it.clip.y || v.p.x > it.clip.z || v.p.y > it.clip.w) { discard; }
var c = vec4f(it.fill.rgb * it.fill.a, it.fill.a);
if (it.misc.y == 3.0) { // (demo) letters as a distance field: their edge (0.5) one screen pixel soft, at any zoom
let a = smoothstep(0.5 - fw * 0.7, 0.5 + fw * 0.7, t.a) * it.misc.z * it.fill.a;
return vec4f(it.fill.rgb * a, a);
}
// EXTRA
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
// rounded box x, y, w (less than 0: none), h | its radius, -, dash, gap |
// its corners top right, bottom right, bottom left (less than 0: as the first), its kind (+2 an inner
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
let k0 = pc(vec3f(b.z, b.w, c.x));
let k1 = pc(c.yzw);
let ks = pc(s.rgb);
s = vec4f(ks.rgb, s.w);
e = vec4f(e.x, e.y, 1.0 - (1.0 - e.z) * k0.a, e.w * ks.a); // (a variable's alpha: the fill's and the stroke's)
let half = a.zw * 0.5;
var o: V;
// (the quad: the shape, its stroke's outer part, its blur, and a px for the soft edge)
let grow = s.w * 0.5 + e.x * 1.5 + 1.5 / (u.k * u.dpr);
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
return o;
}
// a rounded box's distance at p (from its middle): each corner its own radius
fn rbox(p: vec2f, half: vec2f, rs: vec4f) -> f32 {
let r = select(select(rs.w, rs.z, p.x > 0.0), select(rs.x, rs.y, p.x > 0.0), p.y < 0.0);
let q = abs(p) - half + vec2f(r);
return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
@fragment fn fs(v: V) -> @location(0) vec4f {
let d = rbox(v.l, v.hr.xy, v.rs); // frame px outside the shape (less than 0: in it)
let px = 1.0 / v.hr.w; // a screen px, in frame px
let soft = max(v.bo.x, px); // blur: the edge spread over that many frame px
let fill = clamp(0.5 - d / soft, 0.0, 1.0) * (1.0 - v.bo.z); // (bo.z: how see-through the fill is; 1: none, a ring)
var col = mix(v.c0, v.c1, clamp(v.t, 0.0, 1.0)) * fill;
var al = fill;
if (v.st.w > 0.0) { // the stroke over the fill: its band, half each side of the edge
var sa = clamp(0.5 - (abs(d) - v.st.w * 0.5) / px, 0.0, 1.0) * v.bo.w; // (bo.w: the stroke's alpha)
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

type GPU = { requestAdapter: (o?: object) => Promise<any>; getPreferredCanvasFormat: () => string }; // eslint-disable-line @typescript-eslint/no-explicit-any
// (the WebGPU constants, by value: the names are not in every browser's type list)
export const USAGE = { uniform: 0x40, storage: 0x80, copyDst: 0x8, texBind: 0x4, texCopyDst: 0x2, attach: 0x10 };
export const BLEND = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
/** The items' shader with an add-on's own kinds put in. */
export const itemsShader = (extra = '') => ITEMS.replace('// EXTRA', extra);

/* eslint-disable @typescript-eslint/no-explicit-any */
/** What an add-on reaches: the device and the items' pipeline, buffers and pictures, to draw its own with the same. */
export type Own = {
  device: any; format: string; module: any; layout: any; pipeline: any; sampler: any; uniform: any;
  shared: () => any; store: () => any; room: (n: number) => void; fillData: (list: Item[]) => void; data: () => Float32Array;
  drawList: (pass: any, list: Item[], from0?: number, sv?: { w: number; h: number; dpr: number }) => void;
  make: (w: number, h: number, mipLevelCount?: number) => any; hold: (t: any, w: number, h: number, id?: number) => Tex; texOf: (t: Tex) => any; free: (t: Tex) => void;
  gone: () => boolean; fail: (why: unknown) => void;
};
/* eslint-enable @typescript-eslint/no-explicit-any */
export type Drawer = {
  kind: 'webgpu';
  canvas: HTMLCanvasElement;
  /** The longest side of one picture here. */
  max: number;
  /** A picture of no more than max a side, x, y, w × h of it (all of it when not given): an ImageBitmap is closed after. */
  texture: (src: Src | null, x?: number, y?: number, w?: number, h?: number) => Tex;
  drop: (t: Tex | undefined) => void;
  /** A frame's shapes, SH floats a shape (above SHAPES); refs: two u32 a drawn shape, its shape and its place; pal: the
   *  variables' colours. */
  shapes: (d: Float32Array, refs?: Uint32Array, places?: Float32Array, pal?: Float32Array) => Shp;
  /** The same frame's shapes again: only the floats that differ from what the GPU has are written (the floats written;
   *  -1: more than its buffers hold, make new ones with shapes). */
  reshape: (s: Shp, d: Float32Array, refs: Uint32Array, places: Float32Array, pal?: Float32Array) => number;
  setPalette: (s: Shp, pal: Float32Array) => void;
  dropShapes: (s: Shp | undefined) => void;
  updateShapes: (s: Shp, d: Float32Array) => void;
  /** An empty picture of w × h, and a part of a canvas written into one at x, y (the words' atlas). */
  area: (w: number, h: number) => Tex;
  write: (t: Tex, src: HTMLCanvasElement, x: number, y: number, w: number, h: number) => void;
  /** Parts of a picture's pixels written into a picture held, each cell sx, sy, w, h of src to dx, dy (sx -1: cleared; the
   *  words that changed, into the words' picture); its smaller copies made again. False: not held. */
  put: (t: Tex, src: Raw, cells: readonly (readonly [number, number, number, number, number, number])[]) => boolean;
  /** pre: work for the same command list before the screen's pass (an add-on's own pictures drawn first). */
  draw: (s: Scene, pre?: (enc: any) => void) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
  destroy: () => void;
  own: Own;
};
type Opts = {
  canvas: HTMLCanvasElement;
  /** The GPU gone (a driver reset, the GPU process gone): called once, after the current call. */
  lost: () => void;
  /** A device already asked for (and its adapter), its shaders made (the board's prewarm). */
  ready?: { adapter: any; device: any } | null; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The items' shader's EXTRA: an add-on's own kinds of item. */
  extra?: string;
  /** A picture's smaller copies: how many levels it gets, and their making (none: one level). */
  levels?: (src: Src, w: number, h: number) => number;
  mips?: (t: any, n: number) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
  /** An add-on's own item drawn in the screen's pass (true: drawn); the items' pipeline is set again after it. */
  item?: (pass: any, it: Item, i: number) => boolean; // eslint-disable-line @typescript-eslint/no-explicit-any
};

/** lay's drawer on WebGPU, or null where the browser has none. */
export async function gpu(o: Opts): Promise<Drawer | null> {
  const nav = typeof navigator !== 'undefined' ? (navigator as unknown as { gpu?: GPU }).gpu : undefined;
  if (!nav) return null;
  const adapter = o.ready?.adapter || (await nav.requestAdapter({ powerPreference: 'high-performance' }));
  if (!adapter) return null;
  const device = o.ready?.device || (await adapter.requestDevice());
  const canvas = o.canvas;
  const ctx = canvas.getContext('webgpu') as any; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (!ctx) return (device.destroy(), null);
  const format = nav.getPreferredCanvasFormat();
  ctx.configure({ device, format, alphaMode: 'opaque' });
  let gone = false;
  // A driver reset, the GPU process gone, or a GPU that takes no picture (SwiftShader: Chrome with no GPU): once, and
  // after the current call, so the caller is not torn down under it.
  const fail = (why: unknown) => {
    if (gone) return;
    gone = true;
    console.warn('[lab] WebGPU stopped', why);
    queueMicrotask(o.lost);
  };
  device.lost.then((info: { reason?: string }) => (info.reason === 'destroyed' ? (gone = true) : fail(info.reason)));
  const module = device.createShaderModule({ code: itemsShader(o.extra) });
  // (its groups' layouts by hand, not 'auto': an add-on's pipelines into other pictures share every picture's bind group)
  const g0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 3, buffer: { type: 'uniform' } }, { binding: 1, visibility: 3, buffer: { type: 'read-only-storage' } }] });
  const g1 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: 2, texture: { sampleType: 'float' } }, { binding: 1, visibility: 2, sampler: { type: 'filtering' } }] });
  const layout = device.createPipelineLayout({ bindGroupLayouts: [g0, g1] });
  const pipeline = device.createRenderPipeline({
    layout,
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format, blend: BLEND }] },
    primitive: { topology: 'triangle-strip' },
  });
  const shModule = device.createShaderModule({ code: SHAPES });
  const shPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: shModule, entryPoint: 'vs' }, fragment: { module: shModule, entryPoint: 'fs', targets: [{ format, blend: BLEND }] }, primitive: { topology: 'triangle-strip' } });
  const shHeld = new Map<number, { buf: any; uni: any; group: any; n: number; more?: any[]; was?: [Float32Array, Uint32Array, Float32Array] }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  // (a picture shown smaller than it is reads its smaller copies, when it has them, blended between two)
  const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' });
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
    shared = device.createBindGroup({ layout: g0, entries: [{ binding: 0, resource: { buffer: uniform } }, { binding: 1, resource: { buffer: store } }] });
  };
  // The items as the GPU reads them, six vec4f each.
  // (written in place: a new array for each of 800 items a frame was garbage Safari stopped to collect mid-zoom)
  const fillData = (list: Item[]) => {
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      let o = i * FLOATS;
      data[o++] = it.x;
      data[o++] = it.y;
      data[o++] = it.w;
      data[o++] = it.h;
      o = put(data, o, it.clip, NO_CLIP);
      o = put(data, o, it.uv, ALL_UV);
      o = put(data, o, it.sdf || it.fill, NONE);
      o = put(data, o, it.line, NONE);
      data[o++] = it.line && !(it.kind! >= 2) ? it.lw || 1 : 0;
      data[o++] = it.kind ?? (it.sdf ? 3 : it.tex ? 1 : 0);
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
      if (o.item && !it.tex && it.kind === 1) {
        if (n) pass.draw(4, n, 0, from);
        n = 0;
        if (o.item(pass, it, i)) {
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, shared);
          bound = -1;
        }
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
  const hold = (t: any, w: number, h: number, id = newId()) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const group = device.createBindGroup({ layout: g1, entries: [{ binding: 0, resource: t.createView() }, { binding: 1, resource: sampler }] });
    held.set(id, { t, group });
    return { w, h, id };
  };
  const free = (t: Tex) => {
    const h = held.get(t.id);
    if (!h || t.id === white.id) return;
    held.delete(t.id);
    h.t.destroy();
  };
  const max = Math.min(8192, adapter.limits?.maxTextureDimension2D || 8192);
  // One texture of the picture's part at x, y, w × h.
  const part = (src: Src, x: number, y: number, w: number, h: number) => {
    // A picture gets its smaller copies (an add-on's levels); a canvas of ours (the words) is drawn at its own size: none.
    const n = 'getContext' in src || !o.levels ? 1 : o.levels(src, w, h);
    const t = make(w, h, n);
    // Its pixels: queued as they are. Safari's copyExternalImageToTexture waits on its GPU process, 0.2 ms a picture and now
    // and then 20 to 40 ms, small or big (Leo, 9 Dec: "120fps").
    if ('data' in src) device.queue.writeTexture({ texture: t }, src.data, { offset: (y * src.width + x) * 4, bytesPerRow: src.width * 4 }, [w, h]);
    // A canvas of ours in Safari: its pixels too, premultiplied.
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
    if (n > 1) o.mips?.(t, n);
    return hold(t, w, h);
  };
  const texture = (src: Src | null, x = 0, y = 0, w?: number, h?: number): Tex => {
    if (!src) {
      const t = make(1, 1);
      device.queue.writeTexture({ texture: t }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
      return hold(t, 1, 1);
    }
    return part(src, x, y, Math.min(max, w ?? Math.max(1, src.width)), Math.min(max, h ?? Math.max(1, src.height)));
  };
  const white = texture(null); // (an item with no picture samples this)
  // (room: a quarter more than it has, so a save that adds a few shapes writes into the same buffers: reshape)
  const storeBuf = (d: ArrayBufferView, min: number, room = 1) => {
    const b = device.createBuffer({ size: Math.max(min, Math.ceil((d.byteLength * room) / 16) * 16), usage: USAGE.storage | USAGE.copyDst });
    if (d.byteLength) device.queue.writeBuffer(b, 0, d);
    return b;
  };
  const shapes = (d: Float32Array, refs?: Uint32Array, places?: Float32Array, pal?: Float32Array) => {
    const buf = storeBuf(d, SH * 4, 1.25);
    const rf = refs || new Uint32Array(d.length / SH * 2).map((_, i) => (i & 1 ? 0 : i >> 1));
    const rbuf = storeBuf(rf, 8, 1.25);
    const pbuf = storeBuf(places || new Float32Array(2), 8, 1.25);
    const cbuf = storeBuf(pal || new Float32Array(4), 16);
    const uni = device.createBuffer({ size: 48, usage: USAGE.uniform | USAGE.copyDst });
    const group = device.createBindGroup({ layout: shPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uni } }, { binding: 1, resource: { buffer: buf } }, { binding: 2, resource: { buffer: rbuf } }, { binding: 3, resource: { buffer: pbuf } }, { binding: 4, resource: { buffer: cbuf } }] });
    const id = newId();
    shHeld.set(id, { buf, uni, group, n: rf.length / 2, more: [rbuf, pbuf, cbuf], was: [d.slice(), rf.slice(), (places || new Float32Array(2)).slice()] });
    return { id, n: rf.length / 2 };
  };
  // Only what changed written (as Core Animation commits only the layers that changed): each array compared with what the
  // GPU has, in runs of `step` floats, and each run that differs written at its place. False: it doesn't fit in the
  // buffers it has (more shapes than room): the caller makes new ones.
  const changed = (buf: any, was: Float32Array | Uint32Array, now: Float32Array | Uint32Array, step: number) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let from = -1;
    let n = 0;
    const flush = (to: number) => {
      if (from < 0) return;
      device.queue.writeBuffer(buf, from * 4, now, from, to - from);
      n += to - from;
      from = -1;
    };
    for (let i = 0; i < now.length; i += step) {
      let same = i + step <= was.length;
      for (let k = i; same && k < i + step && k < now.length; k++) same = was[k] === now[k];
      if (!same) from < 0 && (from = i);
      else flush(i);
    }
    flush(now.length);
    return n;
  };
  const reshape = (x: Shp, d: Float32Array, refs: Uint32Array, places: Float32Array, pal?: Float32Array) => {
    const h = shHeld.get(x.id);
    if (!h?.was || !h.more || d.byteLength > h.buf.size || refs.byteLength > h.more[0].size || places.byteLength > h.more[1].size || (pal && pal.byteLength > h.more[2].size)) return -1;
    const n = changed(h.buf, h.was[0], d, SH) + changed(h.more[0], h.was[1], refs, 2) + changed(h.more[1], h.was[2], places, 2);
    if (pal) device.queue.writeBuffer(h.more[2], 0, pal);
    h.was = [d.slice(), refs.slice(), places.slice()];
    h.n = x.n = refs.length / 2;
    return n;
  };
  room(1);
  return {
    kind: 'webgpu',
    canvas,
    max,
    texture,
    shapes,
    reshape,
    // a mode's switch: the variables' colours written again, nothing else (the shapes keep pointing at the table)
    setPalette: (x, pal) => {
      const h = shHeld.get(x.id);
      if (h?.more && pal.byteLength <= h.more[2].size) device.queue.writeBuffer(h.more[2], 0, pal);
    },
    updateShapes: (x, d) => {
      const h = shHeld.get(x.id);
      if (h) device.queue.writeBuffer(h.buf, 0, d);
    },
    dropShapes: (x) => {
      const h = x && shHeld.get(x.id);
      if (!h) return;
      shHeld.delete(x!.id);
      h.buf.destroy();
      h.uni.destroy();
      h.more?.forEach((q) => q.destroy());
    },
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
    put: (t, src, cells) => {
      const tx = held.get(t.id)?.t;
      if (!tx || gone) return false;
      for (const [sx, sy, w, h, dx, dy] of cells) {
        if (w <= 0 || h <= 0) continue;
        if (sx < 0) device.queue.writeTexture({ texture: tx, origin: { x: dx, y: dy } }, new Uint8Array(w * h * 4), { bytesPerRow: w * 4 }, [w, h]); // (cleared)
        else device.queue.writeTexture({ texture: tx, origin: { x: dx, y: dy } }, src.data, { offset: (sy * src.width + sx) * 4, bytesPerRow: src.width * 4 }, [w, h]);
      }
      if (tx.mipLevelCount > 1) o.mips?.(tx, tx.mipLevelCount);
      return true;
    },
    drop: (t) => t && free(t),
    draw: (s, pre) => {
      if (gone) return;
      fitCanvas(canvas, s);
      const list = s.items;
      room(list.length);
      fillData(list);
      const u = s.u || [1, 0, 0, 1];
      device.queue.writeBuffer(uniform, 0, new Float32Array([s.w, s.h, s.dpr, u[0], u[1], u[2], u[3], 0]));
      device.queue.writeBuffer(store, 0, data, 0, list.length * FLOATS);
      const enc = device.createCommandEncoder();
      pre?.(enc);
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: s.bg[0], g: s.bg[1], b: s.bg[2], a: 1 }, loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, shared);
      drawList(pass, list, 0, s);
      pass.end();
      device.queue.submit([enc.finish()]);
    },
    destroy: () => {
      gone = true;
      for (const h of held.values()) h.t.destroy();
      for (const h of shHeld.values()) (h.buf.destroy(), h.uni.destroy());
      held.clear();
      device.destroy();
      canvas.remove();
    },
    own: { device, format, module, layout, pipeline, sampler, uniform, shared: () => shared, store: () => store, room, fillData, data: () => data, drawList, make, hold, texOf: (t) => held.get(t.id)?.t, free, gone: () => gone, fail },
  };
}
