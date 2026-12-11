// A board on a phone: its rows as stored, top to bottom, each row's frames side by side at a phone's width in their x order
// (Leo, 8 Dec: a board of 156 frames in one strip, "its all one row"). Each row has a name, drawn over it. Pure sums: nothing
// here touches the page (frames.ts lays the board out with it, test/boardrows.test.mjs checks it).
type F = { id: string; x: number; y: number; w: number; h: number; kind?: string; label?: string };
export type Row = { name: string; ids: string[] };

export const PHONE = 390;
const GAP = 80; // between frames, as on a computer
const ROW_GAP = 200; // between rows: room for the row's name over its frames' names

// "Signed out · Home" is in row "Signed out".
const head = (f: F) => (f.label?.includes(' · ') ? f.label.split(' · ')[0] : '');

/** The frames in rows (a frame is in a row when its y is within half a frame's height of the row's first one), laid out
 *  for a phone: each frame PHONE wide and its shape kept (a page's too: at a phone's 844 its picture, drawn PHONE wide, left
 *  the rest of the frame white; Leo, 11 Dec), its stored size kept as
 *  ow, oh. A row's name: the board's own for it (names), else what all its frames' labels start with before " · ", else
 *  the first one's. */
export function phoneRows<T extends F>(frames: T[], names: unknown[] = []): { frames: (T & { ow: number; oh: number })[]; rows: Row[] } {
  const groups: T[][] = [];
  for (const f of [...frames].sort((p, q) => p.y - q.y || p.x - q.x)) {
    const g = groups.at(-1);
    if (g && Math.abs(f.y - g[0].y) <= Math.max(f.h, g[0].h) / 2) g.push(f);
    else groups.push([f]);
  }
  const out: (T & { ow: number; oh: number })[] = [];
  const rows: Row[] = [];
  let y = 0;
  groups.forEach((g, i) => {
    g.sort((p, q) => p.x - q.x);
    let tall = 0;
    g.forEach((f, j) => {
      const h = f.w > 0 ? Math.round((PHONE * f.h) / f.w) : 844;
      tall = Math.max(tall, h);
      out.push({ ...f, x: j * (PHONE + GAP), y, w: PHONE, h, ow: f.w, oh: f.h });
    });
    const own = typeof names[i] === 'string' ? (names[i] as string) : '';
    const all = head(g[0]) && g.every((f) => head(f) === head(g[0])) ? head(g[0]) : '';
    rows.push({ name: own || all || head(g[0]), ids: g.map((f) => f.id) });
    y += tall + ROW_GAP;
  });
  return { frames: out, rows };
}
