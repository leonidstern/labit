// The pen's line as it is drawn (hold D and drag): what each pointer move adds to the stroke. drag.ts hands every move
// here and keeps what comes back; the lines are drawn by ink.ts. Pure maths, so bench/drawings/pen-bench.mjs can run
// made-up hand movements through it in node.
export type Pt = { x: number; y: number; w?: number };
export type Sample = { x: number; y: number; t: number; pen: boolean; p: number }; // page px, ms, a pen, its pressure
export type Pen = { at: { x: number; y: number } | null; t: number }; // the pointer's last place before smoothing, and its time

// A browser sends one move a frame (60 per second), and the places the pen went through between two frames with it
// (getCoalescedEvents: a pen reports 240 a second, a good mouse 125): a quick circle drawn from one place a frame has
// corners 20 px apart. So each of them is smoothed in its own time, and a place that lies on the line between its
// neighbours (to a quarter px) is not kept: a slow or straight hand adds one point a frame, as before.
const tune = () => ({ lin: false, tau: 30, v0: 0.03, keep: 0.75, ...(globalThis as any).__penTune }); // TEMP
const FRAME = 1000 / 60;

function reduce(a: Pt[], lo: number, hi: number, out: Pt[]) {
  let max = tune().keep;
  let at = -1;
  const [p, q] = [a[lo], a[hi]];
  const d = Math.hypot(q.x - p.x, q.y - p.y);
  for (let i = lo + 1; i < hi; i++) {
    const h = d < 1e-6 ? Math.hypot(a[i].x - p.x, a[i].y - p.y) : Math.abs((q.y - p.y) * a[i].x - (q.x - p.x) * a[i].y + q.x * p.y - q.y * p.x) / d;
    if (h > max) [max, at] = [h, i];
  }
  if (at < 0) return;
  reduce(a, lo, at, out);
  out.push(a[at]);
  reduce(a, at, hi, out);
}

// The points one move adds after the stroke's last point q (one or more): s are the move's own places, the last being
// where the pointer is now.
export function penMove(pen: Pen, q: Pt | undefined, s: Sample[]): Pt[] {
  const now = s[s.length - 1];
  const { x, y } = now;
  const r = pen.at;
  const speed = r ? Math.hypot(x - r.x, y - r.y) / Math.max(1, now.t - (pen.t || now.t - 16)) : 0; // px a ms
  // A pen's pressure sets the width; a mouse or finger draws thinner the faster it moves (Leo's pick 4, 20 Nov).
  const want = now.pen && now.p > 0 ? 1.5 + now.p * 4 : Math.max(1.6, Math.min(5, 5 - speed * 1.8));
  // A light smoothing (Leo, 23 Nov): a point goes most of the way to the pointer, all of it on a quick hand, so a slow
  // hand's shake is taken out and the line never trails. Where the hand turns sharply (an arrow's head, a corner) the
  // line goes through the pointer's own turning point: smoothing there cut the head short and left a jump at the end
  // (Leo, 23 Nov: "i draw big one but it draws it weirdly small").
  const turn = q && r && Math.hypot(r.x - q.x, r.y - q.y) > 2 ? Math.atan2(y - r.y, x - r.x) - Math.atan2(r.y - q.y, r.x - q.x) : 0;
  const sharp = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.9; // over about 50°
  const tau = (tune().lin ? Math.max(0, tune().tau * (1 - speed)) : tune().tau / (1 + speed / tune().v0)); // ms the line trails the pointer by: none from 1 px a ms
  const run: Pt[] = [q || { x: s[0].x, y: s[0].y }];
  let was = pen.t || now.t - FRAME;
  let cur: Pt | undefined = sharp ? { x: r!.x, y: r!.y, w: q?.w } : q;
  if (sharp) run.push({ x: r!.x, y: r!.y, w: want });
  for (const m of s) {
    const f = Math.max(1, m.t - was) / FRAME; // how many frames this place came after the last
    was = m.t;
    const k = !cur || sharp || !tau ? 1 : 1 - Math.exp(-(f * FRAME) / tau);
    const w = cur?.w ? cur.w + (want - cur.w) * (1 - 0.5 ** f) : want;
    cur = { x: cur ? cur.x + (m.x - cur.x) * k : m.x, y: cur ? cur.y + (m.y - cur.y) * k : m.y, w };
    run.push(cur);
  }
  pen.at = { x, y };
  pen.t = now.t;
  const out: Pt[] = [];
  reduce(run, 0, run.length - 1, out);
  if (run.length > 1) out.push(run[run.length - 1]);
  return out;
}

// A move's own places: the ones the browser folded into it, and the move itself when it folded none (or cannot say).
export function penPlaces(e: PointerEvent): Sample[] {
  const all = e.getCoalescedEvents?.();
  return (all?.length ? all : [e]).map((m) => ({ x: m.pageX, y: m.pageY, t: m.timeStamp, pen: e.pointerType === 'pen', p: m.pressure }));
}

// Where the pen is heading, when the browser says (getPredictedEvents: a pen's or finger's next places, a frame or two on):
// half of the way to the last of those within 24 ms, and at most 20 px from the pen. A straight carry-on is right on a
// straight stretch and overshoots a turn (a scribble's by up to 15 px), so only half of it is drawn, and for one frame.
export function penAhead(e: PointerEvent): { x: number; y: number } | null {
  const all = e.getPredictedEvents?.();
  if (!all?.length) return null;
  let p = all[0];
  for (const m of all) if (m.timeStamp - e.timeStamp <= 24) p = m;
  const [dx, dy] = [(p.pageX - e.pageX) / 2, (p.pageY - e.pageY) / 2];
  const f = Math.min(1, 20 / (Math.hypot(dx, dy) || 1));
  return { x: e.pageX + dx * f, y: e.pageY + dy * f };
}
