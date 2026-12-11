// Pins on a picture follow what they are on when the picture is replaced (Leo, 11 Dec; his rule of 27 Nov: a thing deleted,
// its pin is lost; a thing changed, its pin stays on the new version). A picture has no elements to find again, as a page's
// pin does: the spot is looked for in the new picture by its looks (normalised cross-correlation of brightness), in the lab's
// headless Chrome. Measured first on copies of a board of iOS screens (85–91% right on made-up changes). Of 1035 areas a
// reshoot changed, this finds 615 where they were, and 705 pins on them (that first try, on the GPU at twice the detail:
// 554 areas). Weak spot: in a live list, a pin on a row that went jumps to the row now in its place.
//
// In a page (handed over as its source, lib/shots.ts refind): it must use nothing from outside itself.

/**
 * Each spot of the picture before (`was`, its bytes in base64) found again in the one after (`now`). A spot is [x, y] (a
 * pin: what it is on is its row, between the plain rows that part it from the rest) or [x, y, w, h]
 * (an area), in `was`'s px. Each answer is where that point (an area's top left) is now, in `now`'s px, or null: gone (deleted,
 * or nothing like it found).
 */
export const refind = async (was: string, now: string, spots: number[][]): Promise<(number[] | null)[]> => {
  type L = { a: Float32Array; w: number; h: number; at?: number[] };
  const [A, N] = await Promise.all([was, now].map(async (b) => createImageBitmap(await (await fetch(`data:application/octet-stream;base64,${b}`)).blob())));
  // Brightness, 150 px across (K: picture px per px), both drawn to the same scale (a reshoot at another size is matched as
  // if it were the same). The sizes below are in those px.
  const K = Math.max(1, A.width / 150), s = N.width / A.width;
  const lum = (p: ImageBitmap, k: number): L => {
    const [w, h] = [p.width, p.height].map((v) => Math.max(1, Math.round(v / k)));
    const x = new OffscreenCanvas(w, h).getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(p, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    return { a: Float32Array.from({ length: w * h }, (_, i) => (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255), w, h };
  };
  const old = lum(A, K), img = lum(N, K * s);
  // A rect of the picture before (the same resampling as the picture searched)
  const cut = (x0: number, y0: number, w: number, h: number): L => {
    [x0, y0] = [Math.max(0, Math.round(x0)), Math.max(0, Math.round(y0))];
    [w, h] = [Math.min(old.w - x0, Math.round(w)), Math.min(old.h - y0, Math.round(h))];
    return { a: Float32Array.from({ length: Math.max(0, w * h) }, (_, i) => old.a[(y0 + ((i / w) | 0)) * old.w + x0 + (i % w)]), w, h, at: [x0, y0] };
  };
  const std = (a: Float32Array) => {
    let m = 0, q = 0;
    for (const v of a) {
      m += v;
      q += v * v;
    }
    return Math.sqrt(Math.max(0, q / a.length - (m / a.length) ** 2));
  };
  // A pin's block: its row across the picture, up and down to a run of 3 plain rows (one colour across: a gap, or a hairline
  // between rows), to the run's middle (a row deleted takes its gap with it). (Cut to the pin's part of the row, by plain
  // columns, 8% fewer pins stayed where they were.) At most 20 rows each way.
  const plain = (y: number) => std(cut(0, y, old.w, 1).a) < 0.012;
  const edge = (v: number, d: number) => {
    for (let run = 0, from = v; v >= 0 && v < old.h && Math.abs(v - from) < 20; v += d) {
      if (!plain(v)) run = 0;
      else if (++run >= 3) {
        const start = v - d * 2;
        while (plain(v + d) && Math.abs(v - start) < 10) v += d;
        return Math.round((start + v) / 2);
      }
    }
    return v - d;
  };
  // A template's best place in the new picture by normalised cross-correlation (-1..1, 0 where the picture is plain): of
  // those within 0.03 of the best score, the nearest to where it was. Null: it doesn't fit in the picture. (About 45 ms a
  // pin on a phone's screenshot; the GPU took 2 ms at twice the detail, and found fewer.)
  const find = (t: L) => {
    const [ow, oh, n] = [img.w - t.w + 1, img.h - t.h + 1, t.a.length];
    if (!n || ow < 1 || oh < 1) return null;
    const m = t.a.reduce((q, v) => q + v, 0) / n;
    const z = t.a.map((v) => v - m); // (zero-mean: its product with a window is then the covariance's numerator)
    const tn = Math.sqrt(z.reduce((q, v) => q + v * v, 0));
    const out = new Float32Array(ow * oh);
    let top = -2, pick = 0, pd = Infinity;
    for (let y = 0; y < oh; y++) for (let x = 0; x < ow; x++) {
      let sum = 0, sq = 0, st = 0;
      for (let j = 0; j < t.h; j++) for (let i = 0, ib = (y + j) * img.w + x; i < t.w; i++) {
        const v = img.a[ib + i];
        sum += v;
        sq += v * v;
        st += v * z[j * t.w + i];
      }
      const vi = sq - (sum * sum) / n;
      top = Math.max(top, (out[y * ow + x] = vi > 1e-4 && tn > 1e-6 ? st / Math.sqrt(vi) / tn : 0));
    }
    out.forEach((v, j) => {
      const d = ((j % ow) - t.at![0]) ** 2 + (((j / ow) | 0) - t.at![1]) ** 2;
      if (v >= top - 0.03 && d < pd) [pd, pick] = [d, j];
    });
    return { score: top, dx: (pick % ow) - t.at![0], dy: ((pick / ow) | 0) - t.at![1] };
  };
  return spots.map((p) => {
    const y = Math.min(old.h - 1, Math.round(p[1] / K)), t = edge(y, -1);
    const el = p[2] ? cut(p[0] / K, p[1] / K, p[2] / K, p[3] / K) : cut(0, t, old.w, Math.max(edge(y, 1) - t, 3));
    const e = find(el) || { score: 0, dx: 0, dy: 0 };
    // What is around it: a band above and one below (as wide as it and 8 more each side), taller where they are plain;
    // kept when found well
    const [top, bot] = [-1, 1].map((side) => {
      for (const bh of [19, 38]) {
        const x0 = Math.max(0, el.at![0] - 8), y = side < 0 ? Math.max(0, el.at![1] - bh) : el.at![1] + el.h;
        const b = cut(x0, y, el.w + 15, side < 0 ? el.at![1] - y : bh);
        if (b.h < 5) return null;
        if (std(b.a) > 0.05) return ((f) => (f && f.score >= 0.7 ? f : null))(find(b));
      }
      return null;
    });
    // The decision. The block itself found well: there. Else what is around it: the bands above and below moved together,
    // it is there (changed, or not) where they put it; the gap between them closed by about its height, it was deleted.
    // Else weaker signs, then gone.
    const h = el.h;
    const to = e.score >= 0.85 ? e
      : top && bot && Math.abs(bot.dy - top.dy) < 0.35 * h ? top
      : top && bot && Math.abs(bot.dy - top.dy + h) < 0.35 * h ? null
      : (top || bot) && e.score >= 0.6 ? e
      : top || bot ? (e.score >= 0.45 ? top || bot : null)
      : e.score >= 0.7 ? e : null;
    return to && [Math.round((p[0] + to.dx * K) * s), Math.round((p[1] + to.dy * K) * s)];
  });
};
