// Part of the comment widget, in the board's part (public/_lab/boardview.js, overlay.ts), so the page script stays small:
// it is only ever at work while a board is shown. The board's camera moving the widget's pins with it, the pins drawn by
// the board while it zooms (pinghost.ts), and the drawings the board draws with WebGPU kept out of the page. boardcam.ts
// binds it the first time the board is there, with the widget's own parts (W and what it needs of anchoring.ts, ink.ts and
// pinhold.ts), so none of them is built in twice.
import { ghostsOf } from './pinghost.ts';
import type { InkPin } from './boardcam.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let W: Any;
let S: Any;
let theBoard: () => Any;
let heldPin: (pin?: HTMLElement) => boolean;
let position: (a: unknown) => Any;
let boxTo: (z: HTMLElement | null, box: { left: number; top: number; width: number; height: number }) => void;
let fitInk: (svg: SVGElement, w: number, h: number, x: number, y: number) => void;
let placeCard: (card: HTMLElement, x: number, y: number) => void;
// The board's camera moved (a pinch, a pan) and nothing else: its pins go with it in the same frame, placed by the
// board's own sums (no read of the page, no redraw of the widget: that took 70 ms a frame on a page with many pins,
// and ran a frame late, so the pins swam behind the frames; Leo, 19 Nov: "zoom feels weird, slow"). An open card or a
// new comment's box on the board moves by as much as its pin, as it is (what is typed in it stays). Pins the browser
// holds move by themselves. False when it can't (a pin being dragged): the caller draws everything again.
// A pan, the zoom the same (Leo, 5 Dec: "i think pins are most laggy element there"): each pin's own place written every
// frame had its style worked out again against the widget's sheet, 10 to 20 µs a pin (180 pins: 2 ms of Chrome's frame,
// 4 of Safari's), and the layer moved whole is 0.1 ms. So the pins are placed once as the pan starts (the ones near the
// board's box shown, the box cutting them), the layer then slides with the camera, and each pin is placed again once
// the zoom changes or the camera rests. Only on a board's own page (nothing scrolled: the layer's fixed pins, cards and
// outlines all slide alike), no pin held by the browser, no sheet.
type Cam3 = [number, number, number];
type Box4 = [number, number, number, number];
let placedAt: Cam3 | null = null; // the camera the pins were last placed for
let lastBox: Box4 | undefined; // the board's box, as the camera last said it
let loose = false; // placed for a slide: near ones shown, the box cutting them
let settle: ReturnType<typeof setTimeout>;
const unslide = () => {
  const L = W.layer.style;
  L.translate = L.clipPath = '';
  loose = false;
};
// A new comment's box over the board: one of the layer's own (looked for among them: a search of the layer went through every
// drawing's lines, 20 ms a frame by 998 drawings).
// (from the layer's own list of them, kept by the browser: going through its children was 10,000 drawings' pins a frame)
let floats: HTMLCollectionOf<Element> | null = null;
const floatBox = () => ([...(floats ||= W.layer.getElementsByClassName('float'))] as HTMLElement[]).find((n) => n.parentElement === W.layer && !n.classList.contains('out')) || null;
// The pins the camera moves itself: all but the drawings the board draws (those only once under the pointer, open or
// dragged: place). Listed once a render (comments.js draws the pins, then syncInk says which the board draws), not on
// every frame of a zoom: four passes over 10,000 drawings' pins a frame were 7 ms of its main thread.
let others: HTMLElement[] | null = null;
const camPins = () => (others ||= [...W.pinsById.values()].filter((p: HTMLElement) => !(gpuInk && W.pinData.get(p)?.ink)));
let draggedPins: HTMLCollectionOf<Element> | null = null; // (the layer's .dragging, kept by the browser)
const canSlide = () => !scrollX && !scrollY && !S.draft && !camPins().some(heldPin) /* (a drawing the board draws: never the browser's) */ && ![S.openCard, floatBox()].some((n: HTMLElement | null) => n && n.style.position !== 'fixed');
const slide = (c: Cam3, box: Box4) => {
  const [dx, dy] = [(c[0] - placedAt![0]) * c[2], (c[1] - placedAt![1]) * c[2]];
  const [l, t, r, b] = [box[0] - dx, box[1] - dy, box[0] + box[2] - dx, box[1] + box[3] - dy];
  Object.assign(W.layer.style, { translate: `${dx}px ${dy}px`, clipPath: `polygon(${l}px ${t}px,${r}px ${t}px,${r}px ${b}px,${l}px ${b}px)` });
};
// A zoom with many pins: the board draws them (pinghost.ts), the layer see-through, till the camera rests.
let ghosting = false;
const GHOST_REST = 450; // ms the camera is still before the board's drawn pins are pins again
const unghost = () => {
  if (!ghosting) return;
  ghosting = false;
  W.layer.style.opacity = '';
  theBoard()?.ghost?.(null); // (drawn at once: the pins and the board change in one frame)
};
const ghost = (force = false) => {
  if (!theBoard()?.ghost) return false;
  const pins: [HTMLElement, unknown][] = [];
  // (a drawing the board draws itself: not a pin to draw, nor one that keeps the zoom on the pins: camPins)
  for (const pin of camPins()) {
    const a = W.pinData.get(pin)?.c.anchor;
    if (a && a.kind !== 'page' && pin.getClientRects().length) pins.push([pin, a]);
  }
  if (!pins.length || (!force && pins.length < 40)) return false;
  const list = ghostsOf(pins);
  if (!list) return false;
  ghosting = true;
  W.layer.style.opacity = '0';
  theBoard()!.ghost!(list);
  return true;
};
// Drawings on a board that draws with WebGPU (Leo, 10 Dec: drawings at 50,000 strokes, "seamless"): the board draws every
// drawing's lines itself, still or moving (board/ink.ts), and the page's own lines are never shown: laid out again at a new
// size they held the page a second or two each time a zoom stopped. Each drawing's see-through copy of its lines (what
// takes the click, the pointer and a drag) is there only for the drawings under the pointer (near), so the page lays out
// none of the rest. A drawing being dragged shows its own lines. The board says whether it draws them (gpuink on the layer).
let gpuInk = false;
const looks = new Map<string, [string, number]>(); // a drawing's colour and opacity, by its pin's classes
const entries = new WeakMap<HTMLElement, InkPin>(); // what was handed to the board for a pin
const syncInk = () => {
  const B = theBoard();
  if (!B?.inks || !W.layer) return;
  const list: InkPin[] = [];
  const classes: (string | null)[] = []; // each one's classes, read once (null: parked as it was, nothing to look at)
  for (const pin of W.pinsById.values()) {
    const d = W.pinData.get(pin);
    const ink = d?.ink;
    // (an arrow kept as its shaft only, before 23 Nov: its head is worked out at the size shown, by the page)
    if (d?.c.anchor?.kind !== 'board' || !ink || (ink.mark.startsWith('arrow') && !ink.whole)) continue;
    // A parked one this render left as it was (comments.js: not drawn, so its classes are as they were): as it was here too.
    const was = entries.get(pin);
    if (was && d.drawn !== S.renders && was.ink === ink && was.a === d.c.anchor && parked.has(pin)) {
      list.push(was);
      classes.push(null);
      continue;
    }
    // Its colour and opacity as the page draws it (styles.css: the pen's colour, 0.6 over the pin's own, a done one fainter),
    // read once a kind of pin (its lines may be out of the page: from the pin).
    const key = pin.className;
    let l = looks.get(key);
    if (!l) {
      const cs = getComputedStyle(pin);
      looks.set(key, (l = [cs.getPropertyValue('--lab-pen').trim() || cs.getPropertyValue('--_red').trim(), 0.6 * (parseFloat(cs.opacity) || 1)]));
    }
    const g = { a: d.c.anchor, ink, pin, color: l[0], alpha: l[1] };
    entries.set(pin, g);
    list.push(g);
    classes.push(key);
  }
  const on = list.length > 0 && B.inks(list);
  if (on !== gpuInk) W.layer.classList.toggle('gpuink', (gpuInk = on));
  // Its lines out of the page while the board draws them: 250,000 elements the page otherwise styled and searched through
  // on every frame of a pan (a slide of the layer, a lookup in it: 20 ms each by 998 drawings). Back under the pointer.
  if (on) {
    // (one already out of the page, its lines with it, stays so: only a new or redrawn one is looked at; 10,000 looked at
    // again on each stroke added took 15 ms)
    list.forEach((g, i) => classes[i] !== null && !(parkedInk.get(g.pin) === g.ink && parkedAs.get(g.pin) === classes[i] && parked.has(g.pin)) && !nearNow.includes(g.pin) && park(g.pin));
  } else if (parked.size) {
    for (const pin of parked.keys()) unpark(pin); // (no WebGPU now: the page draws them all again)
    requestAnimationFrame(() => W.render()); // (placed where they are now: a parked one may have been left where it was: comments.js)
  }
  for (const pin of parked.keys()) if (!pin.isConnected) parked.delete(pin);
  if (!on) near(null);
  others = null; // (which the board draws may have changed)
};
const parked = new Map<HTMLElement, Element>();
const parkedInk = new WeakMap<HTMLElement, unknown>(); // the drawing a pin was parked with (a new one brings new lines)
const parkedAs = new WeakMap<HTMLElement, string>(); // …and its classes then (picked since: back in the page)
// (the pin too: nothing of it shows, and 998 of them under the layer made each slide of it 20 ms; an open or dragged one stays)
const park = (pin: HTMLElement) => {
  const svg = pin.querySelector(':scope > svg.ink');
  if (pin.classList.contains('dragging') || W.pinData.get(pin)?.c.id === S.openId) return;
  if (pin.classList.contains('sel')) return void unpark(pin); // (a picked one stays in the page, drawn green: Leo, 11 Dec "but i cant select drawings")
  if (svg) {
    parked.set(pin, svg);
    svg.remove();
  }
  if (!parked.has(pin)) return;
  pin.style.display = 'none';
  parkedInk.set(pin, W.pinData.get(pin)?.ink);
  parkedAs.set(pin, pin.className);
};
const unpark = (pin: HTMLElement) => {
  const svg = parked.get(pin);
  if (svg && !pin.querySelector(':scope > svg')) pin.append(svg);
  parked.delete(pin);
  pin.style.display = '';
  return pin.querySelector(':scope > svg.ink');
};
// The drawings under the pointer: their see-through lines back in the page, to take it.
let nearNow: HTMLElement[] = [];
let nearFrame = 0;
let nearAt: [number, number] | null = null;
const near = (at: [number, number] | null) => {
  const next = at && gpuInk ? theBoard()?.inkNear?.(at[0], at[1]) || [] : [];
  for (const pin of nearNow)
    if (!next.includes(pin)) {
      pin.querySelector(':scope > svg.ink')?.classList.remove('near');
      if (gpuInk) park(pin);
      else unpark(pin);
    }
  const come = next.filter((p) => !nearNow.includes(p));
  for (const pin of come) unpark(pin)?.classList.add('near');
  nearNow = next;
  // (put where it is now: a parked one is left where it was while the board draws it, comments.js)
  const cam = placedAt || ((c) => c && ([c.x, c.y, c.z] as Cam3))(theBoard()?.camera?.());
  if (come.length && cam) place(cam, loose, lastBox);
};
const pointed = (e: PointerEvent) => {
  if (!gpuInk || e.buttons) return; // (a press holds the drawing it began on)
  nearAt = [e.clientX, e.clientY];
  nearFrame ||= requestAnimationFrame(() => ((nearFrame = 0), near(nearAt)));
};
// Far out a board's pins are smaller with it, and not shown once its frames are smaller than a pin (camera.ts pinScale: the
// board's spot says they are cut then, so the open one alone stays). Written only when it changes: every pin's style is
// worked out again for it.
const sizePins = (c?: Cam3) => {
  const pk = c ? (theBoard()?.pinScale?.(c[2]) ?? 1) : 1;
  const size = pk && pk < 1 ? String(pk) : '';
  if (W.layer.style.getPropertyValue('--lab-pk') !== size) {
    if (size) W.layer.style.setProperty('--lab-pk', size);
    else W.layer.style.removeProperty('--lab-pk');
  }
  return pk;
};
// An open comment whose pin is on the screen but it is not beside it: laid out again by its pin. One opened as the camera
// went to its pin (new ›, from a frame to another) was laid out while its pin was still off the screen, kept in the window
// there, and carried by the camera's move that far from it (Leo, 12 Dec: "detached", 1900 px off).
const cardBack = () => {
  const card = S.openCard as HTMLElement | null, pin = S.openId && W.pinsById.get(S.openId);
  if (!card?.isConnected || !pin || card.style.position !== 'fixed') return;
  const [c, q] = [card.getBoundingClientRect(), pin.getBoundingClientRect()];
  const onScreen = q.right > 0 && q.left < innerWidth && q.bottom > 0 && q.top < innerHeight;
  const apart = Math.max(c.left - q.right, q.left - c.right, c.top - q.bottom, q.top - c.bottom);
  if (!onScreen || apart <= 60) return;
  // Laid by the pin where it is now, as a pin's card is laid (thread.ts placeCard, on the page's px), then held to the screen.
  // Not drawn again: a page's pin on its frame was laid by the page's spot there, as far off as before (monkey test, 12 Dec).
  const [sx, sy] = [scrollX, scrollY];
  placeCard(card, parseFloat(pin.style.left) + sx, parseFloat(pin.style.top) + sy);
  card.style.left = `${parseFloat(card.style.left) - sx}px`;
  card.style.top = `${parseFloat(card.style.top) - sy}px`;
};
// A held card away from its pin (laid by the page's spot of a pin drawn on a frame, as a move to it began: 2000 px off, Leo's
// "i can see both positions"): put by its pin, where a card goes (thread.ts placeCard); laid again by the window at rest.
const glue = (card: HTMLElement | null, x: number, y: number) => {
  if (!card?.isConnected || card.style.position !== 'fixed' || !card.style.left) return;
  const [cx, cy] = [parseFloat(card.style.left), parseFloat(card.style.top)];
  if (Math.abs(cx - (x - 14)) > 60 || cy - y > 80 || y - (cy + card.offsetHeight) > 80) [card.style.left, card.style.top] = [`${x - 14}px`, `${y + 10}px`];
};
// The open thread's pin and card, placed on each frame of a move the board draws the pins for (ghosting): the rest wait for
// the camera to stop, but the card left where it was showed in two places, there and then by its pin (Leo, 12 Dec: "i can
// see both positions and redraw").
const followOpen = () => {
  const pin = S.openId && W.pinsById.get(S.openId);
  const a = pin && W.pinData.get(pin)?.c.anchor;
  if (!a || a.kind === 'page' || heldPin(pin) || pin.style.position !== 'fixed') return;
  const at = position(a);
  const [x, y] = [at.left - scrollX, at.top - scrollY];
  const [dx, dy] = [x - parseFloat(pin.style.left), y - parseFloat(pin.style.top)];
  if (!(dx || dy)) return;
  pin.style.left = `${x}px`;
  pin.style.top = `${y}px`;
  const card = S.openCard as HTMLElement | null;
  if (card?.isConnected && card.style.position === 'fixed' && card.style.left) {
    card.style.left = `${parseFloat(card.style.left) + dx}px`;
    card.style.top = `${parseFloat(card.style.top) + dy}px`;
  }
  glue(card, x, y);
};
const followCamera = (c?: Cam3, box?: Box4) => {
  if (S.grabbing) return (unghost(), false);
  clearTimeout(settle);
  lastBox = box || lastBox;
  if (c && box) {
    // Drawn by the board, the pins stay so until the camera has been still a while (Leo, 10 Dec: a trackpad zoom's pauses
    // put them back and took them away again, each time a flicker); slid or placed, a short rest is enough.
    const moved = performance.now();
    const rest = () => {
      if (!theBoard()) return void (unslide(), unghost()); // (the board gone meanwhile: the page's pins are the page's again, not placed for a camera)
      if (ghosting && performance.now() - moved < GHOST_REST) return void (settle = setTimeout(rest, GHOST_REST - (performance.now() - moved)));
      unslide();
      place(c, false, box);
      unghost();
      if (gpuInk) near(nearAt); // (and the drawings now under a still pointer)
      cardBack();
    };
    settle = setTimeout(rest, 150);
    if (ghosting) return (followOpen(), true);
    if (loose && placedAt && c[2] === placedAt[2]) {
      return (slide(c, box), true);
    }
    unslide();
    if (placedAt && c[2] !== placedAt[2] && canSlide() && ghost()) return (followOpen(), true);
    loose = c[2] === placedAt?.[2] && canSlide();
    if (loose) slide((placedAt = c), box);
  } else {
    unslide();
    unghost();
  }
  return place(c, loose, box);
};
const place = (c: Cam3 | undefined, near: boolean, box?: Box4) => {
  placedAt = c || null;
  // Only what is held to the board (onBoard: fixed, placed by its pin). A phone's sheet is not: it sits on the screen's
  // bottom, and one sliding away has a top of its own for that, which the camera going back under it added 251 px to (it
  // jumped up the screen and slid down from there: iOS 27 simulator, 21 Nov).
  const by = (n: HTMLElement | null | undefined, dx: number, dy: number) => {
    if (!n?.style.left || n.style.position !== 'fixed' || !(dx || dy)) return;
    n.style.left = `${parseFloat(n.style.left) + dx}px`;
    n.style.top = `${parseFloat(n.style.top) + dy}px`;
  };
  // Every spot is read first, then every pin written: a spot reads the page's scroll, and reading it after a pin was
  // moved lays the page out again, once per pin (600 pins in a half view: a long task on every frame of a pan).
  const moves: [string, HTMLElement, ReturnType<typeof position>][] = [];
  // (a drawing the board draws: placed only once it is under the pointer, open or dragged, as nothing of it shows till then)
  let pins = camPins();
  if (gpuInk) {
    const open = S.openId && W.pinsById.get(S.openId);
    const extra = new Set<HTMLElement>([...(open ? [open] : []), ...nearNow, ...((draggedPins ||= W.layer.getElementsByClassName('dragging')) as unknown as HTMLElement[])]);
    for (const p of pins) extra.delete(p);
    for (const p of extra) if (!W.pinData.get(p)?.ink || W.pinsById.get(W.pinData.get(p)?.c.id) !== p) extra.delete(p);
    if (extra.size) pins = [...pins, ...extra];
  }
  for (const pin of pins) {
    const d = W.pinData.get(pin);
    const a = d?.c.anchor;
    if (a && a.kind !== 'page' && !heldPin(pin)) moves.push([d.c.id, pin, position(a)]); // (the page's own pins too: drawn on its frame, mock/page-board-zoom)
  }
  const [sx, sy] = [scrollX, scrollY];
  const pk = sizePins(c);
  for (const [id, pin, at] of moves) {
    // A drawing is placed by its corner (its lines are laid from there), any other pin by its own spot: the corner where the
    // drag ended is a drawing's pin spot too, which put it beside what was circled, by its own size, after a zoom (21 Nov, Mac test).
    const ink = at.zone && pin.classList.contains('ink');
    const [x, y] = [(ink ? at.zone.left : at.left) - sx, (ink ? at.zone.top : at.top) - sy]; // held to the screen (onBoard)
    if (S.openId === id && S.openCard?.isConnected) {
      by(S.openCard, x - parseFloat(pin.style.left), y - parseFloat(pin.style.top));
      glue(S.openCard, x, y);
    }
    pin.style.left = `${x}px`;
    pin.style.top = `${y}px`;
    // A drawing is as big as the area it covers: its lines go with the zoom (Leo, 21 Nov: "zooming board and drawings doesnt work").
    // An area's outline, shown while its pin is open or pointed at, goes with the zoom too (Leo, 26 Nov: "zoom with selection
    // pin works weird": it kept its size on the screen while the frame under it grew or shrank). Each pin moves its own: with
    // one open and another pointed at, the first outline on the page took the other's area (Leo, 4 Dec: "wrong selection").
    if (at.zone) boxTo(W.pinData.get(pin)?.shown, at.zone);
    const svg = at.zone && (pin.querySelector(':scope > svg.ink') as SVGElement | null);
    if (svg && at.zone) fitInk(svg, at.zone.width, at.zone.height, x, y);
    // (placed for a slide: a pin within a box's width or height of the box shows, the box cutting it)
    const off = at.clipped && !(near && box && Math.abs(x - box[0] - box[2] / 2) < box[2] * 1.5 && Math.abs(y - box[1] - box[3] / 2) < box[3] * 1.5);
    pin.style.visibility = (off || !pk) && S.openId !== id ? 'hidden' : '';
  }
  if (S.draft?.anchor?.kind === 'board') {
    const pin = W.layer.querySelector('.pin.draft') as HTMLElement | null;
    if (pin) {
      const at = position(S.draft.anchor);
      const [dx, dy] = [at.left - scrollX - parseFloat(pin.style.left), at.top - scrollY - parseFloat(pin.style.top)];
      by(pin, dx, dy);
      by(floatBox(), dx, dy);
      if (at.zone) boxTo(W.layer.querySelector('.zone.draft'), at.zone); // a new area's outline, as its comment box is written
    }
  }
  return true;
};// The board said its camera moved: the pins go with it (true), or the caller draws everything again (false).
const moved = (d?: { camera?: Cam3; box?: Box4 }) => {
  // (a whole redraw says no camera: the board's; not while the board draws the pins: each write works out every pin's and
  // drawing's style again, 0.8 s a frame by 998 drawings, and the pins are placed and sized once the camera rests)
  if (!ghosting || !d?.camera) sizePins(d?.camera || [0, 0, theBoard()?.camera?.().z ?? 1]);
  // The camera alone: no redraw. (The page's own pins are hidden under the view all at once, by the host's
  // data-board: styles.css, .onp.)
  if (d?.camera && followCamera(d.camera, d.box)) return true;
  unslide();
  unghost();
  return false;
};
export function bindFollow(c: { W: Any; theBoard: () => Any; heldPin: typeof heldPin; position: typeof position; boxTo: typeof boxTo; fitInk: typeof fitInk; placeCard: typeof placeCard }) {
  ({ W, theBoard, heldPin, position, boxTo, fitInk, placeCard } = c);
  S = W.S;
  addEventListener('pointermove', pointed, { passive: true, capture: true });
  // (the page under the board scrolled with no camera move: it is put where the frame lands as the board opens, after a
  // card opened by new › was laid; monkey test, 12 Dec)
  addEventListener('scroll', () => void (S.openCard && theBoard() && requestAnimationFrame(cardBack)), { passive: true });
  return {
    moved,
    ghost,
    unghost,
    // The pins were drawn again: listed again, and once this pass has drawn them, the drawings the board draws.
    drawn: () => ((others = null), queueMicrotask(syncInk)),
    parked: (pin: HTMLElement) => parked.has(pin),
    inks: () => gpuInk,
    cardBack,
  };
}
