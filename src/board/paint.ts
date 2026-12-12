// The board drawn on its canvas (draw.ts: WebGPU, or 2D where there is none): the dots, each frame on the screen, the names
// and, while a zoom goes, the widget's pins. One part of a board (state.ts).
import { pinScale } from './camera.ts';
import { renderer } from '../gpu/draw.ts';
import { atlas, type Line, type Run } from './glyphs.ts';
import type { Item, RGBA, Tex } from '../gpu/draw.ts';
import { inkScene } from './ink.ts';
import { tiler } from './tiles.ts';
import { shapesAt } from './pictures.ts';
import { label } from './state.ts';
import type { Card, Ctx, Frame, FramePin } from './state.ts';

const ago = (iso?: string) => {
  const s = iso ? (Date.now() - Date.parse(iso)) / 1000 : NaN;
  return !(s >= 0) ? '' : s < 60 ? 'edited just now' : s < 3600 ? `edited ${Math.floor(s / 60)}m ago` : s < 86400 ? `edited ${Math.floor(s / 3600)}h ago` : `edited ${Math.floor(s / 86400)}d ago`;
};
const FONT = 'system-ui,-apple-system,sans-serif';
const GRID = 32;
// The board's colours: near white, 1 px dots at a tenth of black (Leo, 19 Nov: "more whiter pls and smaller dots less
// visible"), and a hairline round each frame so a white page still has an edge on it; green round what a click picks
// (hover) and what is picked (Leo, 23 Nov: "just same as hover").
// (#f7f7f7, #1b1b1a, black and white at a tenth, white, #f6f5f1, black at .08, #1f7a4d: as shares of 255)
const C: Record<string, RGBA> = { bg: [0.969, 0.969, 0.969, 1], bgDark: [0.106, 0.106, 0.102, 1], dot: [0, 0, 0, 0.1], dotDark: [1, 1, 1, 0.1], page: [1, 1, 1, 1], card: [0.965, 0.961, 0.945, 1], edge: [0, 0, 0, 0.08], ring: [0.122, 0.478, 0.302, 1], band: [0, 0, 0, 0.025], join: [0, 0, 0, 0.28], mark: [1, 0.84, 0.1, 0.55], bandDark: [1, 1, 1, 0.03] };

export function painter(b: Ctx) {
  // What is seen is drawn on the canvas, made once the renderer has started (WebGPU takes a moment to): the board is shown
  // only then (mount.ts reveal).
  const start = (kind: string | null) => renderer(kind, () => {
    // The GPU went away while drawing (a driver reset): the board goes on in 2D, every picture made again there.
    b.gl?.destroy();
    b.gl = null;
    for (const c of b.cards) Object.assign(c, { tex: undefined, at: 0, job: 0, strips: undefined });
    ghostTex.clear();
    inked.inks = [];
    sprites.clear();
    letters?.drop();
    letters = null;
    void start('2d');
    dispatchEvent(new CustomEvent('lab-board-moved')); // (the page draws its drawings' lines again: boardcam.ts syncInk)
  }).then((r) => {
    if (b.signal.aborted) return r.destroy();
    b.gl = r;
    letters = r.area && r.write ? atlas(r as Parameters<typeof atlas>[0]) : null;
    b.root.prepend(r.canvas);
    if (r.ink) dispatchEvent(new CustomEvent('lab-board-moved')); // (now the board can draw the drawings: boardcam.ts syncInk)
    b.wake();
    b.paint();
  });

  // A title card, while a page's picture is being taken (or on a computer with no browser to take it): what the frame is,
  // as plain text, no count of comments. Its lines, first in bold.
  const cardLines = (c: Card) => [c.s.label || c.s.src, ...(c.s.label ? [c.s.src] : []), ago(b.edited[c.s.src.replace(/\.html?$/i, '').replace(/\/$/, '') || '/'])].filter(Boolean);
  const ghostTex = new Map<HTMLCanvasElement, Tex>();
  const inked = { inks: [] as unknown[] }; // the drawings whose lines the renderer holds now (ink.ts)

  // Words are drawn once into a small canvas at the screen's size (the canvas's own text) and kept as a picture: a frame's
  // name over it, a title card's lines. Kept by their words, font and colour; once there are many, the ones the last paint
  // did not draw go.
  // (run: on WebGPU, its letters in the atlas, glyphs.ts; its tex is the atlas, shared: never dropped with it)
  type Sprite = { tex: Tex; w: number; h: number; used: number; gone?: boolean; run?: Run };
  let letters: ReturnType<typeof atlas> | null = null;
  const sprites = new Map<string, Sprite>();
  let paints = 0;
  // New words' pictures are made 3 ms' worth a paint at most: a zoom out cuts every frame's name to a new width, and making
  // them all in one frame (a canvas each, its text, its texture: Safari waits on its GPU for each) held frames up to 25 ms
  // on a 120 Hz screen's 8.3 (Leo, 9 Dec: "120fps smooth"). The rest are made in the frames after; meanwhile a frame's name
  // is the one it had, held to its width.
  let spent = 0;
  let owed = false;
  const measurer = document.createElement('canvas').getContext('2d');
  const sprite = (lines: Line[], color: string): Sprite | null => {
    if (!b.gl || !measurer) return null;
    const dpr = devicePixelRatio || 1;
    const key = `${dpr} ${color} ${lines.map((l) => `${l.font}|${l.t}`).join('\n')}`;
    const had = sprites.get(key);
    if (had) return ((had.used = paints), had);
    if (letters) {
      const run = letters.run(lines, color);
      if (!run) return ((owed = true), null); // (the atlas filled: cleared, made again in the next paint)
      const s = { tex: run.tex, w: run.w, h: run.h, used: paints, run };
      sprites.set(key, s);
      return s;
    }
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
  // world: cut as an element laid out at that font and width is (an option's title, mount.ts .oc: the system face is wider
  // at a few px than scaled down from its own size, so measured on the screen it was cut sooner than the element).
  const title = (t: string, font: string, max: number, lh = 16, world?: { font: string; max: number }) => {
    if (!measurer || !t) return null;
    const fit = world ? Math.floor(world.max) : Math.floor(max / 8) * 8 - 2;
    const key = `${font}|${world?.font}|${fit}|${t}`;
    const kept = cuts.get(key);
    if (kept !== undefined) return kept ? sprite([{ t: kept, font, lh }], ink()) : null;
    if (spent > 3) return ((owed = true), null); // (measuring is part of making one)
    const t0 = performance.now();
    measurer.font = world?.font ?? font;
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
    return cut ? sprite([{ t: cut, font, lh }], ink()) : null;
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
  const named = new WeakMap<Card, Sprite>(); // each frame's name as last drawn
  const CAP_REST = 200; // ms with no zoom before the options' titles are elements again
  let zoomedAt = -1e9;
  let capRest: ReturnType<typeof setTimeout> | undefined;
  // Words cut to lines no wider than max (at most two, the last with …), by the canvas's own measure; kept.
  const wraps = new Map<string, string[]>();
  const wrap = (t: string, font: string, max: number, most: number) => {
    const key = `${font}|${Math.round(max)}|${most}|${t}`;
    let out = wraps.get(key);
    if (out || !measurer) return out || [];
    measurer.font = font;
    out = [];
    let line = '';
    for (const w of t.split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (!line || measurer.measureText(next).width <= max) line = next;
      else if (out.length === most - 1) break;
      else [out, line] = [[...out, line], w];
    }
    if (line) out.push(line);
    const all = out.join(' ').length < t.trim().length;
    if (all && out.length) {
      let l = out[out.length - 1];
      while (l && measurer.measureText(`${l}…`).width > max) l = l.slice(0, -1);
      out[out.length - 1] = `${l.trimEnd()}…`;
    }
    if (wraps.size > 2000) wraps.clear();
    wraps.set(key, out);
    return out;
  };
  // One option's title over its column (mount.ts .oc at rest: its number, then its title, 13 px on the screen or 18 world px
  // if bigger, 22 px over the column; then two lines of its words at 15 world px). Sizes in whole px: few letter sizes.
  const caption = (c: Card, to: Item[], dk: boolean) => {
    const { cam } = b;
    const z = cam.z;
    const f = c.f;
    const [x, top, w] = [(f.x + cam.x) * z, (f.y + cam.y) * z, f.w * z];
    if (x > b.view.w || x + w < 0 || top < -400 || top > b.view.h + 400) return;
    const cap = c.cap!;
    const ink = dk ? '#ecece9' : '#1d1d1b';
    const T = Math.max(1, Math.round(Math.max(18 * z, 13)));
    const D = Math.round(30 * z) / 2; // (in half px: few sizes, near the element's)
    const lines = D >= 3 && cap.desc ? wrap(cap.desc, `15px ${FONT}`, f.w, 2) : []; // (wrapped as the element is, at its own 15 world px)
    let y = top - 22 - lines.length * D * 1.4;
    const head = `600 ${T}px ${FONT}`;
    const num = sprite([{ t: String(cap.n), font: `500 ${T}px ${FONT}`, lh: Math.round(T * 1.3) }], cap.rec ? '#d4a500' : ink);
    const nw = num ? num.w - 2 + 8 * z : 0; // (its number, then 8 world px)
    const TW = Math.max(18, 13 / z); // (the element's size, in world px)
    const numW = measurer ? ((measurer.font = `500 ${TW}px ${FONT}`), measurer.measureText(String(cap.n)).width) : 0;
    const tt = title(cap.title, head, w - nw, Math.round(T * 1.3), { font: `600 ${TW}px ${FONT}`, max: f.w - numW - 8 });
    y -= Math.round(T * 1.3) + 4 * z;
    if (num) put(to, num, x, y, { alpha: cap.rec ? 1 : 0.45 });
    if (tt) put(to, tt, x + nw, y);
    y += Math.round(T * 1.3) + 4 * z;
    for (const l of lines) {
      const s = sprite([{ t: l, font: `${D}px ${FONT}`, lh: D * 1.4 }], ink);
      if (s) put(to, s, x, y, { alpha: 0.7 });
      y += D * 1.4;
    }
  };
  // A frame at x, y, w × h on the screen (or in a tile: tiles.ts, no words): its white page or title card, its picture, its
  // outline (outside its edge).
  const body = (c: Card, x: number, y: number, w: number, h: number, items: Item[], line: RGBA, words = false) => {
    const f = c.f;
    const clip = [x, y, x + w, y + h] as const;
    const img = f.kind === 'image';
    const t = c.tex;
    const sharp = c.strips?.some((p) => p.tex);
    // A page's frame waiting for its first picture is a plain page (its 1 px edge below), not a card of words (Leo, 11 Dec:
    // "remove that green thing on loading").
    const pageWait = !img && !t && !sharp && !f.building && !f.video && !/\.md$/i.test(f.src || '');
    // Its shapes (pictures.ts shapesOf), drawn by the GPU at any zoom; on the screen only (words), not into a tile.
    const shp = words ? c.shp : undefined;
    // A page whose shapes are on their way (a frame just added): nothing yet, not the card with its name for the few ms
    // until they come (Leo, 11 Dec: frames "blinked" empty as they arrived).
    const coming = !shp && !t && !sharp && !img && Boolean(c.shpBusy) && !c.shpV;
    // (demo) its page's white only under a picture or shapes: a frame whose picture is on its way (zoomed to, or back from
    // far off) is its outline on the board, never a white sheet first (Leo, 11 Dec: "also white boards on zoom in out")
    // (not under shapes: they paint their own page, and a white sheet under them showed as a white hairline at their edge
    // at some zooms, Leo 11 Dec "weird white line on diff zooms")
    if (!img && !coming && (t || sharp)) items.push({ x, y, w, h, fill: C.page });
    else if (!img && !coming && !pageWait && !shp) items.push({ x, y, w, h, fill: C.card });
    if (shp && !img) {
      // its animations (pictures.ts shapesAt): the shapes as they are now, and another paint next frame
      if (c.shpAnim && c.shpData && b.gl?.updateShapes) {
        b.gl.updateShapes(shp, shapesAt(c.shpData, c.shpAnim, performance.now() - (c.shpT0 || 0)));
        owed = true;
      }
      const k = w / f.w; // its words over its shapes, each run where it is in the frame
      // (its words' own animations: each moved and faded as they say now)
      const wa = c.wordsAt ? shapesAt(c.wordsAt.base, c.wordsAt.anim, performance.now() - (c.shpT0 || 0)) : null;
      if (wa) owed = true;
      // (a picture the browser drew in among the shapes: the shapes before it, it, then the rest over it)
      const runs = c.words?.items || [];
      let from = 0;
      const among = runs.map((r, i) => [r, i] as const).filter(([r]) => r.z != null).sort((p, q) => p[0].z! - q[0].z!);
      const word = (r: (typeof runs)[number], i: number) => {
        const [dx, dy, a] = wa ? [wa[i * 3], wa[i * 3 + 1], wa[i * 3 + 2]] : [0, 0, 1];
        // (a run in a clipped group: cut to that box too, a rect on the screen)
        const rc = r.cl && clip ? ([Math.max(clip[0], x + r.cl[0] * k), Math.max(clip[1], y + r.cl[1] * k), Math.min(clip[2], x + (r.cl[0] + r.cl[2]) * k), Math.min(clip[3], y + (r.cl[1] + r.cl[3]) * k)] as const) : clip;
        if (a > 0.003) items.push({ x: x + (r.x + dx) * k, y: y + (r.y + dy) * k, w: r.w * k, h: r.h * k, tex: c.words!.tex, uv: r.uv, clip: rc, ...(r.sdf ? { sdf: r.sdf } : {}), ...(a < 1 ? { alpha: a } : {}) });
      };
      for (const [r, i] of among) {
        if (r.z! > from) items.push({ x, y, w, h, shp, sk: k, clip, shFrom: from, shN: r.z! - from });
        from = Math.max(from, r.z!);
        word(r, i);
      }
      items.push({ x, y, w, h, shp, sk: k, clip, shFrom: from });
      runs.forEach((r, i) => r.z == null && word(r, i));
      return void items.push({ x: x - 1, y: y - 1, w: w + 2, h: h + 2, line, lw: 1 });
    }
    if ((t || c.vok) && img) {
      // whole and centred in its frame (onPicture, api.ts, reads a point of it so); a video playing in place of its poster (videos.ts)
      const [tw, th] = c.vok ? [f.iw || 1, f.ih || 1] : [t!.w, t!.h];
      const k = Math.min(w / tw, h / th);
      items.push({ x: x + (w - tw * k) / 2, y: y + (h - th * k) / 2, w: tw * k, h: th * k, ...(c.vok ? { vid: b.gl?.kind === '2d' ? c.vcv : c.vid } : { tex: t }), clip });
    } else if (t || sharp) {
      if (t) items.push({ x, y, w, h: (w * t.h) / t.w, tex: t, clip }); // a page from its top, as wide as its frame
      // its sharp strips over it, each where it is in the page (pictures.ts), while it is shown big
      const s = f.shot;
      const tl = s?.tiles;
      const k = s ? w / s.w : 0;
      if (s && tl) c.strips?.forEach((p, n) => p.tex && items.push({ x, y: y + n * tl.sh * k, w, h: Math.min(tl.sh, s.h - n * tl.sh) * k, tex: p.tex, clip }));
    } else if (tiles.under(c, x, y, w, h, items)) {
      // (not there yet: from a tile)
    } else if (!img && words && !pageWait && !coming) {
      const s = cardSprite(c);
      if (s) put(items, s, x + 20, y + 20, { clip });
    }
    items.push({ x: x - 1, y: y - 1, w: w + 2, h: h + 2, line, lw: 1 });
  };
  const tiles = tiler(b, body);
  const kept: { of: unknown; laid: number; at: Map<string, Frame>; fors: Card[] } = { of: null, laid: -1, at: new Map(), fors: [] };
  // Words at x, y: one picture, or its letters from the atlas.
  const put = (to: Item[], s: Sprite, x: number, y: number, extra: Partial<Item> = {}) => (s.run ? letters!.items(s.run, x, y, extra, to) : to.push({ x, y, w: s.w, h: s.h, tex: s.tex, ...extra }));
  const held = (s: Sprite) => !s.gone && ((s.used = paints), true);
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const ink = () => (dark.matches ? '#e9e8e4' : '#1d1d1b');
  dark.addEventListener('change', () => b.paint(), { signal: b.signal });
  // The board as it is now, in one draw: the dots, then each frame on the screen (its white page or title card, its picture,
  // its outline), then the names over them all.
  const paintNow = () => {
    const gl = b.gl;
    if (!gl || b.signal.aborted) return;
    paints++;
    const { cam, picks } = b;
    const z = cam.z;
    // Mid-zoom a frame keeps the name it has, held to its width, and it is cut anew once the zoom stops: each cut is a new
    // picture of words, and Safari stopped up to 25 ms reading one back (Leo, 9 Dec: "120fps"). A name not drawn yet is made.
    const zooming = z !== paintedZ;
    // Far out an option's title over its column is under 2 px: it goes, the screens' names say enough.
    if (b.world.classList.contains('far') !== z < 0.14) b.world.classList.toggle('far', z < 0.14);
    // Heat tints (changed.ts) once the frames' words are under 5 px (half of READ, move.ts): too small to read.
    b.world.classList.toggle('heat', z < 0.375);
    paintedZ = z;
    const d = dark.matches;
    const [W, H] = [b.view.w, b.view.h];
    const items: Item[] = [];
    const names: Item[] = [];
    const ring = b.hovers && !b.root.classList.contains('alt') && !b.root.classList.contains('grab') ? b.hover : '';
    spent = 0;
    owed = zooming; // (then painted once more, at rest)
    // (what is the same till the frames change, kept: each was a pass over all of them on every frame)
    if (kept.of !== b.cards || kept.laid !== b.laid) {
      kept.of = b.cards;
      kept.laid = b.laid;
      kept.at = new Map(b.cards.map((c) => [c.f.id, c.f]));
      kept.fors = b.cards.filter((c) => c.f.for && !c.f.option);
    }
    const at = kept.at;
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
    for (const c of kept.fors) {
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
    // The frames on the screen (and a little over it: names), found by grid.ts; far out with many, most of them drawn from
    // tiles (tiles.ts), the rest one by one.
    const seen = b.inRect(-cam.x, -cam.y, -cam.x + W / z, -cam.y + (H + 24) / z);
    const live = tiles.draw(items, seen, C.edge);
    for (const c of seen) {
      const f = c.f;
      const [x, y, w, h] = [(f.x + cam.x) * z, (f.y + cam.y) * z, f.w * z, f.h * z];
      const off = x > W || y - 24 > H || x + w < 0 || y + h < 0;
      if (off) continue;
      const img = f.kind === 'image';
      const line = picks.has(f.id) || f.id === ring ? C.ring : C.edge;
      if (!live || live.has(c)) body(c, x, y, w, h, items, line, true);
      else if (line === C.ring) items.push({ x: x - 1, y: y - 1, w: w + 2, h: h + 2, line, lw: 1 }); // (its tile has its plain edge)
      // Every frame's name over it, 12 px on the screen at any zoom (Leo, 8 Dec: "need to show title"), cut with … to the frame's
      // width, and none once the frame is under 40 px. A picture with no label of its own shows its file's name only once
      // pressed or picked (Leo, 23 Nov: "dont show picture names files always"); no size (Leo, 26 Nov).
      if ((w < 40) !== Boolean(c.small)) c.box.classList.toggle('small', (c.small = w < 40)); // (its version flip goes with its name)
      const nx = x;
      if (w >= 40 && (!img || f.label || picks.has(f.id) || f.id === b.pressed)) {
        const had = named.get(c);
        // (in a row of its own name, the name without it: "Home · Loaded" is "Loaded" in row Home)
        const full = b.renamed?.get(f.id) ?? (label(c.s) || '');
        const pre = rowNames.find((n) => full.startsWith(n));
        const room = w - (nx - x) - (c.small ? 0 : Math.min(c.vfw || 0, w * 0.7)); // (less its ‹ ›, frames.ts flips)
        const s = zooming && had && !had.gone ? null : title(pre ? full.slice(pre.length) : full, `12px ${FONT}`, room);
        const was = s || (owed ? had : undefined); // (not made yet: the one it had, no wider than the frame)
        if (s) named.set(c, s);
        const m = b.marks;
        if (was && m?.hits.has(f.id)) for (const [mx, mw] of marksIn(pre ? full.slice(pre.length) : full, `12px ${FONT}`, room, m.words)) if (mx < room) names.push({ x: nx + mx - 1, y: y - 4 - was.h, w: Math.min(mw + 2, room - mx), h: was.h, fill: C.mark });
        if (was && (s || held(was))) put(names, was, nx, y - 4 - was.h, { alpha: 0.75, ...(!s && { clip: [nx, -1e9, x + w, 1e9] as const }) });
      }
    }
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
      if (ok) put(names, s, Math.min(Math.max(l, 8), rt - s.w), t - 24 - s.h, { alpha: 0.9 });
      // Far out on a computer, no room over the row: its name to its left, so every area can still be found.
      else if (s && !b.rows && l - 16 - s.w > 0) put(names, s, l - 16 - s.w, t + Math.max(0, (bt - t - s.h) / 2), { alpha: 0.9 });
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
    // The letters drawn this paint, to the GPU before the draw; an atlas that filled is cleared, and every name made again.
    if (letters?.flush()) {
      for (const [k, sp] of sprites) {
        if (!sp.run) continue;
        sp.gone = true;
        sprites.delete(k);
      }
      owed = true;
    }
    // An option's title over its column, drawn here while a zoom goes, as the element has it at rest (frames.ts caption,
    // mount.ts .oc): setting each one's size every frame laid them all out again, 2 ms of Safari's frame with 80 (Leo, 10
    // Dec). The elements are hidden meanwhile and sized once the camera rests.
    if (zooming) zoomedAt = performance.now();
    const capsNow = Boolean(letters) && performance.now() - zoomedAt < CAP_REST && z >= 0.14;
    if (capsNow) {
      clearTimeout(capRest);
      capRest = setTimeout(() => b.paint(), CAP_REST + 10 - (performance.now() - zoomedAt));
    }
    if (b.world.classList.contains('zooming') !== capsNow) {
      if (!capsNow) for (const oc of b.world.querySelectorAll<HTMLElement>('.oc')) oc.style.setProperty('--oz', String(1 / z));
      b.world.classList.toggle('zooming', capsNow);
    }
    if (capsNow) for (const c of b.cards) if (c.cap) caption(c, names, d);
    // The dots fade out below a third of the zoom, where they would run together: all there from 35 %, gone at 20 %.
    const fade = Math.max(0, Math.min(1, (z - 0.2) / 0.15));
    const dot = d ? C.dotDark : C.dot;
    gl.draw({ w: W, h: H, dpr: devicePixelRatio || 1, bg: d ? C.bgDark : C.bg, ...(fade > 0 && { dots: { x: cam.x, y: cam.y, z, grid: GRID, color: [dot[0], dot[1], dot[2], dot[3] * fade] as const } }), items: [...items, ...names], ink: pk ? inkScene(b, gl, inked) : undefined });
    if (owed) b.paint(); // the names not made yet: in the next frame
    if (sprites.size > 300) {
      for (const [k, s] of sprites) {
        if (s.used === paints) continue;
        s.gone = true;
        if (!s.run) gl.drop(s.tex);
        sprites.delete(k);
      }
    }
  };
  // destroy(): the words' pictures let go of.
  const stop = () => {
    for (const s of sprites.values()) {
      s.gone = true;
      if (!s.run) b.gl?.drop(s.tex);
    }
    sprites.clear();
    letters?.drop();
    letters = null;
  };
  return { start, paintNow, stop };
}
