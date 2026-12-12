// Far out, a big board is drawn from tiles: square parts of the world, each its frames drawn once into a picture of its own
// (draw.ts bake) and then drawn as that one picture, so a frame of the camera draws a dozen pictures, not 30 000 frames
// (Leo, 11 Dec: "make board much bigger, like 10x"). Nothing is written anywhere: the tiles are the GPU's (or the 2D
// canvas's), made as they are needed and let go of when too many.
// A tile is R px a side at its level's scale (2^lv screen px per world px), the level the one just over the screen's own,
// so a tile is drawn at half its size to whole, never bigger (sharp). A tile is drawn again when one of its frames got
// another picture, at most every STALE ms; till it is made, its frames are drawn one by one as before, or a tile of another
// level stands in for it. What changes as the pointer moves (the ring round a frame, names, status dots) is never in a tile.
import type { Item, RGBA, Tex } from '../gpu/draw.ts';
import type { Card, Ctx } from './state.ts';

const R = 1024;
const MANY = 400; // frames on the screen from which a board is drawn from tiles (fewer are as quick one by one)
const TOP = -2; // the finest level: a quarter of a world px a screen px (a frame of 200 px is 50 px or less on the screen)
const CAP = 64; // tiles held (some 5.6 MB each with its smaller copies)
const STALE = 150;
const FADE = 150; // a tile just made comes in over what stood in for it, not at once (Leo, 11 Dec: "some rerendering on 5% zoom")
type Tile = { lv: number; i: number; j: number; tex?: Tex; ids?: Int32Array; at: number; born?: number; used: number; cards: Card[]; job?: { items: Item[]; n: number; tex?: Tex; ids: Int32Array } };

export function tiler(b: Ctx, body: (c: Card, x: number, y: number, w: number, h: number, to: Item[], edge: RGBA) => void) {
  const tiles = new Map<string, Tile>();
  let of: unknown = null;
  let laid = -1;
  let paints = 0;
  let lastStale = 0;
  let lastTop = 0;
  let later: ReturnType<typeof setTimeout> | undefined;
  const keyOf = (lv: number, i: number, j: number) => `${lv} ${i} ${j}`;
  const clear = () => {
    for (const t of tiles.values()) {
      b.gl?.drop(t.tex);
      if (t.job?.tex !== t.tex) b.gl?.drop(t.job?.tex);
    }
    tiles.clear();
  };
  const tile = (lv: number, i: number, j: number) => {
    const k = keyOf(lv, i, j);
    let t = tiles.get(k);
    if (!t) {
      const S = R / 2 ** lv;
      t = { lv, i, j, at: 0, used: 0, cards: b.inRect(i * S, j * S, (i + 1) * S, (j + 1) * S) };
      tiles.set(k, t);
    }
    return t;
  };
  // What a tile's frames looked like as it was made: each one's picture (a picture taken again is another texture). It is
  // made again when one of them has another picture now, not when one's picture is let go (far off, for memory: then the
  // tile keeps what it showed, rather than going blank where it was).
  // (by the picture's address, not its texture: the same picture decoded at another size, as a zoom rests, is the same in a
  // tile; made again for it, the whole board's tiles were drawn again after each zoom: 140 slow frames, Leo, 11 Dec)
  const idOf = (c: Card) => {
    if (!c.tex) return 0;
    const v = c.v || '';
    let h = 7;
    for (let k = 0; k < v.length; k++) h = (Math.imul(h, 31) + v.charCodeAt(k)) | 0;
    return h || 1;
  };
  const idsOf = (cs: Card[]) => Int32Array.from(cs, idOf);
  const stale = (t: Tile) => !t.ids || t.cards.some((c, k) => c.tex && idOf(c) !== t.ids![k]);
  // Ready to be made: the pictures of its frames near the view there (the others are off the screen; made again as they
  // come). Till then a coarser tile stands in, if there is one.
  const ready = (t: Tile) => t.cards.every((c) => !c.near || c.tex || c.vok);
  // A tile made: on the GPU in one go; in 2D (each picture drawn by the canvas: 7000 took 300 ms) a few ms a paint, into a
  // picture of its own that takes the tile's place once whole (true: done).
  const bake = (t: Tile, edge: RGBA): boolean => {
    const gl = b.gl!;
    if (!t.job) {
      const zl = 2 ** t.lv;
      const S = R / zl;
      const [X, Y] = [t.i * S, t.j * S];
      const items: Item[] = [];
      for (const c of t.cards) {
        if (c.vok) continue; // (a video playing: drawn on its own)
        const f = c.f;
        body(c, (f.x - X) * zl, (f.y - Y) * zl, f.w * zl, f.h * zl, items, edge);
      }
      t.job = { items, n: 0, ids: idsOf(t.cards) };
    }
    const job = t.job;
    const t0 = performance.now();
    const gpu = gl.kind === 'webgpu';
    const step = gpu ? 256 : 64; // (a picture a draw: 3000 at once held Safari's GPU 50–100 ms; Leo, 11 Dec, "30k feels laggy")
    do {
      const part = job.items.slice(job.n, job.n + step);
      job.tex = gl.bake!(part, R, R, job.tex, job.n > 0);
      job.n += part.length;
    } while (!gpu && job.n < job.items.length && performance.now() - t0 < 4);
    if (job.n < job.items.length) return false;
    if (!t.tex) t.born = performance.now();
    if (t.tex && t.tex !== job.tex) gl.drop(t.tex);
    t.tex = job.tex;
    t.ids = job.ids;
    t.job = undefined;
    t.at = performance.now();
    return true;
  };
  /** Far out with many frames on the screen: the tiles of the view put in items (and made, a few a paint), and the frames
   *  still to be drawn one by one returned (those in a tile not made yet, a video playing). null: not far out, all of them. */
  const draw = (items: Item[], seen: Card[], edge: RGBA): Set<Card> | null => {
    const gl = b.gl;
    const { cam, view } = b;
    const z = cam.z;
    const lv = Math.ceil(Math.log2(z * (devicePixelRatio || 1)));
    if (!gl?.bake || seen.length < MANY || lv > TOP || b.down?.mode === 'move') return null;
    if (of !== b.cards || laid !== b.laid) {
      clear();
      [of, laid] = [b.cards, b.laid];
    }
    paints++;
    const S = R / 2 ** lv;
    const [l, t, r, bt] = [-cam.x, -cam.y, -cam.x + view.w / z, -cam.y + view.h / z];
    const want: Tile[] = [];
    for (let i = Math.floor(l / S); i <= Math.floor(r / S); i++) for (let j = Math.floor(t / S); j <= Math.floor(bt / S); j++) {
      const tl = tile(lv, i, j);
      tl.used = paints;
      if (tl.cards.length) want.push(tl);
    }
    // The whole board in a few tiles (the coarsest level, 2×2 at most), made first and kept: a tile not made yet always has
    // one standing in for it, blurred for a moment, never its thousands of frames drawn one by one (each a draw of its own:
    // Safari's GPU fell to 5–10 frames a second on them; Leo, 11 Dec, "30k feels laggy").
    const all = b.extent();
    const lvTop = Math.min(lv, Math.floor(Math.log2((2 * R) / Math.max(1, all.r - all.l, all.b - all.t))));
    const St = R / 2 ** lvTop;
    const top: Tile[] = [];
    for (let i = Math.floor(all.l / St); i <= Math.floor(all.r / St); i++) for (let j = Math.floor(all.t / St); j <= Math.floor(all.b / St); j++) {
      const tl = tile(lvTop, i, j);
      tl.used = paints;
      if (tl.cards.length) top.push(tl);
    }
    // Made: first the ones missing, nearest the middle, one a paint; then one that changed, every STALE ms.
    const mid = (tl: Tile) => Math.hypot((tl.i + 0.5) * S + cam.x - view.w / 2 / z, (tl.j + 0.5) * S + cam.y - view.h / 2 / z);
    const topMissing = top.find((tl) => !tl.tex);
    const covered = (tl: Tile) => { for (let k = 1; k <= tl.lv - lvTop; k++) if (tiles.get(keyOf(tl.lv - k, tl.i >> k, tl.j >> k))?.tex) return true; return false; };
    const missing = topMissing ? [topMissing] : want.filter((tl) => !tl.tex && (ready(tl) || !covered(tl))).sort((p, q) => mid(p) - mid(q));
    const now = performance.now();
    const going = want.find((tl) => tl.job && tl.tex) || top.find((tl) => tl.job && tl.tex); // (one being made again)
    let busy = false;
    if (missing.length) busy = !bake(missing[0], edge) || missing.length > 1;
    else if (going) busy = !bake(going, edge);
    else if (now - lastStale > STALE) {
      // (the whole-board ones, 30 000 frames each, at most every 2 s: pictures still coming in as the board opens)
      const old = want.find((tl) => tl.tex && stale(tl)) || (now - lastTop > 2000 ? top.find((tl) => tl.tex && stale(tl)) : undefined);
      if (old && top.includes(old)) lastTop = now;
      if (old) {
        busy = !bake(old, edge);
        lastStale = now;
      }
    } else if (!later) later = setTimeout(() => ((later = undefined), b.signal.aborted || b.paint()), STALE + 5 - (now - lastStale)); // (one that changed meanwhile: looked at again then)
    const live = new Set<Card>();
    let fading = false;
    for (const tl of want) {
      const [X, Y] = [tl.i * S, tl.j * S];
      const at = { x: (X + cam.x) * z, y: (Y + cam.y) * z, w: S * z, h: S * z };
      const fade = tl.tex && tl.born ? (now - tl.born) / FADE : 1;
      if (tl.tex && fade >= 1) {
        items.push({ ...at, tex: tl.tex });
        continue;
      }
      // Not made yet: a coarser tile over it stands in (blurred for a moment), or the finer ones in it, or what of it is
      // drawn so far (2D: drawn over a few paints), or its frames one by one. Just made: it comes in over that (fade).
      let stood = false;
      for (let k = 1; k <= lv - lvTop && !stood; k++) {
        const p = tiles.get(keyOf(lv - k, tl.i >> k, tl.j >> k));
        if (!p?.tex) continue;
        const Sp = S * 2 ** k;
        const [px, py] = [(tl.i >> k) * Sp, (tl.j >> k) * Sp];
        items.push({ ...at, tex: p.tex, uv: [(X - px) / Sp, (Y - py) / Sp, (X + S - px) / Sp, (Y + S - py) / Sp] });
        p.used = paints;
        stood = true;
      }
      if (!stood && lv + 1 <= TOP) {
        const kids = [0, 1, 2, 3].map((n) => tiles.get(keyOf(lv + 1, tl.i * 2 + (n & 1), tl.j * 2 + (n >> 1))));
        if (kids.every((kd) => kd && (kd.tex || !kd.cards.length))) {
          for (const kd of kids) {
            kd!.used = paints;
            if (kd!.tex) items.push({ x: ((kd!.i * S) / 2 + cam.x) * z, y: ((kd!.j * S) / 2 + cam.y) * z, w: (S / 2) * z, h: (S / 2) * z, tex: kd!.tex });
          }
          stood = true;
        }
      }
      if (tl.tex) {
        const alpha = stood ? Math.max(0, fade) : 1;
        items.push({ ...at, tex: tl.tex, alpha });
        fading ||= stood;
        continue;
      }
      if (!stood && tl.job?.tex) {
        items.push({ ...at, tex: tl.job.tex });
        stood = true;
      }
      if (!stood) for (const c of tl.cards) live.add(c);
    }
    for (const c of seen) if (c.vok) live.add(c);
    // The rest are made in the next paints.
    if (busy || fading) b.paint();
    // Too many held: the ones longest unused go.
    if (tiles.size > CAP) {
      // (never the whole board's and the level under it: what stands in for any tile, some 70 MB)
      const old = [...tiles.values()].filter((tl) => tl.used !== paints && tl.lv > lvTop + 1).sort((p, q) => p.used - q.used);
      for (const tl of old.slice(0, tiles.size - CAP)) {
        gl.drop(tl.tex);
        if (tl.job?.tex !== tl.tex) gl.drop(tl.job?.tex);
        tiles.delete(keyOf(tl.lv, tl.i, tl.j));
      }
    }
    return live;
  };
  /** A frame whose picture is not there (yet, or let go far off): its part of the finest tile made that holds it, so a zoom
   *  in shows it a little soft for a moment instead of white (Leo, 11 Dec: "i see white reloads on zooms"). False: none. */
  const under = (c: Card, x: number, y: number, w: number, h: number, to: Item[]): boolean => {
    const f = c.f;
    for (let lv = TOP; lv >= TOP - 12; lv--) {
      const S = R / 2 ** lv;
      const [i, j] = [Math.floor(f.x / S), Math.floor(f.y / S)];
      if (Math.floor((f.x + f.w) / S) !== i || Math.floor((f.y + f.h) / S) !== j) continue; // (across two tiles: a coarser one)
      const t = tiles.get(keyOf(lv, i, j));
      if (!t?.tex) continue;
      const [X, Y] = [i * S, j * S];
      to.push({ x, y, w, h, tex: t.tex, uv: [(f.x - X) / S, (f.y - Y) / S, (f.x + f.w - X) / S, (f.y + f.h - Y) / S] });
      return true;
    }
    return false;
  };
  return { draw, clear, under };
}
