// What a save changed on a frame, outlined once (Leo, 10 Dec: "4", quiet by default). The lab compares the frame's picture
// before the save with the one after it (lib/shots.ts changedAreas) and says where; once that new picture is drawn here,
// its changed areas are outlined in green for a moment, as a page in a tab outlines what a save changed. Never for a
// picture taken again with nothing saved (live prices, a clock: that would flash all the time), and once for each save.
// Zoomed out, too far to read the frames, each one a save changed in the last hour has a light green tint, stronger for
// more such saves (Leo, 11 Dec: heat, only the tint): the lab keeps when (lib/shots.ts hot), paint.ts says when far out.
import type { Card, Ctx } from './state.ts';
import { typing } from './keys.ts';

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
  // Hold B: each frame a save changed shows, in the spots that changed and nowhere else, what was there before (the
  // picture kept from before the save, lib/shots.ts past), no outline; let go and it is as now (Leo, 11 Dec: "1 but maybe just
  // show changed no outline"). G: the spots the last save changed on every frame tinted, till G again ("6"; D draws).
  const lastSave = (c: Card) => {
    const s = c.f.shot;
    const ch = s?.changed;
    return s?.past?.length && ch && ch.v === s.v && (ch.boxes === null || ch.boxes.length) ? { src: `/_lab/shot/${s.key}~${s.past.at(-1)!.v}`, boxes: ch.boxes } : null;
  };
  let peeking = false;
  const peek = (on: boolean) => {
    if (on === peeking) return;
    peeking = on;
    for (const d of b.root.querySelectorAll('.peek')) d.remove();
    if (on) for (const c of b.cards) {
      const was = lastSave(c);
      if (!was) continue;
      for (const box of was.boxes || [[0, 0, 1, 1]]) {
        const [l, t, r, bt] = box;
        const d = place(c, Object.assign(document.createElement('div'), { className: 'peek' }), box);
        const img = Object.assign(document.createElement('img'), { alt: '', decoding: 'async', src: was.src });
        Object.assign(img.style, { width: `${100 / (r - l)}%`, height: `${100 / (bt - t)}%`, left: `${(-l / (r - l)) * 100}%`, top: `${(-t / (bt - t)) * 100}%` });
        d.append(img);
        c.box.append(d);
      }
    }
  };
  let tinted = false;
  const tint = (on: boolean) => {
    tinted = on;
    for (const d of b.root.querySelectorAll('.chg.tint')) d.remove();
    if (on) for (const c of b.cards) {
      const ch = c.f.shot?.changed;
      if (ch?.boxes?.length && ch.v === c.f.shot!.v) for (const box of ch.boxes) c.box.append(place(c, Object.assign(document.createElement('div'), { className: 'chg tint' }), box));
    }
  };
  const plain = (e: KeyboardEvent) => !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !typing(e);
  b.on('keydown', (e: KeyboardEvent) => {
    if (e.code === 'KeyB' && plain(e)) peek(true);
    else if (e.code === 'KeyG' && plain(e) && !e.repeat) tint(!tinted);
  });
  b.on('keyup', (e: KeyboardEvent) => e.code === 'KeyB' && peek(false));
  b.on('blur', () => peek(false));
  const heat = () => {
    for (const c of b.cards) {
      const n = c.f.shot?.hot?.filter((t) => t > Date.now() - 36e5).length || 0;
      c.box.classList.toggle('hot', n > 0);
      c.box.style.setProperty('--heat', String(0.12 + 0.07 * Math.min(n - 1, 4))); // (1 save .12 … 5 and more .4)
    }
  };
  const every = setInterval(heat, 6e4); // (an hour old: no longer)
  b.signal.addEventListener('abort', () => clearInterval(every));
  /** The board was read (it opened, or the lab said it changed): frames with a new save's changes wait for their picture. */
  return () => {
    if (tinted) tint(true); // (on the frames as they are now)
    heat();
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
