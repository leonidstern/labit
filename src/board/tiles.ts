// Far out, a big board is drawn from tiles: square parts of the world, each its frames drawn once into a picture of its own
// (draw.ts bake) and then drawn as that one picture, so a frame of the camera draws a dozen pictures, not 30 000 frames
// (Leo, 11 Dec: "make board much bigger, like 10x"). Nothing is written anywhere: the tiles are the GPU's (or the 2D
// canvas's), made as they are needed and let go of when too many.
// A tile is R px a side at its level's scale (2^lv screen px per world px), the level the one just over the screen's own,
// so a tile is drawn at half its size to whole, never bigger (sharp). A tile is drawn again when one of its frames got
// another picture, at most every STALE ms; till it is made, its frames are drawn one by one as before, or a tile of another
// level stands in for it. What changes as the pointer moves (the ring round a frame, names, status dots) is never in a tile.
import type { Item, RGBA, Tex } from './draw.ts';
import type { Card, Ctx } from './state.ts';

const R = 1024;
const MANY = 400; // frames on the screen from which a board is drawn from tiles (fewer are as quick one by one)
const TOP = -2; // the finest level: a quarter of a world px a screen px (a frame of 200 px is 50 px or less on the screen)
const CAP = 64; // tiles held (some 5.6 MB each with its smaller copies)
const STALE = 150;
type Tile = { lv: number; i: number; j: number; tex?: Tex; sig: number; at: number; used: number; cards: Card[]; job?: { items: Item[]; n: number; tex?: Tex; sig: number } };

export function tiler(b: Ctx, body: (c: Card, x: number, y: number, w: number, h: number, to: Item[], edge: RGBA) => void) {
  const tiles = new Map<string, Tile>();
  let of: unknown = null;
  let laid = -1;
  let paints = 0;
  let lastStale = 0;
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
      t = { lv, i, j, sig: NaN, at: 0, used: 0, cards: b.inRect(i * S, j * S, (i + 1) * S, (j + 1) * S) };
      tiles.set(k, t);
    }
    return t;
  };
  // What a tile's frames look like now: their pictures (a picture taken again is another texture).
  const sigOf = (cs: Card[]) => {
    let h = cs.length;
    for (const c of cs) {
      h = (Math.imul(h, 31) + (c.tex?.id || 0)) | 0;
      if (c.strips) for (const p of c.strips) h = (Math.imul(h, 31) + (p.tex?.id || 0)) | 0;
    }
    return h;
  };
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
      t.job = { items, n: 0, sig: sigOf(t.cards), tex: gl.kind === 'webgpu' ? t.tex : undefined };
    }
    const job = t.job;
    const t0 = performance.now();
    const step = gl.kind === 'webgpu' ? Infinity : 64;
    do {
      const part = job.items.slice(job.n, job.n + step);
      job.tex = gl.bake!(part, R, R, job.tex, job.n > 0);
      job.n += part.length;
    } while (job.n < job.items.length && performance.now() - t0 < 4);
    if (job.n < job.items.length) return false;
    if (t.tex && t.tex !== job.tex) gl.drop(t.tex);
    t.tex = job.tex;
    t.sig = job.sig;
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
    // Made: first the ones missing, nearest the middle, one a paint; then one that changed, every STALE ms.
    const mid = (tl: Tile) => Math.hypot((tl.i + 0.5) * S + cam.x - view.w / 2 / z, (tl.j + 0.5) * S + cam.y - view.h / 2 / z);
    const missing = want.filter((tl) => !tl.tex).sort((p, q) => mid(p) - mid(q));
    const now = performance.now();
    const going = want.find((tl) => tl.job && tl.tex); // (one being made again, in 2D)
    let busy = false;
    if (missing.length) busy = !bake(missing[0], edge) || missing.length > 1;
    else if (going) busy = !bake(going, edge);
    else if (now - lastStale > STALE) {
      const stale = want.find((tl) => tl.sig !== sigOf(tl.cards));
      if (stale) {
        busy = !bake(stale, edge);
        lastStale = now;
      }
    } else if (!later) later = setTimeout(() => ((later = undefined), b.signal.aborted || b.paint()), STALE + 5 - (now - lastStale)); // (one that changed meanwhile: looked at again then)
    const live = new Set<Card>();
    for (const tl of want) {
      const [X, Y] = [tl.i * S, tl.j * S];
      const at = { x: (X + cam.x) * z, y: (Y + cam.y) * z, w: S * z, h: S * z };
      if (tl.tex) {
        items.push({ ...at, tex: tl.tex });
        continue;
      }
      // Not made yet: a coarser tile over it stands in (blurred for a moment), or the finer ones in it, or what of it is
      // drawn so far (2D: drawn over a few paints), or its frames one by one.
      let stood = false;
      for (let k = 1; k <= 3 && !stood; k++) {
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
      if (!stood && tl.job?.tex) {
        items.push({ ...at, tex: tl.job.tex });
        stood = true;
      }
      if (!stood) for (const c of tl.cards) live.add(c);
    }
    for (const c of seen) if (c.vok) live.add(c);
    // The rest are made in the next paints.
    if (busy) b.paint();
    // Too many held: the ones longest unused go.
    if (tiles.size > CAP) {
      const old = [...tiles.values()].filter((tl) => tl.used !== paints).sort((p, q) => p.used - q.used);
      for (const tl of old.slice(0, tiles.size - CAP)) {
        gl.drop(tl.tex);
        if (tl.job?.tex !== tl.tex) gl.drop(tl.job?.tex);
        tiles.delete(keyOf(tl.lv, tl.i, tl.j));
      }
    }
    return live;
  };
  return { draw, clear };
}
