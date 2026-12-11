// Which frames are in a part of the board, without going over all of them: the frames sorted into square cells of the
// world, each cell the frames that reach into it (a board of 30 000 pictures went over every one of them several times a
// frame to find the few hundred on the screen: Leo, 11 Dec, "make board much bigger"). Made again when the frames change
// (another list, or laid out again: b.laid); a frame being dragged is found wherever it is (the picks, input.ts).
import type { Card, Ctx } from './state.ts';

export function grid(b: Ctx) {
  let of: Card[] | null = null;
  let laid = -1;
  let cell = 1024;
  let cells = new Map<number, Card[]>();
  let at = new Uint32Array(0); // each frame's index in b.cards (c.gi), and the query it was last found in (dedup, no WeakMap)
  let all = { l: 0, t: 0, r: 0, b: 0 };
  let stamp = 0;
  const key = (i: number, j: number) => i * 131072 + j; // (cells from -65536 to 65535 a side)
  const make = () => {
    of = b.cards;
    laid = b.laid;
    cells = new Map();
    at = new Uint32Array(b.cards.length);
    b.cards.forEach((c, i) => (c.gi = i));
    // A cell a few frames wide: most frames are in one or two cells, and a view finds a few dozen cells.
    const sizes = b.cards.map((c) => Math.max(c.f.w, c.f.h)).sort((p, q) => p - q);
    cell = Math.min(16384, Math.max(256, 4 * (sizes[sizes.length >> 1] || 256)));
    all = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    for (const c of b.cards) {
      const f = c.f;
      all = { l: Math.min(all.l, f.x), t: Math.min(all.t, f.y), r: Math.max(all.r, f.x + f.w), b: Math.max(all.b, f.y + f.h) };
      for (let i = Math.floor(f.x / cell); i <= Math.floor((f.x + f.w) / cell); i++)
        for (let j = Math.floor(f.y / cell); j <= Math.floor((f.y + f.h) / cell); j++) {
          const k = key(i, j);
          const ls = cells.get(k);
          if (ls) ls.push(c);
          else cells.set(k, [c]);
        }
    }
  };
  const fresh = () => {
    if (of !== b.cards || laid !== b.laid) make();
  };
  /** The frames that reach into the world's l, t, r, b, back to front (as b.cards has them). */
  const inRect = (l: number, t: number, r: number, bt: number): Card[] => {
    fresh();
    if (l <= all.l && t <= all.t && r >= all.r && bt >= all.b) return b.cards;
    const out: Card[] = [];
    const inside = (c: Card) => {
      const f = c.f;
      return f.x <= r && f.x + f.w >= l && f.y <= bt && f.y + f.h >= t;
    };
    const [i0, i1, j0, j1] = [Math.floor(Math.max(l, all.l) / cell), Math.floor(Math.min(r, all.r) / cell), Math.floor(Math.max(t, all.t) / cell), Math.floor(Math.min(bt, all.b) / cell)];
    // Much of the board: each frame looked at once, in order (no cells, no sort).
    if ((i1 - i0 + 1) * (j1 - j0 + 1) * 4 > cells.size) {
      for (const c of b.cards) if (inside(c)) out.push(c);
      return out;
    }
    if (++stamp > 2e9) {
      stamp = 1;
      at.fill(0);
    }
    const s = stamp;
    const hit = (c: Card) => {
      const i = c.gi ?? -1;
      if (i < 0 || i >= at.length || b.cards[i] !== c || at[i] === s) return;
      at[i] = s;
      if (inside(c)) out.push(c);
    };
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const c of cells.get(key(i, j)) || []) hit(c);
    // (frames dragged since: their cells are where they were)
    if (b.down?.mode === 'move') for (const id of b.picks) {
      const c = b.find(id);
      if (c) hit(c);
    }
    return out.length > 1 ? out.sort((p, q) => p.gi! - q.gi!) : out;
  };
  /** Where everything on the board is, l, t, r, b (with no frames, nothing: Infinity). */
  const extent = () => (fresh(), all);
  return { inRect, extent };
}
