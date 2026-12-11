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
import { refind } from './refind.ts';

// tiles: the page again, sharp (TILE_PIXELS), in strips of sh page px drawn s times bigger, as <key>-<n>.webp: a long page's
// picture is made small to fit SIDE (a page 15040 tall: 697 px wide for a frame 1280 wide), and the board drew it blurred at any
// zoom (Leo, 9 Dec: "why its live page why not webgpu?"). The board draws the strips over it where it is shown big.
type Tiles = { n: number; sh: number; s: number };
type Shot = { v: number; w: number; h: number; ah?: number; iw: number; ih: number; tiles?: Tiles; spots?: Record<string, [number, number]>; at?: number; build?: string; uses?: string[]; changed?: { v: number; boxes: number[][] | null }; layout?: Layout; past?: { v: number; at: number }[]; hot?: number[] };
// The layout check of a save (layoutOf): hi, told to the agent (news: those its last picture didn't have, till told); lo, kept.
type Layout = { hi: string[]; lo: string[]; news: string[] };
type Ask = { src: string; w: number; h: number };
type Anchor = Record<string, unknown>;

const SIDE = 8192; // the longest side of a picture: what every GPU takes as one texture
const PIXELS = 24e6; // and the most of one: a very long page is drawn less sharp, not held at 200 MB
const SHARP = 2; // a page's strips are drawn at twice its px (a 2x screen at 100 %)…
const TILE_PIXELS = 80e6; // …as long as they are no more than this together (a page 30000 tall, the most there is: 1.44x)
// Shots are encoded with Chrome's quick setting (optimizeForSpeed): webp at the same quality, 4.5% bigger, taken a quarter to a
// third sooner (19 lab pages from nothing on an M5 Max: 27.2 → 21.0 s one at a time, 16.1 → 10.1 s four at a time).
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
const mark = () => {
  const w = window as unknown as Window & { __labShot: number; __labBusy: number };
  w.__labShot = 1;
  w.__labBusy = 0;
  const go = () => w.__labBusy++;
  const done = () => w.__labBusy--;
  const f = w.fetch;
  if (f) w.fetch = function (this: unknown, ...a: Parameters<typeof fetch>) {
    go();
    const p = f.apply(this, a);
    p.then(done, done);
    return p;
  };
  const X = globalThis.XMLHttpRequest?.prototype;
  const send = X?.send;
  if (send) X.send = function (this: XMLHttpRequest, ...a: Parameters<typeof send>) {
    go();
    this.addEventListener('loadend', done, { once: true });
    return send.apply(this, a);
  };
  const [st, ct, short] = [w.setTimeout, w.clearTimeout, new Set<number>()];
  let inTimer = false; // (one set from a timer is a loop going on: an animation never ends, so it isn't waited for)
  w.setTimeout = function (fn: TimerHandler, ms?: number, ...args: unknown[]) {
    if (+ms! > 300 || typeof fn !== 'function') return st(fn, ms, ...args); // (a timer of code in words isn't waited for)
    const count = !inTimer;
    const id = st(() => {
      if (count && short.delete(id)) done();
      inTimer = true;
      try {
        fn.apply(w, args);
      } finally {
        inTimer = false;
      }
    }, ms);
    if (count) {
      short.add(id);
      go();
    }
    return id;
  } as typeof setTimeout;
  w.clearTimeout = (id?: number) => {
    if (short.delete(id!)) done();
    ct(id);
  };
};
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
  let grew = 0;
  for (const [n, h] of (window as unknown as Page).__labWas)
    if (n.offsetHeight > h + 1) {
      grew++;
      n.style.cssText += `;height:${h}px!important;min-height:0!important`;
    }
  // Till what grew with the window has settled (a page's own resize handler): the same height two frames running (was 100 ms).
  // Nothing grew (most pages): one frame is enough (83 ms a page, 12% of a shot).
  const height = () => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  for (let t = performance.now(), last = grew ? -1 : height(), calm = 0; calm < (grew ? 2 : 1) && performance.now() - t < 500; ) {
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
// What a save changed on a page's picture, as boxes (fractions: [left, top, right, bottom]). Per 16 px block: 3+ pixels
// changed strongly, or its average brightness moved over 3/255 (webp noise is neither). null: the size changed.
// (Plain JS: about 20 ms for a phone screenshot; the GPU's setup cost more code than it saved time.)
const changedAreas = async (was: string, now: string) => {
  const px = async (b: string) => {
    const bm = await createImageBitmap(await (await fetch(`data:image/webp;base64,${b}`)).blob());
    const x = new OffscreenCanvas(bm.width, bm.height).getContext('2d')!;
    x.drawImage(bm, 0, 0);
    return x.getImageData(0, 0, bm.width, bm.height);
  };
  const [A, B] = await Promise.all([px(was), px(now)]);
  const { width: w, height: h } = A;
  if (w !== B.width || h !== B.height) return null;
  const [bw, bh] = [Math.ceil(w / 16), Math.ceil(h / 16)];
  const s = new Float64Array(bw * bh * 2); // per block: pixels changed strongly, brightness moved
  for (let i = 0; i < w * h * 4; i += 4) {
    const k = (((i / 4 / w / 16) | 0) * bw + (((i / 4) % w) / 16 | 0)) * 2;
    const [r, g, b] = [A.data[i] - B.data[i], A.data[i + 1] - B.data[i + 1], A.data[i + 2] - B.data[i + 2]];
    if (Math.max(Math.abs(r), Math.abs(g), Math.abs(b)) >= 48) s[k]++;
    s[k + 1] += 0.3 * r + 0.6 * g + 0.1 * b;
  }
  // changed blocks, then those within 2 blocks of each other as one box
  const on = (i: number) => s[i * 2] >= 3 || Math.abs(s[i * 2 + 1]) > 768;
  const seen = new Set<number>();
  const boxes: number[][] = [];
  for (let i = 0; i < bw * bh; i++) {
    if (seen.has(i) || !on(i)) continue;
    const r = [bw, bh, 0, 0];
    const st = [i];
    seen.add(i);
    while (st.length) {
      const k = st.pop()!;
      const [x, y] = [k % bw, (k / bw) | 0];
      r.splice(0, 4, Math.min(r[0], x), Math.min(r[1], y), Math.max(r[2], x + 1), Math.max(r[3], y + 1));
      for (let n = 0; n < 25; n++) {
        const [nx, ny] = [x + (n % 5) - 2, y + ((n / 5) | 0) - 2];
        const j = ny * bw + nx;
        if (nx >= 0 && ny >= 0 && nx < bw && ny < bh && !seen.has(j) && on(j)) {
          seen.add(j);
          st.push(j);
        }
      }
    }
    boxes.push(r.map((v, c) => Math.round(Math.min(1, (v * 16) / (c % 2 ? h : w)) * 1e4) / 1e4));
  }
  return boxes.slice(0, 200);
};

// What a picture looks like, coarsely, to tell two of the same screen (board tidy): a 32 × 24 grid over it (a phone shot
// whole, a long page its first screen; the top third alone called 41 pairs alike on a board of 305 phone screens that had 8).
// Per cell, its pixels on an edge (text, borders, shapes: brightness off its right and lower neighbours by over 24
// together, which webp's noise stays under), then its brightness. Plain JS, fetched from the lab (sent over the pipe as
// base64, 305 phone shots took 15 s; fetched, 3 s in four tabs; drawn half size first, no quicker).
const lookOf = async (url: string) => {
  const bm = await createImageBitmap(await (await fetch(url)).blob());
  const [w, h] = [bm.width, Math.min(bm.height, Math.round(bm.width * 2.4))];
  const x = new OffscreenCanvas(w, h).getContext('2d')!;
  x.drawImage(bm, 0, 0);
  const d = x.getImageData(0, 0, w, h).data;
  const l = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) l[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  const cx = Int32Array.from({ length: w }, (_, i) => ((i * 32) / w) | 0);
  const out = new Float64Array(1536);
  for (let y = 0; y < h - 1; y++)
    for (let c = (((y * 24) / h) | 0) * 32, r = y * w, i = r; i < r + w - 1; i++) {
      const k = c + cx[i - r];
      if (Math.abs(l[i] - l[i + 1]) + Math.abs(l[i] - l[i + w]) > 24) out[k]++;
      out[768 + k] += l[i];
    }
  return Array.from(out, Math.round);
};

// A page's layout after a save (Leo, 11 Dec: picked "layout check after reshoots"), as the agent is told it: text out of its
// box or off the screen, text over other text, a page wider than its frame (once, with its widest part: not a line for each
// line it cuts). lo: text cut by a box's overflow: hidden with no ellipsis, kept but not told (rows and chips drawn to
// scroll are most of them). Cut with an ellipsis or a line clamp is by design, and text under an opaque layer isn't seen:
// neither. (Tried on 40 lab pages with 40 faults put in: all found, in Chrome and WebKit, ~2 ms a page.) In the page as it
// is shot: its window the whole page, not scrolled.
const layoutOf = () => {
  const de = document.documentElement;
  const W = de.clientWidth;
  const hi = new Set<string>();
  const lo = new Set<string>();
  const runs: [Element, DOMRect][] = [];
  const cs = getComputedStyle;
  const q = (s: string | null) => JSON.stringify(s!.replace(/\s+/g, ' ').trim().slice(0, 60));
  // Text of el (at r) seen at the middle of p: what is drawn there is el, or nothing opaque (90% and over) that covers all of
  // r lies between.
  const seen = (el: Element, p: DOMRect, r: DOMRect) => {
    for (let h = document.elementFromPoint(p.x + p.width / 2, p.y + p.height / 2); h && !h.contains(el) && !el.contains(h); h = h.parentElement) {
      const b = h.getBoundingClientRect();
      if (!/^rgba.*, 0(\.[0-8]\d*)?\)$/.test(cs(h).backgroundColor) && b.left <= r.left + 1 && b.right >= r.right - 1 && b.top <= r.top + 1 && b.bottom >= r.bottom - 1) return false;
    }
    return true;
  };
  let wide: Element = document.body;
  let edge = W + 1;
  const walk = document.createTreeWalker(document.body, 4); // (its text)
  const range = document.createRange();
  for (let n: Node | null; (n = walk.nextNode()); ) {
    const el = n.parentElement!;
    const c = cs(el);
    if (el.closest('svg') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || /^rgba.*, 0\)$/.test(c.color)) continue;
    let blk = el;
    while (/^(inline|contents)$/.test(cs(blk).display)) blk = blk.parentElement!;
    const b = blk.getBoundingClientRect();
    const tol = parseFloat(c.fontSize) * 0.35;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 1) continue;
      if (r.right > edge) [wide, edge] = [el, r.right];
      // Out of a box that clips it. 1: no fault (a scroller's, all of it out: hidden on purpose, an ellipsis); 2: cut, kept apart.
      let cut = 0;
      for (let p = el; p !== document.body && !cut; p = p.parentElement!) {
        const pc = cs(p);
        if (pc.overflow === 'visible') continue;
        const k = p.getBoundingClientRect();
        const [R, B] = [k.left + p.clientWidth, k.top + p.clientHeight]; // (its inside: borders are thin)
        const x = r.left < k.left - 1 || r.right > R + 1;
        if (x || r.top < k.top - 2 || r.bottom > B + 2) cut = r.left > R - 2 || r.right < k.left + 2 || r.top > B - 2 || r.bottom < k.top + 2 || /auto|scroll/.test(x ? pc.overflowX : pc.overflowY) || pc.textOverflow === 'ellipsis' || pc.webkitLineClamp !== 'none' ? 1 : 2;
      }
      if (cut > 1) lo.add(q(n.nodeValue));
      if (cut) continue;
      const off = r.right > W + 1 || r.left < -1;
      let fault: string | false = off ? de.scrollWidth <= W + 1 && r.left < W && r.right > 0 && 'text runs off the screen'
        : (Math.max(r.right - b.right, b.left - r.left) > 1.5 || Math.max(r.bottom - b.bottom, b.top - r.top) > tol) && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top && b.width > 3 && b.height > 3 && 'text overflows its box';
      for (let e: Element | null = el; e && fault; e = e.parentElement) if (cs(e).transform.split(', ').some((v, i) => i && i < 3 && +v)) fault = false; // turned (matrix(a, b, c…): b or c): its box is not its text's
      if (fault && seen(el, r, r)) hi.add(`${fault}: ${q(n.nodeValue)}`);
      else if (!off && r.height >= 7) runs.push([el, r]);
    }
  }
  // Text over other text: over half the shorter line's height (tight leading overlaps a little), and both seen there.
  runs.sort((a, b) => a[1].top - b[1].top);
  for (let i = 0; i < runs.length; i++)
    for (let j = i + 1; j < runs.length; j++) {
      const [[A, a], [B, b]] = [runs[i], runs[j]];
      if (b.top >= a.bottom) break;
      const [l, t] = [Math.max(a.left, b.left), Math.max(a.top, b.top)];
      const I = new DOMRect(l, t, Math.min(a.right, b.right) - l, Math.min(a.bottom, b.bottom) - t);
      if (A !== B && I.width > 3 && I.height > Math.min(a.height, b.height) / 2 && seen(A, I, a) && seen(B, I, b)) hi.add(`text overlaps other text: ${q(A.textContent)} and ${q(B.textContent)}`);
    }
  if (de.scrollWidth > W + 1) {
    for (const e of document.body.querySelectorAll('*')) if (e.getBoundingClientRect().right > edge) [wide, edge] = [e, e.getBoundingClientRect().right];
    hi.add(`the page scrolls sideways: ${de.scrollWidth} px wide (widest: <${[wide.localName, ...wide.classList].join('.')}> ${q(wide.textContent)})`);
  }
  return { hi: [...hi].slice(0, 8), lo: [...lo].slice(0, 8) };
};

// The files a page loaded, by their paths on the lab.
const usesOf = () =>
  [...new Set(performance.getEntriesByType('resource').map((e) => {
    try {
      return decodeURIComponent(new URL(e.name).pathname);
    } catch {
      return '';
    }
  }).filter(Boolean))].slice(0, 400);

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
  const saved = new Map<string, number>(); // shots out of date from a save (since when): the next one says what the save changed (changedAreas)
  const seenLooks = new Map<string, number[]>(); // "<file> <mtime> <size>" -> its look (looks)

  const keyOf = (a: Ask) => createHash('sha1').update(`${a.src} ${a.w} ${a.h}`).digest('hex').slice(0, 16);
  const file = (key: string) => path.join(o.dir, `${key}.webp`);
  const PAST = 5; // pictures kept from before a page's saves, per frame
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
      await send('Page.addScriptToEvaluateOnNewDocument', { source: call(mark) });
      await size(a.h, 1);
      const loaded = once('Page.loadEventFired');
      loaded.catch(() => {}); // awaited below: a navigate that fails first leaves it unawaited, and its timeout ended the lab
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
  // Taken after the pictures (catchUp below), all of a page's at once: they were 42% of a shot's time (19 lab pages: 5.4 of
  // 13 s), and held every page's picture back till they were done.
  const shootTiles = async (send: Send, key: string, w: number, h: number, t: Tiles | undefined) => {
    for (let n = 0; n < (t?.n || 0); n++) {
      const y = n * t!.sh;
      const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 86, optimizeForSpeed: true, clip: { x: 0, y, width: w, height: Math.min(t!.sh, h - y), scale: t!.s } });
      fs.writeFileSync(tileFile(key, n), Buffer.from(data, 'base64'));
    }
    for (let n = t?.n || 0; fs.existsSync(tileFile(key, n)); n++) fs.rmSync(tileFile(key, n), { force: true }); // (a page grown shorter: its last ones go)
  };
  const tilesThere = (key: string, t: Tiles | undefined) => !t || Array.from({ length: t.n }, (_, n) => fs.existsSync(tileFile(key, n))).every(Boolean);
  const dropTiles = (key: string) => {
    for (let n = 0; fs.existsSync(tileFile(key, n)); n++) fs.rmSync(tileFile(key, n));
  };
  const striping = new Map<string, Promise<boolean>>(); // key -> its strips being taken
  /** A page's sharp strips, taken now if they aren't there. False: none to take, or they could not be. */
  const stripsOf = (key: string): Promise<boolean> => {
    const m = meta(key);
    if (!chrome || !m?.tiles || !fs.existsSync(file(key))) return Promise.resolve(false);
    if (tilesThere(key, m.tiles)) return Promise.resolve(true);
    // A run still closing its tab (its strips written, then gone): after it, looked at again.
    if (striping.has(key)) return striping.get(key)!.then(() => stripsOf(key));
    const t = m.tiles;
    const run = inPage({ src: m.src, w: m.w, h: m.ah || Math.min(m.h, 800) }, async (send, h, size) => {
      await size(h, 1);
      await shootTiles(send, key, m.w, Math.min(h, m.h), t);
      return true;
    }).catch(() => false).finally(() => striping.delete(key));
    striping.set(key, run);
    return run;
  };
  // Pictures first: strips once no picture waits, a page at a time (pictures twice as soon; strips ready before a zoom).
  const later = new Set<string>();
  let behind = false;
  const catchUp = async () => {
    if (behind) return;
    behind = true;
    for (const k of later) {
      if (asked.size) break;
      later.delete(k);
      await stripsOf(k);
    }
    behind = false;
  };

  // Where each pin of the page is now: its element found again by the widget in the page (src/widget/frame.ts).
  const spotKey = (a: Anchor) => `${a.fx},${a.fy},${a.selector}`;
  const take = (a: Ask, key: string) =>
    inPage(a, async (send, h, size) => {
      const scale = Math.min(2, SIDE / h, SIDE / a.w, Math.sqrt(PIXELS / (a.w * h)));
      await size(h, scale);
      const { data } = await send<{ data: string }>('Page.captureScreenshot', { format: 'webp', quality: 86, optimizeForSpeed: true });
      const pins = o.anchors(a.src).filter((p) => p.selector);
      const spots: Shot['spots'] = {};
      if (pins.length) {
        const { result } = await send<{ result: { value: ({ left: number; top: number } | null)[] } }>('Runtime.evaluate', { expression: call(spotsOf, pins), awaitPromise: true, returnByValue: true });
        pins.forEach((p, i) => result.value?.[i] && (spots[spotKey(p)] = [Math.round(result.value[i]!.left), Math.round(result.value[i]!.top)]));
      }
      // The files it loaded (its stylesheets, pictures, fonts, scripts): a save of one of them is what makes it out of date.
      const uses = (await send<{ result: { value?: string[] } }>('Runtime.evaluate', { expression: call(usesOf), returnByValue: true })).result.value || [];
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
      if (tiles && !(same && was && JSON.stringify(was.tiles) === JSON.stringify(tiles))) same = false; // (its strips are taken after the pictures)
      const fromSave = saved.delete(key);
      const hot = (was?.hot || []).filter((t) => t > at - 36e5); // when a save changed its picture, the last hour's (board/changed.ts tints them)
      if (same && was) {
        // A save that changed nothing here: said so (agents: no visible change), no outline.
        const kept = { ...was, at, build, uses, ...(fromSave && { changed: { v: was.v, boxes: [] } }) };
        fs.writeFileSync(path.join(o.dir, `${key}.json`), JSON.stringify(kept));
        metas.set(key, kept);
        return false;
      }
      const next: Shot & { src: string } = { src: a.src, v: Math.max(at, (was?.v || 0) + 1), w: a.w, h, ah: a.h, iw: Math.round(a.w * scale), ih: Math.round(h * scale), ...(tiles && { tiles }), ...(Object.keys(spots).length && { spots }), at, build, uses, ...(was?.past && { past: was.past }) };
      // After a save, its layout (layoutOf); taken again with nothing saved, the last save's stays, told already.
      const lay = fromSave ? (await send<{ result: { value?: Layout } }>('Runtime.evaluate', { expression: call(layoutOf), returnByValue: true }).catch(() => null))?.result.value : was?.layout;
      if (lay) next.layout = { ...lay, news: lay.hi.filter((l) => !was?.layout?.hi.includes(l)) };
      fs.mkdirSync(o.dir, { recursive: true });
      dropTiles(key); // the old page's: taken again after the pictures
      // After a save: what it changed, from the picture before it and this one (Leo, 10 Dec: picked "quiet by default": the
      // board outlines it once, agents get the boxes). In this tab made blank (the page's own rules can't stop it). The new
      // picture goes out first and its outline right after (it held the picture back 60 ms a page, 0.6 s on a 12-page save).
      let before: Buffer | null = null;
      try {
        if (fromSave && was) before = fs.readFileSync(file(key));
      } catch {}
      if (hot.length) next.hot = hot; // (the last hour's; this save's joins once its changes are known)
      const write = () => {
        fs.writeFileSync(path.join(o.dir, `${key}.json`), JSON.stringify(next));
        metas.set(key, next);
      };
      fs.writeFileSync(file(key), bytes);
      write();
      if (before) {
        o.done(a.src);
        await send('Page.navigate', { url: 'about:blank' });
        const { result } = await send<{ result: { value?: number[][] | null } }>('Runtime.evaluate', { expression: call(changedAreas, before.toString('base64'), data), awaitPromise: true, returnByValue: true }).catch(() => ({ result: { value: undefined } }));
        if (result.value === undefined) return false;
        Object.assign(next, { changed: { v: next.v, boxes: result.value } });
        // A save that changed what it looks like: the picture from before it kept (<key>~<v>.webp), the last PAST of them, for
        // the board's ‹ › on the frame's name line (Leo, 11 Dec: picked "2", the frame steps back through its saves as a section does).
        if (result.value === null || result.value?.length) {
          fs.writeFileSync(path.join(o.dir, `${key}~${was!.v}.webp`), before);
          const past = [...(was!.past || []), { v: was!.v, at: was!.at || at }];
          for (const old of past.splice(0, Math.max(0, past.length - PAST))) fs.rmSync(path.join(o.dir, `${key}~${old.v}.webp`), { force: true });
          next.past = past;
          hot.push(at);
          next.hot = hot;
        }
        write();
      }
      return true;
    });

  return {
    /** No browser on this computer: boards show title cards. */
    can: Boolean(chrome),
    file: (key: string) => (/^[a-f0-9]{16}$/.test(key) ? file(key) : /^[a-f0-9]{16}(-\d{1,2}|~\d{1,16})$/.test(key) ? path.join(o.dir, `${key}.webp`) : null), // (<key>-<n>: a strip of it; <key>~<v>: its picture before a save)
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
          .finally(() => {
            asked.delete(key);
            later.add(key);
            if (!asked.size) void catchUp();
          });
      }
      return had && fs.existsSync(file(key)) ? { ...had, key } : null;
    },
    /** A frame's shot as it is (none taken), and whether a new one is on its way: being taken, or a save made it out of date
     *  a moment ago (an open board asks for it). */
    peek(a: Ask) {
      const key = keyOf(a);
      return { key, m: meta(key), busy: asked.has(key) || Date.now() - (saved.get(key) || 0) < 2000 };
    },
    /** A page's strips, now (a frame shown big). */
    strips: stripsOf,
    /** These pages changed (null: any may have; srcs gets each one's page and the files it loaded when last taken): their
     *  shots are taken again the next time they are asked for. */
    stale(srcs: ((src: string, uses: string[] | undefined) => boolean) | null = null) {
      const out = new Set<string>();
      for (const key of fresh.keys()) {
        const m = meta(key);
        const src = m?.src || '';
        if (srcs && !srcs(src, m?.uses)) continue;
        fresh.delete(key);
        saved.set(key, Date.now());
        if (src) out.add(src);
      }
      return out; // the pages whose pictures are out of date
    },
    /** Shots of pages at sizes no board shows any more (a frame resized, a board deleted), untouched for a day: deleted with
     *  their strips (75 of 84 MB of one lab's shots). Taken again if a board asks for one. How many went. */
    sweep(keep: Ask[], day = 864e5) {
      const kept = new Set(keep.map(keyOf));
      let n = 0;
      for (const f of fs.existsSync(o.dir) ? fs.readdirSync(o.dir) : []) {
        const key = /^([a-f0-9]{16})\.json$/.exec(f)?.[1];
        if (!key || kept.has(key) || asked.has(key)) continue;
        try {
          if (Date.now() - fs.statSync(path.join(o.dir, f)).mtimeMs < day) continue;
          dropTiles(key);
          fs.rmSync(file(key), { force: true });
          fs.rmSync(path.join(o.dir, f));
          metas.delete(key);
          fresh.delete(key);
          n++;
        } catch {}
      }
      // (and the pictures kept from before a shot's saves, for the board's ‹ ›: none left once their shot has gone)
      for (const f of fs.existsSync(o.dir) ? fs.readdirSync(o.dir) : []) {
        const key = /^([a-f0-9]{16})~\d+\.webp$/.exec(f)?.[1];
        if (key && !fs.existsSync(path.join(o.dir, `${key}.json`))) fs.rmSync(path.join(o.dir, f), { force: true });
      }
      return n;
    },
    /** A picture drawn w px wide as webp (null: no browser here, or it could not be read). */
    preview(file: string, w: number): Promise<Buffer | null> {
      if (!chrome) return Promise.resolve(null);
      return new Promise((ok) => {
        small.push({ file, w, ok });
        if (!making) make();
      });
    },
    /** Each picture's look (lookOf: src its address on the lab, file where it is kept; null: no browser here, or it could
     *  not be read, asked again next time), kept per version of the file. In up to four tabs on the lab. */
    async looks(items: { src: string; file: string }[]): Promise<(number[] | null)[]> {
      const vs = items.map((x) => {
        try {
          const s = fs.statSync(x.file);
          return `${x.file} ${s.mtimeMs} ${s.size}`;
        } catch {
          return '';
        }
      });
      const want = [...new Map(items.map((x, i) => [vs[i], x.src])).entries()].filter(([v]) => v && !seenLooks.has(v));
      const n = chrome ? Math.min(SLOTS, Math.ceil(want.length / 8)) : 0;
      await Promise.all(Array.from({ length: n }, (_, t) => inTab(async (send, once) => {
        const mine = want.filter((_, i) => i % n === t);
        await send('Page.enable');
        const loaded = once('Page.loadEventFired');
        loaded.catch(() => {}); // awaited below: a navigate that fails first leaves it unawaited, and its timeout ended the lab
        await send('Page.navigate', { url: o.url('/_lab/favicon.svg') }); // (the lab's origin: a picture's own page is sandboxed)
        await loaded;
        for (let i = 0; i < mine.length; i += 4)
          await Promise.all(mine.slice(i, i + 4).map(async ([v, src]) => {
            const r = await send<{ result: { value?: number[] } }>('Runtime.evaluate', { expression: call(lookOf, src), awaitPromise: true, returnByValue: true }).catch(() => null);
            if (r?.result.value) seenLooks.set(v, r.result.value);
          }));
      }).catch(() => {})));
      return vs.map((v) => seenLooks.get(v) ?? null);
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
    /** Spots of a picture found again in the picture that replaced it (lib/refind.ts): where each is now (null: gone), or
     *  null when it can't be told (no browser here, or it failed). */
    refind(was: string, now: string, spots: number[][]): Promise<(number[] | null)[] | null> {
      if (!chrome) return Promise.resolve(null);
      return inTab(async (send) => {
        const expression = call(refind, fs.readFileSync(was).toString('base64'), fs.readFileSync(now).toString('base64'), spots);
        const { result } = await send<{ result: { value?: (number[] | null)[] } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return result.value || null;
      }).catch(() => null);
    },
    spotKey,
    /** fn run in a tab on the lab's own address (a secure page: WebGPU, and the lab's pictures by their address), each
     *  run(expression) evaluated there in turn (lib/same.ts); null without a browser, or when it failed. */
    inLab<T>(fn: (run: <R>(expression: string) => Promise<R>) => Promise<T>): Promise<T | null> {
      if (!chrome) return Promise.resolve(null);
      return inTab(async (send, once) => {
        await send('Page.enable');
        const loaded = once('Page.loadEventFired');
        loaded.catch(() => {}); // awaited below: a navigate that fails first leaves it unawaited, and its timeout ended the lab
        await send('Page.navigate', { url: o.url('/_lab/favicon.svg') });
        await loaded;
        return fn(async <R,>(expression: string) => (await send<{ result: { value: R } }>('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.value);
      }).catch(() => null);
    },
    /** Done once nothing is waiting (tests). */
    idle: () => Promise.allSettled(inFlight),
    close() {
      clearTimeout(idle);
      b?.end();
      b = null;
    },
  };
}
