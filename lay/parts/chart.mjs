// chart parts for trading screens (Cooking): candles, line (+ area), volume, spark. Data is a random walk from seed=,
// so the same line always draws the same chart; candles and volume with the same n= and seed= line up.
//   chart candles w=600 h=300 n=60 seed=3 [up=green down=red]
//   chart line w=600 h=200 n=60 seed=3 [colour] [area]
//   chart volume w=600 h=60 n=60 seed=3
//   spark w=80 h=24 seed=3 [green|red]

// ── data: mulberry32 + a random walk of OHLCV bars
const rng = (seed) => {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const bars = (n, seed, start = 142.7) => {
  const r = rng(seed);
  const out = [];
  let c = start;
  let drift = 0;
  for (let i = 0; i < n; i++) {
    const o = c;
    drift = drift * 0.8 + (r() - 0.5) * 0.006; // (trends come and go)
    c = o * (1 + drift + (r() - 0.5) * 0.024);
    const hi = Math.max(o, c) * (1 + r() * r() * 0.012);
    const lo = Math.min(o, c) * (1 - r() * r() * 0.012);
    out.push({ o, c, hi, lo, v: 0.25 + r() * 0.75 * (0.4 + Math.abs(c - o) / o * 40) });
  }
  return out;
};

// ── scale: nice grid steps and labels
const niceStep = (range, count) => {
  const raw = range / count;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
};
const fmt = (v, step) => v.toFixed(Math.max(0, Math.min(4, -Math.floor(Math.log10(step)) + (step / 10 ** Math.floor(Math.log10(step)) === 1 ? 0 : 1))));

const fmtLast = (v) => v.toFixed(v >= 1000 ? 1 : v >= 1 ? 2 : Math.min(8, 2 - Math.floor(Math.log10(v))));
const GRID = 'rgba(255,255,255,0.06)';
const LABEL_W = 56; // the price column at the right
const TXT = 11, TXT_H = Math.round(TXT * 1.25);

// a dashed horizontal line as short rects (the board has no dash)
const dashed = (x0, x1, y, fill, dash = 4, gapw = 3) => {
  const out = [];
  for (let x = x0; x < x1; x += dash + gapw) out.push({ t: 'rect', x, y: y - 0.5, w: Math.min(dash, x1 - x), h: 1, fill });
  return out;
};

// the price column: labels at the grid lines, the last price's tag on top of them (spacers place each one at its y)
const priceColumn = ({ N, text, col }, h, grid, last, tagC) => {
  const tag = { y: last.y, h: 16 };
  const items = [{ top: tag.y - tag.h / 2, h: tag.h, node: N('box', { h: tag.h, r: 3, bg: col(tagC), px: 4, align: 'center' }, [text(last.s, TXT, 600, 'ink')]) }];
  for (const g of grid) {
    const top = g.y - TXT_H / 2;
    if (top < 0 || top + TXT_H > h) continue;
    if (top < tag.y + tag.h / 2 + 2 && top + TXT_H > tag.y - tag.h / 2 - 2) continue; // (under the tag)
    items.push({ top, h: TXT_H, node: N('row', { h: TXT_H, px: 6 }, [text(g.s, TXT, 400, 'dim')]) });
  }
  items.sort((a, b) => a.top - b.top);
  const kids = [];
  let cy = 0;
  for (const it of items) {
    const top = Math.max(0, Math.min(h - it.h, Math.round(it.top)));
    if (top < cy) continue;
    if (top > cy) kids.push(N('row', { h: top - cy }));
    kids.push(it.node);
    cy = top + it.h;
  }
  return N('col', { w: LABEL_W, h, gap: 0 }, kids);
};

const candles = (n, c) => {
  const { N, col, words } = c;
  const W = n.opt.w ?? 600, H = n.opt.h ?? 300, cnt = n.opt.n ?? 60, seed = n.opt.seed ?? 1;
  const up = col(n.opt.up ?? 'green'), down = col(n.opt.down ?? 'red');
  const d = bars(cnt, seed);
  const cw = W - LABEL_W;
  const padY = 12;
  let lo = Math.min(...d.map((b) => b.lo)), hi = Math.max(...d.map((b) => b.hi));
  const step = niceStep(hi - lo, Math.max(2, Math.floor(H / 55)));
  const y = (v) => padY + (hi - v) / (hi - lo) * (H - padY * 2);
  const shapes = [];
  const grid = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    const gy = Math.round(y(v)) + 0.5;
    shapes.push({ t: 'rect', x: 0, y: gy - 0.5, w: cw, h: 1, fill: GRID });
    grid.push({ y: gy, s: fmt(v, step) });
  }
  const slot = cw / cnt;
  const bw = Math.max(1, Math.floor(slot * 0.7));
  d.forEach((b, i) => {
    const fill = b.c >= b.o ? up : down;
    const cx = Math.round(i * slot + slot / 2);
    shapes.push({ t: 'rect', x: cx - 0.5, y: y(b.hi), w: 1, h: Math.max(1, y(b.lo) - y(b.hi)), fill });
    const top = y(Math.max(b.o, b.c)), bot = y(Math.min(b.o, b.c));
    shapes.push({ t: 'rect', x: cx - Math.floor(bw / 2), y: top, w: bw, h: Math.max(1, bot - top), fill });
  });
  const last = d.at(-1);
  const tagC = last.c >= last.o ? (n.opt.up ?? 'green') : (n.opt.down ?? 'red');
  const ly = y(last.c);
  shapes.push(...dashed(0, cw, ly, col(tagC)));
  return N('row', { w: W, h: H, gap: 0, align: 'start' }, [N('draw', { w: cw, h: H }, [], { shapes }), priceColumn(c, H, grid, { y: ly, s: fmtLast(last.c) }, tagC)]);
};

const line = (n, c) => {
  const { N, col, words, T } = c;
  const W = n.opt.w ?? 600, H = n.opt.h ?? 200, cnt = n.opt.n ?? 60, seed = n.opt.seed ?? 1;
  const d = bars(cnt, seed);
  const area = words(n).includes('area');
  const cName = words(n).find((w) => w !== 'line' && w !== 'area' && (T[w] || /^#|^rgb/.test(w)));
  const stroke = col(cName ?? (d.at(-1).c >= d[0].o ? 'green' : 'red'));
  const cw = W - LABEL_W, padY = 12;
  const vs = [d[0].o, ...d.map((b) => b.c)];
  const lo = Math.min(...vs), hi = Math.max(...vs);
  const step = niceStep(hi - lo, Math.max(2, Math.floor(H / 45)));
  const y = (v) => padY + (hi - v) / (hi - lo) * (H - padY * 2);
  const x = (i) => i / (vs.length - 1) * cw;
  const shapes = [];
  const grid = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
    const gy = Math.round(y(v)) + 0.5;
    shapes.push({ t: 'rect', x: 0, y: gy - 0.5, w: cw, h: 1, fill: GRID });
    grid.push({ y: gy, s: fmt(v, step) });
  }
  if (area) {
    // soft fill: the shape under the line, fading to nothing at the bottom (stacked strips made steps: Leo 12 Dec "opacity looks weird")
    shapes.push({ t: 'poly', points: [0, H, ...vs.flatMap((v, i) => [x(i), y(v)]), cw, H], fill: stroke, fade: [0.28, 0] });
  }
  shapes.push({ t: 'poly', points: vs.flatMap((v, i) => [x(i), y(v)]), stroke, sw: 1.5 });
  const ly = y(vs.at(-1));
  shapes.push(...dashed(0, cw, ly, stroke));
  shapes.push({ t: 'circle', cx: cw, cy: ly, r: 3, fill: stroke });
  return N('row', { w: W, h: H, gap: 0, align: 'start' }, [N('draw', { w: cw, h: H }, [], { shapes }), priceColumn(c, H, grid, { y: ly, s: fmtLast(vs.at(-1)) }, cName ?? (d.at(-1).c >= d[0].o ? 'green' : 'red'))]);
};

const volume = (n, c) => {
  const { N, col } = c;
  const W = n.opt.w ?? 600, H = n.opt.h ?? 60, cnt = n.opt.n ?? 60, seed = n.opt.seed ?? 1;
  const up = col(n.opt.up ?? 'green'), down = col(n.opt.down ?? 'red');
  const d = bars(cnt, seed);
  const cw = W - LABEL_W; // (same width as candles so the bars sit under them)
  const vmax = Math.max(...d.map((b) => b.v));
  const slot = cw / cnt, bw = Math.max(1, Math.floor(slot * 0.7));
  const shapes = d.map((b, i) => {
    const h = Math.max(1, b.v / vmax * (H - 2));
    return { t: 'rect', x: Math.round(i * slot + slot / 2) - Math.floor(bw / 2), y: H - h, w: bw, h, fill: b.c >= b.o ? up : down, op: 0.5 };
  });
  return N('row', { w: W, h: H, gap: 0, align: 'start' }, [N('draw', { w: cw, h: H }, [], { shapes }), N('row', { w: LABEL_W, h: H })]);
};

export default {
  chart: (n, c) => {
    const kind = c.words(n)[0];
    return (kind === 'line' ? line : kind === 'volume' ? volume : candles)(n, c);
  },
  spark: (n, c) => {
    const { N, col, words, T } = c;
    const W = n.opt.w ?? 80, H = n.opt.h ?? 24, cnt = n.opt.n ?? 24, seed = n.opt.seed ?? 1;
    const d = bars(cnt, seed);
    const vs = [d[0].o, ...d.map((b) => b.c)];
    const lo = Math.min(...vs), hi = Math.max(...vs);
    const cName = words(n).find((w) => T[w] || /^#|^rgb/.test(w));
    const stroke = col(cName ?? (vs.at(-1) >= vs[0] ? 'green' : 'red'));
    const pts = vs.flatMap((v, i) => [1 + i / (vs.length - 1) * (W - 2), 1.5 + (hi - v) / (hi - lo || 1) * (H - 3)]);
    return N('draw', { w: W, h: H }, [], { shapes: [{ t: 'poly', points: pts, stroke, sw: 1.5 }] });
  },
};
