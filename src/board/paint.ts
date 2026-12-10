// The board drawn on its canvas (draw.ts: WebGPU, or 2D where there is none): the dots, each frame on the screen, the names
// and, while a zoom goes, the widget's pins. One part of a board (state.ts).
import { pinScale } from './camera.ts';
import { renderer, SAFARI } from './draw.ts';
import type { Item, RGBA, Tex } from './draw.ts';
import { label } from './state.ts';
import type { Card, Ctx, Frame, FramePin } from './state.ts';

const ago = (iso?: string) => {
  const s = iso ? (Date.now() - Date.parse(iso)) / 1000 : NaN;
  return !(s >= 0) ? '' : s < 60 ? 'edited just now' : s < 3600 ? `edited ${Math.floor(s / 60)}m ago` : s < 86400 ? `edited ${Math.floor(s / 3600)}h ago` : `edited ${Math.floor(s / 86400)}d ago`;
};
const FONT = 'system-ui,-apple-system,sans-serif';
// A frame's status dot, and what the key beside the zoom calls it. New: changed since you last looked (this browser).
const DOT = { new: '#2f6fed', pick: '#e8590c', built: '#1f7a4d' } as const;
const KEY = { new: 'new', pick: 'your pick', built: 'built, not live' } as const;
const SEE_MS = 1200; // on the screen this long, big enough to see: seen
const GRID = 32;
// The board's colours: near white, 1 px dots at a tenth of black (Leo, 19 Nov: "more whiter pls and smaller dots less
// visible"), and a hairline round each frame so a white page still has an edge on it; green round what a click picks
// (hover) and what is picked (Leo, 23 Nov: "just same as hover").
// (#f7f7f7, #1b1b1a, black and white at a tenth, white, #f6f5f1, black at .08, #1f7a4d: as shares of 255)
const C: Record<string, RGBA> = { bg: [0.969, 0.969, 0.969, 1], bgDark: [0.106, 0.106, 0.102, 1], dot: [0, 0, 0, 0.1], dotDark: [1, 1, 1, 0.1], page: [1, 1, 1, 1], card: [0.965, 0.961, 0.945, 1], edge: [0, 0, 0, 0.08], ring: [0.122, 0.478, 0.302, 1], band: [0, 0, 0, 0.025], join: [0, 0, 0, 0.28], mark: [1, 0.84, 0.1, 0.55], bandDark: [1, 1, 1, 0.03] };

// A worker's: words drawn as sprite() draws them, and handed back as premultiplied RGBA (as WebGPU's copy would make it).
const wordsJob = ({ data }: MessageEvent) => {
  const { key, lines, color, dpr, w, h, W, H } = data;
  try {
    const x = new OffscreenCanvas(W, H).getContext('2d')!;
    x.scale(dpr, dpr);
    x.fillStyle = color;
    x.textBaseline = 'middle';
    let y = 0;
    for (const l of lines) {
      x.font = l.font;
      x.fillText(l.t, 0, y + l.lh / 2);
      y += l.lh + (l.gap || 0);
    }
    const d = x.getImageData(0, 0, W, H).data;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      if (a === 255) continue;
      d[i - 3] = (d[i - 3] * a + 127) / 255;
      d[i - 2] = (d[i - 2] * a + 127) / 255;
      d[i - 1] = (d[i - 1] * a + 127) / 255;
    }
    (self as unknown as Worker).postMessage({ key, w, h, W, H, px: d.buffer }, [d.buffer]);
  } catch {
    (self as unknown as Worker).postMessage({ key });
  }
};

export function painter(b: Ctx) {
  // What is seen is drawn on the canvas, made once the renderer has started (WebGPU takes a moment to): the board is shown
  // only then (mount.ts reveal).
  const start = (kind: string | null) => renderer(kind, () => {
    // The GPU went away while drawing (a driver reset): the board goes on in 2D, every picture made again there.
    b.gl?.destroy();
    b.gl = null;
    for (const c of b.cards) Object.assign(c, { tex: undefined, at: 0, job: 0, strips: undefined });
    ghostTex.clear();
    sprites.clear();
    dots.clear();
    coming.clear();
    void start('2d');
  }).then((r) => {
    if (b.signal.aborted) return r.destroy();
    b.gl = r;
    b.root.prepend(r.canvas);
    b.wake();
    b.paint();
  });

  // A title card, while a page's picture is being taken (or on a computer with no browser to take it): what the frame is,
  // as plain text, no count of comments. Its lines, first in bold.
  const cardLines = (c: Card) => [c.s.label || c.s.src, ...(c.s.label ? [c.s.src] : []), ago(b.edited[c.s.src.replace(/\.html?$/i, '').replace(/\/$/, '') || '/'])].filter(Boolean);
  const ghostTex = new Map<HTMLCanvasElement, Tex>();

  // Words are drawn once into a small canvas at the screen's size (the canvas's own text) and kept as a picture: a frame's
  // name over it, a title card's lines. Kept by their words, font and colour; once there are many, the ones the last paint
  // did not draw go.
  type Sprite = { tex: Tex; w: number; h: number; used: number; gone?: boolean };
  type Line = { t: string; font: string; lh: number; gap?: number };
  const sprites = new Map<string, Sprite>();
  let paints = 0;
  // New words' pictures are made 3 ms' worth a paint at most: a zoom out cuts every frame's name to a new width, and making
  // them all in one frame (a canvas each, its text, its texture: Safari waits on its GPU for each) held frames up to 25 ms
  // on a 120 Hz screen's 8.3 (Leo, 9 Dec: "120fps smooth"). The rest are made in the frames after; meanwhile a frame's name
  // is the one it had, held to its width.
  let spent = 0;
  let owed = false;
  const measurer = document.createElement('canvas').getContext('2d');
  // Safari with WebGPU: the words are drawn in a worker and come back as pixels, the frame's name drawn meanwhile as it was.
  // Read back on the page, a name's pixels took 0.1 ms, and now and then 10 to 25 ms, which held a zoom out's frames on a
  // 120 Hz screen (Leo, 9 Dec: "120fps"). None where a page's rules forbid one: drawn here then.
  let worker: Worker | null | undefined;
  const coming = new Map<string, number>(); // asked of the worker: key → when (ms)
  let late = false; // a name this paint wanted is still being drawn
  const words = () => {
    if (b.gl?.kind !== 'webgpu') return null; // (2D draws them here)
    if (worker !== undefined) return worker;
    worker = null;
    if (!SAFARI || b.gl?.kind !== 'webgpu' || typeof OffscreenCanvas === 'undefined') return null;
    try {
      worker = new Worker(URL.createObjectURL(new Blob([`onmessage=${String(wordsJob)}`], { type: 'text/javascript' })));
    } catch {
      return null;
    }
    worker.onmessage = ({ data }) => {
      const asked = coming.get(data.key);
      coming.delete(data.key);
      if (!asked || b.gl?.kind !== 'webgpu' || b.signal.aborted || !data.px) return;
      sprites.set(data.key, { tex: b.gl.texture({ width: data.W, height: data.H, data: new Uint8Array(data.px) }), w: data.w, h: data.h, used: paints });
      b.paint();
    };
    worker.onerror = () => {
      worker?.terminate();
      worker = null; // (drawn here from now on)
      coming.clear();
      b.paint();
    };
    b.signal.addEventListener('abort', () => worker?.terminate());
    return worker;
  };
  const sprite = (lines: Line[], color: string): Sprite | null => {
    if (!b.gl || !measurer) return null;
    const dpr = devicePixelRatio || 1;
    const key = `${dpr} ${color} ${lines.map((l) => `${l.font}|${l.t}`).join('\n')}`;
    const had = sprites.get(key);
    if (had) return ((had.used = paints), had);
    if (performance.now() - (coming.get(key) ?? -1e9) < 2000) return ((late = true), null); // (asked; asked again if no answer came)
    if (spent > 3) return ((owed = true), null);
    const t0 = performance.now();
    let [w, h] = [1, 0];
    for (const l of lines) {
      measurer.font = l.font;
      w = Math.max(w, measurer.measureText(l.t).width);
      h += l.lh + (l.gap || 0);
    }
    w = Math.min(2048, Math.ceil(w) + 2);
    const [W, H] = [Math.ceil(w * dpr), Math.ceil(h * dpr)];
    const wk = words();
    if (wk) {
      coming.set(key, performance.now());
      wk.postMessage({ key, lines, color, dpr, w, h, W, H });
      spent += performance.now() - t0;
      return ((late = true), null);
    }
    const cv = Object.assign(document.createElement('canvas'), { width: W, height: H });
    // (kept in memory, not on the GPU: Safari handed a GPU canvas to WebGPU in 0.5 ms, and now and then 15; this one in 0.1)
    const x = cv.getContext('2d', { willReadFrequently: true });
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
    const s = { tex: b.gl.texture(cv), w, h, used: paints };
    sprites.set(key, s);
    spent += performance.now() - t0;
    return s;
  };
  // A title card's words: its name in bold, then the rest (as the card was: 22 px, then 14 px, 20 px in from its corner).
  const cardSprite = (c: Card) => {
    const [first, ...rest] = cardLines(c);
    return sprite([{ t: first, font: `600 22px ${FONT}`, lh: 33, gap: 6 }, ...rest.map((t) => ({ t, font: `14px ${FONT}`, lh: 21 }))], '#1d1d1b');
  };

  // A name in one line no wider than max px: cut with … (the cut kept by its width in steps of 8 px, so a zoom makes few).
  // The cut is kept by its words, font and width: zoomed out on a board of 400 named frames, each draw measured every name
  // again, and cut each one in a dozen measures (Leo, 9 Dec: "why this page lagging" at 9%).
  const cuts = new Map<string, string>();
  const title = (t: string, font: string, max: number) => {
    if (!measurer || !t) return null;
    const fit = Math.floor(max / 8) * 8 - 2;
    const key = `${font}|${fit}|${t}`;
    const kept = cuts.get(key);
    if (kept !== undefined) return kept ? sprite([{ t: kept, font, lh: 16 }], ink()) : null;
    if (spent > 3) return ((owed = true), null); // (measuring is part of making one)
    const t0 = performance.now();
    measurer.font = font;
    let cut = t;
    if (measurer.measureText(t).width > fit) {
      let [lo, hi] = [0, t.length];
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1;
        if (measurer.measureText(`${t.slice(0, m).trimEnd()}…`).width <= fit) lo = m;
        else hi = m - 1;
      }
      cut = lo ? `${t.slice(0, lo).trimEnd()}…` : '';
    }
    if (cuts.size > 4000) cuts.clear();
    cuts.set(key, cut);
    spent += performance.now() - t0;
    return cut ? sprite([{ t: cut, font, lh: 16 }], ink()) : null;
  };
  // The words ⌘F looks for, marked under a frame's name as it is shown (cut to its width): where each one starts and how wide.
  const spans = new Map<string, [number, number][]>();
  const marksIn = (t: string, font: string, max: number, ws: string[]) => {
    if (!measurer) return [];
    const fit = Math.floor(max / 8) * 8 - 2;
    const shown = cuts.get(`${font}|${fit}|${t}`) ?? t;
    const key = `${font}|${shown}|${ws.join(' ')}`;
    const had = spans.get(key);
    if (had) return had;
    measurer.font = font;
    const low = shown.toLowerCase();
    const out: [number, number][] = [];
    for (const w of ws) for (let i = low.indexOf(w); i >= 0 && w; i = low.indexOf(w, i + w.length)) out.push([measurer.measureText(shown.slice(0, i)).width, measurer.measureText(shown.slice(i, i + w.length)).width]);
    if (spans.size > 2000) spans.clear();
    spans.set(key, out);
    return out;
  };
  let paintedZ = 0;
  // The status dots' pictures, one a colour: drawn once, 4x, and shown 6 px.
  const dots = new Map<string, Tex>();
  const statusDot = (status: string) => {
    const had = dots.get(status);
    if (had || !b.gl) return had || null;
    const cv = Object.assign(document.createElement('canvas'), { width: 24, height: 24 });
    const x = cv.getContext('2d', { willReadFrequently: true });
    if (!x) return null;
    x.fillStyle = DOT[status as keyof typeof DOT];
    x.beginPath();
    x.arc(12, 12, 12, 0, Math.PI * 2);
    x.fill();
    const t = b.gl.texture(cv);
    dots.set(status, t);
    return t;
  };
  // New since you last looked (Leo, 10 Dec: "status on new screens that disappears"): a frame added or changed since this
  // browser last showed it carries a blue dot until it has been on the screen, big enough to see, for a moment. Kept in
  // this browser only (localStorage), never in the board: each person, guest or shared viewer has their own, and losing it
  // costs nothing but a dot shown again. The first visit marks what is there as seen: a board isn't all new.
  const seenKey = `lab-board-seen:${b.name}`;
  const ver = (f: Frame) => `${f.v ?? ''}|${f.file ?? ''}|${f.text?.length ?? ''}|${f.versions?.length ?? 0}`;
  let seen: Record<string, string> | null = null;
  try {
    seen = JSON.parse(localStorage.getItem(seenKey) as string);
  } catch {}
  const looking = new Map<string, number>(); // a new frame on the screen: since when
  let lookAgain: ReturnType<typeof setTimeout> | undefined;
  let seenSaved: ReturnType<typeof setTimeout> | undefined;
  const sawIt = (f: Frame) => {
    seen![f.id] = ver(f);
    clearTimeout(seenSaved);
    seenSaved = setTimeout(() => {
      try {
        localStorage.setItem(seenKey, JSON.stringify(seen));
      } catch {}
    }, 300);
  };
  // What the dots mean, beside the zoom, for the dots the board has (Leo, 10 Dec: the dots alone were confusing).
  let keyHas = '';
  const keyFor = (has: string) => {
    if (has === keyHas) return;
    keyHas = has;
    const zm = b.root.querySelector('.zm');
    let k = b.root.querySelector<HTMLElement>('.zm .key');
    if (!zm) return;
    if (!k) zm.append((k = Object.assign(document.createElement('span'), { className: 'key' })));
    k.replaceChildren(...(['new', 'pick', 'built'] as const).filter((t) => has.includes(t)).map((t) => {
      const i = Object.assign(document.createElement('span'), { textContent: KEY[t] });
      i.style.setProperty('--dot', DOT[t]);
      return i;
    }));
  };
  const named = new WeakMap<Card, Sprite>(); // each frame's name as last drawn
  const held = (s: Sprite) => !s.gone && ((s.used = paints), true);
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const ink = () => (dark.matches ? '#e9e8e4' : '#1d1d1b');
  dark.addEventListener('change', () => b.paint(), { signal: b.signal });
  // The board as it is now, in one draw: the dots, then each frame on the screen (its white page or title card, its picture,
  // its outline), then the names over them all.
  let tz = 0;
  const paintNow = () => {
    const gl = b.gl;
    if (!gl || b.signal.aborted) return;
    paints++;
    const { cam, picks } = b;
    const z = cam.z;
    // Mid-zoom a frame keeps the name it has, held to its width, and it is cut anew once the zoom stops: each cut is a new
    // picture of words, and Safari stopped up to 25 ms reading one back (Leo, 9 Dec: "120fps"). A name not drawn yet is made.
    const zooming = z !== paintedZ;
    // Far out a text frame's words are under 2 px: the page shows blank, its name over it, and nothing lays out the words.
    if (b.world.classList.contains('far') !== z < 0.14) b.world.classList.toggle('far', z < 0.14);
    // (its summary's size, 1 / zoom, written at rest: each write lays out every summary again)
    if (!zooming && tz !== z) b.world.style.setProperty('--tz', String(1 / (tz = z)));
    paintedZ = z;
    const d = dark.matches;
    const [W, H] = [b.view.w, b.view.h];
    const items: Item[] = [];
    const names: Item[] = [];
    const ring = b.hovers && !b.root.classList.contains('alt') && !b.root.classList.contains('grab') ? b.hover : '';
    spent = 0;
    owed = zooming; // (then painted once more, at rest)
    late = false;
    const at = new Map(b.cards.map((c) => [c.f.id, c.f]));
    const box = (fs: Frame[]) => [Math.min(...fs.map((f) => f.x)), Math.min(...fs.map((f) => f.y)), Math.max(...fs.map((f) => f.x + f.w)), Math.max(...fs.map((f) => f.y + f.h))].map((v, i) => (v + (i % 2 ? cam.y : cam.x)) * z);
    // A board of rows on a computer: a band behind each row, every other one tinted, so the areas read apart from far out
    // (Leo, 10 Dec: big boards). Its name is drawn with the frames' (below).
    // (each from halfway to the row above to halfway to the one below, so bands never lie over another row)
    const spans = (b.areas || []).map((r) => r.ids.map((id) => at.get(id)!).filter(Boolean)).map((fs) => (fs.length ? box(fs) : null));
    spans.forEach((s, i) => {
      if (i % 2 || !s) return;
      const [l, t, rt, bt] = s;
      const up = spans[i - 1] ? (t - spans[i - 1]![3]) / 2 : 40 + 60 * z;
      const down = spans[i + 1] ? (spans[i + 1]![1] - bt) / 2 : 60 * z;
      const p = Math.max(8, 60 * z);
      if (l - p < W && t - up < H && rt + p > 0 && bt + down > 0) items.push({ x: l - p, y: t - up, w: rt - l + p * 2, h: bt - t + up + down, fill: d ? C.bandDark : C.band });
    });
    // A proposal joined to the screen it changes: a thin line from that screen's right edge to the proposal's left one,
    // stepped where they are not level (Leo, 10 Dec).
    for (const c of b.cards) {
      const s = c.f.for && !c.f.option ? at.get(c.f.for) : null; // (an option's mock stands in its column: no line)
      if (!s) continue;
      const p = c.f;
      const [ax, ay] = [(s.x + s.w + cam.x) * z, (s.y + cam.y) * z + Math.min(40, (s.h * z) / 2)];
      const [bx, by] = [(p.x + cam.x) * z, (p.y + cam.y) * z + Math.min(40, (p.h * z) / 2)];
      const lw = 1.5;
      const col = picks.has(p.id) ? C.ring : C.join;
      const mx = (ax + bx) / 2;
      if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > W || Math.max(ay, by) < 0 || Math.min(ay, by) > H) continue;
      items.push({ x: Math.min(ax, mx), y: ay - lw / 2, w: Math.abs(mx - ax), h: lw, fill: col });
      if (Math.abs(by - ay) > 0.5) items.push({ x: mx - lw / 2, y: Math.min(ay, by), w: lw, h: Math.abs(by - ay), fill: col });
      items.push({ x: Math.min(mx, bx), y: by - lw / 2, w: Math.abs(bx - mx), h: lw, fill: col });
    }
    const rowNames = (b.areas || []).map((r) => `${r.name} · `);
    if (!seen && b.cards.length) {
      seen = {};
      for (const c of b.cards) sawIt(c.f);
    }
    const now = performance.now();
    let wait = Infinity;
    const isNew = (f: Frame) => Boolean(seen && !f.building && seen[f.id] !== ver(f));
    keyFor(['new', 'pick', 'built'].filter((t) => b.cards.some((c) => (t === 'new' ? isNew(c.f) && c.f.status !== 'pick' : c.f.status === t))).join(' '));
    for (const c of b.cards) {
      const f = c.f;
      const [x, y, w, h] = [(f.x + cam.x) * z, (f.y + cam.y) * z, f.w * z, f.h * z];
      const off = x > W || y - 24 > H || x + w < 0 || y + h < 0;
      // A text frame out of view skips its words altogether: none of them laid out or drawn while it is off the screen.
      if (f.kind === 'text' && c.box.classList.contains('off') !== off) c.box.classList.toggle('off', off);
      if (off) continue;
      const clip = [x, y, x + w, y + h] as const;
      const img = f.kind === 'image';
      const t = c.tex;
      const words = f.kind === 'text';
      const sharp = c.strips?.some((p) => p.tex);
      if (!img) items.push({ x, y, w, h, fill: t || words || sharp ? C.page : C.card });
      if ((t || c.vok) && img) {
        // whole and centred in its frame (onPicture, api.ts, reads a point of it so); a video playing in place of its poster (videos.ts)
        const [tw, th] = c.vok ? [f.iw || 1, f.ih || 1] : [t!.w, t!.h];
        const k = Math.min(w / tw, h / th);
        items.push({ x: x + (w - tw * k) / 2, y: y + (h - th * k) / 2, w: tw * k, h: th * k, ...(c.vok ? { vid: gl.kind === '2d' ? c.vcv : c.vid } : { tex: t }), clip });
      } else if (t || sharp) {
        if (t) items.push({ x, y, w, h: (w * t.h) / t.w, tex: t, clip }); // a page from its top, as wide as its frame
        // its sharp strips over it, each where it is in the page (pictures.ts), while it is shown big
        const s = f.shot;
        const tl = s?.tiles;
        const k = s ? w / s.w : 0;
        if (s && tl) c.strips?.forEach((p, n) => p.tex && items.push({ x, y: y + n * tl.sh * k, w, h: Math.min(tl.sh, s.h - n * tl.sh) * k, tex: p.tex, clip }));
      }
      else if (!img && !words) {
        const s = cardSprite(c);
        if (s) items.push({ x: x + 20, y: y + 20, w: s.w, h: s.h, tex: s.tex, clip });
      }
      items.push({ x: x - 1, y: y - 1, w: w + 2, h: h + 2, line: picks.has(f.id) || f.id === ring ? C.ring : C.edge, lw: 1 }); // (outside its edge, as an outline)
      // Every frame's name over it, 12 px on the screen at any zoom (Leo, 8 Dec: "need to show title"), cut with … to the frame's
      // width, and none once the frame is under 40 px. A picture with no label of its own shows its file's name only once
      // pressed or picked (Leo, 23 Nov: "dont show picture names files always"); no size (Leo, 26 Nov).
      // Its status, a dot in front of its name that keeps its size at any zoom (none: the app as it is today): there with
      // no name too, far out, where it is what tells a frame that needs someone from the rest (Leo, 10 Dec).
      if ((w < 40) !== Boolean(c.small)) c.box.classList.toggle('small', (c.small = w < 40)); // (its version flip goes with its name)
      // (a pick waits on someone: it wins; a screen being built isn't new yet)
      const fresh = isNew(f);
      if (fresh && w >= 120 && x >= -w / 2 && x + w / 2 <= W && y >= -h / 2 && y + h / 2 <= H) {
        const since = looking.get(f.id) ?? looking.set(f.id, now).get(f.id)!;
        if (now - since >= SEE_MS) sawIt(f);
        else wait = Math.min(wait, SEE_MS - (now - since));
      } else looking.delete(f.id);
      const kind = f.status === 'pick' ? 'pick' : isNew(f) ? 'new' : f.status === 'built' ? 'built' : '';
      const mark = kind ? statusDot(kind) : null;
      const nx = mark ? x + 10 : x;
      if (mark && w >= 6) names.push({ x, y: w >= 40 ? y - 4 - 11 : y - 9, w: 6, h: 6, tex: mark }); // (beside its name; with none, close over its frame so it reads as that frame's, not the row's above)
      if (w >= 40 && (!img || f.label || picks.has(f.id) || f.id === b.pressed)) {
        const had = named.get(c);
        // (in a row of its own name, the name without it: "Home · Loaded" is "Loaded" in row Home)
        const full = b.renamed?.get(f.id) ?? (label(c.s) || '');
        const pre = rowNames.find((n) => full.startsWith(n));
        const s = zooming && had && !had.gone ? null : title(pre ? full.slice(pre.length) : full, `12px ${FONT}`, w - (nx - x));
        const was = s || (owed || late ? had : undefined); // (not made yet: the one it had, no wider than the frame)
        if (s) named.set(c, s);
        const m = b.marks;
        if (was && m?.hits.has(f.id)) for (const [mx, mw] of marksIn(pre ? full.slice(pre.length) : full, `12px ${FONT}`, w - (nx - x), m.words)) if (mx < w - (nx - x)) names.push({ x: nx + mx - 1, y: y - 4 - was.h, w: Math.min(mw + 2, w - (nx - x) - mx), h: was.h, fill: C.mark });
        if (was && (s || held(was))) names.push({ x: nx, y: y - 4 - was.h, w: was.w, h: was.h, tex: was.tex, alpha: 0.75, ...(!s && { clip: [nx, -1e9, x + w, 1e9] as const }) });
      }
    }
    // A new frame being looked at loses its dot once it has been seen long enough: paint again then.
    if (wait < Infinity && !lookAgain) lookAgain = setTimeout(() => ((lookAgain = undefined), b.paint()), wait + 20);
    // A phone's rows (rows.ts), and a computer's of a board of rows: each one's name over it, bold, held at the left edge
    // while the row is scrolled sideways.
    let below = -1e9; // the row above's bottom: far out, a name that would lie over it is not drawn
    for (const r of b.rows || b.areas || []) {
      const fs = r.ids.map((id) => at.get(id)!).filter(Boolean);
      if (!r.name || !fs.length) continue;
      const [l, t, rt, bt] = box(fs);
      const s = t - 60 < H && bt > 0 && l < W && rt > 0 ? title(r.name, `600 13px ${FONT}`, W - 16) : null;
      const ok = s && t - 24 - s.h >= below;
      below = bt;
      if (ok) names.push({ x: Math.min(Math.max(l, 8), rt - s.w), y: t - 24 - s.h, w: s.w, h: s.h, tex: s.tex, alpha: 0.9 });
      // Far out on a computer, no room over the row: its name to its left, so every area can still be found.
      else if (s && !b.rows && l - 16 - s.w > 0) names.push({ x: l - 16 - s.w, y: t + Math.max(0, (bt - t - s.h) / 2), w: s.w, h: s.h, tex: s.tex, alpha: 0.9 });
    }
    // The widget's pins, drawn here while a zoom goes (widget/pinghost.ts), over everything as the page has them: each at its spot, scaled from its own corner as the page scales it.
    // (each its own size at this zoom: smaller far out, none when the frames are smaller than a pin)
    const pk = pinScale(z);
    for (const g of pk ? b.ghosts || [] : []) {
      const p = b.spot(g.a as FramePin);
      if (p.clipped) continue;
      const gk = g.k * pk;
      const [bx, by] = [p.left - scrollX - b.ox + g.dx + g.ox * (1 - gk), p.top - scrollY - b.oy + g.dy + g.oy * (1 - gk)];
      let t = ghostTex.get(g.s);
      if (!t) ghostTex.set(g.s, (t = gl.texture(g.s)));
      names.push({ x: bx - g.pad * gk, y: by - g.pad * gk, w: (g.w + g.pad * 2) * gk, h: (g.h + g.pad * 2) * gk, tex: t, alpha: g.alpha });
    }
    // The dots fade out below a third of the zoom, where they would run together: all there from 35 %, gone at 20 %.
    const fade = Math.max(0, Math.min(1, (z - 0.2) / 0.15));
    const dot = d ? C.dotDark : C.dot;
    gl.draw({ w: W, h: H, dpr: devicePixelRatio || 1, bg: d ? C.bgDark : C.bg, ...(fade > 0 && { dots: { x: cam.x, y: cam.y, z, grid: GRID, color: [dot[0], dot[1], dot[2], dot[3] * fade] as const } }), items: [...items, ...names] });
    if (owed) b.paint(); // the names not made yet: in the next frame
    if (sprites.size > 300) {
      for (const [k, s] of sprites) {
        if (s.used === paints) continue;
        s.gone = true;
        gl.drop(s.tex);
        sprites.delete(k);
      }
    }
  };
  // destroy(): the words' pictures let go of.
  const stop = () => {
    for (const s of sprites.values()) {
      s.gone = true;
      b.gl?.drop(s.tex);
    }
    sprites.clear();
    dots.clear();
  };
  return { start, paintNow, stop };
}
