// A board's videos (labit board add <board> clip.mp4): a video frame is a picture frame, its poster, and while it is on the
// screen and big enough to see, a hidden muted <video> plays and the board draws its frames in the poster's place (draw.ts:
// an external texture on WebGPU, drawImage in 2D), drawn again on each new frame of it. The ones nearest the middle of the
// view play, a few at a time; the rest show their posters. Frames of one sync group start together, are put back in step
// when one drifts a frame off, and start again together when the longest ends. With reduced motion: the poster, a tap plays it.
// One part of a board (state.ts).
import { coarse } from './state.ts';
import type { Card, Ctx, Pic } from './state.ts';

const MIN = 80; // a video smaller than this on the screen (its long side, px) shows its poster
const CAP = coarse ? 4 : 8; // the most that play at once (a phone: both pairs of a before/after board)
const STEP = 1 / 30; // a frame: a video of a sync group further off its group's clock than this is put back in step

export function videos(b: Ctx) {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const tapped = new Set<string>(); // with reduced motion, the videos a tap started
  // The videos live in the page, hidden: a video in no page may not play (WebKit).
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  b.root.append(box);
  const drop = (c: Pic & { vid?: HTMLVideoElement; vok?: boolean; vcv?: HTMLCanvasElement }) => {
    const v = c.vid;
    if (!v) return;
    v.pause();
    v.removeAttribute('src');
    v.load(); // (its decoder let go of)
    v.remove();
    c.vid = c.vcv = undefined;
    c.vok = false;
  };
  const group = (s: string) => b.cards.filter((c) => c.f.sync === s && c.vid);
  // A group's clock: its longest video.
  const lead = (s: string) => group(s).sort((p, q) => (q.vid!.duration || 0) - (p.vid!.duration || 0))[0];
  // A group is put in step once each of its videos can play: a new one at the time of the ones already in step, else all from
  // the start. (Each plays as soon as it is made: iOS loads no more than a video's size until play() is called, so a play
  // that waited for canplay never came: Leo, 8 Dec, "doesn't play on phone".)
  const inStep = new WeakSet<HTMLVideoElement>();
  const go = (s: string) => {
    const g = group(s);
    if (g.some((c) => c.vid!.readyState < 3)) return;
    const had = g.filter((c) => inStep.has(c.vid!));
    const t = had.length ? had.sort((p, q) => (q.vid!.duration || 0) - (p.vid!.duration || 0))[0].vid!.currentTime : 0;
    for (const c of g) {
      if (inStep.has(c.vid!)) continue;
      inStep.add(c.vid!);
      c.vid!.currentTime = Math.min(t, c.vid!.duration || t);
    }
  };
  const play = (v: HTMLVideoElement) => void v.play().catch(() => {});
  const start = (c: Card) => {
    const v = (c.vid = document.createElement('video'));
    const s = c.f.sync;
    // muted and playsinline as attributes, before its source: what iOS lets play with no tap, inline
    for (const a of ['muted', 'playsinline']) v.setAttribute(a, '');
    Object.assign(v, { muted: true, loop: !s, preload: 'auto', src: `${c.f.src}?video&v=${c.f.v || ''}` });
    box.append(v);
    play(v);
    let checked = 0;
    const next = () => (v.requestVideoFrameCallback ? v.requestVideoFrameCallback(frame) : requestAnimationFrame(frame));
    const frame = () => {
      if (c.vid !== v) return;
      const ok = v.readyState >= 2;
      // In 2D the frame is drawn once at the size it is shown (k in 16ths), and each draw of the board takes that: drawing the
      // whole video scaled down in every draw held WebKit's pans to 42 fps with four phone-sized recordings playing.
      if (ok && b.gl?.kind === '2d') {
        const k = Math.min(1, Math.ceil((16 * c.f.w * b.cam.z * devicePixelRatio) / (v.videoWidth || 1)) / 16);
        const cv = (c.vcv ||= document.createElement('canvas'));
        const [w, h] = [Math.max(1, Math.round(v.videoWidth * k)), Math.max(1, Math.round(v.videoHeight * k))];
        if (cv.width !== w || cv.height !== h) Object.assign(cv, { width: w, height: h });
        cv.getContext('2d')?.drawImage(v, 0, 0, w, h);
      }
      c.vok = ok;
      b.paint(); // (one draw a display frame, however many videos have a new frame)
      const l = s && lead(s)?.vid;
      if (l && l !== v && !v.seeking && performance.now() - checked > 500 && l.currentTime < v.duration) {
        checked = performance.now();
        if (Math.abs(v.currentTime - l.currentTime) > STEP) v.currentTime = l.currentTime;
      }
      next();
    };
    next();
    if (s) v.addEventListener('canplay', () => go(s), { once: true });
    // The group's longest one ended: all of it starts again (a shorter one waited on its last frame).
    if (s) v.addEventListener('ended', () => {
      if (lead(s)?.vid !== v) return;
      for (const g of group(s)) {
        g.vid!.currentTime = 0;
        play(g.vid!);
      }
    });
  };
  // Which videos play now: on the screen, big enough, nearest the middle first, CAP at most, a sync group whole.
  const pick = () => {
    if (b.signal.aborted) return;
    const { cam, view } = b;
    const on = b.cards.filter((c) => c.f.video).map((c) => {
      const f = c.f;
      const [x, y, w, h] = [(f.x + cam.x) * cam.z, (f.y + cam.y) * cam.z, f.w * cam.z, f.h * cam.z];
      const on = x < view.w && y < view.h && x + w > 0 && y + h > 0 && Math.max(w, h) >= MIN && (!still.matches || tapped.has(f.id));
      return { c, on, d: Math.hypot(x + w / 2 - view.w / 2, y + h / 2 - view.h / 2) };
    }).filter((o) => o.on);
    // A sync group counts whole: all of it plays or none (Leo, 8 Dec), its place by its member nearest the middle.
    const units = new Map<string, { d: number; cs: Card[] }>();
    for (const o of on) {
      const u = units.get(o.c.f.sync || o.c.f.id) || units.set(o.c.f.sync || o.c.f.id, { d: o.d, cs: [] }).get(o.c.f.sync || o.c.f.id)!;
      u.d = Math.min(u.d, o.d);
      u.cs.push(o.c);
    }
    const want: Card[] = [];
    for (const u of [...units.values()].sort((p, q) => p.d - q.d)) if (want.length + u.cs.length <= CAP) want.push(...u.cs);
    for (const c of b.cards) if (c.vid && !want.includes(c)) drop(c);
    for (const c of want) if (!c.vid) start(c);
    b.paint();
  };
  still.addEventListener('change', pick, { signal: b.signal });
  // A touch on the board plays the ones a browser held back till one (iOS in Low Power Mode plays nothing by itself).
  b.root.addEventListener('pointerdown', () => b.cards.forEach((c) => c.vid?.paused && !c.vid.ended && play(c.vid)), { signal: b.signal });
  // A tap on a video frame with reduced motion: it plays, or stops again.
  const tap = (id: string) => {
    if (!still.matches || !b.find(id)?.f.video) return;
    if (!tapped.delete(id)) tapped.add(id);
    pick();
  };
  return { pick, tap, drop };
}
