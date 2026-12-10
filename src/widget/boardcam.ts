// Part of the comment widget (src/comments.js bundles it). Uses the widget's own parts through W, set once at startup.
//
// A board in the page, and the widget's part in it: showing a board, a tap on it that closes a comment, the board's camera
// moving the pins with it, and the page's pins hiding under a board's view.
import { heldPin } from './pinhold.ts';
import { anchorAt, boxTo, position } from './anchoring.ts';
import { ghostsOf } from './pinghost.ts';
import { fitInk } from './ink.ts';
import { lineUp } from './list.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;
let S: any; // the widget's state (W.S), read once at startup
// A board in this page (src/board/overlay.ts, loaded when one is opened): its link, the address's #board=<name> (a
// reload, a forward) or a board picked in the list opens it.
// The host's data-board hides the page's pins (styles.css, .onp): set here from the moment it is asked for, so none
// shows while its script loads; the view keeps it while it is open (overlay.ts).
const board = (on: boolean) => W.host.toggleAttribute('data-board', on);
let asked = false;
/** A press on what opens a board (its link, its row in the bar): the page's pins go as it goes down, not after the
 * click a press later (Leo, 26 Nov: "disappering can be even faster?"); back if it opened nothing (let go elsewhere). */
export const pressBoard = () => {
  if (globalThis.__LAB_CO__ || W.host.hasAttribute('data-board')) return;
  asked = false;
  board(true);
  void W.part('boardview').catch(() => {}); // fetched while the button is down: the board comes up at the click
  // (a press the browser takes back, a scroll or a gesture, ends in pointercancel: the pins come back then too)
  const ac = new AbortController();
  const off = () => (ac.abort(), setTimeout(() => asked || board(false), 60));
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, off, { signal: ac.signal });
};
export const showBoard = (name: string, of = '', push = true) => globalThis.__LAB_CO__ ? undefined :
  ((asked = true), board(true), W.part('boardview').then((m) => m.show(name, { page: S.page, of, push, onClose: () => {
    const open = S.comments.find((c) => c.id === S.openId);
    if (open?.anchor?.kind === 'board') S.openId = null;
    if (S.draft?.anchor?.kind === 'board') S.draft = null;
    W.render();
  } }), () => (board(false), W.say("the board couldn't load"))));
// This page's boards, read from the lab's list: the bar's "boards" part lists them (Leo, 23 Nov, S5: every board of a
// page in one place, no hidden ones).
type Listed = { name: string; of?: string; title?: string; frames: number };
const loadBoards = () =>
  fetch('/_lab/api/board', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null), () => null).then((d) => {
    if (!d?.boards) return;
    const mine = (d.boards as Listed[]).filter((b) => (b.of || '').split('#')[0] === S.page);
    const was = JSON.stringify(S.pageBoards);
    S.pageBoards = mine;
    if (JSON.stringify(mine) !== was) W.render();
  });
/** "+ New board" in the boards list: a board of this page, named after it, and it opens. */
export const newBoard = async () => {
  if (globalThis.__LAB_CO__) return;
  const made = await fetch('/_lab/api/board', { method: 'POST', headers: W.headers(), body: JSON.stringify({ action: 'new', of: S.page }) }).then((r) => (r.ok ? r.json() : null), () => null);
  if (!made?.board) return W.say("the board couldn't be made");
  void loadBoards();
  return showBoard(made.board.name);
};
// The lab says a board changed: this page's list is read again.
const watchBoards = () => {
  let rev = -1;
  addEventListener('lab-state', (e) => {
    const d = (e as CustomEvent).detail;
    if (typeof d?.boards !== 'number' || d.boards === rev) return;
    if (rev >= 0) void loadBoards(); // the first is the one read at startup
    rev = d.boards;
  });
};
// A tap on the board outside an open comment or the chat closes it, as a click outside one does on a page (onPageClick,
// and the chat's own press above); the board's surface eats its presses, so it asks here (Leo, 19 Nov). True when
// something closed: that tap only closes, a sent pin's undo card too (as on a page: the sent pin stays, no new one).
// A pan of the board closes an open comment window that has nothing typed in it, instead of carrying it along (Leo, 10 Dec:
// "dont grab window with text with pan pls"). A reply being written stays, with its pin.
// The frames Claude is changing now: a pin on a frame it said it is on (on it, a progress line), not answered yet, that
// asks for a change. The board glows them faintly (board/working.ts). A pin that asks a question gets an answer, not a new
// screen, so its frame stays as it is (Leo, 10 Dec: "i did ask a question and u shimmering screen which is missleading").
// Handed over only when it changes.
const ASKS = /\?\s*$|^\s*(why|what|how|is|are|was|were|can|could|does|did|will|wont|won't|would|should|where|when|which|who|whats|hows|isnt|arent)\b/i;
export const asks = (c: { id: string; text?: string }) => {
  const mine = [c, ...(W.repliesOf(c.id) as { text?: string; session?: string }[])].filter((m) => !(m as { session?: string }).session);
  return ASKS.test(String(mine.at(-1)?.text || ''));
};
let workingKey = '';
const boardWorking = () => {
  const w = new Map<string, { line: string; stale: boolean }>();
  for (const [, e] of lineUp()) {
    const f = e.c.anchor?.kind === 'board' && e.c.anchor.frame;
    if (!f || e.s !== 'now' || asks(e.c)) continue;
    w.set(f, { line: '', stale: false });
  }
  const key = JSON.stringify([...w]);
  if (key === workingKey) return;
  workingKey = key;
  theBoard()?.working?.(w);
};
const panned = () => {
  if (!S.openId || S.draft || (S.openCard?.querySelector('textarea') as HTMLTextAreaElement | null)?.value.trim()) return;
  S.openId = null;
  W.render();
};
const dismiss = () => {
  const chat = S.chatOpen && !W.coarse; // phones close the chat by its handle or the dimmed page
  if (!S.draft && !S.openId && !chat) return false;
  if (S.undo && S.openId === S.undo.id) S.undo = null;
  S.draft = null;
  S.openId = null;
  if (chat) S.chatOpen = false;
  W.render();
  return true;
};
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
let loose = false; // placed for a slide: near ones shown, the box cutting them
let settle: ReturnType<typeof setTimeout>;
const unslide = () => {
  const L = W.layer.style;
  L.translate = L.clipPath = '';
  loose = false;
};
const canSlide = () => !scrollX && !scrollY && !S.draft && ![...W.pinsById.values()].some(heldPin) && ![S.openCard, W.layer.querySelector('.float:not(.out)')].some((n: HTMLElement | null) => n && n.style.position !== 'fixed');
const slide = (c: Cam3, box: Box4) => {
  const [dx, dy] = [(c[0] - placedAt![0]) * c[2], (c[1] - placedAt![1]) * c[2]];
  const [l, t, r, b] = [box[0] - dx, box[1] - dy, box[0] + box[2] - dx, box[1] + box[3] - dy];
  Object.assign(W.layer.style, { translate: `${dx}px ${dy}px`, clipPath: `polygon(${l}px ${t}px,${r}px ${t}px,${r}px ${b}px,${l}px ${b}px)` });
};
// A zoom with many pins: the board draws them (pinghost.ts), the layer see-through, till the camera rests.
let ghosting = false;
const GHOST_REST = 450; // ms the camera is still before the board's drawn pins are pins again
const theBoard = () => (window as unknown as { __labBoard?: { working?: (w: Map<string, { line: string; stale: boolean }>) => void; ghost?: (g: unknown) => void; pinScale?: (z: number) => number; camera?: () => { z: number } } }).__labBoard;
const unghost = () => {
  if (!ghosting) return;
  ghosting = false;
  W.layer.style.opacity = '';
  theBoard()?.ghost?.(null); // (drawn at once: the pins and the board change in one frame)
};
const ghost = () => {
  if (W.pinsById.size < 40 || !theBoard()?.ghost) return false;
  const pins: [HTMLElement, unknown][] = [];
  for (const pin of W.pinsById.values()) {
    const a = W.pinData.get(pin)?.c.anchor;
    if (a?.kind === 'board' && pin.getClientRects().length) pins.push([pin, a]);
  }
  const list = ghostsOf(pins);
  if (!list) return false;
  ghosting = true;
  W.layer.style.opacity = '0';
  theBoard()!.ghost!(list);
  return true;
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
const followCamera = (c?: Cam3, box?: Box4) => {
  if (S.grabbing) return (unghost(), false);
  clearTimeout(settle);
  if (c && box) {
    // Drawn by the board, the pins stay so until the camera has been still a while (Leo, 10 Dec: a trackpad zoom's pauses
    // put them back and took them away again, each time a flicker); slid or placed, a short rest is enough.
    const moved = performance.now();
    const rest = () => {
      if (ghosting && performance.now() - moved < GHOST_REST) return void (settle = setTimeout(rest, GHOST_REST - (performance.now() - moved)));
      unslide();
      place(c, false, box);
      unghost();
    };
    settle = setTimeout(rest, 150);
    if (ghosting) return true;
    if (loose && placedAt && c[2] === placedAt[2]) {
      return (slide(c, box), true);
    }
    unslide();
    if (placedAt && c[2] !== placedAt[2] && canSlide() && ghost()) return true;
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
  for (const [id, pin] of W.pinsById) {
    const a = W.pinData.get(pin)?.c.anchor;
    if (a?.kind === 'board' && !heldPin(pin)) moves.push([id, pin, position(a)]);
  }
  const [sx, sy] = [scrollX, scrollY];
  const pk = sizePins(c);
  for (const [id, pin, at] of moves) {
    // A drawing is placed by its corner (its lines are laid from there), any other pin by its own spot: the corner where the
    // drag ended is a drawing's pin spot too, which put it beside what was circled, by its own size, after a zoom (21 Nov, Mac test).
    const ink = at.zone && pin.classList.contains('ink');
    const [x, y] = [(ink ? at.zone.left : at.left) - sx, (ink ? at.zone.top : at.top) - sy]; // held to the screen (onBoard)
    if (S.openId === id && S.openCard?.isConnected) by(S.openCard, x - parseFloat(pin.style.left), y - parseFloat(pin.style.top));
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
      by(W.layer.querySelector('.float:not(.out)') as HTMLElement | null, dx, dy);
      if (at.zone) boxTo(W.layer.querySelector('.zone.draft'), at.zone); // a new area's outline, as its comment box is written
    }
  }
  return true;
};
export function bindBoardCam(w: unknown) {
  W = w;
  S = W.S;
  W.boardWorking = boardWorking;
  // A board page (src/board/): a tap in comment mode puts a pin on the board (anchoring.ts asks the board where a point is
  // and where a pin sits), and the pins move with the camera.
  S.pageBoards = [] as Listed[];
  if (!S.board && self === top && !globalThis.__LAB_CO__) { // colabit has no boards
    watchBoards();
    void loadBoards();
    Object.assign(window, { __labBoardView: { show: showBoard } });
    const bn = /^#board=([a-z0-9][a-z0-9_-]*)/i.exec(location.hash)?.[1];
    if (bn) showBoard(bn, '', false);
  }
  Object.assign(window, { __labBoardWidget: { menuPress: (e: Event) => Boolean(S.motionPress?.(e)) /* a press on the board while labit's right-click menu is open: it only closes it */, pinning: () => W.commenting() /* the pin tool picked (C): a plain click on the board comments */, drawing: () => S.dKey || S.penTool /* D held, or the board's draw tool (⋯ → draw) */, holding: () => S.on /* a phone's hold comments in either mode, as on a page */, hold: (x: number, y: number, lift?: boolean) => { if (S.draft || S.openId) W.closeOrNudge(); else { S.pinnedByHold = Boolean(lift); W.begin(anchorAt(x, y)); } } /* lift: opened in the finger's lift, whose touchend puts the cursor in (comments.js), as a page's hold does: iOS opens the keyboard only for a focus in the touch */, place: (x: number, y: number) => (S.draft || S.openId ? W.closeOrNudge() : W.begin(anchorAt(x, y))), dismiss, panned, pointer: (e: PointerEvent) => S.followMouse?.(e) /* a move the board's pan eats: the drawn pin follows it (comments.js) */ } });
  addEventListener('lab-board-moved', (e) => {
    const d = (e as CustomEvent).detail;
    if (!S.on) return;
    S.ptrRecheck?.(); // the drawn pin pointer or the browser's, never both, as things slide under a still mouse (comments.js)
    sizePins(d?.camera || [0, 0, theBoard()?.camera?.().z ?? 1]); // (a whole redraw says no camera: the board's)
    // The camera alone: no redraw. (The page's own pins are hidden under the view all at once, by the host's
    // data-board: styles.css, .onp.)
    if (d?.camera && followCamera(d.camera, d.box)) return;
    unslide();
    unghost();
    S.moveFrame ||= requestAnimationFrame(() => ((S.moveFrame = 0), W.render()));
  });
}
