// Input: the board owns its surface (these run before the widget's own listeners). Pointer presses pick, move, draw a box
// or pan; a finger pans, pinches and holds to pin; the wheel and a trackpad pan and zoom. One part of a board (state.ts).
import { panBy, zoomAt } from './camera.ts';
import { coarse } from './state.ts';
import type { BoardWidget, Ctx, Down } from './state.ts';

export function input(b: Ctx) {
  const { on } = b;
  const focused = () => (b.scope instanceof ShadowRoot ? b.scope.activeElement : document.activeElement) as HTMLElement | null;
  const ours = (e: Event) => b.inside(e, b.zoomBox) || e.composedPath().some((t) => t instanceof Element && t.classList.contains('fd')); // its own clicks (the zoom, find), not the board's
  // Points are the box's own: the screen's less where the box is.
  const at = (e: { clientX: number; clientY: number }) => b.cardAt(e.clientX, e.clientY)?.f.id || '';
  // A frame's name over it (paint.ts: 12 px, 4 px above its top, as wide as the frame; none under 40 px): its handle. Frames
  // move by their name, as in Figma; a drag inside one picks what is in it (Leo, 11 Dec: "make move canvases by its header
  // like figma, but allow select inside").
  const headAt = (e: { clientX: number; clientY: number }) => {
    const { cam } = b;
    const [x, y] = [e.clientX - b.ox, e.clientY - b.oy];
    return b.cards.findLast((c) => {
      const [l, t, w] = [(c.f.x + cam.x) * cam.z, (c.f.y + cam.y) * cam.z, c.f.w * cam.z];
      return w >= 40 && x >= l && x <= l + w && y >= t - 22 && y < t;
    })?.f.id || '';
  };
  const mine = (e: Event) => b.inside(e, b.root) || b.inside(e, handLayer);
  const pts = new Map<number, { x: number; y: number }>();
  let holdTimer = 0;
  let late = 0; // a hold's comment, opened 150 ms after the lift when no click comes
  // A phone comments by holding, as on a page (Leo, 19 Nov: "can't leave a comment" on the board): a finger that stays
  // put for 400 ms with comments on drops a pin there; moving first is a pan or a swipe, as before.
  const boardWidget = () => (window as unknown as { __labBoardWidget?: BoardWidget }).__labBoardWidget;
  let tap = { at: 0, x: 0, y: 0 };
  let pinch = 0;
  // On a computer a plain drag draws a box that picks frames, or moves the picked ones when it starts on a frame; the board
  // pans with Space and a drag (the hand), the middle or a side button (Leo, 26 Nov), or a trackpad's two fingers / the wheel (Leo, 21 Nov: "Plain
  // drag selects, Space pans"). ⌥ makes a click a pin and a drag an area, the widget's (Leo, 21 Nov: "regular cursor to
  // operate on boards opt to call comment"). A finger pans, and a hold pins.
  let theirs = false; // this press went to the widget (comment mode): its click isn't eaten
  // While Space is held one still layer lies over the whole board, frames and pins included, with the hand on it: no
  // frame, pin or pointer rule under it can show its own cursor between frames (Leo, 19 Nov: "switch to hand
  // flickering"). Put there once on the key going down, never on its repeats, and taken away when it is let go.
  let handLayer: HTMLElement | null = null;
  const hand = () => {
    const { root, down, space } = b;
    const grab = space || Boolean(down?.mid);
    if (root.classList.contains('grab') !== grab) b.paint();
    root.classList.toggle('grab', grab);
    root.classList.toggle('grabbing', grab && Boolean(down?.hand));
    if (space && !handLayer) {
      b.measure();
      handLayer = document.createElement('div');
      handLayer.id = 'lab-hand';
      handLayer.setAttribute('data-lab-off', '');
      Object.assign(handLayer.style, { left: `${b.ox}px`, top: `${b.oy}px`, width: `${b.view.w}px`, height: `${b.view.h}px` });
      (b.scope instanceof ShadowRoot ? b.scope : document.documentElement).append(handLayer);
    } else if (!space && handLayer && !down?.hand) {
      handLayer.remove();
      handLayer = null;
    }
    handLayer?.classList.toggle('grabbing', Boolean(down?.hand));
  };
  const eat = (e: Event) => (e.stopImmediatePropagation(), e.preventDefault());
  // The board has the plain pointer, to pan and look; ⌥ held gives it the pin pointer (the page's, inherited) and a click
  // then comments (Leo, 21 Nov: "regular cursor to operate on boards opt to call comment").
  // A click on the board pins with the pin tool picked (C, the bar's pin), and with ⌥ held on the arrow: the other way round
  // it picks and moves frames (Leo, 26 Nov: "cant comment pin on board": the board pinned only on ⌥, which the pin tool turns
  // into "use", so with it picked nothing pinned at all).
  const pins = (altKey: boolean) => !boardWidget()?.pinning() === altKey;
  const setAlt = (v: boolean) => {
    const was = b.root.classList.contains('alt');
    if (b.root.classList.toggle('alt', pins((b.alt = v))) !== was) b.paint(); // (no green ring under the pin pointer)
  };
  on('keydown', (e: KeyboardEvent) => setAlt(e.altKey), true);
  on('keyup', (e: KeyboardEvent) => setAlt(e.altKey), true);
  on('blur', () => setAlt(false));
  on('pointermove', (e: PointerEvent) => {
    setAlt(e.altKey);
    b.last = b.inBox(e.clientX, e.clientY) ? { x: e.clientX, y: e.clientY } : null;
    // The frame under a mouse wears the ring (what a click picks), found by the point: the boxes are see-through.
    const h = b.hovers && e.pointerType === 'mouse' && !pts.size && b.last && mine(e) ? at(e) || headAt(e) : ''; // (its name too: what moves it)
    if (h !== b.hover) {
      b.hover = h;
      b.paint();
    }
  }, true);
  b.root.addEventListener('pointerleave', () => b.hover && ((b.hover = ''), b.paint()), { signal: b.signal });

  on('pointerdown', (e: PointerEvent) => {
    if (!mine(e) || ours(e)) return;
    // labit's right-click menu open (a video's motion menu): this press only closes it, as on a page. The board's press
    // listener comes before the widget's, and stopped the press, so the menu stayed (Leo, 9 Dec: "its stuck").
    if (boardWidget()?.menuPress?.(e)) return void eat(e);
    const w = boardWidget(); // (a press on the board lets the picked drawings go: Shift keeps them, for a box to add to)
    if (w?.S?.inkSel && !e.shiftKey && !e.composedPath().some((n) => (n as Element).matches?.('.ink.sel'))) {
      w.S.inkSel = null;
      w.render?.();
    }
    b.live.leave(); // a press outside the page that had the pointer: the board's again (one in it never comes here)
    if (b.zoomBox.classList.contains('open')) b.zoomBox.classList.remove('open');
    b.measure();
    theirs = false;
    // Only the primary button: the middle and side buttons pan with the pin or draw tool picked too (Leo, 4 Dec: "side mouse
    // buttons and wheel doesnt grab board anymore": with the pin tool on they went to the widget and nothing moved).
    if (e.pointerType !== 'touch' && e.button === 0 && !b.space && !pts.size && boardWidget() && (pins(e.altKey) || boardWidget()!.drawing?.())) {
      theirs = true; // a pin (pins(), above, or D, drawing), no Space: the widget's own click (a pin) and drag (an area, or ink)
      return;
    }
    eat(e);
    (document.activeElement as HTMLElement | null)?.blur?.();
    focused()?.blur?.();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    b.root.setPointerCapture?.(e.pointerId);
    if (pts.size === 2) {
      const [p, q] = [...pts.values()];
      pinch = Math.hypot(p.x - q.x, p.y - q.y);
      if (b.down) b.down.far = true; // a second finger: this was no tap
    } else {
      // A mouse or pen's primary button picks and moves (Space or another button: the hand); a finger pans.
      const plain = !coarse && e.pointerType !== 'touch' && e.button === 0 && !b.space;
      const head = plain ? headAt(e) : '';
      const down: Down = (b.down = { x: e.clientX, y: e.clientY, id: head || at(e), head: Boolean(head), far: false, at: performance.now(), t: e.timeStamp, hand: !plain, mid: e.pointerType !== 'touch' && [1, 3, 4].includes(e.button), shift: e.shiftKey });
      hand();
      clearTimeout(holdTimer);
      if (plain && down.id) {
        b.pressed = down.id; // a picture's name shows as the press starts
        b.paint();
      }
      if (e.pointerType === 'touch') {
        const d = down;
        holdTimer = window.setTimeout(() => {
          const w = boardWidget();
          if (b.down !== d || d.far || pts.size !== 1 || !w?.holding?.()) return;
          d.held = true; // the comment opens on the lift (below), as a page's hold does: opened now, the lift closed it
          navigator.vibrate?.(8);
        }, 400);
      }
    }
  }, true);
  const endPress = () => {
    if (!pts.size && !b.down) return;
    pts.clear();
    pinch = 0;
    clearTimeout(holdTimer);
    // A box being drawn goes. Frames being moved stay where they were taken, and are written: Safari ends a fast mouse
    // drag's capture, or sends a move with no button, before its lift, and the frames jumped back (Leo, 11 Dec: "cant drag
    // fast with mouse on canvases in safari they turning back to place").
    if (b.down?.mode) drop(b.down, b.down.mode !== 'move');
    b.down = null;
    hand();
  };
  on('pointermove', (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    // A mouse with no button down is no drag (Leo, 11 Dec: "after context menu sometimes mouse sticking to pan"): the lift of a
    // right click went to labit's menu, and the board, which never saw it, kept panning with the bare mouse.
    if (e.pointerType === 'mouse' && !e.buttons) return void endPress();
    boardWidget()?.pointer?.(e); // (the drawn pin pointer still follows the mouse: eaten, it stayed where the pan began)
    eat(e);
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    if (pts.size === 2) {
      const o = [...pts.entries()].find(([id]) => id !== e.pointerId)![1];
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const d = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      const mid = { x: (e.clientX + o.x) / 2 - b.ox, y: (e.clientY + o.y) / 2 - b.oy };
      if (pinch) b.go(panBy(zoomAt(b.cam, mid.x, mid.y, b.cam.z * (d / pinch), b.boxes(), b.view), dx / 2, dy / 2));
      pinch = d;
      return;
    }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { down } = b;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > (down.hand ? 6 : 4)) {
      down.far = true;
      clearTimeout(holdTimer);
    }
    if (down?.held) return; // the hold made a pin: the finger lifting off doesn't pan
    if (down?.far && down.hand) {
      boardWidget()?.panned?.(); // (an open comment stays open, carried along: boardcam.ts)
      b.go(panBy(b.cam, dx, dy), true, true); // a finger or the hand: the board stops at its edge
    }
    else if (down?.far) drag(down, e);
  }, true);
  // The box over the canvas (in the box's own px) while one is drawn.
  const marq = Object.assign(document.createElement('div'), { className: 'marq', hidden: true });
  marq.setAttribute('data-lab-off', '');
  b.root.append(marq);
  // A press that is no pan, gone 4 px: on a frame it moves the picked frames (that frame becomes the pick first, with Shift one
  // more), on the canvas it draws a box and the frames it touches are the pick (Shift: besides those picked already).
  // Does the line from (x0, y0) to (x1, y1) cross the box l t r b (Liang–Barsky)?
  const touches = (x0: number, y0: number, x1: number, y1: number, l: number, t: number, r: number, bt: number) => {
    let [a, z] = [0, 1];
    const [dx, dy] = [x1 - x0, y1 - y0];
    for (const [p, q] of [[-dx, x0 - l], [dx, r - x0], [-dy, y0 - t], [dy, bt - y0]]) {
      if (!p) {
        if (q < 0) return false;
      } else if (p < 0) a = Math.max(a, q / p);
      else z = Math.min(z, q / p);
    }
    return a <= z;
  };
  const drag = (d: Down, e: PointerEvent) => {
    if (!d.mode) {
      // On a frame's head, or anywhere on one of several picked frames: the pick moves (Leo, 12 Dec: "selecting many things
      // should allow me to move them"). Inside one frame alone, a box is drawn, picking what is wholly in it.
      d.mode = d.head || (d.id && !d.shift && b.picks.size > 1 && b.picks.has(d.id)) ? 'move' : 'marq';
      d.inside = Boolean(d.id); // (a box begun in a frame picks what is wholly in it, not the frame it began in)
      if (d.mode === 'move') {
        if (!b.picks.has(d.id)) b.pickFrames(d.shift ? [...b.picks, d.id] : [d.id]);
        d.start = new Map([...b.picks].map((id) => [id, { x: b.find(id)!.f.x, y: b.find(id)!.f.y }]));
      } else {
        d.base = new Set(d.shift ? b.picks : []);
        d.inks = d.shift ? boardWidget()?.S?.inkSel || '' : '';
        marq.hidden = false;
      }
    }
    const { cam } = b;
    if (d.mode === 'move') {
      for (const [id, s] of d.start!) {
        const c = b.find(id);
        if (!c) continue;
        [c.f.x, c.f.y] = [Math.round(s.x + (e.clientX - d.x) / cam.z), Math.round(s.y + (e.clientY - d.y) / cam.z)]; // the camera's zoom: a screen px is 1/z of the board's
        Object.assign(c.box.style, { left: `${c.f.x}px`, top: `${c.f.y}px` });
      }
      b.whole = true; // the pins on them go with them
      b.draw();
      return;
    }
    const [l, t, r, bt] = [Math.min(d.x, e.clientX) - b.ox, Math.min(d.y, e.clientY) - b.oy, Math.max(d.x, e.clientX) - b.ox, Math.max(d.y, e.clientY) - b.oy];
    Object.assign(marq.style, { left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${bt - t}px` });
    const hit = b.cards.filter((c) => {
      const [fl, ft, fr, fb] = [(c.f.x + cam.x) * cam.z, (c.f.y + cam.y) * cam.z, (c.f.x + c.f.w + cam.x) * cam.z, (c.f.y + c.f.h + cam.y) * cam.z];
      return d.inside ? fl >= l && fr <= r && ft >= t && fb <= bt : fl <= r && fr >= l && ft <= bt && fb >= t;
    });
    b.pickFrames([...d.base!, ...hit.map((c) => c.f.id)]);
    // The drawings whose line the box touches are picked too, as in Figma: a long stroke by a small box over a bit of it, not
    // only once the box holds all of it (Leo, 11 Dec: "selection of these long drawings should be not if i only select
    // everything"). Delete takes them all away, ⌘Z brings them back (widget/draw.ts).
    const w = boardWidget();
    const spot = (window as unknown as { __labBoard?: { spot?: (a: unknown) => { zone?: { left: number; top: number; width: number; height: number } | null } } }).__labBoard?.spot;
    if (w?.S && spot) {
      const hits = (w.S.comments || []).filter((c) => {
        const z = !c.parent && c.anchor?.ink ? spot(c.anchor)?.zone : null;
        if (!z) return false;
        const [zl, zt, kx, ky] = [z.left - scrollX - b.ox, z.top - scrollY - b.oy, z.width / 1000, z.height / 1000];
        return (c.anchor!.ink as { pts: number[][] }).pts.some((p) => {
          for (let i = 0; i < p.length; i += 2) if (touches(zl + p[Math.max(0, i - 2)] * kx, zt + p[Math.max(1, i - 1)] * ky, zl + p[i] * kx, zt + p[i + 1] * ky, l, t, r, bt)) return true;
        });
      }).map((c) => c.id);
      const was = d.inks ? d.inks.split(' ') : [];
      const ids = [...new Set([...was, ...hits])].join(' ');
      if ((w.S.inkSel || '') !== ids) {
        w.S.inkSel = ids || null;
        w.render?.();
      }
    }
  };
  // The drag ended: the box goes, moved frames are written (a cancel puts them back).
  const drop = (d: Down, cancel: boolean) => {
    marq.hidden = true;
    if (d.mode !== 'move') return;
    const to = [...d.start!].flatMap(([id]) => (b.find(id) ? [{ id, x: b.find(id)!.f.x, y: b.find(id)!.f.y }] : []));
    const from = [...d.start!].map(([id, s]) => ({ id, ...s }));
    if (cancel || to.every((p, i) => p.x === from[i].x && p.y === from[i].y)) {
      for (const [id, s] of d.start!) {
        const c = b.find(id);
        if (c) [c.f.x, c.f.y] = [s.x, s.y];
        if (c) Object.assign(c.box.style, { left: `${s.x}px`, top: `${s.y}px` });
      }
      b.whole = true;
      return b.draw();
    }
    b.kept = b.moved = true; // the person arranged it: the camera stays where it is (a refit moved the whole view under the pointer)
    void b.write(b.placed(to), { items: from, archived: false });
  };
  let afterClick: (() => void) | null = null; // what the click that follows a hold's lift opens
  const up = (e: PointerEvent) => {
    if (!pts.delete(e.pointerId)) return;
    boardWidget()?.pointer?.(e); // (and is shown again where the hand let go)
    eat(e);
    pinch = 0;
    const d = b.down;
    clearTimeout(holdTimer);
    if (pts.size || !d) return;
    b.down = null;
    if (b.pressed) {
      b.pressed = '';
      b.paint();
    }
    hand();
    // Right after the page loads, the live frames keep the page busy: the finger's lift can be handled before the 400 ms
    // timer runs, and the first hold was taken for a tap (Leo, 19 Nov). The touch's own times decide it then.
    if (!d.held && !d.far && e.type === 'pointerup' && e.pointerType === 'touch' && e.timeStamp - d.t >= 400) {
      const w = boardWidget();
      if (w?.holding?.()) d.held = true;
    }
    if (d.held) {
      const w = boardWidget();
      // After the click the lift still sends (it takes the focus off the comment box that opens, and the box closes on that):
      // the comment is opened by that click (below), or after 150 ms if none comes.
      // A finger: the box opens in this lift, and the touch's end that follows puts the cursor in it (comments.js, as on a
      // page): a real iPhone opens its keyboard only for a focus made in the touch (Leo, 8 Dec: "when placing pin input on
      // mobile should be in focus like on pages"). That touchend also keeps the click that would close the box from coming.
      if (w?.hold && e.type === 'pointerup' && e.pointerType === 'touch') return void (clearTimeout(late), w.hold(d.x, d.y, true));
      if (w && e.type === 'pointerup') {
        const open = () => ((afterClick = null), clearTimeout(late), b.signal.aborted || (w.hold || w.place)(d.x, d.y));
        late = window.setTimeout(open, 150);
        afterClick = () => setTimeout(open, 0);
      }
      return;
    }
    // A swipe on a phone, a frame filling the view: the next frame in its row, or the row above or below (keys.ts swipe).
    const [sx, sy] = [e.clientX - d.x, e.clientY - d.y];
    if (d.far && coarse && b.focus && e.type === 'pointerup' && Math.max(Math.abs(sx), Math.abs(sy)) > 48 && Math.max(Math.abs(sx), Math.abs(sy)) > 2 * Math.min(Math.abs(sx), Math.abs(sy))) return Math.abs(sx) > Math.abs(sy) ? b.swipe(sx < 0 ? 1 : -1, 0) : b.swipe(0, sy < 0 ? 1 : -1);
    if (d.far && !d.hand) return drop(d, e.type === 'pointercancel'); // a box drawn, or frames moved
    if (d.far || e.type === 'pointercancel') return;
    if (b.tapOver?.(e.clientX, e.clientY)) return;
    const widget = boardWidget();
    // An open comment or the chat: this tap only closes it, as a click outside one does on a page (Leo, 19 Nov: "clicking
    // outside comment should work here same as on page", "same with chat"). A drag (a pan) is no tap and closes nothing.
    if (widget?.dismiss?.()) return;
    // A click picks the frame under it alone (none: lets go of all); with Shift it adds that frame or takes it off, and on the canvas leaves the rest.
    const { picks } = b;
    if (d.id) b.tapped(d.id);
    if (!d.hand) b.pickFrames(d.id ? (d.shift ? (picks.has(d.id) ? [...picks].filter((id) => id !== d.id) : [...picks, d.id]) : [d.id]) : d.shift ? picks : []);
    // A double tap or double click opens the frame's page.
    const again = performance.now() - tap.at < 350 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 24;
    tap = { at: performance.now(), x: e.clientX, y: e.clientY };
    // A click on a live page (live.ts) hands it the pointer, once no second click comes.
    if (!again && d.id && !d.hand && !d.shift) b.live.later(d.id);
    if (!again || !d.id) return;
    b.live.leave();
    if (coarse && b.find(d.id)?.f.kind === 'image') b.focusOn(d.id); // (a phone: a picture fills the view)
    else b.open(d.id);
  };
  on('pointerup', up, true);
  on('pointercancel', up, true);
  on('click', (e: MouseEvent) => {
    const f = afterClick;
    afterClick = null;
    f?.();
    if (mine(e) && !theirs && !ours(e)) eat(e);
  }, true);
  on('dblclick', (e: MouseEvent) => mine(e) && eat(e), true);
  on('contextmenu', (e: MouseEvent) => (mine(e) && e.preventDefault(), (e as PointerEvent).pointerType !== 'touch' && !coarse && endPress()), true); // (a phone's long press is a pin's hold, never ended by its menu event)
  // A menu, another window or tab, or a capture the browser took back: whatever press was going on has ended.
  addEventListener('blur', () => endPress(), { signal: b.signal });
  document.addEventListener('visibilitychange', () => endPress(), { signal: b.signal });
  on('lostpointercapture', (e: PointerEvent) => pts.has(e.pointerId) && e.pointerType === 'mouse' && endPress(), true);
  // A side button's lift is no browser back or forward while the board is open, over any of it: it pans (Leo, 26 Nov:
  // "mouse side buttons to pan board"). The lift's default is the browser's step, so the lift's is taken (Chrome, Firefox).
  for (const t of ['pointerup', 'mouseup']) on(t, (e: MouseEvent) => e.button > 2 && e.preventDefault(), true);
  // The middle button's press over the board starts no autoscroll (Windows and Linux browsers): it is the hand.
  on('mousedown', (e: MouseEvent) => e.button === 1 && mine(e) && e.preventDefault(), true);
  // A mouse or trackpad. Pinch on a trackpad arrives as a wheel with ctrlKey (Chrome, Firefox); ⌘ or Ctrl and a wheel zoom.
  // A wheel over a pin on the board is the board's too: it went to the page behind (Leo, 19 Nov: "scroll inside board
  // working weird").
  const overPin = (e: Event) => {
    const t = e.composedPath()[0];
    return t instanceof Element && Boolean(t.closest('.pin')) && b.inBox((e as WheelEvent).clientX, (e as WheelEvent).clientY);
  };
  // A pinch follows the fingers: Chrome and Firefox send it as ctrl + wheel with deltaY = -100 * ln(the fingers' scale),
  // so e^(-deltaY / 100) is that scale again, as Safari's gesture gives it below (it was four times that: a small pinch
  // shot to the most zoom). ⌘ + wheel is the same per px. One event never does more than a quarter.
  let wheelAt = -1e9;
  const wheel = (e: WheelEvent) => {
    const [x, y] = [e.clientX, e.clientY];
    e.preventDefault();
    e.stopImmediatePropagation();
    // Holding D, the board holds still: a drawing's strokes are where they were drawn on the screen, and a pan between two
    // of them put them apart from the frames they were on (issue 423).
    if (boardWidget()?.drawing?.()) return;
    const t = performance.now();
    if (t - wheelAt > 250) b.measure(); // where the box is, read once as a gesture starts, never per event
    wheelAt = t;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.view.h : 1; // lines (a mouse in Firefox), pages, px
    if (e.ctrlKey || e.metaKey) {
      const dy = Math.max(-24, Math.min(24, e.deltaY * unit));
      b.go(zoomAt(b.cam, x - b.ox, y - b.oy, b.cam.z * Math.exp(-dy * 0.01), b.boxes(), b.view));
    } else {
      boardWidget()?.panned?.();
      b.go(panBy(b.cam, -(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * unit, e.shiftKey && !e.deltaX ? 0 : -e.deltaY * unit), true, true);
    }
  };
  on('wheel', (e: WheelEvent) => (mine(e) || overPin(e) || ((e.ctrlKey || e.metaKey) && b.shown && b.inBox(e.clientX, e.clientY))) && wheel(e), { passive: false, capture: true }); // (a pinch or ⌘ zoom over a comment on the board too: not the page's zoom)
  // mock/page-board-zoom (Leo, 11 Dec: "panning on top of page while on board sticking it to page zoom and glitching"): two
  // fingers on the board's screen are its pinch, never Safari's (its page zoom, or its tab overview when pinched in fast).
  on('touchmove', (e: TouchEvent) => b.shown && e.touches.length > 1 && e.cancelable && e.preventDefault(), { passive: false, capture: true });
  // Safari's pinch.
  let g0 = 1;
  const pinch0 = (e: Event) => (e.preventDefault(), b.measure(), (g0 = b.cam.z));
  const pinchTo = (e: Event, x?: number, y?: number) => {
    e.preventDefault();
    b.go(zoomAt(b.cam, x === undefined ? b.view.w / 2 : x - b.ox, y === undefined ? b.view.h / 2 : y - b.oy, g0 * (e as unknown as { scale: number }).scale, b.boxes(), b.view));
  };
  // Over anything on the board's screen (a pin, an open comment, the bar), not only its own box: a pinch that began over a
  // pin went to Safari, which zoomed the whole page as a picture, blurred till a reload (Leo, 9 Dec: "sometimes i zoom and
  // its blurred till reload"). One outside the box (a page with the board shown beside it) zooms nothing, the page neither.
  const onBoard = (e: Event) => mine(e) || (b.shown && b.inBox((e as MouseEvent).clientX, (e as MouseEvent).clientY));
  on('gesturestart', (e: Event) => (onBoard(e) ? pinch0(e) : b.shown && e.preventDefault()), true);
  on('gesturechange', (e: MouseEvent) => (onBoard(e) ? pinchTo(e, e.clientX, e.clientY) : b.shown && e.preventDefault()), true);
  on('gestureend', (e: Event) => b.shown && e.preventDefault(), true);

  // destroy(): the timers, the hold's click and the hand's layer let go of.
  const stop = () => {
    clearTimeout(holdTimer);
    clearTimeout(late);
    afterClick = null;
    handLayer?.remove();
  };
  return { hand, drop, mine, eat, widget: boardWidget, stop };
}
