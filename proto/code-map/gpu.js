// ---------- WebGPU: every box, card and code line as one instanced draw; words stay on the 2D canvas above ----------
let GPU = null; // { device, ctx, pipe, ubuf, ibuf, n, bind } while WebGPU draws
const gcv = document.getElementById('gpu');
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a]; };
function instances() {
  const out = []; // 16 floats: x y w h | r g b a | radius rmin rmax border | kind param 0 0
  const put = (x, y, w, h, c, rad, rmin, rmax, border, kind, param) => out.push(x, y, w, h, c[0], c[1], c[2], c[3], rad, rmin, rmax, border, kind, param || 0, 0, 0);
  for (const g of groups) { const col = colorOf(g.id); put(g.x, g.y, g.w, g.h, rgba(col, .06), 60, 6, 28, 0, 0); put(g.x, g.y, g.w, g.h, rgba(col, .45), 60, 6, 28, 1.5, 0); }
  for (const c of comps) { if (c.shape === 'database') continue; const col = colorOf(c.parent.id); put(c.x, c.y, c.w, c.h, rgba(col, .16), 28, 3, 16, 0, 4); put(c.x, c.y, c.w, c.h, rgba(col, .5), 28, 3, 16, 1.2, 0); }
  for (const f of files) { const col = colorOf(f.parent.parent.id); put(f.x, f.y, f.w, f.h, rgba(col, .16), 10, 1, 12, 0, 1); }
  for (const f of files) { const col = colorOf(f.parent.parent.id); put(f.x, f.y, f.w, f.h, rgba(col, .28), 10, 2, 12, 1, 3); put(f.x, f.y, 4, f.h, rgba(col, 1), 0, 0, 0, 0, 3); }
  for (const f of files) {
    const b = body(f), col = colorOf(f.parent.parent.id), ink = rgba(col, .55), grey = [0, 0, 0, .16];
    f.L.forEach((l, i) => { const t = l.replace(/\s+$/, ''); if (!t) return; const ind = t.length - t.trimStart().length, p = colAt(f, Math.floor(i / COLL));
      put(b.x + (p.x + ind * CH) * f.sc, b.y + (p.y + (i % COLL) + .2) * f.sc, Math.max(.5, Math.min(t.length - ind, 84 - ind)) * CH * f.sc, .6 * f.sc, isComment(t) ? grey : ink, 0, 0, 0, 0, 2, f.sc); });
  }
  return new Float32Array(out);
}
const WGSL = `
struct U { cam: vec4f, view: vec4f };
@group(0) @binding(0) var<uniform> u: U;
struct I { @location(0) rect: vec4f, @location(1) color: vec4f, @location(2) shape: vec4f, @location(3) meta: vec4f };
struct O { @builtin(position) pos: vec4f, @location(0) color: vec4f, @location(1) local: vec2f, @location(2) half: vec2f, @location(3) rb: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32, i: I) -> O {
  var k = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));
  let z = u.cam.z; let dpr = u.view.z; let zd = z * dpr;
  let s0 = (i.rect.xy - u.cam.xy) * zd;
  let size = max(i.rect.zw * zd, vec2f(0.0));
  let p = s0 - vec2f(1.0) + k[vi] * (size + vec2f(2.0));
  var o: O;
  o.pos = vec4f(p.x / u.view.x * 2.0 - 1.0, 1.0 - p.y / u.view.y * 2.0, 0.0, 1.0);
  o.half = size * 0.5;
  o.local = p - (s0 + o.half);
  let r = clamp(i.shape.x * z, i.shape.y, i.shape.z) * dpr;
  o.rb = vec2f(min(r, min(o.half.x, o.half.y)), i.shape.w * dpr);
  let kind = i.meta.x; let cpx = 200.0 * z;
  let s1 = smoothstep(1.25, 1.45, z / u.cam.w);
  var col = i.color; var a = 1.0;
  if (kind == 1.0) { let t = clamp((cpx - 50.0) / 20.0, 0.0, 1.0); col = mix(col, vec4f(1.0, 1.0, 1.0, 1.0), t); a = s1; }
  else if (kind == 2.0) { let lpx = i.meta.y * z; a = clamp((cpx - 650.0) / 350.0, 0.0, 1.0) * (1.0 - clamp((lpx - 4.5) / 1.5, 0.0, 1.0)) * s1; }
  else if (kind == 3.0) { a = clamp((cpx - 50.0) / 20.0, 0.0, 1.0) * s1; }
  else if (kind == 4.0) { col = mix(col, vec4f(1.0, 1.0, 1.0, 0.92), s1); }
  o.color = vec4f(col.rgb, col.a * a);
  if (o.color.a <= 0.002 || (size.x < 0.02 || size.y < 0.02)) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
fn sdRound(p: vec2f, b: vec2f, r: f32) -> f32 { let q = abs(p) - b + vec2f(r); return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }
@fragment fn fs(o: O) -> @location(0) vec4f {
  let d = sdRound(o.local, o.half, o.rb.x);
  var a = clamp(0.5 - d, 0.0, 1.0);
  if (o.rb.y > 0.0) { a = a * clamp(0.5 + d + o.rb.y, 0.0, 1.0); }
  a = a * min(1.0, o.half.x * 2.0) * min(1.0, o.half.y * 2.0);
  let al = o.color.a * a;
  return vec4f(o.color.rgb * al, al);
}`;
async function gpuStart() {
  try {
    if (!navigator.gpu) throw new Error('no WebGPU here');
    const adapter = await navigator.gpu.requestAdapter(); if (!adapter) throw new Error('no GPU adapter');
    const device = await adapter.requestDevice(), gctx = gcv.getContext('webgpu'), format = navigator.gpu.getPreferredCanvasFormat();
    gctx.configure({ device, format, alphaMode: 'premultiplied' });
    const data = instances();
    const ibuf = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(ibuf, 0, data);
    const ubuf = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const module = device.createShaderModule({ code: WGSL });
    const attrs = [0, 1, 2, 3].map((l) => ({ shaderLocation: l, offset: l * 16, format: 'float32x4' }));
    const pipe = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 64, stepMode: 'instance', attributes: attrs }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] }, primitive: { topology: 'triangle-list' } });
    const bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubuf } }] });
    device.lost.then(() => { GPU = null; gpuWhy = 'GPU lost'; mode(); dirty(); });
    GPU = { device, gctx, pipe, ubuf, ibuf, n: data.length / 16, bind }; gcv.style.display = 'block'; gpuWhy = '';
  } catch (e) { GPU = null; gpuWhy = String(e.message || e); }
  mode(); dirty();
}
let gpuWhy = 'starting';
function gpuDraw() {
  const { device, gctx, pipe, ubuf, ibuf, n, bind } = GPU;
  if (gcv.width !== Math.round(W * DPR) || gcv.height !== Math.round(H * DPR)) { gcv.width = Math.round(W * DPR); gcv.height = Math.round(H * DPR); }
  device.queue.writeBuffer(ubuf, 0, new Float32Array([cam.x, cam.y, cam.z, Z0, gcv.width, gcv.height, DPR, 0]));
  const enc = device.createCommandEncoder();
  const pass = enc.beginRenderPass({ colorAttachments: [{ view: gctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
  pass.setPipeline(pipe); pass.setBindGroup(0, bind); pass.setVertexBuffer(0, ibuf); pass.draw(6, n); pass.end();
  device.queue.submit([enc.finish()]);
}
let wantGPU = true;
function setGPU(on) { wantGPU = on; if (on && !GPU) gpuStart(); else if (!on && GPU) { GPU.device.destroy(); GPU = null; gpuWhy = 'off'; gcv.style.display = 'none'; } mode(); dirty(); }
// how long a frame takes on the main thread, and frames a second while things move
let ema = 0, fps = 0, lastF = 0, shown = 0;
function meter(now, ms) {
  ema = ema ? ema * .9 + ms * .1 : ms;
  if (lastF && now - lastF < 100) { const f = 1000 / (now - lastF); fps = fps ? fps * .85 + f * .15 : f; }
  lastF = now; if (now - shown > 250) { shown = now; mode(); }
}
function mode() {
  const el = document.getElementById('mode'); if (!el) return;
  el.textContent = `${GPU ? 'WebGPU' : 'Canvas'} · ${ema.toFixed(1)} ms${fps ? ` · ${Math.round(fps)} fps` : ''}${!GPU && wantGPU && gpuWhy && gpuWhy !== 'starting' ? ` (${gpuWhy})` : ''}`;
  el.title = GPU ? `WebGPU draws ${GPU.n.toLocaleString()} boxes and code lines in one call. G or click: canvas` : 'G or click: WebGPU';
}
document.getElementById('mode').onclick = () => setGPU(!GPU);
