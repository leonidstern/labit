// The pen's line as it is drawn (hold D and drag): what each pointer move adds to the stroke. drag.ts hands every move
// here and keeps what comes back; the lines are drawn by ink.ts. Pure maths, so bench/drawings/pen-bench.mjs can run
// recorded and made-up hand movements through it in node.
export type Pt = { x: number; y: number; w?: number };
export type Sample = { x: number; y: number; t: number; pen: boolean; p: number }; // page px, ms, a pen, its pressure
export type Pen = { at: { x: number; y: number } | null; t: number }; // the pointer's last place before smoothing, and its time

// The points one move adds after the stroke's last point q (none to two).
export function penMove(pen: Pen, q: Pt | undefined, s: Sample): Pt[] {
  const { x, y } = s;
  const r = pen.at;
  const speed = r ? Math.hypot(x - r.x, y - r.y) / Math.max(1, s.t - (pen.t || s.t - 16)) : 0; // px a ms
  pen.t = s.t;
  // A pen's pressure sets the width; a mouse or finger draws thinner the faster it moves (Leo's pick 4, 20 Nov).
  const want = s.pen && s.p > 0 ? 1.5 + s.p * 4 : Math.max(1.6, Math.min(5, 5 - speed * 1.8));
  const w = q?.w ? (q.w + want) / 2 : want;
  // A light smoothing (Leo, 23 Nov): a point goes most of the way to the pointer, all of it on a quick hand, so a slow
  // hand's shake is taken out and the line never trails. Where the hand turns sharply (an arrow's head, a corner) the
  // line goes through the pointer's own turning point: smoothing there cut the head short and left a jump at the end
  // (Leo, 23 Nov: "i draw big one but it draws it weirdly small").
  const turn = q && r && Math.hypot(r.x - q.x, r.y - q.y) > 2 ? Math.atan2(y - r.y, x - r.x) - Math.atan2(r.y - q.y, r.x - q.x) : 0;
  const sharp = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > 0.9; // over about 50°
  const k = !q || sharp ? 1 : Math.min(1, 0.7 + speed * 0.3);
  const from = sharp ? r : q;
  pen.at = { x, y };
  const out: Pt[] = [];
  if (sharp) out.push({ x: r!.x, y: r!.y, w });
  out.push({ x: from ? from.x + (x - from.x) * k : x, y: from ? from.y + (y - from.y) * k : y, w });
  return out;
}
