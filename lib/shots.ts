// A board's pages as pictures: the lab takes a screenshot of each in a headless Chrome of this computer (no dependency:
// the browser's own DevTools protocol over a pipe, so it ends with the lab), the whole page at the frame's width. The
// board draws the picture; no page is ever live inside it (Leo, 5 Dec: "i dont like iframes").
// Kept in .lab/shots/<key>.webp. A shot that is out of date is shown until the new one is there.
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type Flip = { src: string; ms: number[]; cols: number; x: number; y: number; w: number; h: number; iw: number; ih: number };
type Shot = { v: number; w: number; h: number; iw: number; ih: number; spots?: Record<string, [number, number]>; flips?: Flip[] };
type Ask = { src: string; w: number; h: number };
type Anchor = Record<string, unknown>;

const SIDE = 8192; // the longest side of a picture: what every GPU takes as one texture
const PIXELS = 24e6; // and the most of one: a very long page is drawn less sharp, not held at 200 MB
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
  const child: ChildProcess = spawn(bin, ['--headless', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--hide-scrollbars', '--mute-audio', ...(process.getuid?.() === 0 || process.env.CI ? ['--no-sandbox'] : [])], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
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
const MARK = `window.__labShot = 1`;
type Page = Window & { __labWas: [HTMLElement, number][]; __labSpot?: { anchor: (x: number, y: number) => Anchor | null; spot: (a: Anchor) => { left: number; top: number } | null } };
const settle = async () => {
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  await Promise.race([Promise.all([document.fonts?.ready, ...[...document.images].map((i) => ((i.loading = 'eager'), i.complete || new Promise((r) => (i.onload = i.onerror = r))))]), wait(5000)]);
  await wait(250);
  document.documentElement.style.overflow = 'hidden';
  (window as unknown as Page).__labWas = [...document.body.querySelectorAll('*')].map((n) => [n as HTMLElement, (n as HTMLElement).offsetHeight]);
  return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) * (visualViewport?.scale || 1);
};
const hold = async () => {
  const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await frames();
  for (const [n, h] of (window as unknown as Page).__labWas) if (n.offsetHeight > h + 1) n.style.cssText += `;height:${h}px!important;min-height:0!important`;
  await new Promise((r) => setTimeout(r, 100));
  await frames();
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
// A page's flip-books, played by the board on the GPU over its picture (Leo, 5 Dec: an animated frame, "optimized"): an
// element with data-lab-flip, one picture of its frames in a grid (data-lab-cols across, left to right then down), and
// data-lab-ms, each frame's time. Where it is in page px, and the picture's own size.
const flipsOf = () => {
  const k = visualViewport?.scale || 1;
  return Promise.all([...document.querySelectorAll<HTMLElement>('[data-lab-flip]')].map(async (e) => {
    const r = e.getBoundingClientRect();
    const d = e.dataset;
    const i = new Image();
    i.src = d.labFlip!;
    await i.decode().catch(() => {});
    const ms = d.labMs!.split(',').map(Number);
    return { src: new URL(i.src).pathname, ms, cols: +d.labCols! || 1, x: r.left * k, y: r.top * k, w: r.width * k, h: r.height * k, iw: i.naturalWidth, ih: i.naturalHeight };
  }));
};
const anchorAt = async (x: number, y: number) => {
  const w = window as unknown as Page;
  for (let i = 0; i < 100 && !w.__labSpot; i++) await new Promise((r) => setTimeout(r, 30));
  const k = visualViewport?.scale || 1;
  return w.__labSpot!.anchor(x / k, y / k);
};
const call = (fn: (...a: never[]) => unknown, ...args: unknown[]) => `(${String(fn)})(${args.map((a) => JSON.stringify(a)).join()})`;

/**
 * The lab's screenshots. `url(src)` is a frame's page on the lab; `done(src)` is told when a new picture is written;
 * `anchors(src, w)` are the board pins kept on that page (their elements are found again in each new shot).
 */
export function shooter(o: { dir: string; url: (src: string) => string; done: (src: string) => void; anchors: (src: string) => Anchor[]; chrome?: string | null; log?: (m: string) => void }) {
  const chrome = o.chrome === undefined ? findChrome() : o.chrome;
  let b: ReturnType<typeof browser> | null = null;
  let idle: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<unknown> = Promise.resolve();
  let busy = 0;
  const asked = new Set<string>(); // keys waiting to be taken
  const fresh = new Map<string, number>(); // key -> when its shot was taken in this run (a lab started again takes them again)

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

  /** One page in the browser, one after another. fn gets the page as drawn whole. */
  const inPage = <T,>(a: Ask, fn: (send: <R = never>(method: string, params?: object) => Promise<R>, h: number, size: (h: number, scale: number) => Promise<unknown>) => Promise<T>): Promise<T> => {
    busy++;
    clearTimeout(idle);
    const run = queue.then(async () => {
      if (!b || b.dead) b = browser(chrome!);
      const { targetId } = await b.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' });
      try {
        const { sessionId } = await b.send<{ sessionId: string }>('Target.attachToTarget', { targetId, flatten: true });
        const send = <R,>(method: string, params?: object) => b!.send<R>(method, params, sessionId);
        const size = (h: number, scale: number) => send('Emulation.setDeviceMetricsOverride', { width: a.w, height: h, deviceScaleFactor: scale, mobile: a.w < 500 });
        const run = async (expression: string) => (await send<{ result: { value: number } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value;
        await send('Page.enable');
        await send('Network.enable');
        await send('Network.setExtraHTTPHeaders', { headers: { 'x-lab-shot': '1' } });
        await send('Page.addScriptToEvaluateOnNewDocument', { source: MARK });
        await size(a.h, 1);
        const loaded = b.once('Page.loadEventFired', sessionId);
        await send('Page.navigate', { url: o.url(a.src) });
        await loaded;
        const clamp = (h: number) => Math.max(a.h, Math.min(30000, Math.ceil(h) || 0));
        const first = clamp(await run(call(settle)));
        await size(first, 1);
        const h = clamp(await run(call(hold)));
        await size(h, 1);
        return await fn(send, h, size);
      } finally {
        await b.send('Target.closeTarget', { targetId }).catch(() => {});
      }
    });
    queue = run.catch(() => {
      b?.end(); // whatever state it is in, the next one gets a new browser
      b = null;
    }).finally(() => {
      if (--busy) return;
      idle = setTimeout(() => (b?.end(), (b = null)), IDLE);
      idle.unref?.();
    });
    return run;
  };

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
      const flips = (await send<{ result: { value: Flip[] } }>('Runtime.evaluate', { expression: call(flipsOf), awaitPromise: true, returnByValue: true })).result.value?.filter((f) => f.iw && f.ms.length && f.ms.every((m) => m > 0));
      const bytes = Buffer.from(data, 'base64');
      const was = meta(key);
      let same = false;
      try {
        same = bytes.equals(fs.readFileSync(file(key))) && JSON.stringify([was?.spots || {}, was?.flips || []]) === JSON.stringify([spots, flips || []]);
      } catch {}
      fresh.set(key, Date.now());
      if (same) return false;
      const next = { src: a.src, v: Math.max(Date.now(), (was?.v || 0) + 1), w: a.w, h, iw: Math.round(a.w * scale), ih: Math.round(h * scale), ...(Object.keys(spots).length && { spots }), ...(flips?.length && { flips }) };
      fs.mkdirSync(o.dir, { recursive: true });
      fs.writeFileSync(file(key), bytes);
      fs.writeFileSync(path.join(o.dir, `${key}.json`), JSON.stringify(next));
      metas.set(key, next);
      return true;
    });

  return {
    /** No browser on this computer: boards show title cards. */
    can: Boolean(chrome),
    file: (key: string) => (/^[a-f0-9]{16}$/.test(key) ? file(key) : null),
    /** The shot there is of a page at a size (null: none yet). One that was never taken in this run, or older than
     *  maxAge ms, is taken again behind it; done() says when there is a new picture. */
    get(a: Ask, maxAge = Infinity): (Shot & { key: string }) | null {
      const key = keyOf(a);
      const had = meta(key);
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
    /** These pages changed (null: any may have): their shots are taken again the next time they are asked for. */
    stale(srcs: ((src: string) => boolean) | null = null) {
      const out = new Set<string>();
      for (const key of fresh.keys()) {
        const src = meta(key)?.src || '';
        if (srcs && !srcs(src)) continue;
        fresh.delete(key);
        if (src) out.add(src);
      }
      return out; // the pages whose pictures are out of date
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
    idle: () => queue,
    close() {
      clearTimeout(idle);
      b?.end();
      b = null;
    },
  };
}
