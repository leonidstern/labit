// The camera moving: one write per frame, the rest after it, which pictures are near the view, the glides and flights, the
// box changing size, and where the camera is kept. One part of a board (state.ts); the camera's own sums are camera.ts.
import { clamp, fitAll } from './camera.ts';
import type { Cam } from './camera.ts';
import type { Card, Ctx } from './state.ts';

/** A board of more frames than this keeps only the boxes near the view in the page (boxesNear). */
export const BIG = 1500;
export const READ = 0.75; // a page's words readable: its 13 px text about 10 px on the screen

// localStorage as JSON: read (no value given) or written; nothing when it can't be (a private window, blocked site data).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ls = (k: string, v?: unknown): any => {
  try {
    // (none stored: JSON.parse(null) is null)
    return v === undefined ? JSON.parse(localStorage.getItem(k) as string) : localStorage.setItem(k, JSON.stringify(v));
  } catch {}
};

export function mover(b: Ctx) {
  let checked = { x: 1e9, y: 1e9, z: 0 }; // the camera at the last wake/cull check
  let still: ReturnType<typeof setTimeout> | undefined;
  let movedAt = -1e9; // when the camera last moved
  let layered = false; // the camera is moving
  let paintedZ = 0; // the zoom the pictures were last sized for
  let sharpAt = 0; // the zoom past which a near frame's picture is no longer sharp enough (paintCam)
  // The camera a view left the board at, kept for this board on this page (opts.keep), so reopened it is where it was
  // (Leo, 21 Nov: "closing/opening board drawer should not move zoom/position inside board"). Only once moved by hand.
  const keepCam = () => b.opts.keep && b.moved && ls(b.opts.keep, { x: Math.round(b.cam.x), y: Math.round(b.cam.y), z: +b.cam.z.toFixed(4) });
  const keptCam = (): Cam | null => {
    const c = b.opts.keep && ls(b.opts.keep);
    return c && [c.x, c.y, c.z].every(Number.isFinite) && c.z > 0 ? c : null;
  };
  // The camera in the address (opts.hash), as #x,y,z.
  const writeHash = () => {
    if (!b.latest) return; // not read yet: its camera is the one it starts with, not a place (a reload then opened on nothing: Leo, 7 Dec)
    try {
      history.replaceState(history.state, '', `#${Math.round(b.cam.x)},${Math.round(b.cam.y)},${b.cam.z.toFixed(3)}`);
    } catch {}
  };

  // One camera write per frame: a trackpad sends two or three wheel events a frame, each was a transform and a pin redraw
  // (Leo, 19 Nov: "lags a lot"). draw(): the camera moved (the world's boxes go with it, the widget's pins with them, and the
  // board is drawn); paint(): only the board is drawn again (a picture came, the pointer is over another frame).
  let drawFrame = 0;
  let camMoved = false;
  let sizing = false; // the box is changing size: fitted and held to its edges again once it rests
  const draw = () => {
    camMoved = true;
    drawFrame ||= requestAnimationFrame(paintCam);
  };
  const paint = () => {
    drawFrame ||= requestAnimationFrame(paintCam);
  };
  // The ghost of a picture being added keeps its size on the screen by --iz, 1 / zoom, written once the camera rests.
  const sizeGhost = () => b.world.style.setProperty('--iz', String(1 / b.cam.z));
  const paintCam = () => {
    drawFrame = 0;
    if (b.signal.aborted) return;
    b.paintNow();
    if (!camMoved) return;
    camMoved = false;
    const { cam } = b;
    b.world.style.transform = `scale(${cam.z}) translate(${cam.x}px,${cam.y}px)`;
    if (cam.z !== paintedZ) {
      const ahead = cam.z > paintedZ ? Math.min(2, Math.max(1.25, (cam.z / paintedZ) ** 8)) : 1; // (where the zoom will be some 8 frames on)
      if (!layered || !b.shown) sizeGhost();
      // (else what is sized by --iz would grow and shrink with the pinch, then jump: a frame's ‹ › keeps its size in this same
      // frame, as the names drawn beside it do (only those few, not the whole board's style); the changed spots hide till
      // it rests. Leo, 11 Dec: "text weirdly resizing on pinch", "in sync with text on left")
      else {
        b.world.classList.add('scaling');
        for (const v of b.world.querySelectorAll<HTMLElement>('.vf')) v.style.setProperty('--vz', String(1 / cam.z));
      }
      // Mid-move a picture is only made sharper (pictures.ts pictureOf): zooming out, none is; zooming in, only once the zoom
      // passes the first one's size (sharpAt). Only a frame near the view has one to size (wake's list). Going over 30 000
      // frames on each frame of a zoom was 2 ms of it (Leo, 11 Dec: "make board much bigger").
      const zin = cam.z > paintedZ;
      paintedZ = cam.z;
      if (zin && cam.z * ahead > sharpAt) {
        const dpr = devicePixelRatio || 1;
        sharpAt = Infinity;
        // (the frames near the view now, not all those near it since the zoom began: zooming into one spot from far out, the
        // whole board was made sharper on each step and its pictures filled 40 GB till Chrome gave up; Leo, 11 Dec, "it lags")
        const { view } = b;
        const [mx, my] = [Math.max(200, view.w / 2) / cam.z, Math.max(200, view.h / 2) / cam.z];
        for (const c of b.inRect(-cam.x - mx, -cam.y - my, -cam.x + view.w / cam.z + mx, -cam.y + view.h / cam.z + my)) {
          if (!c.near) continue;
          b.pictureOf(c, false, ahead);
          const have = c.f.kind === 'image' ? (c.job ? c.want || 0 : c.at || 0) : 0; // (a page has its strips to sharpen: always)
          sharpAt = Math.min(sharpAt, have / (c.f.w * dpr));
        }
      }
      const pc = `${Math.round(cam.z * 100)}%`;
      if (b.zoomBtn.textContent !== pc) b.zoomBtn.textContent = pc;
    }
    // The widget moves the board's pins with it, in this same frame (detail.camera: only the camera moved, so that is
    // all it does: a whole redraw of the widget on every frame of a pinch took 70 ms a frame; Leo, 19 Nov: "zoom feels
    // weird, slow").
    dispatchEvent(b.whole ? new Event('lab-board-moved') : new CustomEvent('lab-board-moved', { detail: { camera: [cam.x, cam.y, cam.z], box: [b.ox, b.oy, b.view.w, b.view.h] } }));
    b.whole = false;
  };
  // Drawn now, not in the next frame's callback (the camera as it is, its frames in it).
  const flush = () => {
    cancelAnimationFrame(drawFrame);
    paintCam();
  };
  // Once the camera has rested (REST: a trackpad's short pauses between strokes are no rest) pictures are fetched at their
  // new size and the address is written: nothing is loaded and no timer is set per event mid-gesture.
  const REST = 180;
  const rest = () => {
    still = undefined;
    if (b.signal.aborted) return;
    const left = REST - (performance.now() - movedAt);
    if (left > 1) return void (still = setTimeout(rest, left));
    if (sizing) {
      sizing = false;
      // Once the person has arranged the board the board is never fitted again: it keeps its zoom (Leo, 21 Nov: "do not zoom
      // images on board on resize board"). Till then a new size fits it, as the view settles.
      return go(b.moved || b.kept ? b.cam : fitAll(b.boxes(), b.view), false); // (which rests again)
    }
    layered = false;
    sizeGhost();
    b.world.classList.remove('scaling');
    for (const v of b.world.querySelectorAll<HTMLElement>('.vf')) v.style.removeProperty('--vz'); // (--iz again)
    wake();
    keepCam();
    if (!b.opts.hash) return;
    writeHash();
  };
  // A reload before the camera rested still comes back where it was: the address takes the camera as the page goes.
  if (b.opts.hash) addEventListener('pagehide', writeHash);
  const moving = () => {
    movedAt = performance.now();
    layered = true;
    still ||= setTimeout(rest, REST);
  };
  // The camera goes to next, held to the board's edges: past an edge it just stops (Leo, 19 Nov: "remove weird bounce
  // on edge of canvas": it gave way and sprang back). pan: a move that keeps a fitted frame's focus (a phone's swipe).
  let nudging = 0; // the camera's glide to a draft pin (api.nudge)
  let aim: number | null = null; // where a glide under way ends
  let home: number | null = null; // where the camera was before that glide (api.nudgeBack takes it there again)
  const go = (next: Cam, user = true, pan = false, camOnly = false) => {
    const c = camOnly ? next : clamp(next, b.boxes(), b.view, b.cam); // a glide's steps are its own (api.nudge): held to the edges, each would jump to them
    if (user) b.moved = true;
    if (user) home = null; // moved by hand: it stays where the hand left it
    if (user && (!pan || Math.abs(c.z - b.cam.z) > 1e-6)) b.focus = false;
    if (!user && !camOnly) b.whole = true; // the board itself changed (its box, its frames): the widget draws everything again
    b.cam = c;
    draw();
    moving();
    // A picture coming into view is fetched at once; one going out of it waits for the rest.
    const { cam } = b;
    if (Math.abs(cam.x - checked.x) * cam.z > 64 || Math.abs(cam.y - checked.y) * cam.z > 64 || Math.abs(cam.z / (checked.z || 1) - 1) > 0.05) wake(false);
  };

  // Which pictures are near the view: within half a view of it, so a pan finds the next ones there. Mid-move (load false) a
  // picture only ever comes, never goes.
  // On a big board only the frames near the view (a view's width round it) and 40 px or more on the screen have their box in
  // the page, and those something is shown in or held to (a pin: api.ts box, a live page, what a save changed): 30 000 boxes were 25 ms of style each time
  // a class on the world changed (Leo, 11 Dec: "make board much bigger"). Moving, boxes only come; at rest the far ones go.
  const placed = new Set<Card>();
  const boxesNear = (rest: boolean) => {
    if (b.cards.length <= BIG) {
      if (placed.size) for (const c of b.cards) if (!c.box.isConnected) b.world.append(c.box);
      return placed.clear();
    }
    const { cam, view } = b;
    const [mx, my] = [view.w / cam.z, view.h / cam.z];
    const near = b.inRect(-cam.x - mx, -cam.y - my, -cam.x + 2 * mx, -cam.y + 2 * my);
    // (a frame under 40 px on the screen shows nothing in its box: its ‹ › and title go then, mount.ts .small; nor does an
    // empty box, a picture's with no name: the board draws the picture. 10 000 of them came and went as a zoom rested, 0.6 s
    // of Safari each time: Leo, 11 Dec, "30k feels laggy")
    const big = near.filter((c) => c.box.firstChild && c.f.w * cam.z >= 40);
    for (const c of big) {
      if (!c.box.isConnected) b.world.append(c.box);
      placed.add(c);
    }
    if (!rest) return;
    const now = new Set(big);
    for (const c of placed) {
      const gone = b.cards[c.gi ?? -1] !== c; // (taken off the board: frames.ts removed its box)
      if (gone || (!now.has(c) && !c.held && !c.live && !c.box.matches('[data-lab-anchor],.hot,.upd,.bld,.in,.fresh,.pick') && !c.box.querySelector('.chg,.same'))) {
        if (!gone) c.box.remove();
        placed.delete(c);
      }
    }
  };
  function wake(load = true) {
    if (b.signal.aborted) return;
    const { cam, view } = b;
    checked = { ...cam };
    const [mx, my] = [Math.max(200, view.w / 2), Math.max(200, view.h / 2)];
    // Nearest the middle of the view first: the first turns to fetch a picture go to the frames in it, not to the first
    // frames of the board around it.
    const mid = (c: Card) => Math.hypot((c.f.x + c.f.w / 2 + cam.x) * cam.z - view.w / 2, (c.f.y + c.f.h / 2 + cam.y) * cam.z - view.h / 2);
    const isClose = (f: Card['f']) => (f.x + f.w + cam.x) * cam.z > -mx && (f.x + cam.x) * cam.z < view.w + mx && (f.y + f.h + cam.y) * cam.z > -my && (f.y + cam.y) * cam.z < view.h + my;
    // Mid-move only the frames near the view, or near it before, have anything to do: a far one waits for the camera to
    // rest. Sorting and asking all of them was 4 ms of a frame with 8000 on the board, every few frames of a zoom (Leo, 11 Dec).
    // (mid-move only the ones that came near: those near already are sized as the camera moves, paintCam; found by grid.ts,
    // not by going over all of them: 9 ms of a wheel event with 30 000 frames near)
    const todo = load ? b.cards : b.inRect(-cam.x - mx / cam.z, -cam.y - my / cam.z, -cam.x + (view.w + mx) / cam.z, -cam.y + (view.h + my) / cam.z).filter((c) => !c.near);
    for (const c of todo.map((c) => [mid(c), c] as const).sort((p, q) => p[0] - q[0]).map((o) => o[1])) {
      const close = isClose(c.f);
      if (close || load) c.near = close;
      b.pictureOf(c, load);
    }
    sharpAt = 0; // (looked at again on the next zoom in)
    boxesNear(load);
    // Videos start and stop once the camera rests, not at each step of a zoom or a pan (each start and stop costs Safari
    // a pass over all its media: videos.ts).
    if (load) b.videos();
    b.live.pick(load);
  }

  // The camera's flight in to a pin opened far out (api.look): the zoom grows evenly (each step the same times bigger), and
  // the pin's spot goes from where it is on the screen to the middle, a third down (room for its comment under it), eased
  // out over ~0.4 s. A hand on the board (a wheel, a drag) stops it where it is.
  let flying = 0;
  const fly = (wx: number, wy: number, z1: number) => {
    cancelAnimationFrame(flying);
    const z0 = b.cam.z;
    const [s0x, s0y] = [(wx + b.cam.x) * z0, (wy + b.cam.y) * z0];
    const [s1x, s1y] = [b.view.w / 2, b.view.h / 3];
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
    const t0 = performance.now();
    let mine: Cam | null = null;
    const step = (now: number) => {
      if (b.signal.aborted || (mine && b.cam !== mine)) return; // (moved by something else since: that wins)
      const t = ms ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1;
      const e = 1 - (1 - t) ** 3;
      const z = z0 * (z1 / z0) ** e;
      go({ z, x: (s0x + (s1x - s0x) * e) / z - wx, y: (s0y + (s1y - s0y) * e) / z - wy });
      mine = b.cam;
      if (t < 1) flying = requestAnimationFrame(step);
    };
    step(t0);
  };
  // The camera's glide up or down (api.nudge), not one frame (Leo, 21 Nov: "scrolling position to pin can be smoother"). It
  // goes with a phone's keyboard and the comment's sheet, so it moves as they do: off at once and settling, about 0.3 s
  // (eased in and out over 0.42 s it started after them and was still going when they had stopped). The camera alone: the
  // widget moves the pins and the open box with it and draws nothing again (drawn again on each step, the box was made
  // anew and took the cursor every frame of the glide).
  const glide = (to: number, done?: () => void) => {
    const from = b.cam.y;
    aim = to;
    cancelAnimationFrame(nudging);
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : Math.min(380, 240 + Math.abs(to - from) * b.cam.z * 0.3);
    const t0 = performance.now();
    const step = (now: number) => {
      if (b.signal.aborted) return;
      const k = ms ? Math.min(1, Math.max(0, (now - t0) / ms)) : 1; // (a frame's own time can be a little before t0: never backwards)
      go({ ...b.cam, y: from + (to - from) * (1 - (1 - k) ** 3) }, false, true, true);
      if (k < 1) return void (nudging = requestAnimationFrame(step));
      nudging = 0;
      aim = null;
      done?.();
    };
    step(t0);
  };
  // The camera glides by dy screen px (the keyboard is up: a draft pin comes above its sheet), past the board's edges if it must.
  // (Again while it glides, e.g. the keyboard coming up under a sheet already open: from where that glide was going.)
  const nudge = (dy: number) => {
    home ??= b.cam.y;
    glide((nudging && aim != null ? aim : b.cam.y) + dy / b.cam.z);
  };
  // What is left of a glide under way, in screen px (a pin read now is that far from where the glide leaves it).
  const nudgeRest = () => (nudging && aim != null ? (aim - b.cam.y) * b.cam.z : 0);
  // …and back to where it was before; done once it is there (at once when it never left).
  const nudgeBack = (done?: () => void) => {
    const to = home;
    if (to == null) return void (cancelAnimationFrame(nudging), done?.());
    glide(to, () => ((home = null), done?.()));
  };

  // The box changed size (the window, or a page's view dragged smaller): everything fits again until the camera was moved.
  // While it changes (a view's edge being dragged) what is on the screen stays where it is: the camera goes with the
  // box's corner, nothing is fitted again, no frame is woken and the widget draws nothing but what the edge crosses.
  // Once it rests the board fits again (or is held to its edges, when the camera was moved), in one step (Leo, 19 Nov:
  // "when moving size of boards its sometimes flickering weirdly on some points": it fitted and drew all of it per step).
  let ro: ResizeObserver | null = null;
  const watch = () => {
    let sized = false;
    ro = new ResizeObserver(() => {
      const [px, py, pv] = [b.ox, b.oy, b.view];
      b.measure();
      if (!sized || !b.cards.length) return void ((sized = true), go(b.moved ? b.cam : fitAll(b.boxes(), b.view), false));
      if (px === b.ox && py === b.oy && pv.w === b.view.w && pv.h === b.view.h) return; // already drawn at this size
      // What is on the board stays where it is in the view, its zoom and place, as the view's edge moves (Leo, 21 Nov:
      // "closing/opening board drawer should not move zoom/position inside board").
      sizing = true;
      cancelAnimationFrame(drawFrame);
      camMoved = true;
      paintCam(); // now, before this frame is drawn (a frame later the frames would trail the edge by one step of the drag)
      moving();
    });
    ro.observe(b.root);
  };
  // destroy(): the size watch, the next frame and the rest let go of.
  const stop = () => {
    ro?.disconnect();
    cancelAnimationFrame(drawFrame);
    clearTimeout(still);
  };
  return { draw, paint, flush, go, wake, boxesNear, keepCam, keptCam, writeHash, fly, nudge, nudgeRest, nudgeBack, watch, stop };
}
