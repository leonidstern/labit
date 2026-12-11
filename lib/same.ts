// The same component (Leo, 11 Dec): a person's pin on a board frame is looked for on every picture of the board, so the agent
// is told where else that thing is drawn ("same component: also on frames d, k") and fixes them all, and the board outlines
// those copies faintly while the pin is open or pointed at. In the lab's screenshot browser (lib/shots.ts), on its GPU: each
// picture is matched against the pinned spot by normalised cross-correlation, half over its brightness and half over its
// edges, at one sample per 2 px of the frame (frames of other widths at the same points). A peak of 0.7 or more whose
// window is about as bright and as contrasty as the spot, and of about its colour, is a copy (measured on 305 phone
// screenshots: no wrong copies, 0.4-0.8 s a spot). No GPU, or only a software one: nothing is said.

/** A board frame's picture: its address on the lab, and its px per frame px. */
type Pic = { id: string; url: string; p: number };
/** A copy found: its frame, and its box in that frame's px. */
type Copy = [string, number, number, number, number];

// In the page (one of the lab's own, for WebGPU and the pictures by their address). The spot is cut from its own frame drawn
// as small as the others are (the same resampling, or nothing matches it). The copies in frame px; null: no GPU, no spot.
const look = async (s: number, src: Pic & { box?: number[]; at?: number[] }, pics: Pic[]) => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  const ad = await w.navigator.gpu?.requestAdapter();
  if (!ad || ad.info?.isFallbackAdapter) return null;
  const read = async (q: Pic) => {
    const bm = await createImageBitmap(await (await fetch(q.url)).blob());
    const [W, H] = [bm.width, bm.height].map((v) => Math.max(1, Math.round((v * s) / q.p)));
    const x = new OffscreenCanvas(W, H).getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(bm, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data;
    // its brightness, then its edges (|dx| + |dy|: the shapes and words, not the fill behind them)
    const L = new Float32Array(W * H * 2);
    for (let i = 0; i < W * H; i++) L[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    for (let i = 0; i < W * H - W; i++) L[W * H + i] = Math.abs(L[i + 1] - L[i]) + Math.abs(L[i + W] - L[i]);
    return { W, H, d, L };
  };
  const mean = ({ W, d }: { W: number; d: Uint8ClampedArray }, [l, t, bw, bh]: number[]) => {
    const m = [0, 0, 0];
    for (let y = t; y < t + bh; y++) for (let x = l; x < l + bw; x++) for (let c = 0; c < 3; c++) m[c] += d[(y * W + x) * 4 + c] / bw / bh;
    return m;
  };
  const P = await read(src);
  // A point (a pin, not an area): the box of what it is on, the run of its colour (a button, an icon), or, on a letter or a
  // line, of the colour around it (the button the word is on).
  const fill = ([x0, y0]: number[], i0 = (y0 * P.W + x0) * 4) => {
    const seen = new Uint8Array(P.W * P.H);
    const st = [i0 / 4];
    const b = [x0, y0, x0, y0, 0];
    while (st.length) {
      const i = st.pop()!;
      const [x, y] = [i % P.W, (i / P.W) | 0];
      b.splice(0, 5, Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y), b[4] + 1);
      for (const j of [x ? i - 1 : -1, x < P.W - 1 ? i + 1 : -1, i - P.W, i + P.W]) if (j >= 0 && j < P.W * P.H && !seen[j]++ && [0, 1, 2].every((c) => Math.abs(P.d[j * 4 + c] - P.d[i0 + c]) < 12)) st.push(j);
    }
    return [b[0], b[1], b[2] - b[0] + 1, b[3] - b[1] + 1, b[4]];
  };
  let box = src.box?.map((v) => Math.round(v * s));
  if (src.at) {
    const [x, y] = src.at.map((v) => Math.round(v * s));
    const [l, t, bw, bh] = fill([x, y]);
    box = [[x, y], [l - 2, y], [l + bw + 1, y], [x, t - 2], [x, t + bh + 1]].map((p) => (p[0] >= 0 && p[1] >= 0 && p[0] < P.W && p[1] < P.H ? fill(p) : [])).find((g) => g[4] >= 40 && g[2] * g[3] * 4 < P.W * P.H);
  }
  const [l, t, tw, th] = box || [];
  if (!(tw >= 4 && th >= 4 && l >= 0 && t >= 0 && l + tw <= P.W && t + th <= P.H && tw * th <= 8000)) return null;
  // The spot's brightness and edges made zero-mean, with their norms and the brightness's mean and spread for the gate
  // (T: sum(T' I) is the covariance's numerator).
  const tp = new Float32Array(tw * th * 2);
  const T = new Float32Array(8);
  for (let k = 0, i = 0; k < 2; k++) {
    let m = 0;
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) m += tp[i++] = P.L[k * P.W * P.H + (t + y) * P.W + l + x];
    m /= tw * th;
    let q = 0;
    for (let j = i - tw * th; j < i; j++) q += (tp[j] -= m) ** 2;
    T.set(k ? [Math.sqrt(q)] : [Math.sqrt(q), m, Math.sqrt(q / tw / th)], k ? 5 : 2);
  }
  new Uint32Array(T.buffer).set([tw, th]);
  const col = mean(P, [l, t, tw, th]);
  const dev = await ad.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: ad.limits.maxStorageBufferBindingSize, maxBufferSize: ad.limits.maxBufferSize } });
  const code = `struct J{i:u32,W:u32,H:u32,o:u32}
struct T{w:u32,h:u32,n:f32,m:f32,sd:f32,ne:f32}
@group(0)@binding(0)var<storage,read>im:array<f32>;@group(0)@binding(1)var<storage,read>tp:array<f32>;@group(0)@binding(2)var<storage,read>jb:array<J>;@group(0)@binding(3)var<storage,read_write>out:array<f32>;@group(0)@binding(4)var<uniform>t:T;
@compute @workgroup_size(8,8)fn main(@builtin(global_invocation_id)g:vec3u){let j=jb[g.z];let ow=j.W-t.w+1u;if(g.x>=ow||g.y>=j.H-t.h+1u){return;}
let N=j.W*j.H;let n=f32(t.w*t.h);var s=0.;var s2=0.;var c=0.;var e=0.;var e2=0.;var ce=0.;
for(var y=0u;y<t.h;y++){for(var x=0u;x<t.w;x++){let p=j.i+(g.y+y)*j.W+g.x+x;let q=y*t.w+x;let v=im[p];let u=im[p+N];s+=v;s2+=v*v;c+=v*tp[q];e+=u;e2+=u*u;ce+=u*tp[q+t.w*t.h];}}
let vl=s2-s*s/n;let ve=e2-e*e/n;let sd=sqrt(max(vl,0.)/n);var r=0.;var re=0.;
if(vl>1e-4&&abs(s/n-t.m)<.12&&sd>.5*t.sd&&sd<2.*t.sd){r=max(c/(sqrt(vl)*t.n),0.);}
if(ve>1e-4){re=ce/(sqrt(ve)*t.ne);}
out[j.o+g.y*ow+g.x]=.5*r+.5*re;}`;
  const pipe = dev.createComputePipeline({ layout: 'auto', compute: { module: dev.createShaderModule({ code }), entryPoint: 'main' } });
  const U = w.GPUBufferUsage;
  const buf = (a: ArrayBufferView, u: number) => {
    const g = dev.createBuffer({ size: Math.max(16, a.byteLength), usage: u | U.COPY_DST });
    dev.queue.writeBuffer(g, 0, a);
    return g;
  };
  const tb = [buf(tp, U.STORAGE), buf(T, U.UNIFORM)];
  const out: Copy[] = [];
  // a few frames at a time: up to 8 M samples a GPU call, read as they are needed
  for (let i0 = 0; i0 < pics.length; ) {
    const part: (Awaited<ReturnType<typeof read>> & { q: Pic; o: number })[] = [];
    let [iN, oN] = [0, 0];
    while (i0 < pics.length && iN < 8e6) {
      const q = pics[i0++];
      const p = q.id === src.id ? P : await read(q);
      if (p.W < tw || p.H < th) continue;
      part.push({ ...p, q, o: oN });
      iN += p.L.length;
      oN += (p.W - tw + 1) * (p.H - th + 1);
    }
    if (!part.length) continue;
    const I = new Float32Array(iN);
    const jobs = new Uint32Array(part.length * 4);
    iN = 0;
    for (const [k, p] of part.entries()) {
      I.set(p.L, iN);
      jobs.set([iN, p.W, p.H, p.o], k * 4);
      iN += p.L.length;
    }
    const bo = dev.createBuffer({ size: oN * 4, usage: U.STORAGE | U.COPY_SRC });
    const br = dev.createBuffer({ size: oN * 4, usage: U.MAP_READ | U.COPY_DST });
    const used = [buf(I, U.STORAGE), buf(jobs, U.STORAGE), bo, br];
    const enc = dev.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [used[0], tb[0], used[1], bo, tb[1]].map((b, k) => ({ binding: k, resource: { buffer: b } })) }));
    pass.dispatchWorkgroups(...['W', 'H'].map((k) => Math.ceil(Math.max(...part.map((p) => p[k as 'W'])) / 8)), part.length);
    pass.end();
    enc.copyBufferToBuffer(bo, 0, br, 0, oN * 4);
    dev.queue.submit([enc.finish()]);
    await br.mapAsync(w.GPUMapMode.READ);
    const sc = new Float32Array(br.getMappedRange().slice(0));
    for (const b of used) b.destroy();
    for (const p of part) {
      // the peaks: 0.7 or more, the best of those within a spot's size of each other, at most 12 a frame
      const ow = p.W - tw + 1;
      const cand: number[] = [];
      for (let j = 0; j < ow * (p.H - th + 1); j++) if (sc[p.o + j] >= 0.7) cand.push(j);
      cand.sort((a, b) => sc[p.o + b] - sc[p.o + a]);
      const kept: number[][] = [];
      for (const j of cand) {
        const [x, y] = [j % ow, (j / ow) | 0];
        if (kept.length > 11 || kept.some(([kx, ky]) => Math.abs(kx - x) < tw && Math.abs(ky - y) < th)) continue;
        kept.push([x, y]);
        // (the spot itself is no copy; and an orange coin is not the orange dog: their average colour too)
        if (!(p.q.id === src.id && Math.abs(x - l) < tw / 2 && Math.abs(y - t) < th / 2) && mean(p, [x, y, tw, th]).every((v, c) => Math.abs(v - col[c]) < 28)) out.push([p.q.id, ...[x, y, tw, th].map((v) => Math.round(v / s))] as Copy);
      }
    }
  }
  return out.slice(0, 60);
};

type Spot = { frame?: string; fx?: number; fy?: number; zw?: number; zh?: number; fw?: number; fh?: number; x?: number; y?: number; box?: string; selector?: string; imgX?: number; imgY?: number; imgX2?: number; imgY2?: number };

/** The copies of a pin's spot on the board's pictures (pics: every frame with one; wh: a picture's frame, the picture's size in
 *  frame px, as its pins' shares are of the picture); null when there is nothing to say. */
export function sameOf(inLab: (fn: (run: (expression: string) => Promise<Copy[] | null>) => Promise<Copy[] | null>) => Promise<Copy[] | null>, pics: (Pic & { wh?: number[] })[], a: Spot) {
  const src = pics.find((q) => q.id === a.frame);
  if (!src || a.fx === undefined) return Promise.resolve(null);
  // Where the spot is, in frame px: an area's box; a pin on an element of a page, that element's box (its size, and where in
  // it the pin went); else the point, whose box the page finds on the picture.
  const [W, H] = src.wh || [];
  const el = !a.zw && a.selector && /^(\d+)×(\d+)/.exec(a.box || '');
  const box = a.zw
    ? W && a.imgX2 !== undefined ? [a.imgX! * W, a.imgY! * H, (a.imgX2 - a.imgX!) * W, ((a.imgY2 ?? 0) - a.imgY!) * H] : [a.fx, a.fy || 0, a.zw * (a.fw || 0), (a.zh || 0) * (a.fh || 0)]
    : el ? [a.fx - (a.x || 0) * +el[1], (a.fy || 0) - (a.y || 0) * +el[2], +el[1], +el[2]] : null;
  // One sample per 2 frame px; a big spot at fewer, so a spot is at most 8000 samples.
  let s = 0.5;
  while (box && box[2] * box[3] * s * s > 8000 && s > 0.07) s /= 2;
  const spot = { ...src, ...(box ? { box } : { at: W ? [(a.imgX || 0) * W, (a.imgY || 0) * H] : [a.fx, a.fy || 0] }) };
  return inLab((run) => run(`(${String(look)})(${[s, spot, pics].map((v) => JSON.stringify(v)).join()})`));
}
