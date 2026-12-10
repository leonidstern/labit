// A board's pages as pictures: the lab takes a screenshot of each in a headless Chrome of this computer (no dependency:
// the browser's own DevTools protocol over a pipe, so it ends with the lab), the whole page at the frame's width. The
// board draws the picture; zoomed in, the few frames in the middle of the view are their page live in an iframe over it
// (src/board/live.ts; Leo, 9 Dec: live when zoomed in).
// Kept in .lab/shots/<key>.webp. A shot that is out of date is shown until the new one is there.
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// tiles: the page again, sharp (TILE_PIXELS), in strips of sh page px drawn s times bigger, as <key>-<n>.webp: a long page's
// picture is made small to fit SIDE (a page 15040 tall: 697 px wide for a frame 1280 wide), and the board drew it blurred at any
// zoom (Leo, 9 Dec: "why its live page why not webgpu?"). The board draws the strips over it where it is shown big.
type Tiles = { n: number; sh: number; s: number };
type Shot = { v: number; w: number; h: number; iw: number; ih: number; tiles?: Tiles; spots?: Record<string, [number, number]>; at?: number; build?: string; uses?: string[]; changed?: { v: number; boxes: number[][] | null } };
type Ask = { src: string; w: number; h: number };
type Anchor = Record<string, unknown>;

const SIDE = 8192; // the longest side of a picture: what every GPU takes as one texture
const PIXELS = 24e6; // and the most of one: a very long page is drawn less sharp, not held at 200 MB
const SHARP = 2; // a page's strips are drawn at twice its px (a 2x screen at 100 %)…
const TILE_PIXELS = 80e6; // …as long as they are no more than this together (a page 30000 tall, the most there is: 1.44x)
const IDLE = 30_000; // the browser is closed once nothing has been asked of it for this long
const WAIT = 20_000; // the most any one step of it may take

/** The browser that takes the shots: LABIT_CHROME (empty or "none": no shots), else Chrome or Chromium where it usually is. */
const findChrome = () => {
  const set = process.env.LABIT_CHROME;
  if (set !== undefined) return set && set !== 'none' && fs.existsSync(set) ? set : null;
  const places = process.platform === 'darwin' ? ['Google Chrome', 'Chromium', 'Microsoft Edge'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`)
    : process.platform === 'win32' ? ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].flatMap((p) => [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].map((d) => (d ? path.join(d, p) : '')))
    : ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((n) => (process.env.PATH || '').split(path.delimiter).map((d) => path.join(d, n)));
  return places.find((p) => p && fs.existsSync(p)) || null;
};

/** One headless browser, spoken to over its pipe: send() a command, once() an event of a page. */
function browser(bin: string) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'labit-shots-'));
  const child: ChildProcess = spawn(bin, ['--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--hide-scrollbars', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', /* (tabs side by side: a tab not in front ran its timers and frames at a crawl, so they went one at a time) */ ...(process.getuid?.() === 0 || process.env.CI ? ['--no-sandbox'] : [])], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const to = child.stdio[3] as NodeJS.WritableStream;
  const from = child.stdio[4] as NodeJS.ReadableStream;
  let id = 0;
  let dead = false;
  const waiting = new Map<number, { ok: (r: unknown) => void; no: (e: Error) => void }>();
  const events = new Set<(m: { method: string; sessionId?: string }) => void>();
  let held: Buffer[] = [];
  const end = () => {
    if (dead) return;
    dead = true;
    for (const w of waiting.values()) w.no(new Error('the screenshot browser ended'));
    waiting.clear();
    child.kill();
    fs.rm(profile, { recursive: true, force: true, maxRetries: 5 }, () => {});
  };
  child.on('exit', end).on('error', end);
  to.on('error', end);
  from.on('error', end);
  // Each message ends with a zero byte.
  from.on('data', (d: Buffer) => {
    let at: number;
    while ((at = d.indexOf(0)) !== -1) {
      const m = JSON.parse(Buffer.concat([...held, d.subarray(0, at)]).toString());
      held = [];
      d = d.subarray(at + 1);
      const w = waiting.get(m.id);
      if (w) {
        waiting.delete(m.id);
        if (m.error) w.no(new Error(m.error.message));
        else w.ok(m.result);
      } else for (const f of events) f(m);
    }
    if (d.length) held.push(d);
  });
  const timed = <T,>(what: string, run: (ok: (v: T) => void, no: (e: Error) => void) => void) =>
    new Promise<T>((ok, no) => {
      const t = setTimeout(() => no(new Error(`${what} took too long`)), WAIT);
      run((v) => (clearTimeout(t), ok(v)), (e) => (clearTimeout(t), no(e)));
    });
  return {
    get dead() {
      return dead;
    },
    end,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    send: <T = any,>(method: string, params: object = {}, sessionId?: string) =>
      timed<T>(method, (ok, no) => {
        if (dead) return no(new Error('the screenshot browser ended'));
        waiting.set(++id, { ok: ok as (r: unknown) => void, no });
        to.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
      }),
    once: (method: string, sessionId: string) =>
      timed<void>(method, (ok) => {
        const f = (m: { method: string; sessionId?: string }) => m.method === method && m.sessionId === sessionId && (events.delete(f), ok());
        events.add(f);
      }),
  };
}

// In the page. A page is drawn whole: laid out in its device's height first, then the window is made as tall as the
// page; what grew with it (sized by the window's height: 100vh) is held at the height it had in the device. Its height is the
// device's: a phone's frame of a page laid out wider (a viewport tag of width=980) shows it scaled down, as a phone does.
// Each is handed to the page as its own source (String(fn)): it must use nothing from here.
// Before the page's own scripts: what it still waits on. Its fetches and XHRs in flight, and its timers of under 300 ms not yet
// run (a page that draws a moment after it loads), so the shot is taken once they are done, not after a fixed wait.
const MARK = `window.__labShot = 1; (() => {
  const w = window; w.__labBusy = 0;
  const go = () => w.__labBusy++, done = () => w.__labBusy--;
  const f = w.fetch; if (f) w.fetch = function () { go(); const p = f.apply(this, arguments); p.then(done, done); return p; };
  const X = w.XMLHttpRequest && w.XMLHttpRequest.prototype, send = X && X.send;
  if (send) X.send = function () { go(); this.addEventListener('loadend', done, { once: true }); return send.apply(this, arguments); };
  const st = w.setTimeout, ct = w.clearTimeout, short = new Set();
  let inTimer = false; // (one set from a timer is a loop going on: an animation never ends, so it isn't waited for)
  w.setTimeout = function (fn, ms) { if (+ms > 300) return st.apply(w, arguments); const count = !inTimer, args = [].slice.call(arguments, 2); const id = st.call(w, () => { if (count && short.delete(id)) done(); inTimer = true; try { typeof fn === 'function' ? fn.apply(w, args) : (0, eval)(String(fn)); } finally { inTimer = false; } }, ms); if (count) (short.add(id), go()); return id; };
  w.clearTimeout = function (id) { short.delete(id) && done(); return ct.call(w, id); };
})()`;
type Page = Window & { __labWas: [HTMLElement, number][]; __labSpot?: { anchor: (x: number, y: number) => Anchor | null; spot: (a: Anchor) => { left: number; top: number } | null } };
const settle = async () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await Promise.race([Promise.all([document.fonts?.ready, ...[...document.images].map((i) => ((i.loading = 'eager'), i.complete || new Promise((r) => (i.onload = i.onerror = r))))]), wait(5000)]);
  // Then till it is still: nothing it asked for or set to run soon is pending, and its height is the same three frames
  // running (was a fixed 250 ms; at most 1.5 s, for a page that never stops).
  const frame = () => new Promise((r) => requestAnimationFrame(() => r(Math.max(document.documentElement.scrollHeight, document.body.scrollHeight))));
  const busy = () => ((window as unknown as { __labBusy?: number }).__labBusy || 0) > 0;
  for (let t = performance.now(), last = -1, calm = 0; calm < 3 && performance.now() - t < 1500; ) {
    const h = await frame();
    calm = h === last && !busy() ? calm + 1 : 0;
    last = h as number;
  }
  document.documentElement.style.overflow = 'hidden';
  (window as unknown as Page).__labWas = [...document.body.querySelectorAll('*')].map((n) => [n as HTMLElement, (n as HTMLElement).offsetHeight]);
  return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) * (visualViewport?.scale || 1);
};
const hold = async () => {
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await frames();
  for (const [n, h] of (window as unknown as Page).__labWas) if (n.offsetHeight > h + 1) n.style.cssText += `;height:${h}px!important;min-height:0!important`;
  // Till what grew with the window has settled (a page's own resize handler): the same height two frames running (was 100 ms).
  const height = () => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  for (let t = performance.now(), last = -1, calm = 0; calm < 2 && performance.now() - t < 500; ) {
    await new Promise((r) => requestAnimationFrame(r));
    const h = height();
    calm = h === last ? calm + 1 : 0;
    last = h;
  }
  return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) * (visualViewport?.scale || 1);
};
// The widget's finder in the page (src/widget/frame.ts), in page px: a point of the frame is one of the page scaled by the
// page's own zoom (a page laid out wider than its frame: see above).
const spotsOf = async (list: Anchor[]) => {
  const w = window as unknown as Page;
  for (let i = 0; i < 100 && !w.__labSpot; i++) await new Promise((r) => setTimeout(r, 30));
  const k = visualViewport?.scale || 1;
  return list.map((a) => {
    try {
      const s = w.__labSpot!.spot(a);
      return s && { left: s.left * k, top: s.top * k };
    } catch {
      return null;
    }
  });
};
const anchorAt = async (x: number, y: number) => {
  const w = window as unknown as Page;
  for (let i = 0; i < 100 && !w.__labSpot; i++) await new Promise((r) => setTimeout(r, 30));
  const k = visualViewport?.scale || 1;
  return w.__labSpot!.anchor(x / k, y / k);
};
// A picture (its bytes as base64) drawn w px wide, as webp in base64.
const shrink = async (b64: string, w: number) => {
  const blob = await (await fetch(`data:application/octet-stream;base64,${b64}`)).blob();
  const bmp = await createImageBitmap(blob, { resizeWidth: w, resizeQuality: 'high' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  const out = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer());
  let s = '';
  for (let i = 0; i < out.length; i += 32768) s += String.fromCharCode(...out.subarray(i, i + 32768));
  return btoa(s);
};
// In a blank tab: what changed between a page's picture before a save and after it, as boxes (fractions of the picture,
// [left, top, right, bottom]). Per 16 px block: 3 or more pixels changed strongly (text, an icon), or its average colour
// moved more than 3 of 255 (an area recoloured); the webp's own noise is neither. Blocks near each other are one box.
// On the GPU (WebGPU) when there is one, else the same sums here. null: the two are not the same size (a page grown or
// shrunk: all of it moved).
const changedAreas = async (was: string, now: string) => {
  const pic = async (b: string) => createImageBitmap(await (await fetch(`data:image/webp;base64,${b}`)).blob());
  const [A, B] = await Promise.all([pic(was), pic(now)]);
  if (A.width !== B.width || A.height !== B.height) return null;
  const [w, h, S] = [A.width, A.height, 16];
  const [bw, bh] = [Math.ceil(w / S), Math.ceil(h / S)];
  let sums: Uint32Array | null = null;
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<{ requestDevice: () => Promise<any> } | null> } }).gpu; // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const device = gpu && (await (await gpu.requestAdapter())?.requestDevice());
    if (device) {
      const U = { TEX: 4, DST: 2, RA: 16, ST: 128, SRC: 4, MAP: 1, UNI: 64, COPYDST: 8 };
      const tex = (bm: ImageBitmap) => {
        const t = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: U.TEX | U.DST | U.RA });
        device.queue.copyExternalImageToTexture({ source: bm }, { texture: t }, [w, h]);
        return t;
      };
      const code = `@group(0) @binding(0) var a: texture_2d<f32>;
@group(0) @binding(1) var b: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> out: array<atomic<u32>>;
@group(0) @binding(3) var<uniform> u: vec4u;
@compute @workgroup_size(16, 16) fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= u.x || g.y >= u.y) { return; }
  let pa = textureLoad(a, vec2i(g.xy), 0) * 255.0;
  let pb = textureLoad(b, vec2i(g.xy), 0) * 255.0;
  let d = abs(pa - pb);
  let k = ((g.y / 16u) * u.z + g.x / 16u) * 7u;
  if (max(max(d.r, d.g), d.b) >= 48.0) { atomicAdd(&out[k], 1u); }
  atomicAdd(&out[k + 1u], u32(pa.r)); atomicAdd(&out[k + 2u], u32(pa.g)); atomicAdd(&out[k + 3u], u32(pa.b));
  atomicAdd(&out[k + 4u], u32(pb.r)); atomicAdd(&out[k + 5u], u32(pb.g)); atomicAdd(&out[k + 6u], u32(pb.b));
}`;
      const pipe = device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
      const size = bw * bh * 28;
      const out = device.createBuffer({ size, usage: U.ST | U.SRC });
      const read = device.createBuffer({ size, usage: U.MAP | U.COPYDST });
      const uni = device.createBuffer({ size: 16, usage: U.UNI | U.COPYDST });
      device.queue.writeBuffer(uni, 0, new Uint32Array([w, h, bw, 0]));
      const group = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: tex(A).createView() }, { binding: 1, resource: tex(B).createView() }, { binding: 2, resource: { buffer: out } }, { binding: 3, resource: { buffer: uni } }] });
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(bw, bh);
      pass.end();
      enc.copyBufferToBuffer(out, 0, read, 0, size);
      device.queue.submit([enc.finish()]);
      await read.mapAsync(1);
      sums = new Uint32Array(read.getMappedRange().slice(0));
      read.unmap();
      device.destroy();
    }
  } catch {
    sums = null;
  }
  if (!sums) {
    const px = (bm: ImageBitmap) => {
      const c = new OffscreenCanvas(w, h);
      const x = c.getContext('2d')!;
      x.drawImage(bm, 0, 0);
      return x.getImageData(0, 0, w, h).data;
    };
    const [pa, pb] = [px(A), px(B)];
    sums = new Uint32Array(bw * bh * 7);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const k = (((y / S) | 0) * bw + ((x / S) | 0)) * 7;
        if (Math.max(Math.abs(pa[i] - pb[i]), Math.abs(pa[i + 1] - pb[i + 1]), Math.abs(pa[i + 2] - pb[i + 2])) >= 48) sums[k]++;
        for (let c = 0; c < 3; c++) {
          sums[k + 1 + c] += pa[i + c];
          sums[k + 4 + c] += pb[i + c];
        }
      }
  }
  const on = new Uint8Array(bw * bh);
  for (let i = 0; i < on.length; i++) {
    const o = i * 7;
    on[i] = sums[o] >= 3 || [1, 2, 3].some((c) => Math.abs(sums![o + c] - sums![o + c + 3]) / 256 > 3) ? 1 : 0;
  }
  const seen = new Uint8Array(on.length);
  const boxes: number[][] = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    let [x0, y0, x1, y1] = [i % bw, (i / bw) | 0, i % bw, (i / bw) | 0];
    const st = [i];
    seen[i] = 1;
    while (st.length) {
      const k = st.pop()!;
      const [x, y] = [k % bw, (k / bw) | 0];
      [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          const n = ny * bw + nx;
          if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && on[n] && !seen[n]) {
            seen[n] = 1;
            st.push(n);
          }
        }
    }
    const r = (v: number) => Math.round(v * 10000) / 10000;
    boxes.push([r((x0 * S) / w), r((y0 * S) / h), r(Math.min(w, (x1 + 1) * S) / w), r(Math.min(h, (y1 + 1) * S) / h)]);
  }
  return boxes.slice(0, 200);
};
const call = (fn: (...a: never[]) => unknown, ...args: unknown[]) => `(${String(fn)})(${args.map((a) => JSON.stringify(a)).join()})`;

/**
 * The lab's screenshots. `url(src)` is a frame's page on the lab; `done(src)` is told when a new picture is written;
 * `anchors(src, w)` are the board pins kept on that page (their elements are found again in each new shot).
 * `kept()`: labit's build and when a file a page may show was last saved; a shot taken by this build after that is kept
 * across lab starts, not taken again (Leo, 7 Dec: "its loading like long": 43 shots taken again, 66 s, at each start).
 */
export function shooter(o: { dir: string; url: (src: string) => string; done: (src: string) => void; anchors: (src: string) => Anchor[]; chrome?: string | null; log?: (m: string) => void; kept?: () => { build: string; newest: number } }) {
  const chrome = o.chrome === undefined ? findChrome() : o.chrome;
  let b: ReturnType<typeof browser> | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  // Tabs at once: up to four in the one browser (one at a time, a save to a stylesheet of 12 pages took 6.5 s to reach the
  // last: ~0.5 s each, most of it the page loading and its fonts, which tabs side by side wait for together).
  const SLOTS = +(process.env.LABIT_SHOT_TABS || 0) || Math.max(1, Math.min(4, Math.floor((os.availableParallelism?.() || 2) / 2)));
  let running = 0;
  const waitingTabs: (() => void)[] = [];
  const inFlight = new Set<Promise<unknown>>();
  let busy = 0;
  const asked = new Set<string>(); // keys waiting to be taken
  const fresh = new Map<string, number>(); // key -> when its shot was taken in this run (a lab started again takes them again)
  const saved = new Set<string>(); // shots out of date from a save: the next one says what the save changed (changedAreas)

  const keyOf = (a: Ask) => createHash('sha1').update(`${a.src} ${a.w} ${a.h}`).digest('hex').slice(0, 16);
  const file = (key: string) => path.join(o.dir, `${key}.webp`);
  const metas = new Map<string, Shot & { src: string }>();
  const meta = (key: string) => {
    if (!metas.has(key)) {
      try {
        metas.set(key, JSON.parse(fs.readFileSync(path.join(o.dir, `${key}.json`), 'utf8')));
      } catch {
        return null;
      }
    }
    return metas.get(key)!;
  };

  type Send = <R = never>(method: string, params?: object) => Promise<R>;
  /** One tab in the browser (SLOTS of them at once). once(event): the next time the tab says it. */
  const inTab = <T,>(fn: (send: Send, once: (method: string) => Promise<void>) => Promise<T>): Promise<T> => {
    busy++;
    clearTimeout(idle);
    const run = (async () => {
      if (running >= SLOTS) await new Promise<void>((r) => waitingTabs.push(r));
      running++;
      try {
        if (!b || b.dead) b = browser(chrome!);
        const br = b;
        const { targetId } = await br.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank', newWindow: true }); // (a window each: a tab behind another gets no frames, and the page waits on them)
        try {
          const { sessionId } = await br.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
          return await fn(<R,>(method: string, params?: object) => br.send<R>(method, params, sessionId), (method) => br.once(method, sessionId));
        } finally {
          await br.send('Target.closeTarget', { targetId }).catch(() => {});
        }
      } finally {
        running--;
        waitingTabs.shift()?.();
      }
    })();
    const done = run.catch(() => {
      // A browser that ended: the next one gets a new browser. (A page that failed alone leaves the others' tabs be.)
      if (b?.dead) b = null;
    }).finally(() => {
      inFlight.delete(done);
      if (--busy) return;
      idle = setTimeout(() => (b?.end(), (b = null)), IDLE);
      idle.unref?.();
    });
    inFlight.add(done);
    return run;
  };
  /** One page in the browser, one after another. fn gets the page as drawn whole. */
  const inPage = <T,>(a: Ask, fn: (send: Send, h: number, size: (h: number, scale: number) => Promise<unknown>) => Promise<T>): Promise<T> =>
    inTab(async (send, once) => {
      const size = (h: number, scale: number) => send('Emulation.setDeviceMetricsOverride', { width: a.w, height: h, deviceScaleFactor: scale, mobile: a.w < 500 });
      const run = async (expression: string) => (await send<{ result: { value: number } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
      await send('Page.enable');
      await send('Network.enable');
      // Light, whatever the computer is set to: the board's live page is shown light too (src/board/live.ts), so the two match.
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
      await send('Network.setExtraHTTPHeaders', { headers: { 'x-lab-shot': '1' } });
      await send('Page.addScriptToEvaluateOnNewDocument', { source: MARK });
      await size(a.h, 1);
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url: o.url(a.src) });
      await loaded;
      const clamp = (h: number) => Math.max(a.h, Math.min(30000, Math.ceil(h) || 0));
      const first = clamp(await run(call(settle)));
      await size(first, 1);
      const h = clamp(await run(call(hold)));
      await size(h, 1);
      return await fn(send, h, size);
    });

  // Previews (lib/images.mjs previewWidth): the picture drawn smaller in the same browser, as webp. Asked for together (a
  // board opens and asks for all of them), they go eight at a time in one tab, not a tab each; a shot asked for meanwhile
  // waits at most 64 of them.
  const small: { file: string; w: number; ok: (b: Buffer | null) => void }[] = [];
  let making = false;
  const make = () => {
    making = true;
    void inTab(async (send) => {
      for (let n = 0; small.length && n < 64; n += 8)
        await Promise.all(small.splice(0, 8).map(async (t) => {
          try {
            const expression = call(shrink, fs.readFileSync(t.file).toString('base64'), t.w);
            const { result } = await send<{ result: { value?: string } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
            t.ok(result.value ? Buffer.from(result.value, 'base64') : null);
          } catch {
            t.ok(null);
          }
        }));
    }).catch(() => {
      for (const t of small.splice(0)) t.ok(null); // (the browser failed: the pictures themselves are shown, not asked again and again)
    }).finally(() => (small.length ? make() : (making = false)));
  };

  // The strips of a page drawn sharper than its picture (see Tiles above): none when the picture is sharp enough already.
  const tilesFor = (w: number, h: number, scale: number): Tiles | undefined => {
    const s = Math.min(SHARP, SIDE / w, Math.sqrt(TILE_PIXELS / (w * h)));
    if (s <= scale * 1.05) return undefined;
    const sh = Math.floor(SIDE / s);
    return { n: Math.ceil(h / sh), sh, s: +s.toFixed(4) };
  };
  const tileFile = (key: string, n: number) => path.join(o.dir, `${key}-${n}.webp`);
  // Each strip taken in the page as it is laid out (only its clip drawn bigger: the page itself is the same).
  const shootTiles = async (send: Send, key: string, w: number, h: number, t: Tiles | undefined) => {
    for (let n = 0; n < (t?.n || 0); n++) {
      const y = n * t!.sh;
      const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 86, clip: { x: 0, y, width: w, height: Math.min(t!.sh, h - y), scale: t!.s } });
      fs.writeFileSync(tileFile(key, n), Buffer.from(data, 'base64'));
    }
    for (let n = t?.n || 0; fs.existsSync(tileFile(key, n)); n++) fs.rmSync(tileFile(key, n), { force: true }); // (a page grown shorter: its last ones go)
  };
  const tilesThere = (key: string, t: Tiles | undefined) => !t || Array.from({ length: t.n }, (_, n) => fs.existsSync(tileFile(key, n))).every(Boolean);

  // Where each pin of the page is now: its element found again by the widget in the page (src/widget/frame.ts).
  const spotKey = (a: Anchor) => `${a.fx},${a.fy},${a.selector}`;
  const take = (a: Ask, key: string) =>
    inPage(a, async (send, h, size) => {
      const scale = Math.min(2, SIDE / h, SIDE / a.w, Math.sqrt(PIXELS / (a.w * h)));
      await size(h, scale);
      const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 86 });
      const pins = o.anchors(a.src).filter((p) => p.selector);
      const spots: Shot['spots'] = {};
      if (pins.length) {
        const { result } = await send<{ result: { value: ({ left: number; top: number } | null)[] } }>('Runtime.evaluate', { expression: call(spotsOf, pins), awaitPromise: true, returnByValue: true });
        pins.forEach((p, i) => result.value?.[i] && (spots[spotKey(p)] = [Math.round(result.value[i]!.left), Math.round(result.value[i]!.top)]));
      }
      // The files it loaded (its stylesheets, pictures, fonts, scripts): a save of one of them is what makes it out of date.
      const uses = (await send<{ result: { value?: string[] } }>('Runtime.evaluate', { expression: `[...new Set(performance.getEntriesByType('resource').map((e) => { try { return decodeURIComponent(new URL(e.name).pathname) } catch { return '' } }).filter(Boolean))].slice(0, 400)`, returnByValue: true })).result.value || [];
      const bytes = Buffer.from(data, 'base64');
      const was = meta(key);
      let same = false;
      try {
        same = bytes.equals(fs.readFileSync(file(key))) && JSON.stringify(was?.spots || {}) === JSON.stringify(spots);
      } catch {}
      const at = Date.now();
      fresh.set(key, at);
      const build = o.kept?.().build;
      const tiles = tilesFor(a.w, h, scale);
      if (tiles && !(same && was && JSON.stringify(was.tiles) === JSON.stringify(tiles) && tilesThere(key, tiles))) same = false;
      const fromSave = saved.delete(key);
      if (same && was) {
        // A save that changed nothing here: said so (agents: no visible change), no outline.
        const kept = { ...was, at, build, uses, ...(fromSave && { changed: { v: was.v, boxes: [] } }) };
        fs.writeFileSync(path.join(o.dir, `${key}.json`), JSON.stringify(kept));
        metas.set(key, kept);
        return false;
      }
      const next = { src: a.src, v: Math.max(at, (was?.v || 0) + 1), w: a.w, h, iw: Math.round(a.w * scale), ih: Math.round(h * scale), ...(tiles && { tiles }), ...(Object.keys(spots).length && { spots }), at, build, uses };
      fs.mkdirSync(o.dir, { recursive: true });
      await size(h, 1);
      await shootTiles(send, key, a.w, h, tiles);
      // After a save: what it changed, from the picture before it and this one (Leo, 10 Dec: picked "quiet by default": the
      // board outlines it once, agents get the boxes). In this tab made blank (the page's own rules can't stop it).
      let before: Buffer | null = null;
      try {
        if (fromSave && was) before = fs.readFileSync(file(key));
      } catch {}
      if (before) {
        await send('Page.navigate', { url: 'about:blank' });
        const { result } = await send<{ result: { value?: number[][] | null } }>('Runtime.evaluate', { expression: call(changedAreas, before.toString('base64'), data), awaitPromise: true, returnByValue: true }).catch(() => ({ result: { value: undefined } }));
        if (result.value !== undefined) Object.assign(next, { changed: { v: next.v, boxes: result.value } });
      }
      fs.writeFileSync(file(key), bytes);
      fs.writeFileSync(path.join(o.dir, `${key}.json`), JSON.stringify(next));
      metas.set(key, next);
      return true;
    });

  return {
    /** No browser on this computer: boards show title cards. */
    can: Boolean(chrome),
    file: (key: string) => (/^[a-f0-9]{16}$/.test(key) ? file(key) : /^[a-f0-9]{16}-\d{1,2}$/.test(key) ? path.join(o.dir, `${key}.webp`) : null), // (<key>-<n>: a strip of it)
    /** The shot there is of a page at a size (null: none yet). One that was never taken in this run, or older than
     *  maxAge ms, is taken again behind it; done() says when there is a new picture. */
    get(a: Ask, maxAge = Infinity): (Shot & { key: string }) | null {
      const key = keyOf(a);
      const had = meta(key);
      // Taken by this build in an earlier run, after the last save of anything a page shows: as good as taken now.
      if (!fresh.has(key) && had?.at && o.kept && fs.existsSync(file(key))) {
        const k = o.kept();
        if (had.build === k.build && had.at > k.newest) fresh.set(key, had.at);
      }
      const at = fresh.get(key);
      if (chrome && !asked.has(key) && (at === undefined || Date.now() - at > maxAge)) {
        asked.add(key);
        void take(a, key)
          .then((changed) => changed && o.done(a.src))
          .catch((e) => {
            fresh.set(key, Date.now()); // not asked again until the page changes
            o.log?.(`no screenshot of ${a.src}: ${(e as Error).message}`);
          })
          .finally(() => asked.delete(key));
      }
      return had && fs.existsSync(file(key)) ? { ...had, key } : null;
    },
    /** These pages changed (null: any may have; srcs gets each one's page and the files it loaded when last taken): their
     *  shots are taken again the next time they are asked for. */
    stale(srcs: ((src: string, uses: string[] | undefined) => boolean) | null = null) {
      const out = new Set<string>();
      for (const key of fresh.keys()) {
        const m = meta(key);
        const src = m?.src || '';
        if (srcs && !srcs(src, m?.uses)) continue;
        fresh.delete(key);
        saved.add(key);
        if (src) out.add(src);
      }
      return out; // the pages whose pictures are out of date
    },
    /** A picture drawn w px wide as webp (null: no browser here, or it could not be read). */
    preview(file: string, w: number): Promise<Buffer | null> {
      if (!chrome) return Promise.resolve(null);
      return new Promise((ok) => {
        small.push({ file, w, ok });
        if (!making) make();
      });
    },
    /** What a point (page px) of a page is on, as the page's own pin keeps it; null when it can't be told. */
    anchor(a: Ask, x: number, y: number): Promise<Anchor | null> {
      if (!chrome) return Promise.resolve(null);
      return inPage(a, async (send) => {
        const expression = call(anchorAt, Number(x), Number(y));
        const { result } = await send<{ result: { value: Anchor | null } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return result.value || null;
      }).catch(() => null);
    },
    spotKey,
    /** Done once nothing is waiting (tests). */
    idle: () => Promise.allSettled(inFlight),
    close() {
      clearTimeout(idle);
      b?.end();
      b = null;
    },
  };
}
