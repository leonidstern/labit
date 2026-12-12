// The GPU's own time (timestamp queries) over the strokes' pass alone (draw.ts INK), with no lab and no page: the shader
// as it is in src/board/draw.ts, or a changed one (VARIANT=file.json: {"from": "to", ...} replaced in its text), N strokes of
// about 60 pieces each over a 2880 × 1800 picture, the camera 'fit' (all on the screen) or 'in' (5x in: a few % are).
// WGSL=file replaces the shader whole; GAP is the pieces two runs may be apart to be drawn as one (as draw.ts GAP).
// Chromium (Chrome where installed) with WebGPU. Run: node bench/inkgpu.mjs   N=10000   VIEW=fit,in   REPS=300
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { playwright } from '../test/browser/harness.mjs';

const pw = playwright();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(HERE, '..', 'src/board/draw.ts'), 'utf8');
let wgsl = /const INK = `([^`]*)`;/.exec(src)?.[1];
if (!wgsl) throw new Error('INK not found in draw.ts');
if (process.env.WGSL) wgsl = fs.readFileSync(process.env.WGSL, 'utf8');
const N = Number(process.env.N || 10000);
const REPS = Number(process.env.REPS || 300);
const views = (process.env.VIEW || 'fit,in').split(',');
for (const [a, b] of Object.entries(process.env.VARIANT ? JSON.parse(fs.readFileSync(process.env.VARIANT, 'utf8')) : {})) {
  if (!wgsl.includes(a)) throw new Error(`variant: no "${a}" in INK`);
  wgsl = wgsl.split(a).join(b);
}
const GAP = Number(process.env.GAP ?? 1024);
const page = `<!doctype html><meta charset=utf-8><body><script type=module>
const WGSL = ${JSON.stringify(wgsl)};
const [N, REPS, GAP] = [${N}, ${REPS}, ${GAP}];
let seed = 99; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
const device = await adapter.requestDevice({ requiredFeatures: ['timestamp-query'], requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize } });
const Q = 65535 / 1500, q16 = (v) => Math.max(0, Math.min(65535, Math.round((v + 250) * Q)));
// strokes: random walks of 40-80 pieces, 8-22 units a piece (of 0-1000 of its area), pen 2-5 px
const segs = []; const lo = [], hi = [];
for (let d = 0; d < N; d++) {
  let x = 100 + rnd() * 800, y = 100 + rnd() * 800, h = rnd() * 6.28; const m = 40 + Math.floor(rnd() * 40);
  lo.push(segs.length / 3);
  for (let i = 0; i < m; i++) {
    const nx = Math.max(0, Math.min(1000, x + Math.cos(h) * (8 + rnd() * 14))), ny = Math.max(0, Math.min(1000, y + Math.sin(h) * (8 + rnd() * 14)));
    segs.push((q16(x) | (q16(y) << 16)) >>> 0, (q16(nx) | (q16(ny) << 16)) >>> 0, ((d << 8) | Math.round((2 + 3 * Math.abs(Math.sin(i / 9))) * 4)) >>> 0);
    x = nx; y = ny; h += (rnd() - 0.5) * 0.7;
  }
  hi.push(segs.length / 3);
}
const segData = new Uint32Array(segs);
const segBuf = device.createBuffer({ size: segData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
device.queue.writeBuffer(segBuf, 0, segData);
const W = 2880, H = 1800, dpr = 2, view = [W / dpr, H / dpr];
const tex = device.createTexture({ size: [W, H], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
const uni = device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
device.queue.writeBuffer(uni, 0, new Float32Array([view[0], view[1], dpr, 0]));
const m = device.createShaderModule({ code: WGSL });
const info = await m.getCompilationInfo(); for (const i of info.messages) if (i.type === 'error') throw new Error(i.message);
const max = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
const pipe = device.createRenderPipeline({ layout: 'auto', vertex: { module: m, entryPoint: 'vs' }, fragment: { module: m, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', blend: { color: max, alpha: max } }] }, primitive: { topology: 'triangle-strip' } });
const out = {};
for (const v of ${JSON.stringify(views)}) {
  // zones: each drawing's area in screen px (every one on the screen when 'fit', else those near a window 1/3 the size)
  const z = new Float32Array(N * 8); seed = 5;
  const k = v === 'in' ? 5 : 1;
  for (let d = 0; d < N; d++) { const w = (30 + rnd() * 90) * k; z.set([rnd() * (view[0] * k - w) - view[0] * (k - 1) / 2, rnd() * (view[1] * k - w * 1.3) - view[1] * (k - 1) / 2, w, w * 1.3, 0.9, 0.3, 0.3, 0.6], d * 8); }
  const zb = device.createBuffer({ size: z.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(zb, 0, z);
  const bg = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: uni } }, { binding: 1, resource: { buffer: segBuf } }, { binding: 2, resource: { buffer: zb } }] });
  // runs, as draw.ts makes them
  const runs = []; let a = -1, e = 0, shown = 0;
  for (let d = 0; d < N; d++) {
    const o = d * 8, mx = z[o + 2] * 0.25 + 34, my = z[o + 3] * 0.25 + 34;
    if (z[o] + z[o + 2] + mx < 0 || z[o + 1] + z[o + 3] + my < 0 || z[o] - mx > view[0] || z[o + 1] - my > view[1]) continue;
    shown++;
    if (a >= 0 && lo[d] - e <= GAP) e = hi[d]; else { if (a >= 0) runs.push(a, e - a); a = lo[d]; e = hi[d]; }
  }
  if (a >= 0) runs.push(a, e - a);
  const qs = device.createQuerySet({ type: 'timestamp', count: 2 });
  const res = device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const rb = device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
  const ts = [], cpu = [];
  { // the page's time to encode the runs: 200 frames of them, not submitted
    const t0 = performance.now();
    for (let r = 0; r < 200; r++) {
      const enc = device.createCommandEncoder();
      const p = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView(), loadOp: 'clear', storeOp: 'store' }] });
      p.setPipeline(pipe); p.setBindGroup(0, bg);
      for (let i = 0; i < runs.length; i += 2) p.draw(4, runs[i + 1], 0, runs[i]);
      p.end(); enc.finish();
    }
    cpu.push((performance.now() - t0) / 200);
  }
  for (let r = 0; r < REPS + 20; r++) {
    const c0 = performance.now();
    const enc = device.createCommandEncoder();
    const p = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' }], timestampWrites: { querySet: qs, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
    p.setPipeline(pipe); p.setBindGroup(0, bg);
    for (let i = 0; i < runs.length; i += 2) p.draw(4, runs[i + 1], 0, runs[i]);
    p.end();
    enc.resolveQuerySet(qs, 0, 2, res, 0); enc.copyBufferToBuffer(res, 0, rb, 0, 16);
    device.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ); const t = new BigInt64Array(rb.getMappedRange().slice(0)); rb.unmap();
    if (r >= 20) ts.push(Number(t[1] - t[0]) / 1e6);
  }
  ts.sort((x, y) => x - y); cpu.sort((x, y) => x - y);
  out[v] = { p50: ts[ts.length >> 1], p10: ts[Math.floor(ts.length * 0.1)], p90: ts[Math.floor(ts.length * 0.9)], cpu: cpu[cpu.length >> 1], draws: runs.length / 2, instances: runs.filter((_, i) => i % 2).reduce((x, y) => x + y, 0), pieces: segData.length / 3, strokesOnScreen: shown };
}
window.__out = out;
</script>`;
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page); }).listen(0);
const port = srv.address().port;
const chrome = process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app');
const b = await pw.chromium.launch({ args: ['--enable-unsafe-webgpu', '--enable-webgpu-developer-features'], ...(chrome && { channel: 'chrome' }) });
try {
  const p = await b.newPage();
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  p.on('console', (m) => m.type() === 'error' && console.log(m.text()));
  await p.goto(`http://localhost:${port}/`);
  await p.waitForFunction(() => window.__out, null, { timeout: 120000 });
  const o = await p.evaluate(() => window.__out);
  for (const [v, r] of Object.entries(o)) console.log(`${v.padEnd(4)} ink pass p50 ${r.p50.toFixed(3)} ms (p10 ${r.p10.toFixed(3)}, p90 ${r.p90.toFixed(3)})  ${r.draws} draws (${r.cpu.toFixed(3)} ms to encode and submit), ${r.instances} of ${r.pieces} pieces, ${r.strokesOnScreen} strokes on the screen`);
} finally {
  await b.close();
  srv.close();
}
