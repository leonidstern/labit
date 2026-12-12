// What a save changed on a frame, outlined once (Leo, 10 Dec: "4", quiet by default). The lab compares the frame's picture
// before the save with the one after it (lib/shots.ts changedAreas) and says where; once that new picture is drawn here,
// its changed areas are outlined in green for a moment, as a page in a tab outlines what a save changed. Never for a
// picture taken again with nothing saved (live prices, a clock: that would flash all the time), and once for each save.
import type { Card, Ctx } from './state.ts';

export function changedOutlines(b: Ctx) {
  const done = new Set<string>(); // frame id + picture version: outlined (or seen when the board opened: not outlined)
  let first = true;
  let timer = 0;
  const waiting = new Map<Card, number>(); // a card whose new picture is still loading -> since when
  // A box of the page's picture on its frame: the picture fills the frame's width, its height as the page's (a phone lays the
  // frame out taller than the picture: the boxes were down the frame, off what changed).
  const place = (c: Card, d: HTMLElement, [l, t, r, bt]: number[]) => {
    const s = c.f.shot;
    const sy = s && c.f.h ? (s.h / s.w) * (c.f.w / c.f.h) : 1; // (its size as laid out, frames.ts lay: its box may be out of the page, move.ts boxesNear)
    Object.assign(d.style, { left: `${l * 100}%`, top: `${t * sy * 100}%`, width: `${(r - l) * 100}%`, height: `${(bt - t) * sy * 100}%` });
    return d;
  };
  const outline = (c: Card, boxes: number[][]) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const [l, t, r, bt] of boxes) {
      const d = place(c, Object.assign(document.createElement('div'), { className: 'chg' }), [l, t, r, bt]);
      c.box.append(d);
      d.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], 1600).finished.then(() => d.remove(), () => d.remove());
    }
  };
  const tick = () => {
    timer = 0;
    for (const [c, since] of waiting) {
      const ch = c.f.shot?.changed;
      if (!ch || !b.cards.includes(c)) waiting.delete(c);
      else if (String(c.v || '').endsWith(`v=${ch.v}`)) {
        waiting.delete(c);
        outline(c, ch.boxes || []);
      }
      else if (performance.now() - since > 15000) waiting.delete(c); // (its picture never came: not outlined late)
    }
    if (waiting.size) timer = window.setTimeout(tick, 100);
  };
  /** The board was read (it opened, or the lab said it changed): frames with a new save's changes wait for their picture. */
  return () => {
    for (const c of b.cards) {
      const ch = c.f.shot?.changed;
      if (!ch?.boxes?.length || ch.v !== c.f.shot!.v) continue;
      const k = `${c.f.id}@${ch.v}`;
      if (done.has(k)) continue;
      done.add(k);
      if (!first) waiting.set(c, performance.now()); // (what was saved before the board opened isn't news)
    }
    first = false;
    if (waiting.size && !timer) timer = window.setTimeout(tick, 100);
  };
}
