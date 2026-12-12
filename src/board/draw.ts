// What a board draws, on one canvas under its frames' boxes: the dots, each frame's white page and picture, the title cards,
// the outlines and the frames' names. lay's GPU drawer (packages/lay/gpu/draw.ts) where the browser has WebGPU (Safari 26 and up, Chrome,
// Firefox), with the board's own parts added here: the dots, drawings' lines, videos, pictures bigger than the GPU takes
// (in parts), their smaller copies, parts of the board baked into one picture far out, and the GPU made ready early; else
// the canvas's own 2D drawing (an older iPhone): the same items either way. Pins and comment cards stay elements on top.
// Everything is in the screen's px (CSS px of the board's box): mount.ts works out where each frame is from the camera, and
// one frame of the camera is one write of the items and one draw (Leo, 5 Dec: boards drawn by the GPU, at 120 fps).
import { gpu, itemsShader, newId, fitCanvas, BLEND, USAGE, SAFARI, type Drawer, type Item as GItem, type Tex as GTex, type RGBA, type Shp, type Raw } from '../../packages/lay/gpu/draw.ts';

export { SAFARI, SH } from '../../packages/lay/gpu/draw.ts';
export type { RGBA, Shp } from '../../packages/lay/gpu/draw.ts';
/** A picture the renderer holds: a page's, a pasted one's, or a name's. One bigger than the GPU takes (max) is held in parts,
 *  each its px x, y, w, h of the whole, and drawn part by part (expand): squeezed into one, a long page was blurred at every
 *  zoom (Leo, 9 Dec). */
export type Tex = GTex & { parts?: Part[] };
type Part = { x: number; y: number; w: number; h: number; t: Tex };
/** One rectangle (packages/lay/gpu/draw.ts Item), or a video's current frame (vid, in place of tex; in 2D, drawn at its size: videos.ts). */
export type Item = Omit<GItem, 'tex'> & { tex?: Tex; vid?: HTMLVideoElement | HTMLCanvasElement };
/** A frame drawn: the box's size and px ratio, its background, the dots (where the board's 0,0 is and its zoom) and the items, back to front. */
type Scene = { w: number; h: number; dpr: number; bg: RGBA; dots?: { x: number; y: number; z: number; grid: number; color: RGBA }; items: Item[]; ink?: InkScene };
/** Drawings' lines over everything (board/ink.ts): zones, two vec4f a drawing (its area on the screen, its colour and how
 *  see-through it is; 0: not drawn). The lines are the renderer's (ink). */
export type InkScene = {
  zones: Float32Array;
  /** The 2D canvas's own lines of drawing k: its pieces in the board's px from its area's corner, one path a width (ink.ts). */
  lines?: (k: number) => [number, Path2D][];
  z?: number; // (the camera's zoom: an area's board px to screen px)
  cam?: { x: number; y: number }; // (a board point's place on the screen: (bx + cam.x) * z)
  moving?: boolean; // (a pan or zoom going on: the lines drawn last are moved, not drawn again)
  from?: object; // (the drawings' areas these zones come from: the same while only the camera moves)
};
export type Renderer = {
  kind: 'webgpu' | '2d';
  canvas: HTMLCanvasElement;
  /** The longest side of one texture here: a picture bigger than that is held in parts. */
  max: number;
  /** Takes the picture, of any size (an ImageBitmap is closed once it is on the GPU). */
  texture: (src: ImageBitmap | HTMLCanvasElement | Raw, smaller?: ImageBitmap[]) => Tex;
  drop: (t: Tex | undefined) => void;
  /** WebGPU: a frame's shapes, SH floats a shape (packages/lay/gpu/draw.ts). */
  shapes?: Drawer['shapes'];
  reshape?: Drawer['reshape'];
  setPalette?: Drawer['setPalette'];
  dropShapes?: Drawer['dropShapes'];
  updateShapes?: Drawer['updateShapes'];
  /** WebGPU: an empty picture of w × h, and a part of a canvas written into one at x, y (the words' atlas: glyphs.ts). */
  area?: Drawer['area'];
  write?: Drawer['write'];
  put?: Drawer['put'];
  draw: (s: Scene) => void;
  /** The items drawn into a picture of w × h of their own (into: the one it was, drawn again), on a clear one: a part of the
   *  board far out, drawn once and then as one picture (tiles.ts). */
  bake?: (items: Item[], w: number, h: number, into?: Tex, add?: boolean) => Tex; // (add: over what it has, not cleared first)
  /** Drawings' pieces (ink.ts packOf), from piece `at` on: what is past it is dropped. False: it can't hold them. */
  ink?: (segs: Uint32Array, at: number) => boolean;
  destroy: () => void;
};
const newCanvas = () => {
  const c = document.createElement('canvas');
  c.className = 'gl';
  c.setAttribute('aria-hidden', 'true');
  return c;
};
const css = (c: RGBA) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3]})`;
const size = fitCanvas;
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
// The dots: an item of their own (kind 2), each pixel the nearest point of the grid, so they cost one pass.
const DOTS = `if (it.misc.y == 2.0) {
let g = round((v.p / u.z - u.cam) / u.grid) * u.grid;
let d = length(v.p - (g + u.cam) * u.z);
let a = clamp((0.75 - d) * u.dpr + 0.5, 0.0, 1.0) * it.line.a;
return vec4f(it.line.rgb * a, a);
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
@group(0) @binding(1) var<storage, read> segs: array<u32>;
@group(0) @binding(2) var<storage, read> zones: array<vec4f>;
struct V { @builtin(position) pos: vec4f, @location(0) p: vec2f, @location(1) @interpolate(flat) a: vec2f, @location(2) @interpolate(flat) b: vec2f, @location(3) @interpolate(flat) r: f32, @location(4) @interpolate(flat) c: vec4f };
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> V {
let o = i * 3u;
let w = segs[o + 2u];
let k = (w >> 8u) * 2u;
let z = zones[k];
var out: V;
out.c = zones[k + 1u];
let q = 1500.0 / 65535.0;
let a = z.xy + (vec2f(f32(segs[o] & 0xffffu), f32(segs[o] >> 16u)) * q - 250.0) * 0.001 * z.zw;
let b = z.xy + (vec2f(f32(segs[o + 1u] & 0xffffu), f32(segs[o + 1u] >> 16u)) * q - 250.0) * 0.001 * z.zw;
let r = f32(w & 0xffu) * 0.125;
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


type GPU = { requestAdapter: (o?: object) => Promise<any>; getPreferredCanvasFormat: () => string }; // eslint-disable-line @typescript-eslint/no-explicit-any

// mock/page-board-zoom (Leo, 11 Dec: "120 fps"): the GPU made ready while the page is idle (prewarm), so the first zoom out
// to the board has no long frame for it: the device asked for, its shaders compiled (the same pipelines made on the same
// device later come from its cache). Taken by the first board that draws.
let warm: Promise<{ adapter: any; device: any } | null> | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
export function prewarm() {
  const nav = (navigator as unknown as { gpu?: GPU }).gpu;
  if (warm || !nav) return;
  warm = nav.requestAdapter({ powerPreference: 'high-performance' }).then(async (adapter) => {
    if (!adapter) return null;
    const device = await adapter.requestDevice(bigBuffers(adapter));
    const module = device.createShaderModule({ code: itemsShader(DOTS) });
    await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: nav.getPreferredCanvasFormat(), blend: BLEND }] }, primitive: { topology: 'triangle-strip' } }).catch(() => {});
    return { adapter, device };
  }).catch(() => null);
}

// As big a buffer as the GPU takes (the drawings' pieces: 100,000 strokes are 106 MB; the default is 128 MB).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const bigBuffers = (adapter: any) => {
  const lim = adapter.limits || {};
  return lim.maxStorageBufferBindingSize ? { requiredLimits: { maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize, maxBufferSize: lim.maxBufferSize } } : undefined;
};
/* eslint-disable @typescript-eslint/no-explicit-any */
async function webgpu(lost: () => void): Promise<Renderer | null> {
  let ready = warm && (await warm);
  warm = null;
  // (not made ready early: the device asked for here, with buffers as big as the GPU takes, for the drawings' pieces)
  if (!ready) {
    const nav = (navigator as unknown as { gpu?: GPU }).gpu;
    const adapter = nav && (await nav.requestAdapter({ powerPreference: 'high-performance' }));
    ready = adapter ? { adapter, device: await adapter.requestDevice(bigBuffers(adapter)) } : null;
  }
  const levels = (w: number, h: number) => Math.floor(Math.log2(Math.max(w, h))) + 1;
  let own: Drawer['own'];
  let mipPipe: any;
  let mipSampler: any;
  // A picture shown smaller than it is reads its smaller copies, blended between two (Leo, 10 Dec: zoomed out, screens
  // shimmered, as each pixel on the screen took one of many in the picture). Each made from the one before it, in one
  // command list for the picture.
  const mips = (t: any, n: number) => {
    if (n < 2) return;
    const { device } = own;
    if (!mipPipe) {
      const m = device.createShaderModule({ code: MIP });
      mipPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] }, primitive: { topology: 'triangle-list' } });
      mipSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    }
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
  // Videos: the items' shader with an external texture, imported from the <video> on each draw (never copied).
  let vpipe: any;
  let vshared: any;
  let vstore: any;
  const video = (pass: any, it: Item, i: number) => {
    if (!it.vid) return false;
    const { device, sampler } = own;
    try {
      if (!vpipe) {
        const code = itemsShader(DOTS).replace('texture_2d<f32>', 'texture_external').replace('textureSample(tex, smp, v.uv)', 'textureSampleBaseClampToEdge(tex, smp, v.uv)');
        vpipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: own.module, entryPoint: 'vs' }, fragment: { module: device.createShaderModule({ code }), entryPoint: 'fs', targets: [{ format: own.format, blend: BLEND }] }, primitive: { topology: 'triangle-strip' } });
      }
      if (vstore !== own.store()) {
        vstore = own.store();
        vshared = device.createBindGroup({ layout: vpipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: own.uniform } }, { binding: 1, resource: { buffer: vstore } }] });
      }
      const ext = device.importExternalTexture({ source: it.vid as HTMLVideoElement });
      pass.setPipeline(vpipe);
      pass.setBindGroup(0, vshared);
      pass.setBindGroup(1, device.createBindGroup({ layout: vpipe.getBindGroupLayout(1), entries: [{ binding: 0, resource: ext }, { binding: 1, resource: sampler }] }));
      pass.draw(4, 1, 0, i);
    } catch {}
    return true;
  };
  const g = await gpu({ canvas: newCanvas(), lost, ready, extra: DOTS, levels: (_s, w, h) => levels(w, h), mips, item: (p, it, i) => video(p, it as Item, i) });
  if (!g) return null;
  own = g.own;
  const { device } = own;
  const max = g.max;
  // (an item whose picture is a video's frame is a picture the hook binds: kind 1)
  const kinds = (list: Item[]) => {
    for (const it of list) if (it.vid) it.kind = 1;
    return list;
  };
  // Drawings' lines (INK): their pipeline made the first time a zoom has some, their segments kept till the next ones.
  let inkPipe: any;
  let segs: any;
  let zoneBuf: any;
  let inkGroup: any;
  let segN = 0;
  let segCap = 0; // (bytes)
  let zoneCap = 0;
  let inkTex: Tex | null = null;
  const inkTo = (w: number, h: number) => {
    if (inkTex?.w === w && inkTex.h === h) return inkTex;
    if (inkTex) own.free(inkTex);
    return (inkTex = own.hold(own.make(w, h), w, h));
  };
  let bakePipe: any;
  return {
    kind: 'webgpu',
    canvas: g.canvas,
    max,
    shapes: g.shapes,
    reshape: g.reshape,
    setPalette: g.setPalette,
    dropShapes: g.dropShapes,
    updateShapes: g.updateShapes,
    area: g.area,
    write: g.write,
    put: g.put,
    texture: (src) => {
      const [w, h] = [Math.max(1, src.width), Math.max(1, src.height)];
      const out: Tex = w <= max && h <= max ? g.texture(src) : { w, h, id: newId(), parts: grid(w, h, max).map((r) => ({ ...r, t: g.texture(src, r.x, r.y, r.w, r.h) })) };
      if ('close' in src) src.close();
      return out;
    },
    drop: (t) => {
      for (const p of t?.parts || []) g.drop(p.t);
      g.drop(t);
    },
    ink: (lines, at) => {
      const need = (at + lines.length / 3) * 12;
      const most = Math.min(device.limits?.maxStorageBufferBindingSize || 134217728, device.limits?.maxBufferSize || 268435456);
      if (own.gone() || need > most) return false;
      if (!inkPipe) {
        const m = device.createShaderModule({ code: INK });
        const max = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
        inkPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend: { color: max, alpha: max } }] }, primitive: { topology: 'triangle-strip' } });
      }
      // Room to grow (a drawing drawn adds its pieces after the rest, not all of them again): twice what is needed, what
      // was there copied over on the GPU.
      if (need > segCap || !segs) {
        const cap = Math.min(most, Math.max(65536, 2 ** Math.ceil(Math.log2(need * 2))));
        const next = device.createBuffer({ size: cap, usage: USAGE.storage | USAGE.copyDst | USAGE.copySrc });
        if (segs && at) {
          const enc = device.createCommandEncoder();
          enc.copyBufferToBuffer(segs, 0, next, 0, at * 12);
          device.queue.submit([enc.finish()]);
        }
        segs?.destroy();
        segs = next;
        segCap = cap;
        inkGroup = null;
      }
      if (lines.byteLength) device.queue.writeBuffer(segs, at * 12, lines);
      segN = at + lines.length / 3;
      return true;
    },
    draw: (s) => {
      if (own.gone()) return;
      const items = kinds(expand(s.items).slice());
      const ink = s.ink && segN && inkPipe ? s.ink : null;
      if (ink) {
        if (ink.zones.byteLength > zoneCap) {
          zoneBuf?.destroy();
          zoneCap = 2 ** Math.ceil(Math.log2(ink.zones.byteLength));
          zoneBuf = device.createBuffer({ size: zoneCap, usage: USAGE.storage | USAGE.copyDst });
          inkGroup = null;
        }
        device.queue.writeBuffer(zoneBuf, 0, ink.zones);
        inkGroup ||= device.createBindGroup({ layout: inkPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: own.uniform } }, { binding: 1, resource: { buffer: segs } }, { binding: 2, resource: { buffer: zoneBuf } }] });
        size(g.canvas, s);
        items.push({ x: 0, y: 0, w: s.w, h: s.h, tex: inkTo(g.canvas.width, g.canvas.height) });
      }
      const d = s.dots;
      const list = d ? [{ x: 0, y: 0, w: s.w, h: s.h, line: d.color, kind: 2 } as Item, ...items] : items;
      g.draw({ w: s.w, h: s.h, dpr: s.dpr, bg: s.bg, items: list as GItem[], u: [d?.z || 1, d?.x || 0, d?.y || 0, d?.grid || 1] }, ink ? (enc) => {
        const ip = enc.beginRenderPass({ colorAttachments: [{ view: own.texOf(inkTex!).createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }] });
        ip.setPipeline(inkPipe);
        ip.setBindGroup(0, inkGroup);
        ip.draw(4, segN);
        ip.end();
      } : undefined);
    },
    bake: (items, w, h, into, add) => {
      const had = into && own.texOf(into);
      const t = had || own.make(w, h, levels(w, h));
      const out = had ? into! : own.hold(t, w, h);
      if (own.gone()) return out;
      bakePipe ||= device.createRenderPipeline({ layout: own.layout, vertex: { module: own.module, entryPoint: 'vs' }, fragment: { module: own.module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend: BLEND }] }, primitive: { topology: 'triangle-strip' } });
      const list = expand(items).filter((it) => !it.vid) as GItem[];
      own.room(list.length);
      own.fillData(list);
      // (the same buffers as the screen's: each write is queued before the draw that reads it, and the screen's comes after)
      device.queue.writeBuffer(own.uniform, 0, new Float32Array([w, h, 1, 1, 0, 0, 1, 0]));
      device.queue.writeBuffer(own.store(), 0, own.data(), 0, list.length * 24);
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: add && had ? 'load' : 'clear', storeOp: 'store' }] });
      pass.setPipeline(bakePipe);
      pass.setBindGroup(0, own.shared());
      own.drawList(pass, list);
      pass.end();
      device.queue.submit([enc.finish()]);
      mips(t, t.mipLevelCount || levels(w, h));
      return out;
    },
    destroy: () => {
      segs?.destroy();
      zoneBuf?.destroy();
      g.destroy();
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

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
    const id = newId();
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
  // Drawings' lines on the canvas (no WebGPU), still or moving, as WebGPU draws them (INK): the page laid out and painted
  // every drawing's SVG again at each step of a zoom. Each opacity in a layer of its own, its lines drawn there whole and
  // the layer laid over once (as the page draws a drawing under one opacity: a line over another doesn't darken).
  // Each opacity's layer is kept with the camera it was drawn at: while a pan or zoom goes on, the layers are moved and
  // scaled to the camera, not drawn again (10,000 drawings: 40 ms a frame of a zoom); drawn again once it rests (ink.ts).
  const layers = new Map<number, HTMLCanvasElement>();
  let drawn: { z: number; x: number; y: number; from?: object; W: number; H: number } | null = null;
  const inkOn = (s: Scene, ink: InkScene) => {
    const { zones, lines } = ink;
    const z = ink.z || 1;
    const [W, H] = [canvas.width, canvas.height];
    const c = ink.cam;
    if (ink.moving && c && drawn && drawn.from === ink.from && drawn.W === W && drawn.H === H) {
      const k = z / drawn.z; // a screen point drawn at (bx + d.x) * d.z is now at (bx + c.x) * z
      x.setTransform(k, 0, 0, k, s.dpr * (c.x - drawn.x) * z, s.dpr * (c.y - drawn.y) * z);
      for (const [a, cv] of layers) {
        x.globalAlpha = a;
        x.drawImage(cv, 0, 0);
      }
      x.globalAlpha = 1;
      x.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
      return;
    }
    drawn = c ? { z, x: c.x, y: c.y, from: ink.from, W, H } : null;
    const by = new Map<number, number[]>(); // opacity -> drawings on the screen
    for (let k = 0, o = 0; o < zones.length; k++, o += 8) {
      const a = zones[o + 7];
      // (off the screen: its area plus the widest pen past each side)
      if (!a || zones[o] > s.w + 40 || zones[o + 1] > s.h + 40 || zones[o] + zones[o + 2] < -40 || zones[o + 1] + zones[o + 3] < -40) continue;
      (by.get(a) || by.set(a, []).get(a)!).push(k);
    }
    for (const a of layers.keys()) if (!by.has(a)) layers.delete(a);
    for (const [a, ks] of by) {
      let layer = layers.get(a);
      if (!layer) layers.set(a, (layer = document.createElement('canvas')));
      if (layer.width !== W || layer.height !== H) Object.assign(layer, { width: W, height: H });
      const lx = layer.getContext('2d')!;
      lx.lineCap = 'round';
      lx.lineJoin = 'round';
      lx.setTransform(1, 0, 0, 1, 0, 0);
      lx.clearRect(0, 0, W, H);
      for (const k of ks) {
        const o = k * 8;
        lx.setTransform(s.dpr * z, 0, 0, s.dpr * z, s.dpr * zones[o], s.dpr * zones[o + 1]);
        lx.strokeStyle = `rgb(${Math.round(zones[o + 4] * 255)} ${Math.round(zones[o + 5] * 255)} ${Math.round(zones[o + 6] * 255)})`;
        for (const [lw, path] of lines!(k)) {
          lx.lineWidth = lw / z; // (as wide on the screen at any zoom, as the page's non-scaling stroke)
          lx.stroke(path);
        }
      }
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.globalAlpha = a;
      x.drawImage(layer, 0, 0);
      x.globalAlpha = 1;
      x.setTransform(s.dpr, 0, 0, s.dpr, 0, 0);
    }
  };
  return {
    kind: '2d',
    canvas,
    max,
    ink: () => true, // (the canvas needs no pieces: it draws each drawing's paths, lines above)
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
      return { w, h, id: newId(), parts };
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
      if (s.ink?.lines) inkOn(s, s.ink);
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
