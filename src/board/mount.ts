// A board's frames on one canvas you pan and zoom, mounted into a box: the box of a board view (overlay.ts), over the
// page that links the board (Leo, 19 Nov: "can board be part of same page?") or, at the board's own address
// (/_lab/board/<name>), over an empty page. The board file and its API come from the lab (lib/board.ts, GET
// /_lab/api/board). A page's frame is a picture of the page the lab takes and takes again when it is saved (lib/shots.ts):
// no page is live inside a board (Leo, 5 Dec: "i dont like iframes"); opening a frame goes to the page itself.
//
// Camera: cam = { x, y, z }, box = (world + cam) * z, the box's own px from its top left. What is seen is drawn on one canvas
// (draw.ts: WebGPU, or 2D where there is none). The world is one element with one transform, a box per frame in it, empty
// and never painted: what the widget ties a board's pins to (pinhold.ts), so the browser carries them with the camera.
import { clamp, fitAll, fitFrame, panBy, pinScale, zoomAt } from './camera.ts';
import type { Cam, Box } from './camera.ts';
import { renderer } from './draw.ts';
import type { Item, Renderer, RGBA, Tex } from './draw.ts';
import type { Ghost } from '../widget/pinghost.ts';

type Flip = { src: string; ms: number[]; cols: number; x: number; y: number; w: number; h: number; iw: number; ih: number }; // a flip-book on a page (lib/shots.ts): in page px
type Shot = { key: string; v: number; w: number; h: number; iw: number; ih: number; spots?: Record<string, [number, number]>; flips?: Flip[] }; // a page's picture (lib/shots.ts): h, the page's height at its width
type Frame = { id: string; src: string; auto?: boolean; ow?: number; oh?: number; kind?: string; file?: string; iw?: number; ih?: number; v?: number; guest?: boolean; w: number; h: number; x: number; y: number; label?: string; state?: string; variantOf?: string; shot?: Shot };
type Board = { rev: number; frames: Frame[]; of?: string; shots?: boolean } & Record<string, unknown>;
type Pic = { tex?: Tex; at?: number; job?: number; want?: number; near?: boolean; v?: string; wantV?: string };
type Card = Pic & { s: Frame; f: Frame; box: HTMLElement; tall?: boolean; l?: Pic[] }; // (tex: its picture on the GPU; v, wantV: the address of the one drawn, or being drawn; tall: it has had its page's picture)
type Spot = { left: number; top: number; zone: { left: number; top: number; width: number; height: number } | null; clipped?: boolean };

type MountOpts = {
  of?: string; // the page this board is about (the API's ?page=, and where back goes on the board page)
  back?: () => void; // ⇧B and Esc on an empty board: back to the page (the board page) or closing the view (a page's)
  hash?: boolean; // the camera is kept in the address's #x,y,z (the board page; a page's view keeps #board=<name>)
  keep?: string; // the camera is kept in localStorage under this key (a page's view), for the next time it opens
  home?: (key: string, of: string) => void; // told once which page this board lives on (its pins are that page's) and its address
};

const coarse = matchMedia('(pointer: coarse)').matches;

// A picture for WebGPU, in a worker (its own source: String(job)): fetched, decoded at the width asked, no side over max, and
// handed back as its pixels, premultiplied (the GPU takes them a strip a frame: draw.ts). Safari spent 8 to 27 ms of the
// page's own time taking a decoded picture whole, a frame dropped each time (Leo, 5 Dec: "want 120fps experience"). For the
// 2D canvas (bm) it comes back as the picture itself: Safari decoded on the page's own thread, 11 to 32 ms a picture, and a
// zoom decodes many (Leo, 5 Dec: "steel lagging on zoom without pins").
type Px = { w: number; h: number; d?: Uint8Array; b?: ImageBitmap };
const job = async ({ data: { id, url, w, max, bm } }: MessageEvent) => {
  try {
    const b = await (await fetch(url)).blob();
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(b, { resizeWidth: w, resizeQuality: 'high' });
    } catch {
      bmp = await createImageBitmap(b);
    }
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const [W, H] = [Math.max(1, Math.floor(bmp.width * k)), Math.max(1, Math.floor(bmp.height * k))];
    if (bm && k === 1) return (self as unknown as Worker).postMessage({ id, w: W, h: H, b: bmp }, [bmp]);
    const o = new OffscreenCanvas(W, H);
    const g = o.getContext('2d')!;
    g.drawImage(bmp, 0, 0, W, H);
    bmp.close();
    if (bm) {
      const b = o.transferToImageBitmap();
      return (self as unknown as Worker).postMessage({ id, w: W, h: H, b }, [b]);
    }
    const d = g.getImageData(0, 0, W, H).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 255) for (let j = i - 3; j < i; j++) d[j] = (d[j] * d[i]) / 255;
    (self as unknown as Worker).postMessage({ id, w: W, h: H, d }, [d.buffer]);
  } catch {
    (self as unknown as Worker).postMessage({ id });
  }
};

// The boxes are empty and see-through: the canvas under them draws (paintAll). .pick: a selected frame is dragged, with the
// others selected.
const css = `
#lab-board{position:fixed;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;cursor:default;background:#f7f7f7;color:#1d1d1b;font:13px/1.35 system-ui,-apple-system,sans-serif;overscroll-behavior:none}
@media (prefers-color-scheme:dark){#lab-board{background:#1b1b1a;color:#e9e8e4}}
#lab-board .gl{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
#lab-board .world{position:absolute;left:0;top:0;transform-origin:0 0}
#lab-board.alt{cursor:inherit}
#lab-board.grab,#lab-board.grab *{cursor:grab!important}
#lab-board.grab.grabbing,#lab-board.grab.grabbing *{cursor:grabbing!important}
#lab-board .f{position:absolute}
#lab-board:not(.alt,.grab) .f.pick{cursor:move}
#lab-board .marq{position:absolute;z-index:4;box-sizing:border-box;border:1px solid #1f7a4d;background:color-mix(in srgb,#1f7a4d 8%,transparent);pointer-events:none}
#lab-board .none{position:absolute;inset:0;display:grid;place-items:center;opacity:.7}
#lab-hand{position:fixed;z-index:2147483647;cursor:grab;touch-action:none}
#lab-hand.grabbing{cursor:grabbing}
#lab-board .zm{position:absolute;right:max(10px,env(safe-area-inset-right));top:10px;z-index:5;display:flex;flex-direction:row-reverse;align-items:center;gap:2px;font:500 12px/1 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;color:inherit}
#lab-board .zm button{font:inherit;color:inherit;background:none;border:0;border-radius:var(--_radius,12px);padding:6px 8px;cursor:pointer;opacity:.55}
#lab-board .zm button:hover,#lab-board .zm.open button{opacity:1;background:rgba(0,0,0,.06)}
#lab-board .zm .zi{white-space:nowrap}
#lab-board .zm .zo{min-width:3.2em;text-align:right}
#lab-board .zm:not(.open) .zc{display:none}
@media (prefers-color-scheme:dark){#lab-board .zm button:hover,#lab-board .zm.open button{background:rgba(255,255,255,.08)}}
#lab-board.drop{outline:2px solid #1f7a4d;outline-offset:-2px}
#lab-board .ghost{position:absolute;width:200px;height:120px;margin:-60px 0 0 -100px;display:grid;place-items:center;border:calc(1px*var(--iz,1)) dashed currentColor;background:rgba(127,127,127,.12);font-size:calc(14px*var(--iz,1));opacity:.8;pointer-events:none}
#lab-board .note{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:6;max-width:calc(100% - 32px);padding:8px 12px;border-radius:var(--_r-s,6px);background:#1d1d1b;color:#fff;pointer-events:none}
`;

/** The board called name in root (an element with id lab-board, positioned: it is the board's box). destroy() lets go of
 * every listener and the frames. */
export function mountBoard(root: HTMLElement, name: string, opts: MountOpts = {}) {
  // Its parts live in a shadow root when the view has one (overlay.ts): the sheet goes there, and what the page's event
  // listeners see of a press is the host, so a press is read from its composed path (inside(), below).
  const scope = root.getRootNode() as Document | ShadowRoot;
  if (!scope.getElementById('lab-board-css')) (scope instanceof ShadowRoot ? scope : document.head).append(Object.assign(document.createElement('style'), { id: 'lab-board-css', textContent: css }));
  const inside = (e: Event, n: Node | null) => Boolean(n) && e.composedPath().includes(n!);
  const focused = () => (scope instanceof ShadowRoot ? scope.activeElement : document.activeElement) as HTMLElement | null;
  const ac = new AbortController();
  const signal = ac.signal;
  const on = <K extends string>(type: K, fn: (e: never) => void, o: AddEventListenerOptions | boolean = {}) => addEventListener(type, fn as EventListener, { ...(typeof o === 'boolean' ? { capture: o } : o), signal });
  root.id = 'lab-board';
  // Not shown until the board has been read and fitted (or has failed to be): before, a reload drew the empty board at 100 %,
  // its dots and "100%" label at full size, and a moment later fitted it to 40 % with the frames in (Leo, 21 Nov: "when
  // reloading page its blinking like zoomed and elements appears weird").
  root.style.visibility = 'hidden';
  let shown = false;
  const reveal = () => {
    if (shown) return;
    shown = true;
    root.style.removeProperty('visibility');
    paint();
    dispatchEvent(new Event('lab-board-moved')); // the widget draws the board's pins now: until here they are told as out of sight (spot, below), not left hanging over an empty board
  };
  const world = document.createElement('div');
  world.className = 'world';
  root.append(world);
  // What is seen is drawn on the canvas (draw.ts), made once the renderer has started (WebGPU takes a moment to): the board
  // is shown only then. ?gpu=2d in the address, or localStorage lab-board-gpu = 2d, draws without WebGPU (to compare).
  let gl: Renderer | null = null;
  let want = new URLSearchParams(location.search).get('gpu');
  try {
    want ||= localStorage.getItem('lab-board-gpu');
  } catch {}
  const start = (kind: string | null) => renderer(kind, () => {
    // The GPU went away while drawing (a driver reset): the board goes on in 2D, every picture made again there.
    gl?.destroy();
    gl = null;
    for (const c of cards) Object.assign(c, { tex: undefined, at: 0, job: 0, l: undefined });
    ghostTex.clear();
    sprites.clear();
    void start('2d');
  }).then((r) => {
    if (signal.aborted) return r.destroy();
    gl = r;
    root.prepend(r.canvas);
    wake();
    paint();
  });
  void start(want);

  let of = opts.of || '';
  let cards: Card[] = [];
  let edited: Record<string, string> = {}; // page path -> when its file was saved
  let cam: Cam = { x: 0, y: 0, z: 1 };
  let view = { w: 1, h: 1 };
  let ox = 0; // where the box is on the screen
  let oy = 0;
  const measure = () => {
    const r = root.getBoundingClientRect();
    [ox, oy, view] = [r.left, r.top, { w: r.width || innerWidth, h: r.height || innerHeight }];
  };
  measure();
  let latest: Board | null = null; // the board as last read: its rev and frames, for a change written back (a picture taken off)
  type Undo = { items: { id: string; x?: number; y?: number }[]; archived: boolean; at?: number };
  const taken: Undo[] = []; // what this browser took off or moved, newest last: ⌘Z puts the last one back
  let moved = false; // the person moved the camera: a resize no longer fits everything again
  let selected = '';
  let picks = new Set<string>(); // the frames a click or a box picked (their ring): Backspace or Delete takes them off the board, a drag moves them
  let focus = false; // the camera is fitted to one frame (a phone's first view, Tab): a swipe goes to the next
  let checked = { x: 1e9, y: 1e9, z: 0 }; // the camera at the last wake/cull check
  let still: ReturnType<typeof setTimeout> | undefined;
  let movedAt = -1e9; // when the camera last moved
  let kept = false; // the person arranged the board: its zoom stays from then on
  // The camera a view left the board at, kept for this board on this page (opts.keep), so reopened it is where it was
  // (Leo, 21 Nov: "closing/opening board drawer should not move zoom/position inside board"). Only once moved by hand.
  // localStorage as JSON: read (no value given) or written; nothing when it can't be (a private window, blocked site data).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ls = (k: string, v?: unknown): any => {
    try {
      // (none stored: JSON.parse(null) is null)
      return v === undefined ? JSON.parse(localStorage.getItem(k) as string) : localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  };
  const keepCam = () => opts.keep && moved && ls(opts.keep, { x: Math.round(cam.x), y: Math.round(cam.y), z: +cam.z.toFixed(4) });
  const keptCam = (): Cam | null => {
    const c = opts.keep && ls(opts.keep);
    return c && [c.x, c.y, c.z].every(Number.isFinite) && c.z > 0 ? c : null;
  };
  let layered = false; // the camera is moving
  let paintedZ = 0; // the zoom the pictures were last sized for

  const boxes = (): Box[] => cards.map((c) => c.f);
  const ago = (iso?: string) => {
    const s = iso ? (Date.now() - Date.parse(iso)) / 1000 : NaN;
    return !(s >= 0) ? '' : s < 60 ? 'edited just now' : s < 3600 ? `edited ${Math.floor(s / 60)}m ago` : s < 86400 ? `edited ${Math.floor(s / 3600)}h ago` : `edited ${Math.floor(s / 86400)}d ago`;
  };
  const text = (tag: string, t: string, to: Node) => to.appendChild(Object.assign(document.createElement(tag), { textContent: t }));

  // A title card, while a page's picture is being taken (or on a computer with no browser to take it): what the frame is,
  // as plain text, no count of comments. Its lines, first in bold.
  const cardLines = (c: Card) => [c.s.label || c.s.src, ...(c.s.label ? [c.s.src] : []), ago(edited[c.s.src.replace(/\.html?$/i, '').replace(/\/$/, '') || '/'])].filter(Boolean);

  // A picture is drawn at the size it is shown (Leo, 4 Dec: "Resize in the browser", no preview files): fetched, decoded off
  // the main thread at the frame's width on the screen × devicePixelRatio (createImageBitmap's resize) and handed to the
  // renderer, the full-size decode never kept (32 screenshots held whole at 2880 px were 150 megapixels, and Safari lagged:
  // Leo, 4 Dec). A page's picture is the lab's screenshot of it, a pasted one its own file. Only a picture near the view has
  // one (near, from wake()); one far off lets it go once the camera rests. Sizes go in steps, so a zoom decodes a picture
  // again only now and then: a bigger one as soon as the zoom passes a step (the one there is scaled till it comes), a
  // smaller one once the camera rests and it is under half the one drawn. Never over the picture's own width, nor taller than the renderer takes.
  const STEPS = [256, 512, 1024, 1536, 2048, 3072, 4096];
  const picOf = (f: Frame) => {
    if (f.kind === 'image') return { url: `${f.src}${f.v ? `?v=${f.v}` : ''}`, iw: f.iw || 0, ih: f.ih || 0 }; // (v: when the picture was written: a new one is fetched anew)
    const s = f.shot;
    return s ? { url: `/_lab/shot/${s.key}?v=${s.v}`, iw: s.iw, ih: s.ih } : null;
  };
  let ahead = 1; // zooming in: a step ahead of the zoom, so the sharper one is there as it gets there
  const widthFor = (fw: number, p: { iw: number; ih: number }, k = 1) => {
    const need = fw * cam.z * devicePixelRatio * k;
    const s = STEPS.find((n) => n >= need) ?? STEPS[STEPS.length - 1];
    const tallest = gl && p.iw && p.ih ? Math.floor((gl.max * p.iw) / p.ih) : s; // (a long page: as wide as its height lets it be)
    return Math.max(1, Math.min(p.iw || s, s, tallest));
  };
  // The worker, while it works: none where a page's rules forbid one (its pictures are decoded here then, as before).
  let worker: Worker | null = null;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([`onmessage=${String(job)}`], { type: 'text/javascript' })));
  } catch {}
  const replies = new Map<number, (p: Px | null) => void>();
  let asks = 0;
  if (worker) {
    worker.onmessage = ({ data }) => (replies.get(data.id)?.(data.d || data.b ? data : null), replies.delete(data.id));
    worker.onerror = () => {
      worker = null;
      for (const f of replies.values()) f(null);
      replies.clear();
    };
  }
  const inWorker = (url: string, w: number, max: number, bm: boolean) =>
    new Promise<Px | null>((ok) => {
      if (!worker) return ok(null);
      replies.set(++asks, ok);
      worker.postMessage({ id: asks, url: new URL(url, location.href).href, w, max, bm });
    });
  let decoding = 0; // pictures being fetched and decoded (six at a time: over wifi, 60 pictures came in 0.7 s, not 1.3)
  const queued: (() => void)[] = [];
  const later: (() => void)[] = []; // a far picture's small one: after every one near the view, in board order
  let jobs = 0;
  const release = (c: Pic & { l?: Pic[] }) => {
    gl?.drop(c.tex);
    c.tex = c.v = undefined;
    c.at = c.job = 0;
    c.l?.forEach(release);
  };
  const paintPicture = (c: Pic, url: string, w: number, far = false) => {
    const job = (c.job = ++jobs);
    c.want = w;
    c.wantV = url;
    const r = gl!;
    let held = true; // its turn among the three: given up as soon as it is decoded
    const free = () => held && ((held = false), decoding--, (queued.pop() || later.shift())?.()); // (the newest first: what the view shows now)
    // Still worth showing: the one asked for last, or an earlier one sharper than the one there (a fast zoom asks again at
    // each step, and each was thrown away for the next: blurred till the zoom stopped, Leo 5 Dec "blur on fast zoom in").
    const useful = () => gl === r && (far || Boolean(c.near)) && (c.job === job || (w > (c.at || 0) && c.wantV === url));
    const run = async () => {
      try {
        if (c.job !== job || signal.aborted || gl !== r) return;
        const px = await inWorker(url, w, r.max, !r.pixels);
        if (px?.b) {
          if (!useful()) return void px.b.close();
          return show(r.texture(px.b));
        }
        if (px) {
          free(); // (the next one decodes while this one goes to the GPU)
          const t = await r.pixels!(px as Px & { d: Uint8Array });
          if (!useful()) return void r.drop(t);
          return show(t);
        }
        const res = await fetch(url, { signal });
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
        if (bmp.width > r.max || bmp.height > r.max) {
          const k = r.max / Math.max(bmp.width, bmp.height);
          pic = Object.assign(document.createElement('canvas'), { width: Math.floor(bmp.width * k), height: Math.floor(bmp.height * k) });
          pic.getContext('2d')?.drawImage(bmp, 0, 0, pic.width, pic.height);
          bmp.close();
        }
        show(r.texture(pic));
      } catch (e) {
        if (c.job === job) c.job = 0;
        if (!signal.aborted) console.warn('[lab] picture', e);
      } finally {
        free();
      }
    };
    const show = (t: Tex) => {
      r.drop(c.tex); // (the one there stayed on the screen till now)
      c.tex = t;
      c.at = w;
      c.v = url;
      if (c.job === job) c.job = 0;
      paint();
    };
    const go = () => (decoding++, void run());
    if (decoding < 6) go();
    else (far ? later : queued).push(go);
  };
  // A page's picture far from the view is still there, small (small: its width, 256 px or less), so a pan never shows an
  // empty frame, only one getting sharper (Leo, 5 Dec: "and loading/lazyloading"): asked for once the camera rests, after
  // the near ones; a sharp one far off is made small again. A flip-book's far off goes.
  // ask: the width asked for when one is (zooming in, a step ahead: ahead); want, the one the screen needs now, says when.
  const keep = (c: Pic, near: boolean | undefined, url: string, want: number, settled: boolean, small = 0, ask = want) => {
    c.near = near;
    if (!near) {
      if (!settled) return;
      if (!small) return void ((c.tex || c.job) && release(c));
      const has = c.job ? c.want || 0 : c.at || 0;
      if (has !== small || (c.job ? c.wantV : c.v) !== url) paintPicture(c, url, small, true);
      return;
    }
    const have = c.job ? c.want || 0 : c.at || 0;
    if (!have) return paintPicture(c, url, ask); // nothing there yet: at once, moving or not
    // Written again since (a page saved, its screenshot taken anew): drawn again at any size, the old one on the screen till then.
    // A sharper one is asked for mid-zoom, as soon as the one there is a step too small (Leo, 5 Dec: "zoom sometimes is
    // blurry"); a smaller one only once the camera rests.
    const old = (c.job ? c.wantV : c.v) !== url;
    if (want > have) paintPicture(c, url, Math.max(want, ask));
    else if (settled && (old || want * 2 <= have)) paintPicture(c, url, want);
  };
  // A page's flip-books are pictures of their own (all frames in one, decoded at the size they are shown, like the page's).
  const pictureOf = (c: Card, settled: boolean) => {
    const p = picOf(c.f);
    if (!p || !gl) return;
    keep(c, c.near, p.url, widthFor(c.f.w, p), settled, Math.min(STEPS[0], p.iw || STEPS[0]), widthFor(c.f.w, p, ahead));
    const s = c.f.shot;
    const fl = s?.flips || [];
    c.l?.slice(fl.length).forEach(release);
    c.l = fl.map((b, i) => {
      const l = c.l?.[i] || {};
      keep(l, c.near, `${b.src}?v=${s!.v}`, widthFor(((b.w * c.f.w) / s!.w) * b.cols, b), settled);
      return l;
    });
  };
  // Which frame of a flip-book is on now (one clock for all), and how long till the next.
  const frameAt = (ms: number[]) => {
    let t = performance.now() % ms.reduce((a, b) => a + b);
    let j = 0;
    while (t >= ms[j]) t -= ms[j++];
    return [j, ms[j] - t];
  };
  let tick: ReturnType<typeof setTimeout> | undefined;
  let ghosts: Ghost[] | null = null;
  const ghostTex = new Map<HTMLCanvasElement, Tex>();

  // Words are drawn once into a small canvas at the screen's size (the canvas's own text) and kept as a picture: a frame's
  // name over it, a title card's lines. Kept by their words, font and colour; once there are many, the ones the last paint
  // did not draw go.
  type Sprite = { tex: Tex; w: number; h: number; used: number };
  type Line = { t: string; font: string; lh: number; gap?: number };
  const sprites = new Map<string, Sprite>();
  let paints = 0;
  const measurer = document.createElement('canvas').getContext('2d');
  const FONT = 'system-ui,-apple-system,sans-serif';
  const sprite = (lines: Line[], color: string): Sprite | null => {
    if (!gl || !measurer) return null;
    const dpr = devicePixelRatio || 1;
    const key = `${dpr} ${color} ${lines.map((l) => `${l.font}|${l.t}`).join('\n')}`;
    const had = sprites.get(key);
    if (had) return ((had.used = paints), had);
    let [w, h] = [1, 0];
    for (const l of lines) {
      measurer.font = l.font;
      w = Math.max(w, measurer.measureText(l.t).width);
      h += l.lh + (l.gap || 0);
    }
    w = Math.min(2048, Math.ceil(w) + 2);
    const cv = Object.assign(document.createElement('canvas'), { width: Math.ceil(w * dpr), height: Math.ceil(h * dpr) });
    const x = cv.getContext('2d');
    if (!x) return null;
    x.scale(dpr, dpr);
    x.fillStyle = color;
    x.textBaseline = 'middle';
    let y = 0;
    for (const l of lines) {
      x.font = l.font;
      x.fillText(l.t, 0, y + l.lh / 2);
      y += l.lh + (l.gap || 0);
    }
    const s = { tex: gl.texture(cv), w, h, used: paints };
    sprites.set(key, s);
    return s;
  };
  // A title card's words: its name in bold, then the rest (as the card was: 22 px, then 14 px, 20 px in from its corner).
  const cardSprite = (c: Card) => {
    const [first, ...rest] = cardLines(c);
    return sprite([{ t: first, font: `600 22px ${FONT}`, lh: 33, gap: 6 }, ...rest.map((t) => ({ t, font: `14px ${FONT}`, lh: 21 }))], '#1d1d1b');
  };

  // The board's colours: near white, 1 px dots at a tenth of black (Leo, 19 Nov: "more whiter pls and smaller dots less
  // visible"), and a hairline round each frame so a white page still has an edge on it; green round what a click picks
  // (hover) and what is picked (Leo, 23 Nov: "just same as hover").
  const dark = matchMedia('(prefers-color-scheme: dark)');
  dark.addEventListener('change', () => paint(), { signal });
  // (#f7f7f7, #1b1b1a, black and white at a tenth, white, #f6f5f1, black at .08, #1f7a4d: as shares of 255)
  const C: Record<string, RGBA> = { bg: [0.969, 0.969, 0.969, 1], bgDark: [0.106, 0.106, 0.102, 1], dot: [0, 0, 0, 0.1], dotDark: [1, 1, 1, 0.1], page: [1, 1, 1, 1], card: [0.965, 0.961, 0.945, 1], edge: [0, 0, 0, 0.08], ring: [0.122, 0.478, 0.302, 1] };
  const hovers = matchMedia('(hover: hover)').matches;
  let hover = ''; // the frame under a mouse (Leo, 21 Nov: "cursor should have selection")
  let pressed = ''; // the frame a press started on: a picture's name shows as the press starts (Leo, 23 Nov: "it appears with delay?")
  const GRID = 32;
  // The board as it is now, in one draw: the dots, then each frame on the screen (its white page or title card, its picture,
  // its outline), then the names over them all.
  const paintNow = () => {
    if (!gl || signal.aborted) return;
    paints++;
    const z = cam.z;
    const d = dark.matches;
    const [W, H] = [view.w, view.h];
    const items: Item[] = [];
    const names: Item[] = [];
    let next = Infinity; // ms till a flip-book on the screen turns its page
    const ink = d ? '#e9e8e4' : '#1d1d1b';
    const ring = hovers && !root.classList.contains('alt') && !root.classList.contains('grab') ? hover : '';
    for (const c of cards) {
      const f = c.f;
      const [x, y, w, h] = [(f.x + cam.x) * z, (f.y + cam.y) * z, f.w * z, f.h * z];
      if (x > W || y - 24 > H || x + w < 0 || y + h < 0) continue;
      const clip = [x, y, x + w, y + h] as const;
      const img = f.kind === 'image';
      const t = c.tex;
      if (!img) items.push({ x, y, w, h, fill: t ? C.page : C.card });
      if (t && img) {
        // whole and centred in its frame (onPicture, below, reads a point of it so)
        const k = Math.min(w / t.w, h / t.h);
        items.push({ x: x + (w - t.w * k) / 2, y: y + (h - t.h * k) / 2, w: t.w * k, h: t.h * k, tex: t, clip });
      } else if (t) {
        items.push({ x, y, w, h: (w * t.h) / t.w, tex: t, clip }); // a page from its top, as wide as its frame
        // its flip-books over it, each at its frame of the clock: a part of its one picture (half a pixel in from the next frame)
        const sh = f.shot!;
        const k = w / sh.w;
        sh.flips?.forEach((b, i) => {
          const lt = c.l?.[i]?.tex;
          if (!lt) return;
          const [j, left] = frameAt(b.ms);
          next = Math.min(next, left);
          const rows = Math.ceil(b.ms.length / b.cols);
          const [u, v, du, dv] = [(j % b.cols) / b.cols, Math.floor(j / b.cols) / rows, 0.5 / lt.w, 0.5 / lt.h];
          items.push({ x: x + b.x * k, y: y + b.y * k, w: b.w * k, h: b.h * k, tex: lt, uv: [u + du, v + dv, u + 1 / b.cols - du, v + 1 / rows - dv], clip });
        });
      }
      else if (!img) {
        const s = cardSprite(c);
        if (s) items.push({ x: x + 20, y: y + 20, w: s.w, h: s.h, tex: s.tex, clip });
      }
      items.push({ x: x - 1, y: y - 1, w: w + 2, h: h + 2, line: picks.has(f.id) || f.id === ring ? C.ring : C.edge, lw: 1 }); // (outside its edge, as an outline)
      // A page's name always (Leo, 26 Nov: "show frame names right away"), a picture's only once pressed or picked (Leo, 23 Nov:
      // "dont show picture names files always"); no size (Leo, 26 Nov: "their resolution no needed to show at all").
      if (!img || picks.has(f.id) || f.id === pressed) {
        // Below a third of the zoom it shrinks with the board, and under 7 px it goes (Leo, 5 Dec, a far-out board: names at
        // full size over the row above, "fix that"): it always fits in the gap over its frame.
        const k = Math.min(1, z / 0.35);
        const s = 13 * k >= 7 ? sprite([{ t: label(c.s) || '', font: `13px ${FONT}`, lh: 18 }], ink) : null;
        if (s) names.push({ x, y: y - (4 + s.h) * k, w: s.w * k, h: s.h * k, tex: s.tex, alpha: 0.75, clip: [x, -1e9, x + w, 1e9] });
      }
    }
    // The widget's pins, drawn here while a zoom goes (widget/pinghost.ts), over everything as the page has them: each at its spot, scaled from its own corner as the page scales it.
    // (each its own size at this zoom: smaller far out, none when the frames are smaller than a pin)
    const pk = pinScale(z);
    for (const g of pk ? ghosts || [] : []) {
      const p = boardApi.spot(g.a as FramePin);
      if (p.clipped) continue;
      const gk = g.k * pk;
      const [bx, by] = [p.left - scrollX - ox + g.dx + g.ox * (1 - gk), p.top - scrollY - oy + g.dy + g.oy * (1 - gk)];
      let t = ghostTex.get(g.s);
      if (!t) ghostTex.set(g.s, (t = gl.texture(g.s)));
      names.push({ x: bx - g.pad * gk, y: by - g.pad * gk, w: (g.w + g.pad * 2) * gk, h: (g.h + g.pad * 2) * gk, tex: t, alpha: g.alpha });
    }
    // The dots fade out below a third of the zoom, where they would run together: all there from 35 %, gone at 20 %.
    const fade = Math.max(0, Math.min(1, (z - 0.2) / 0.15));
    const dot = d ? C.dotDark : C.dot;
    clearTimeout(tick);
    if (next < Infinity) tick = setTimeout(paint, next);
    gl.draw({ w: W, h: H, dpr: devicePixelRatio || 1, bg: d ? C.bgDark : C.bg, ...(fade > 0 && { dots: { x: cam.x, y: cam.y, z, grid: GRID, color: [dot[0], dot[1], dot[2], dot[3] * fade] as const } }), items: [...items, ...names] });
    if (sprites.size > 300) {
      for (const [k, s] of sprites) {
        if (s.used === paints) continue;
        gl.drop(s.tex);
        sprites.delete(k);
      }
    }
  };

  // One camera write per frame: a trackpad sends two or three wheel events a frame, each was a transform and a pin redraw
  // (Leo, 19 Nov: "lags a lot"). draw(): the camera moved (the world's boxes go with it, the widget's pins with them, and the
  // board is drawn); paint(): only the board is drawn again (a picture came, the pointer is over another frame).
  let drawFrame = 0;
  let camMoved = false;
  let whole = false; // the next camera write is not the camera alone
  let sizing = false; // the box is changing size: fitted and held to its edges again once it rests
  const draw = () => {
    camMoved = true;
    drawFrame ||= requestAnimationFrame(paintCam);
  };
  const paint = () => {
    drawFrame ||= requestAnimationFrame(paintCam);
  };
  // The ghost of a picture being added keeps its size on the screen by --iz, 1 / zoom, written once the camera rests.
  const sizeGhost = () => world.style.setProperty('--iz', String(1 / cam.z));
  const paintCam = () => {
    drawFrame = 0;
    if (signal.aborted) return;
    paintNow();
    if (!camMoved) return;
    camMoved = false;
    world.style.transform = `scale(${cam.z}) translate(${cam.x}px,${cam.y}px)`;
    if (cam.z !== paintedZ) {
      ahead = cam.z > paintedZ ? Math.min(2, Math.max(1.25, (cam.z / paintedZ) ** 8)) : 1; // (where the zoom will be some 8 frames on)
      paintedZ = cam.z;
      if (!layered || !shown) sizeGhost();
      for (const c of cards) pictureOf(c, false);
      ahead = 1;
      const pc = `${Math.round(cam.z * 100)}%`;
      if (zoomBtn.textContent !== pc) zoomBtn.textContent = pc;
    }
    // The widget moves the board's pins with it, in this same frame (detail.camera: only the camera moved, so that is
    // all it does: a whole redraw of the widget on every frame of a pinch took 70 ms a frame; Leo, 19 Nov: "zoom feels
    // weird, slow").
    dispatchEvent(whole ? new Event('lab-board-moved') : new CustomEvent('lab-board-moved', { detail: { camera: [cam.x, cam.y, cam.z], box: [ox, oy, view.w, view.h] } }));
    whole = false;
  };
  // Once the camera has rested (REST: a trackpad's short pauses between strokes are no rest) pictures are fetched at their
  // new size and the address is written: nothing is loaded and no timer is set per event mid-gesture.
  const REST = 180;
  const rest = () => {
    still = undefined;
    if (signal.aborted) return;
    const left = REST - (performance.now() - movedAt);
    if (left > 1) return void (still = setTimeout(rest, left));
    if (sizing) {
      sizing = false;
      // Once the person has arranged the board the board is never fitted again: it keeps its zoom (Leo, 21 Nov: "do not zoom
      // images on board on resize board"). Till then a new size fits it, as the view settles.
      return go(moved || kept ? cam : fitAll(boxes(), view), false); // (which rests again)
    }
    layered = false;
    sizeGhost();
    wake();
    keepCam();
    if (!opts.hash) return;
    try {
      history.replaceState(history.state, '', `#${Math.round(cam.x)},${Math.round(cam.y)},${cam.z.toFixed(3)}`);
    } catch {}
  };
  // A reload before the camera rested still comes back where it was: the address takes the camera as the page goes.
  if (opts.hash) addEventListener('pagehide', () => {
    try {
      history.replaceState(history.state, '', `#${Math.round(cam.x)},${Math.round(cam.y)},${cam.z.toFixed(3)}`);
    } catch {}
  });
  const moving = () => {
    movedAt = performance.now();
    layered = true;
    still ||= setTimeout(rest, REST);
  };
  // The camera goes to next, held to the board's edges: past an edge it just stops (Leo, 19 Nov: "remove weird bounce
  // on edge of canvas": it gave way and sprang back). pan: a move that keeps a fitted frame's focus (a phone's swipe).
  let nudging = 0; // the camera's glide to a draft pin (api.nudge)
  let home: number | null = null; // where the camera was before that glide (api.nudgeBack takes it there again)
  const go = (next: Cam, user = true, pan = false, camOnly = false) => {
    const c = camOnly ? next : clamp(next, boxes(), view, cam); // a glide's steps are its own (api.nudge): held to the edges, each would jump to them
    if (user) moved = true;
    if (user) home = null; // moved by hand: it stays where the hand left it
    if (user && (!pan || Math.abs(c.z - cam.z) > 1e-6)) focus = false;
    if (!user && !camOnly) whole = true; // the board itself changed (its box, its frames): the widget draws everything again
    cam = c;
    draw();
    moving();
    // A picture coming into view is fetched at once; one going out of it waits for the rest.
    if (Math.abs(cam.x - checked.x) * cam.z > 64 || Math.abs(cam.y - checked.y) * cam.z > 64 || Math.abs(cam.z / (checked.z || 1) - 1) > 0.05) wake(false);
  };

  // Which pictures are near the view: within half a view of it, so a pan finds the next ones there. Mid-move (load false) a
  // picture only ever comes, never goes.
  function wake(load = true) {
    if (signal.aborted) return;
    checked = { ...cam };
    const [mx, my] = [Math.max(200, view.w / 2), Math.max(200, view.h / 2)];
    for (const c of cards) {
      const f = c.f;
      const [l, t, r, b] = [(f.x + cam.x) * cam.z, (f.y + cam.y) * cam.z, (f.x + f.w + cam.x) * cam.z, (f.y + f.h + cam.y) * cam.z];
      const close = r > -mx && l < view.w + mx && b > -my && t < view.h + my;
      if (close || load) c.near = close;
      pictureOf(c, load);
    }
  }

  // Where each frame is drawn: as stored, as tall as its page (its screenshot: a page is drawn whole, never a box that
  // scrolls inside; Leo, 26 Nov: "always show full thing"), and moved down by as much as the frames over it grew (the gap
  // between them as it was, up to 160 px: a frame already put lower is not moved again).
  const lay = (fit = true) => {
    if (down?.mode) return;
    const by = [...cards].sort((p, q) => p.s.y - q.s.y);
    for (const [i, c] of by.entries()) {
      const s = c.s;
      const h = Math.max(s.h, s.shot ? Math.round((s.shot.h * s.w) / s.shot.w) : 0);
      let y = s.y;
      // A frame put by hand stays where it was dropped: only a frame grown into it moves it down (Leo, 30 Nov: the board
      // "auto-snapping" a dropped frame to 160 px under the one above was weird). The lab's own rows keep their gap.
      for (const g of by.slice(0, i)) {
        const end = g.f.y + g.f.h;
        if (g.s.y < s.y && g.s.x < s.x + s.w && s.x < g.s.x + g.s.w && (s.auto || s.y < end)) y = Math.max(y, end + Math.min(s.y - g.s.y - g.s.h, 160));
      }
      c.f = { ...s, y, h, ...(s.oh && { oh: Math.round((s.oh * h) / s.h) }) }; // (a phone's frame keeps its scale of the stored one)
      Object.assign(c.box.style, { left: `${c.f.x}px`, top: `${y}px`, width: `${c.f.w}px`, height: `${h}px` });
    }
    if (fit && !moved && !kept) cam = fitAll(boxes(), view);
    go(cam, false);
  };

  // ---------- frames in the world ----------
  const label = (f: Frame) => f.label || (f.kind === 'image' ? f.file : f.src);
  let opened = false; // shown once
  function show(b: Board) {
    if (signal.aborted) return;
    latest = b;
    of = of || (b.of || '').split('#')[0];
    if (typeof b.home === 'string' && b.of) opts.home?.(b.home, b.of);
    const shown = b.frames.filter((f) => f.state !== 'archived' && Number.isFinite(f.x));
    // A phone shows each frame at a phone's width, side by side in board order (Leo, 19 Nov: like the sketch on the
    // page). Only how it's drawn here.
    const next = coarse ? [...shown].sort((p, q) => p.y - q.y || p.x - q.x).map((f, i) => ({ ...f, x: i * (390 + 80), y: 0, w: 390, h: 844, ow: f.w, oh: f.h })) : shown;
    const old = new Map(cards.map((c) => [c.f.id, c]));
    // Each frame is an empty box in the world, never painted (the canvas draws it): what its pins are held to.
    cards = next.map((f) => {
      const was = old.get(f.id);
      old.delete(f.id);
      const c = was && was.s.src === f.src ? Object.assign(was, { s: f, f }) : { s: f, f, box: document.createElement('div') };
      if (c !== was && was) {
        was.box.remove();
        release(was);
      }
      c.box.className = f.kind === 'image' ? 'f i' : 'f';
      c.box.dataset.id = f.id;
      c.box.setAttribute('role', 'img');
      c.box.setAttribute('aria-label', label(f) || '');
      if (!c.box.isConnected) world.append(c.box);
      return c;
    });
    for (const c of old.values()) {
      c.box.remove();
      release(c);
    }
    // A frame's first picture may make it taller: the board fits again (until the camera is moved). After that the camera
    // stays where it is, a page saved or a frame added (a pasted picture lands under the pointer and stays there).
    const first = cards.some((c) => c.s.shot && !c.tall);
    for (const c of cards) c.tall ||= Boolean(c.s.shot);
    const refit = !opened || first;
    lay(refit);
    if (selected && !find(selected)) selected = '';
    pickFrames(picks);
    world.querySelector('.none')?.remove();
    measure(); // the box as it is now, for the fit
    // The camera in the address is read once, as the board opens: later its own fit wrote it there (a board read again as its
    // pages' pictures come in, taller than their frames were, is fitted anew).
    const m = opts.hash && !opened ? /^#(-?\d+),(-?\d+),([\d.]+)$/.exec(location.hash) : null;
    opened = true;
    const hash = m && +m[3] > 0 ? m : null; // (a zoom of "." or 0 is none: the camera is fitted instead)
    const was = !moved && !hash ? keptCam() : null; // where it was when last closed here
    if (hash && !moved) cam = { x: +hash[1], y: +hash[2], z: +hash[3] };
    else if (was) [cam, moved] = [was, true];
    else if (!moved && refit) {
      // Every frame in view, as on a computer, phones too (Leo, 19 Nov: one frame at a time read as a slider, "dont like
      // this view at all"): drag pans, pinch zooms, Tab or a frame's label still fits one.
      focus = false;
      cam = fitAll(boxes(), view);
    }
    moved = moved || Boolean(hash);
    go(cam, false);
    cancelAnimationFrame(drawFrame);
    paintCam(); // now, not in the next frame's callback: the first frame drawn with its frames in it is a fitted one
    wake();
  }
  const api = (more = '') => `/_lab/api/board?name=${name}${of ? `&page=${encodeURIComponent(of)}` : ''}${more}`;
  // Reads can cross (a save's read and the lab's "it changed"): only the newest one started is shown, so an older board never
  // replaces a newer one (its rev would be written back next).
  let reads = 0;
  const load = async () => {
    const n = ++reads;
    const res = await fetch(api()).catch(() => null);
    const b = res?.ok ? await res.json().catch(() => null) : null;
    if (signal.aborted || n !== reads) return;
    if (!b) {
      if (res?.ok && latest) return note('The board could not be read again.'); // (its answer cut off) the board as last read stays
      text('div', res?.status === 404 ? `There is no board called ${name}.` : 'The board could not be read.', world).className = 'none';
      return reveal();
    }
    show(b);
    // Shown once drawn with the pictures in view, all at once: picture by picture, one frame stood there blank beside another
    // that already had its page (Leo, 21 Nov: "one thing not flicker second thing there flickering"). WebGPU takes a moment
    // to start; a picture that takes longer than that moment comes in after.
    const t0 = performance.now();
    let t1 = 0;
    const ready = () => {
      if (signal.aborted) return;
      const now = performance.now();
      if (!gl && now - t0 < 1600) return void setTimeout(ready, 16);
      t1 ||= now;
      if (cards.some((c) => c.near && c.job && !c.tex) && now - t1 < 450) return void setTimeout(ready, 16);
      reveal();
    };
    ready();
  };
  // When each page was saved, for "edited 5m ago" on its title card (a variant's file has no such time here: the card says none).
  fetch('/_lab/pages').then((r) => r.json()).then((d) => {
    edited = Object.fromEntries((d.pages || []).map((p: { path: string; edited: string }) => [p.path, p.edited]));
    paint();
  }).catch(() => {});

  // ---------- the frame the camera is on, and opening ----------
  // `selected` is the frame Tab last moved to; the picked ones wear the ring.
  const find = (id: string) => cards.find((c) => c.f.id === id);
  // A click on a frame picks it, a click on the canvas lets go, a box drawn on the canvas picks the frames it touches, Shift
  // adds or takes one off; Backspace or Delete then takes them off the board, a drag moves them (Leo, 21 Nov: "Plain drag
  // selects, Space pans", "also moving stuff on board", "deleting them with delete").
  function pickFrames(ids: Iterable<string>) {
    picks = new Set([...ids].filter((id) => find(id)));
    for (const c of cards) c.box.classList.toggle('pick', picks.has(c.f.id));
    paint();
  }
  // A page's frame opens the page itself, in this tab (Leo, 5 Dec: no page is live inside a board, "i dont like iframes"); the
  // board keeps its camera for the way back. A picture is only looked at.
  function open(id: string) {
    const c = find(id);
    if (!c || c.f.kind === 'image') return;
    moved = true;
    keepCam();
    if (opts.hash) {
      try {
        history.replaceState(history.state, '', `#${Math.round(cam.x)},${Math.round(cam.y)},${cam.z.toFixed(3)}`);
      } catch {}
    }
    location.assign(c.f.src);
  }
  // The zoom, quiet in the top-right corner (the widget has both bottom ones) (Leo, 19 Nov: "show zoom somewhere"); a tap offers fit · 50% · 100%.
  const zoomBox = document.createElement('div');
  zoomBox.className = 'zm';
  zoomBox.setAttribute('data-lab-off', '');
  const zoomBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'zo', textContent: '100%' });
  zoomBtn.setAttribute('aria-label', 'zoom');
  zoomBtn.addEventListener('click', () => zoomBox.classList.toggle('open'));
  zoomBox.append(zoomBtn);
  for (const [t, to] of [['fit', 0], ['50%', 0.5], ['100%', 1]] as const) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'zc', textContent: t });
    b.addEventListener('click', () => {
      measure();
      go(to ? zoomAt(cam, view.w / 2, view.h / 2, to, boxes(), view) : fitAll(boxes(), view));
      zoomBox.classList.remove('open');
    });
    zoomBox.append(b);
  }
  root.append(zoomBox);
  const ours = (e: Event) => inside(e, zoomBox); // its own clicks (the zoom), not the board's

  // ---------- input: the board owns its surface (these run before the widget's own listeners) ----------
  // Points are the box's own: the screen's less where the box is.
  const at = (e: { clientX: number; clientY: number }) => {
    const x = (e.clientX - ox) / cam.z - cam.x;
    const y = (e.clientY - oy) / cam.z - cam.y;
    return cards.findLast((c) => x >= c.f.x && x <= c.f.x + c.f.w && y >= c.f.y && y <= c.f.y + c.f.h)?.f.id || '';
  };
  const mine = (e: Event) => inside(e, root) || inside(e, handLayer);
  const pts = new Map<number, { x: number; y: number }>();
  // down.hand: this press pans (Space, the middle button, a finger); else (a mouse or pen, the primary button) it draws a box on the
  // canvas (marq) or, on a frame, moves the picked ones (move), once it has gone 4 px. mid: the middle or a side button (the hand without Space).
  type Down = { x: number; y: number; id: string; far: boolean; at: number; t: number; held?: boolean; hand?: boolean; mid?: boolean; shift?: boolean; mode?: 'marq' | 'move'; base?: Set<string>; start?: Map<string, { x: number; y: number }> };
  let down: Down | null = null;
  let holdTimer = 0;
  let late = 0; // a hold's comment, opened 150 ms after the lift when no click comes
  // A phone comments by holding, as on a page (Leo, 19 Nov: "can't leave a comment" on the board): a finger that stays
  // put for 400 ms with comments on drops a pin there; moving first is a pan or a swipe, as before.
  const boardWidget = () => (window as unknown as { __labBoardWidget?: { dismiss?: () => boolean; pinning: () => boolean; drawing?: () => boolean; holding?: () => boolean; hold?: (x: number, y: number) => void; place: (x: number, y: number) => void } }).__labBoardWidget;
  let tap = { at: 0, x: 0, y: 0 };
  let pinch = 0;
  // On a computer a plain drag draws a box that picks frames, or moves the picked ones when it starts on a frame; the board
  // pans with Space and a drag (the hand), the middle or a side button (Leo, 26 Nov), or a trackpad's two fingers / the wheel (Leo, 21 Nov: "Plain
  // drag selects, Space pans"). ⌥ makes a click a pin and a drag an area, the widget's (Leo, 21 Nov: "regular cursor to
  // operate on boards opt to call comment"). A finger pans, and a hold pins.
  let space = false;
  let theirs = false; // this press went to the widget (comment mode): its click isn't eaten
  // While Space is held one still layer lies over the whole board, frames and pins included, with the hand on it: no
  // frame, pin or pointer rule under it can show its own cursor between frames (Leo, 19 Nov: "switch to hand
  // flickering"). Put there once on the key going down, never on its repeats, and taken away when it is let go.
  let handLayer: HTMLElement | null = null;
  const hand = () => {
    const grab = space || Boolean(down?.mid);
    if (root.classList.contains('grab') !== grab) paint();
    root.classList.toggle('grab', grab);
    root.classList.toggle('grabbing', grab && Boolean(down?.hand));
    if (space && !handLayer) {
      measure();
      handLayer = document.createElement('div');
      handLayer.id = 'lab-hand';
      handLayer.setAttribute('data-lab-off', '');
      Object.assign(handLayer.style, { left: `${ox}px`, top: `${oy}px`, width: `${view.w}px`, height: `${view.h}px` });
      (scope instanceof ShadowRoot ? scope : document.documentElement).append(handLayer);
    } else if (!space && handLayer && !down?.hand) {
      handLayer.remove();
      handLayer = null;
    }
    handLayer?.classList.toggle('grabbing', Boolean(down?.hand));
  };
  const eat = (e: Event) => (e.stopImmediatePropagation(), e.preventDefault());
  // Where the pointer last was on the board (null once it left: a paste then belongs to what is under it).
  let last: { x: number; y: number } | null = null;
  // ⌥ held (a paste event doesn't carry it: the keys before it do): the picture's own comment box opens on it, as ⌥-click opens one.
  let alt = false;
  // The board has the plain pointer, to pan and look; ⌥ held gives it the pin pointer (the page's, inherited) and a click
  // then comments (Leo, 21 Nov: "regular cursor to operate on boards opt to call comment").
  // A click on the board pins with the pin tool picked (C, the bar's pin), and with ⌥ held on the arrow: the other way round
  // it picks and moves frames (Leo, 26 Nov: "cant comment pin on board": the board pinned only on ⌥, which the pin tool turns
  // into "use", so with it picked nothing pinned at all).
  const pins = (altKey: boolean) => !boardWidget()?.pinning() === altKey;
  const setAlt = (v: boolean) => {
    const was = root.classList.contains('alt');
    if (root.classList.toggle('alt', pins((alt = v))) !== was) paint(); // (no green ring under the pin pointer)
  };
  on('keydown', (e: KeyboardEvent) => setAlt(e.altKey), true);
  on('keyup', (e: KeyboardEvent) => setAlt(e.altKey), true);
  on('blur', () => setAlt(false));
  on('pointermove', (e: PointerEvent) => {
    setAlt(e.altKey);
    last = inBox(e.clientX, e.clientY) ? { x: e.clientX, y: e.clientY } : null;
    // The frame under a mouse wears the ring (what a click picks), found by the point: the boxes are see-through.
    const h = hovers && e.pointerType === 'mouse' && !pts.size && last && mine(e) ? at(e) : '';
    if (h !== hover) {
      hover = h;
      paint();
    }
  }, true);
  root.addEventListener('pointerleave', () => hover && ((hover = ''), paint()), { signal });

  on('pointerdown', (e: PointerEvent) => {
    if (!mine(e) || ours(e)) return;
    if (zoomBox.classList.contains('open')) zoomBox.classList.remove('open');
    measure();
    theirs = false;
    // Only the primary button: the middle and side buttons pan with the pin or draw tool picked too (Leo, 4 Dec: "side mouse
    // buttons and wheel doesnt grab board anymore": with the pin tool on they went to the widget and nothing moved).
    if (e.pointerType !== 'touch' && e.button === 0 && !space && !pts.size && boardWidget() && (pins(e.altKey) || boardWidget()!.drawing?.())) {
      theirs = true; // a pin (pins(), above, or D, drawing), no Space: the widget's own click (a pin) and drag (an area, or ink)
      return;
    }
    eat(e);
    (document.activeElement as HTMLElement | null)?.blur?.();
    focused()?.blur?.();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    root.setPointerCapture?.(e.pointerId);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y);
      if (down) down.far = true; // a second finger: this was no tap
    } else {
      // A mouse or pen's primary button picks and moves (Space or another button: the hand); a finger pans.
      const plain = !coarse && e.pointerType !== 'touch' && e.button === 0 && !space;
      down = { x: e.clientX, y: e.clientY, id: at(e), far: false, at: performance.now(), t: e.timeStamp, hand: !plain, mid: e.pointerType !== 'touch' && [1, 3, 4].includes(e.button), shift: e.shiftKey };
      hand();
      clearTimeout(holdTimer);
      if (plain && down.id) {
        pressed = down.id; // a picture's name shows as the press starts
        paint();
      }
      if (e.pointerType === 'touch') {
        const d = down;
        holdTimer = window.setTimeout(() => {
          const w = boardWidget();
          if (down !== d || d.far || pts.size !== 1 || !w?.holding?.()) return;
          d.held = true; // the comment opens on the lift (below), as a page's hold does: opened now, the lift closed it
          navigator.vibrate?.(8);
        }, 400);
      }
    }
  }, true);
  on('pointermove', (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    eat(e);
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    if (pts.size === 2) {
      const o = [...pts.entries()].find(([id]) => id !== e.pointerId)![1];
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const d = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      const mid = { x: (e.clientX + o.x) / 2 - ox, y: (e.clientY + o.y) / 2 - oy };
      if (pinch) go(panBy(zoomAt(cam, mid.x, mid.y, cam.z * (d / pinch), boxes(), view), dx / 2, dy / 2));
      pinch = d;
      return;
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > (down.hand ? 6 : 4)) {
      down.far = true;
      clearTimeout(holdTimer);
    }
    if (down?.held) return; // the hold made a pin: the finger lifting off doesn't pan
    if (down?.far && down.hand) go(panBy(cam, dx, dy), true, true); // a finger or the hand: the board stops at its edge
    else if (down?.far) drag(down, e);
  }, true);
  // The box over the canvas (in the box's own px) while one is drawn.
  const marq = Object.assign(document.createElement('div'), { className: 'marq', hidden: true });
  marq.setAttribute('data-lab-off', '');
  root.append(marq);
  // A press that is no pan, gone 4 px: on a frame it moves the picked frames (that frame becomes the pick first, with Shift one
  // more), on the canvas it draws a box and the frames it touches are the pick (Shift: besides those picked already).
  const drag = (d: Down, e: PointerEvent) => {
    if (!d.mode) {
      d.mode = d.id ? 'move' : 'marq';
      if (d.mode === 'move') {
        if (!picks.has(d.id)) pickFrames(d.shift ? [...picks, d.id] : [d.id]);
        d.start = new Map([...picks].map((id) => [id, { x: find(id)!.f.x, y: find(id)!.f.y }]));
      } else {
        d.base = new Set(d.shift ? picks : []);
        marq.hidden = false;
      }
    }
    if (d.mode === 'move') {
      for (const [id, s] of d.start!) {
        const c = find(id);
        if (!c) continue;
        [c.f.x, c.f.y] = [Math.round(s.x + (e.clientX - d.x) / cam.z), Math.round(s.y + (e.clientY - d.y) / cam.z)]; // the camera's zoom: a screen px is 1/z of the board's
        Object.assign(c.box.style, { left: `${c.f.x}px`, top: `${c.f.y}px` });
      }
      whole = true; // the pins on them go with them
      draw();
      return;
    }
    const [l, t, r, b] = [Math.min(d.x, e.clientX) - ox, Math.min(d.y, e.clientY) - oy, Math.max(d.x, e.clientX) - ox, Math.max(d.y, e.clientY) - oy];
    Object.assign(marq.style, { left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${b - t}px` });
    const hit = cards.filter((c) => (c.f.x + cam.x) * cam.z <= r && (c.f.x + c.f.w + cam.x) * cam.z >= l && (c.f.y + cam.y) * cam.z <= b && (c.f.y + c.f.h + cam.y) * cam.z >= t);
    pickFrames([...d.base!, ...hit.map((c) => c.f.id)]);
  };
  // The drag ended: the box goes, moved frames are written (a cancel puts them back).
  const drop = (d: Down, cancel: boolean) => {
    marq.hidden = true;
    if (d.mode !== 'move') return;
    const to = [...d.start!].flatMap(([id]) => (find(id) ? [{ id, x: find(id)!.f.x, y: find(id)!.f.y }] : []));
    const from = [...d.start!].map(([id, s]) => ({ id, ...s }));
    if (cancel || to.every((p, i) => p.x === from[i].x && p.y === from[i].y)) {
      for (const [id, s] of d.start!) {
        const c = find(id);
        if (c) [c.f.x, c.f.y] = [s.x, s.y];
        if (c) Object.assign(c.box.style, { left: `${s.x}px`, top: `${s.y}px` });
      }
      whole = true;
      return draw();
    }
    kept = moved = true; // the person arranged it: the camera stays where it is (a refit moved the whole view under the pointer)
    void write(placed(to), { items: from, archived: false });
  };
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return;
    eat(e);
    pinch = 0;
    const d = down;
    clearTimeout(holdTimer);
    if (pts.size || !d) return;
    down = null;
    if (pressed) {
      pressed = '';
      paint();
    }
    hand();
    // Right after the page loads, the live frames keep the page busy: the finger's lift can be handled before the 400 ms
    // timer runs, and the first hold was taken for a tap (Leo, 19 Nov). The touch's own times decide it then.
    if (!d.held && !d.far && e.type === 'pointerup' && e.pointerType === 'touch' && e.timeStamp - d.t >= 400) {
      const w = boardWidget();
      if (w?.holding?.()) d.held = true;
    }
    if (d.held) {
      const w = boardWidget();
      // After the click the lift still sends (it takes the focus off the comment box that opens, and the box closes on that):
      // the comment is opened by that click (below), or after 150 ms if none comes.
      if (w && e.type === 'pointerup') {
        const open = () => ((afterClick = null), clearTimeout(late), signal.aborted || (w.hold || w.place)(d.x, d.y));
        late = window.setTimeout(open, 150);
        afterClick = () => setTimeout(open, 0);
      }
      return;
    }
    if (d.far && coarse && focus && e.type === 'pointerup' && Math.abs(e.clientX - d.x) > 48 && Math.abs(e.clientX - d.x) > 2 * Math.abs(e.clientY - d.y) ) return step(e.clientX < d.x ? 1 : -1); // a swipe on a phone: the next frame
    if (d.far && !d.hand) return drop(d, e.type === 'pointercancel'); // a box drawn, or frames moved
    if (d.far || e.type === 'pointercancel') return;
    const widget = boardWidget();
    // An open comment or the chat: this tap only closes it, as a click outside one does on a page (Leo, 19 Nov: "clicking
    // outside comment should work here same as on page", "same with chat"). A drag (a pan) is no tap and closes nothing.
    if (widget?.dismiss?.()) return;
    // A click picks the frame under it alone (none: lets go of all); with Shift it adds that frame or takes it off, and on the canvas leaves the rest.
    if (!d.hand) pickFrames(d.id ? (d.shift ? (picks.has(d.id) ? [...picks].filter((id) => id !== d.id) : [...picks, d.id]) : [d.id]) : d.shift ? picks : []);
    // A double tap or double click opens the frame's page.
    const again = performance.now() - tap.at < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 24;
    tap = { at: performance.now(), x: e.clientX, y: e.clientY };
    if (again && d.id) open(d.id);
  };
  on('pointerup', up, true);
  on('pointercancel', up, true);
  let afterClick: (() => void) | null = null; // what the click that follows a hold's lift opens
  on('click', (e: MouseEvent) => {
    const f = afterClick;
    afterClick = null;
    f?.();
    if (mine(e) && !theirs && !ours(e)) eat(e);
  }, true);
  on('dblclick', (e: MouseEvent) => mine(e) && eat(e), true);
  on('contextmenu', (e: MouseEvent) => mine(e) && e.preventDefault(), true);
  // A side button's lift is no browser back or forward while the board is open, over any of it: it pans (Leo, 26 Nov:
  // "mouse side buttons to pan board"). The lift's default is the browser's step, so the lift's is taken (Chrome, Firefox).
  for (const t of ['pointerup', 'mouseup']) on(t, (e: MouseEvent) => e.button > 2 && e.preventDefault(), true);
  // The middle button's press over the board starts no autoscroll (Windows and Linux browsers): it is the hand.
  on('mousedown', (e: MouseEvent) => e.button === 1 && mine(e) && e.preventDefault(), true);
  // A mouse or trackpad. Pinch on a trackpad arrives as a wheel with ctrlKey (Chrome, Firefox); ⌘ or Ctrl and a wheel zoom.
  // A wheel over a pin on the board is the board's too: it went to the page behind (Leo, 19 Nov: "scroll inside board
  // working weird").
  const overPin = (e: Event) => {
    const t = e.composedPath()[0];
    return t instanceof Element && Boolean(t.closest('.pin')) && inBox((e as WheelEvent).clientX, (e as WheelEvent).clientY);
  };
  // A pinch follows the fingers: Chrome and Firefox send it as ctrl + wheel with deltaY = -100 * ln(the fingers' scale),
  // so e^(-deltaY / 100) is that scale again, as Safari's gesture gives it below (it was four times that: a small pinch
  // shot to the most zoom). ⌘ + wheel is the same per px. One event never does more than a quarter.
  let wheelAt = -1e9;
  const wheel = (e: WheelEvent) => {
    const [x, y] = [e.clientX, e.clientY];
    e.preventDefault();
    e.stopImmediatePropagation();
    // Holding D, the board holds still: a drawing's strokes are where they were drawn on the screen, and a pan between two
    // of them put them apart from the frames they were on (issue 423).
    if (boardWidget()?.drawing?.()) return;
    const t = performance.now();
    if (t - wheelAt > 250) measure(); // where the box is, read once as a gesture starts, never per event
    wheelAt = t;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? view.h : 1; // lines (a mouse in Firefox), pages, px
    if (e.ctrlKey || e.metaKey) {
      const dy = Math.max(-24, Math.min(24, e.deltaY * unit));
      go(zoomAt(cam, x - ox, y - oy, cam.z * Math.exp(-dy * 0.01), boxes(), view));
    } else go(panBy(cam, -(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, e.shiftKey && !e.deltaX ? 0 : -e.deltaY * unit), true, true);
  };
  on('wheel', (e: WheelEvent) => (mine(e) || overPin(e)) && wheel(e), { passive: false, capture: true });
  // Safari's pinch.
  let g0 = 1;
  const pinch0 = (e: Event) => (e.preventDefault(), measure(), (g0 = cam.z));
  const pinchTo = (e: Event, x?: number, y?: number) => {
    e.preventDefault();
    go(zoomAt(cam, x === undefined ? view.w / 2 : x - ox, y === undefined ? view.h / 2 : y - oy, g0 * (e as unknown as { scale: number }).scale, boxes(), view));
  };
  on('gesturestart', (e: Event) => mine(e) && pinch0(e), true);
  on('gesturechange', (e: MouseEvent) => mine(e) && pinchTo(e, e.clientX, e.clientY), true);

  // ---------- keys (after the widget's own: an Esc it used is not ours) ----------
  const typing = (e: Event, buttons = true) => e.composedPath().some((n) => n instanceof HTMLElement && (n.isContentEditable || (buttons ? /^(INPUT|TEXTAREA|SELECT|BUTTON)$/ : /^(INPUT|TEXTAREA)$/).test(n.tagName) || n.hasAttribute('data-lab-comments')));
  const back = () => opts.back?.();
  // The next (1) or previous (-1) frame in board order, the camera on it.
  const step = (by: number) => {
    if (!cards.length) return;
    const c = cards[(cards.findIndex((o) => o.f.id === selected) + by + cards.length) % cards.length];
    selected = c.f.id;
    go(fitFrame(c.f, view));
    focus = true;
  };
  const press = (e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'> & { repeat?: boolean }): boolean => {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    if (e.shiftKey && digit === '1') go(fitAll(boxes(), view));
    else if (e.shiftKey && digit === '2') go(zoomAt(cam, view.w / 2, view.h / 2, 1, boxes(), view));
    else if (e.shiftKey && digit === '0') go(find(selected) ? fitFrame(find(selected)!.f, view) : fitAll(boxes(), view));
    else if (!e.shiftKey && (e.key === '+' || e.key === '=' || e.key === '-')) go(zoomAt(cam, view.w / 2, view.h / 2, cam.z * (e.key === '-' ? 0.8 : 1.25), boxes(), view));
    else if (e.shiftKey && e.code === 'KeyB' && opts.back) back();
    else if (e.key === 'Enter' && !e.shiftKey && (selected || picks.size === 1)) open(selected || [...picks][0]);
    else if (e.key === 'Tab' && cards.length) step(e.shiftKey ? -1 : 1);
    else if (e.key === 'Escape') {
      // Heard in the frame, which keeps an Esc its page used (a menu closing) to itself: this one is ours.
      // Mid-drag it cancels the drag: moved frames go back unsaved, a box being drawn goes and the pick is as before it.
      if (down?.mode) {
        const d = down;
        down = null;
        if (d.mode === 'marq') pickFrames([...d.base!]);
        drop(d, true);
        hand();
      } else if (picks.size) pickFrames([]);
      else if (opts.back && !coarse) back(); // an empty board's Esc goes back to the page, as ⇧B does
      else return false;
    } else return false;
    return true;
  };
  on('keydown', (e: KeyboardEvent) => {
    if (e.key === ' ' && !typing(e)) {
      e.preventDefault(); // the hand, not a scroll
      if (!space) {
        space = true;
        hand();
      }
      return;
    }
    if (e.defaultPrevented || typing(e)) return;
    if (press(e)) e.preventDefault();
  });
  on('keyup', (e: KeyboardEvent) => e.key === ' ' && space && ((space = false), hand()));
  on('blur', () => {
    if (!space) return;
    space = false;
    hand();
  });

  // ---------- what the frames and the widget see ----------
  // By the box as last measured (its size changing, a press, a gesture starting): asked for every pin in every frame.
  const inBox = (x: number, y: number) => x >= ox && x <= ox + view.w && y >= oy && y <= oy + view.h;
  // ---------- pictures: paste, drop, or "+ image" put one on the board as a frame (this computer's browser only) ----------
  const note = (t: string) => {
    const n = text('div', t, root);
    n.className = 'note';
    setTimeout(() => n.remove(), 3000);
  };
  // The board written back, with one change to its frames (patch: what a frame becomes, or nothing), one at a time, and read again
  // (a move, a frame or more taken off the board and ⌘Z). Taken off (archived: the file stays) and moved are the owner's (this
  // computer's browser, or a device with a pass). A frame drawn in the lab's rows stays in them unless it is put somewhere:
  // a move puts every frame where it is drawn now, so the ones that were not touched don't move to fill its place.
  // Gives whether it was written. A step that throws never stops the ones after it.
  let saving: Promise<unknown> = Promise.resolve();
  const write = (patch: (f: Frame) => Partial<Frame> | undefined, undo?: Undo) => {
    const run = saving.then(async () => {
      if (!latest || signal.aborted) return false;
      const frames = latest.frames.map((f) => {
        const p = patch(f);
        return { ...f, ...p, ...(!p && f.auto ? { x: undefined, y: undefined } : {}) };
      });
      const res = await fetch(api(), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...latest, frames }) }).catch(() => null);
      if (res?.ok) {
        if (undo) taken.push({ ...undo, at: Date.now() });
      } else note(res?.status === 409 ? 'The board changed meanwhile: look, then try again.' : "Only the board's owner can do that.");
      try {
        await load(); // the frames as they are now (a move that failed: put back)
      } catch (e) {
        console.warn('[lab] board', e);
      }
      return Boolean(res?.ok);
    });
    saving = run.catch(() => {});
    return run;
  };
  // Every frame as drawn, but the ones in at (their new places).
  const placed = (at: { id: string; x?: number; y?: number }[]) => (f: Frame): Partial<Frame> | undefined => {
    const to = at.find((p) => p.id === f.id);
    return f.state === 'archived' ? undefined : { x: f.x, y: f.y, ...to, auto: false };
  };  // Backspace or Delete with frames picked takes them all off, one ⌘Z puts them all back where they were; ⌘Z after a move puts those back.
  if (!coarse) {
    on('keydown', (e: KeyboardEvent) => {
      if (typing(e)) return;
      // Backspace on the board is never the browser's "back" (WebKit's can be): with nothing picked it does nothing at all.
      if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) e.preventDefault();
      const gone = (e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey && picks.size > 0;
      const back = (e.metaKey || e.ctrlKey) && !e.shiftKey && e.code === 'KeyZ' && taken.length > 0 && !e.defaultPrevented; // prevented: the widget took this ⌘Z for a newer pin or drawing
      if (!gone && !back) return;
      e.preventDefault();
      if (gone) {
        const ids = new Set(picks);
        const items = cards.filter((c) => ids.has(c.f.id)).map((c) => ({ id: c.f.id, ...(c.f.auto ? {} : { x: c.f.x, y: c.f.y }) })); // where each stood: an archived frame is listed without its place
        pickFrames([]);
        void write((f) => (ids.has(f.id) ? { state: 'archived' } : undefined), { items, archived: true });
        return;
      }
      // Taken off the list now (a second ⌘Z meanwhile is the one before), and back on it if the write fails (a 409): ⌘Z tries it again.
      const last = taken.pop()!;
      const keep = (ok: boolean) => ok || void taken.push(last);
      if (last.archived) {
        void write((f) => {
          const was = last.items.find((i) => i.id === f.id);
          return was && { state: 'live', x: was.x, y: was.y };
        }).then((ok) => (keep(ok), ok && pickFrames(last.items.map((i) => i.id)))); // …and picked again, as they were
      } else void write(placed(last.items)).then(keep);
    });
  }
  // One picture to the board at a world point (its centre; corner: its top left), a ghost there while it goes; the board is
  // read again as soon as it is there. Gives the frame as placed, or null.
  const put = async (file: Blob, wx: number, wy: number, pin = false, corner = false) => {
    const ghost = text('div', 'adding image…', world);
    Object.assign(ghost.style, { left: `${wx}px`, top: `${wy}px` }, corner ? { margin: '0' } : {});
    ghost.className = 'ghost';
    try {
      const out = await (await import(new URL('pics.js', import.meta.url).href) as typeof import('../widget/pics.ts')).send<{ frame: Frame }>(`?board=${encodeURIComponent(name)}${of ? `&page=${encodeURIComponent(of)}` : ''}&x=${Math.round(wx)}&y=${Math.round(wy)}${corner ? '&corner=1' : ''}`, file, 25 * 1024 * 1024, 2400);
      await load();
      const c = find(out.frame.id);
      const r = pin && c?.box.getBoundingClientRect();
      if (r) boardWidget()?.place(r.left + r.width / 2, r.top + r.height / 2);
      return out.frame;
    } catch (err) {
      note((err as Error).message);
      return null;
    } finally {
      ghost.remove();
    }
  };
  // Pictures one after another, the first centred where asked and each next one beside the one before, in the order given,
  // tops in line (Leo, 23 Nov: pasted pictures "pile up"). The first error stops it.
  const putAll = async (files: Blob[], at?: { x: number; y: number }, pin = false) => {
    if (!files.length) return; // (a dropped file that is no picture)
    measure();
    const [wx, wy] = at ? [(at.x - ox) / cam.z - cam.x, (at.y - oy) / cam.z - cam.y] : [view.w / 2 / cam.z - cam.x, view.h / 2 / cam.z - cam.y];
    let prev = await put(files[0], wx, wy, pin);
    for (const f of files.slice(1, 6)) {
      if (!prev) break;
      prev = await put(f, prev.x + prev.w + 80, prev.y, false, true);
    }
  };
  const pictures = (dt: DataTransfer | null) => [...(dt?.files || [])].filter((f) => f.type.startsWith('image/'));
  on('paste', (e: ClipboardEvent) => {
    if (typing(e, false)) return; // a text box has its own paste
    const got = pictures(e.clipboardData);
    if (!got.length) return; // a text paste stays untouched
    measure();
    if (!last) return; // the pointer was never on the board: the paste is the page's
    eat(e);
    void putAll(got, last || undefined, alt); // every picture pasted, not only the first (Leo, 23 Nov)
  }, true);
  const files = (e: DragEvent) => e.dataTransfer?.types.includes('Files');
  on('dragover', (e: DragEvent) => {
    if (!mine(e) || !files(e)) return;
    e.preventDefault();
    e.dataTransfer!.dropEffect = 'copy';
    root.classList.add('drop');
  }, true);
  on('dragleave', (e: DragEvent) => mine(e) && root.classList.remove('drop'), true);
  on('drop', (e: DragEvent) => {
    root.classList.remove('drop');
    if (!mine(e) || !files(e)) return;
    e.preventDefault();
    void putAll(pictures(e.dataTransfer), { x: e.clientX, y: e.clientY }, e.altKey);
  }, true);
  const pick = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  pick.addEventListener('change', () => {
    void putAll([...(pick.files || [])]);
    pick.value = '';
  });
  const add = Object.assign(document.createElement('button'), { type: 'button', className: 'zi', textContent: '+ image' });
  add.addEventListener('click', () => pick.click());
  zoomBox.append(add, pick);

  // Where a point of a picture's frame is on the picture itself: shares of the file's width and height (the picture sits in its
  // frame whole, centred, so a frame of another shape has bars the point may be on: held to the edge), and the file's name and size.
  const kx = (f: Frame) => (f.ow ? f.ow / f.w : 1); // stored px per drawn px (a phone draws every frame 390 wide)
  const ky = (f: Frame) => (f.oh ? f.oh / f.h : 1);
  const onPicture = (f: Frame, x: number, y: number) => {
    const k = Math.min(f.w / f.iw!, f.h / f.ih!);
    const [dw, dh] = [f.iw! * k, f.ih! * k];
    const share = (v: number) => Math.min(1, Math.max(0, v));
    return { file: f.file, nw: f.iw, nh: f.ih, imgX: share((x - (f.w - dw) / 2) / dw), imgY: share((y - (f.h - dh) / 2) / dh) };
  };
  // A pin on a page's frame keeps what it is on in that page (its element, words, section: what a page's own pin keeps): the
  // lab asks the page as the pin goes down (POST /_lab/api/shot, in the browser it takes the pictures with), and finds that
  // element again each time it takes the page's picture (its spots). Its px in the frame stay, for a page that no longer has it.
  // What a page's pin says of its element, taken onto a board pin (not its kind, its picture or its area: the board's own).
  const ON_PAGE = ['selector', 'x', 'y', 'docX', 'docY', 'width', 'height', 'element', 'eh', 'text', 'fp', 'quote', 'word', 'inside', 'section', 'block', 'shadow', 'component', 'source', 'looks', 'rules', 'box', 'chosen', 'state', 'cssText', 'gapAbove', 'gapBelow', 'gapN', 'gapOf', 'gapDy', 'sx', 'scheme', 'background', 'build'];
  type FramePin = { frame?: string; fx?: number; fy?: number; selector?: string; zw?: number };
  const asked = new Map<string, Promise<Record<string, unknown>>>(); // a new pin's point -> what it is on in its page
  const askKey = (a: FramePin) => `${a.frame},${a.fx},${a.fy}`;
  const onPage = (c: Card, x: number, y: number, key: string) => {
    const q = fetch('/_lab/api/shot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ src: c.s.src, w: c.s.ow || c.s.w, h: c.s.oh || c.s.h, x, y }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const a = d?.anchor as Record<string, unknown> | undefined;
        return a?.selector ? Object.fromEntries(ON_PAGE.filter((n) => a[n] !== undefined).map((n) => [n, a[n]])) : {};
      })
      .catch(() => ({}));
    asked.set(key, q);
    if (asked.size > 20) asked.delete(asked.keys().next().value!);
  };
  // Where a frame's pin is now in the frame as stored (fx, fy): on its element as the page's last picture found it, else as put.
  const inFrame = (c: Card | undefined, a: FramePin): [number, number] | null => {
    if (!c || a.fx === undefined) return null;
    const s = a.selector && !a.zw ? c.f.shot?.spots?.[`${a.fx},${a.fy},${a.selector}`] : null;
    if (!s) return [a.fx, a.fy || 0];
    const k = (c.s.ow || c.s.w) / c.f.shot!.w; // stored px per page px (1, unless the frame was made wider since)
    return [s[0] * k, s[1] * k];
  };
  const boardApi = {
    name,
    /** The widget's pins drawn by the board (a zoom: widget/pinghost.ts), or not (null); drawn now, in this frame. */
    ghost: (list: Ghost[] | null) => {
      ghosts = list;
      paintNow();
    },
    /** A board pin's size at zoom z (1: as on a page, 0: not shown): camera.ts pinScale. */
    pinScale,
    /** When the newest move or take-off ⌘Z would put back was made (0: none): one ⌘Z undoes only the newest thing, the board's or a pin's. */
    undoAt: () => taken.at(-1)?.at || 0,
    back,
    /** A key as if pressed on the board (tests). */
    key: (k: Parameters<typeof press>[0]) => press(k),
    /** A page's frame opened: its page, in this tab. */
    open,
    box: (id: string) => find(id)?.box || null, // a frame's box in the world: what the widget ties a board pin to
    size: (id: string) => { const c = find(id); return c ? { w: c.s.ow || c.s.w, h: c.s.oh || c.s.h, t: c.f.oh || c.f.h } : null; }, // its size in world px, read without laying the page out: h as stored (an area's shares), t as drawn (its whole page)
    /** A screen point is on this board (a page's view is less than the window). Its box read now: read as the view slid
     * in, it was still below the screen on a busy machine, and an ⌥-click on the board went to the page. */
    contains: (x: number, y: number) => (measure(), inBox(x, y)),
    // Where a point on the screen is on the board: the frame under it (else the nearest), by px from its top left, and the point.
    anchor: (sx: number, sy: number, page = false) => {
      measure();
      const [wx, wy] = [Math.round((sx - ox) / cam.z - cam.x), Math.round((sy - oy) / cam.z - cam.y)];
      const gap = (c: Card) => Math.hypot(Math.max(c.f.x - wx, 0, wx - c.f.x - c.f.w), Math.max(c.f.y - wy, 0, wy - c.f.y - c.f.h));
      const near = [...cards].reverse().sort((a, b) => gap(a) - gap(b))[0]; // (a picture over other frames is on top: the newer one wins a tie)
      const f = near?.f;
      // A point on a frame is its px of the frame as stored (the same on every device); a phone draws it at 390 wide, so it is scaled up
      // from there, and says it was laid out so (lay).
      const on = f && { frame: f.id, fx: Math.round((wx - f.x) * kx(f)), fy: Math.round((wy - f.y) * ky(f)) };
      // A pin (not an area's corners) on a page's frame: what it is on in the page too, asked for now and taken on as it is sent (settled).
      if (page && on && f.kind !== 'image' && latest?.shots && !gap(near)) onPage(near, on.fx, on.fy, askKey(on));
      return { kind: 'board', board: name, ...(on && { ...on, ...(f.ow && { lay: f.w }) }), ...(f?.kind === 'image' && onPicture(f, wx - f.x, wy - f.y)), bx: wx, by: wy, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: view.w, height: view.h };
    },
    /** A new pin's anchor with what it is on in its frame's page, once the lab has told (anchor(), above): a pin waits for it as it is sent. */
    settled: async <A extends FramePin>(a: A): Promise<A> => {
      const q = asked.get(askKey(a));
      return q ? { ...a, ...(await q) } : a;
    },
    // Where a board pin is, in page px (the pins' layer is the page's): with its frame, else at the point it was put.
    spot: (a: FramePin & { bx?: number; by?: number; zh?: number; docW?: number; docH?: number; pinX?: number; pinY?: number; imgX?: number; imgY?: number; imgX2?: number; imgY2?: number }): Spot => {
      const c = find(a.frame || '');
      const f = c?.f;
      // A pin on a picture holds to the picture where it sits in its frame (whole, centred: paintNow), not to the frame's box: a
      // phone draws a wide picture's frame 390 × 844, the picture a strip across its middle (Leo, 5 Dec: pins off on mobile).
      const pic = f?.kind === 'image' && f.iw && f.ih && a.imgX !== undefined ? (() => {
        const k = Math.min(f.w / f.iw!, f.h / f.ih!);
        return { x: (f.w - f.iw! * k) / 2, y: (f.h - f.ih! * k) / 2, w: f.iw! * k, h: f.ih! * k };
      })() : null;
      const p = inFrame(c, a);
      const [wx, wy] = f && pic ? [f.x + pic.x + a.imgX! * pic.w, f.y + pic.y + (a.imgY || 0) * pic.h] : f && p ? [f.x + p[0] / kx(f), f.y + p[1] / ky(f)] : [a.bx || 0, a.by || 0];
      const [sx, sy] = [ox + (wx + cam.x) * cam.z, oy + (wy + cam.y) * cam.z];
      // An area or a drawing on a frame: its box is its shares of the frame (as drawn, whatever the device), from its corner, and its
      // pin where the drag ended; on a picture, its shares of the picture.
      // One on the board itself (not within one frame): its size is in the board's px.
      const zone = pic && a.zw && a.imgX2 !== undefined ? { left: sx + scrollX, top: sy + scrollY, width: (a.imgX2 - a.imgX!) * pic.w * cam.z, height: ((a.imgY2 ?? a.imgY ?? 0) - (a.imgY || 0)) * pic.h * cam.z }
        : f && p && a.zw ? { left: sx + scrollX, top: sy + scrollY, width: a.zw * f.w * cam.z, height: (a.zh || 0) * c!.s.h * cam.z }
        : !a.frame && a.zw && a.docW ? { left: sx + scrollX, top: sy + scrollY, width: a.docW * cam.z, height: (a.docH || 0) * cam.z } : null;
      return { left: sx + scrollX + (zone && a.pinX ? zone.width : 0), top: sy + scrollY + (zone && a.pinY ? zone.height : 0), zone, ...((!inBox(sx, sy) || !shown || !pinScale(cam.z)) && { clipped: true }) }; // (far out, where pins are not shown: camera.ts pinScale)
    },
    camera: () => ({ ...cam }),
    /** A pin opened (a click on it, W, a pick in the list): the camera brings its spot into view, at the same zoom, when it is
     *  off the screen; zoomed out past where a page can be read, it flies in to its spot at READ (Leo, 6 Dec: "zoom in
     *  comments after click in readable zoom %"). A frame is drawn whole now, so a spot far down it is far down the board. */
    look: (a: { frame?: string; fx?: number; fy?: number; bx?: number; by?: number }) => {
      measure();
      const c = find(a.frame || '');
      const f = c?.f;
      const p = inFrame(c, a as FramePin); // where its element is now, as spot draws it (an edit may have moved it far)
      const [wx, wy] = f && p ? [f.x + p[0] / kx(f), f.y + p[1] / ky(f)] : [a.bx || 0, a.by || 0];
      const [sx, sy] = [(wx + cam.x) * cam.z, (wy + cam.y) * cam.z];
      if (cam.z < READ) fly(wx, wy, READ);
      else if (sx < 40 || sy < 60 || sx > view.w - 40 || sy > view.h - 60) go({ ...cam, x: view.w / 2 / cam.z - wx, y: view.h / 3 / cam.z - wy });
    },
    /** The camera glides by dy screen px (the keyboard is up: a draft pin comes above its sheet), past the board's edges if it must. */
    nudge: (dy: number) => {
      home ??= cam.y;
      glide(cam.y + dy / cam.z);
    },
    /** …and back to where it was before; done once it is there (at once when it never left). */
    nudgeBack: (done?: () => void) => {
      const to = home;
      if (to == null) return void (cancelAnimationFrame(nudging), done?.());
      glide(to, () => ((home = null), done?.()));
    },
    selected: () => selected,
    /** What the board draws now (tests, the bench): with what, and each frame's picture (its address) or its title card. */
    drawn: () => ({ gpu: gl?.kind || '', shown, frames: cards.map((c) => ({ id: c.f.id, pic: c.v || '', w: c.tex?.w || 0, h: c.tex?.h || 0, near: Boolean(c.near), fh: c.f.h, named: c.f.kind !== 'image' || picks.has(c.f.id) || c.f.id === pressed })) }),
  };
  // The box changed size (the window, or a page's view dragged smaller): everything fits again until the camera was moved.
  // While it changes (a view's edge being dragged) what is on the screen stays where it is: the camera goes with the
  // box's corner, nothing is fitted again, no frame is woken and the widget draws nothing but what the edge crosses.
  // Once it rests the board fits again (or is held to its edges, when the camera was moved), in one step (Leo, 19 Nov:
  // "when moving size of boards its sometimes flickering weirdly on some points": it fitted and drew all of it per step).
  // The camera's glide up or down (api.nudge), not one frame (Leo, 21 Nov: "scrolling position to pin can be smoother"). It
  // goes with a phone's keyboard and the comment's sheet, so it moves as they do: off at once and settling, about 0.3 s
  // (eased in and out over 0.42 s it started after them and was still going when they had stopped). The camera alone: the
  // widget moves the pins and the open box with it and draws nothing again (drawn again on each step, the box was made
  // anew and took the cursor every frame of the glide).
  // The camera's flight in to a pin opened far out (api.look): the zoom grows evenly (each step the same times bigger), and
  // the pin's spot goes from where it is on the screen to the middle, a third down (room for its comment under it), eased
  // out over ~0.4 s. A hand on the board (a wheel, a drag) stops it where it is.
  const READ = 0.75; // a page's words readable: its 13 px text about 10 px on the screen
  let flying = 0;
  const fly = (wx: number, wy: number, z1: number) => {
    cancelAnimationFrame(flying);
    const z0 = cam.z;
    const [s0x, s0y] = [(wx + cam.x) * z0, (wy + cam.y) * z0];
    const [s1x, s1y] = [view.w / 2, view.h / 3];
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
    const t0 = performance.now();
    let mine: Cam | null = null;
    const step = (now: number) => {
      if (signal.aborted || (mine && cam !== mine)) return; // (moved by something else since: that wins)
      const t = ms ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1;
      const e = 1 - (1 - t) ** 3;
      const z = z0 * (z1 / z0) ** e;
      go({ z, x: (s0x + (s1x - s0x) * e) / z - wx, y: (s0y + (s1y - s0y) * e) / z - wy });
      mine = cam;
      if (t < 1) flying = requestAnimationFrame(step);
    };
    step(t0);
  };
  const glide = (to: number, done?: () => void) => {
    const from = cam.y;
    cancelAnimationFrame(nudging);
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.min(380, 240 + Math.abs(to - from) * cam.z * 0.3);
    const t0 = performance.now();
    const step = (now: number) => {
      if (signal.aborted) return;
      const k = ms ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1; // (a frame's own time can be a little before t0: never backwards)
      go({ ...cam, y: from + (to - from) * (1 - (1 - k) ** 3) }, false, true, true);
      if (k < 1) return void (nudging = requestAnimationFrame(step));
      nudging = 0;
      done?.();
    };
    step(t0);
  };
  let sized = false;
  const ro = new ResizeObserver(() => {
    const [px, py, pv] = [ox, oy, view];
    measure();
    if (!sized || !cards.length) return void ((sized = true), go(moved ? cam : fitAll(boxes(), view), false));
    if (px === ox && py === oy && pv.w === view.w && pv.h === view.h) return; // already drawn at this size (resized(), below)
    // What is on the board stays where it is in the view, its zoom and place, as the view's edge moves (Leo, 21 Nov:
    // "closing/opening board drawer should not move zoom/position inside board").
    sizing = true;
    cancelAnimationFrame(drawFrame);
    camMoved = true;
    paintCam(); // now, before this frame is drawn (a frame later the frames would trail the edge by one step of the drag)
    moving();
  });
  ro.observe(root);
  // The board file changed (the agent added a frame, a person moved one elsewhere): read it again. The lab's state says so.
  let bver: number | undefined;
  let started = false;
  on('lab-state', (e: CustomEvent) => {
    if (typeof e.detail?.boards === 'number' && e.detail.boardNames?.includes?.(name) !== false && e.detail.boards !== bver) {
      const was = bver;
      bver = e.detail.boards;
      // The first state this page hears may already be a change (a tab that joins the lab's stream hears none until
      // one comes): it names this board then, and the board is read again.
      if (started && (was !== undefined || e.detail.boardNames?.includes?.(name))) load();
    }
  });
  load().then(() => (started = true));
  const destroy = () => {
    keepCam();
    ac.abort();
    ro.disconnect();
    cancelAnimationFrame(drawFrame);
    clearTimeout(tick);
    clearTimeout(still);
    clearTimeout(holdTimer);
    clearTimeout(late);
    afterClick = null;
    handLayer?.remove();
    for (const c of cards) release(c);
    for (const s of sprites.values()) gl?.drop(s.tex);
    sprites.clear();
    gl?.destroy();
    gl = null;
    worker?.terminate();
    root.replaceChildren();
  };
  return { api: boardApi, destroy };
}
