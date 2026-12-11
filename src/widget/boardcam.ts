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
    if (mine[0]) void boardPagesOf(mine[0].name);
  });
// mock/page-board-zoom (Leo, 11 Dec: "board/page is the same now"): the pages this page's board shows, known with the
// board closed too, so the page asks for the same threads, counts the same new ones and steps through them (comments.js).
const flat = (p: string) => p.split(/[?#]/)[0].replace(/\.html?$/i, '').replace(/\/index$/, '') || '/';
const boardPagesOf = (name: string) =>
  fetch(`/_lab/api/board?name=${encodeURIComponent(name)}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null), () => null).then((d) => {
    if (!Array.isArray(d?.frames)) return;
    const pages = [...new Set((d.frames as { kind?: string; src?: string }[]).filter((f) => f.kind !== 'image' && f.src && !f.src.startsWith('/_lab/')).map((f) => flat(f.src || '')))].sort();
    if (JSON.stringify(pages) === JSON.stringify(S.boardPages || [])) return;
    S.boardPages = pages;
    try { localStorage.setItem(`lab-board-pages:${S.page}`, pages.join(',')); } catch {}
    dispatchEvent(new Event('lab-board-pages'));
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
// The copies of the pin pointed at, else of the open one (lib/same.ts), outlined faintly by the board, only when the pin
// or a reply of the person's asks for them ("mark the same ones", "show all of these"; Leo, 11 Dec): the agent is told
// of them either way.
const MARKS = /\b(mark|show|outline|highlight)\b[^.?!]*\b(same|all|every|copies|others?)\b/i;
let sameShown = '';
let sameOn: unknown;
const showSame = (id = S.openId) => {
  const c = S.comments.find((x: { id: string }) => x.id === id);
  const said = c && [c, ...(W.repliesOf(c.id) as { text?: string; session?: string }[])].filter((m) => !m.session);
  const list = (c?.anchor?.kind === 'board' && said.some((m: { text?: string }) => MARKS.test(String(m.text || ''))) && c.same) || null;
  const bd = theBoard();
  if (!bd?.same || (bd === sameOn && JSON.stringify(list) === sameShown)) return;
  [sameOn, sameShown] = [bd, JSON.stringify(list)];
  bd.same(list);
};
const boardWorking = () => {
  queueMicrotask(syncInk); // (once this pass has drawn the pins: the drawings the board draws)
  showSame();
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
const floatBox = () => ([...W.layer.children] as HTMLElement[]).find((n) => n.matches('.float:not(.out)')) || null;
const canSlide = () => !scrollX && !scrollY && !S.draft && ![...W.pinsById.values()].some((p: HTMLElement) => !(gpuInk && W.pinData.get(p)?.ink) && heldPin(p)) /* (a drawing the board draws: never the browser's) */ && ![S.openCard, floatBox()].some((n: HTMLElement | null) => n && n.style.position !== 'fixed');
const slide = (c: Cam3, box: Box4) => {
  const [dx, dy] = [(c[0] - placedAt![0]) * c[2], (c[1] - placedAt![1]) * c[2]];
  const [l, t, r, b] = [box[0] - dx, box[1] - dy, box[0] + box[2] - dx, box[1] + box[3] - dy];
  Object.assign(W.layer.style, { translate: `${dx}px ${dy}px`, clipPath: `polygon(${l}px ${t}px,${r}px ${t}px,${r}px ${b}px,${l}px ${b}px)` });
};
// A zoom with many pins: the board draws them (pinghost.ts), the layer see-through, till the camera rests.
let ghosting = false;
const GHOST_REST = 450; // ms the camera is still before the board's drawn pins are pins again
const theBoard = () => (window as unknown as { __labBoard?: { working?: (w: Map<string, { line: string; stale: boolean }>) => void; ghost?: (g: unknown) => void; inks?: (l: InkPin[]) => boolean; inkNear?: (x: number, y: number) => HTMLElement[]; pinScale?: (z: number) => number; camera?: () => { z: number }; same?: (l: unknown) => void } }).__labBoard;
const unghost = () => {
  if (!ghosting) return;
  ghosting = false;
  W.layer.style.opacity = '';
  theBoard()?.ghost?.(null); // (drawn at once: the pins and the board change in one frame)
};
const ghost = (force = false) => {
  if (!theBoard()?.ghost) return false;
  const pins: [HTMLElement, unknown][] = [];
  for (const pin of W.pinsById.values()) {
    const a = W.pinData.get(pin)?.c.anchor;
    // (a drawing the board draws itself: not a pin to draw, nor one that keeps the zoom on the pins)
    if (a && a.kind !== 'page' && !(gpuInk && W.pinData.get(pin)?.ink) && pin.getClientRects().length) pins.push([pin, a]);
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
/** The page's own lines of a drawing the board draws, kept out of the page (comments.js puts none in for it). */
export const inkParked = (pin: HTMLElement) => parked.has(pin);
export type InkPin = { a: unknown; ink: unknown; pin: HTMLElement; color: string; alpha: number };
let gpuInk = false;
const looks = new Map<string, [string, number]>(); // a drawing's colour and opacity, by its pin's classes
const syncInk = () => {
  const B = theBoard();
  if (!B?.inks || !W.layer) return;
  const list: InkPin[] = [];
  for (const pin of W.pinsById.values()) {
    const d = W.pinData.get(pin);
    const ink = d?.ink;
    // (an arrow kept as its shaft only, before 23 Nov: its head is worked out at the size shown, by the page)
    if (d?.c.anchor?.kind !== 'board' || !ink || (ink.mark.startsWith('arrow') && !ink.whole)) continue;
    // Its colour and opacity as the page draws it (styles.css: the pen's colour, 0.6 over the pin's own, a done one fainter),
    // read once a kind of pin (its lines may be out of the page: from the pin).
    const key = pin.className;
    let l = looks.get(key);
    if (!l) {
      const cs = getComputedStyle(pin);
      looks.set(key, (l = [cs.getPropertyValue('--lab-pen').trim() || cs.getPropertyValue('--_red').trim(), 0.6 * (parseFloat(cs.opacity) || 1)]));
    }
    list.push({ a: d.c.anchor, ink, pin, color: l[0], alpha: l[1] });
  }
  const on = list.length > 0 && B.inks(list);
  if (on !== gpuInk) W.layer.classList.toggle('gpuink', (gpuInk = on));
  // Its lines out of the page while the board draws them: 250,000 elements the page otherwise styled and searched through
  // on every frame of a pan (a slide of the layer, a lookup in it: 20 ms each by 998 drawings). Back under the pointer.
  if (on) {
    for (const g of list) if (!nearNow.includes(g.pin)) park(g.pin);
  } else for (const pin of parked.keys()) unpark(pin); // (no WebGPU now: the page draws them all again)
  for (const pin of parked.keys()) if (!pin.isConnected) parked.delete(pin);
  if (!on) near(null);
};
const parked = new Map<HTMLElement, Element>();
// (the pin too: nothing of it shows, and 998 of them under the layer made each slide of it 20 ms; an open or dragged one stays)
const park = (pin: HTMLElement) => {
  const svg = pin.querySelector(':scope > svg.ink');
  if (pin.classList.contains('dragging') || W.pinData.get(pin)?.c.id === S.openId) return;
  if (svg) {
    parked.set(pin, svg);
    svg.remove();
  }
  if (parked.has(pin)) pin.style.display = 'none';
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
  if (come.length && placedAt) place(placedAt, loose, lastBox); // (put where it is now)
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
    const d = W.pinData.get(pin);
    const a = d?.c.anchor;
    // (a drawing the board draws: placed only once it is under the pointer, open or dragged, as nothing of it shows till then)
    if (gpuInk && d?.ink && S.openId !== id && !nearNow.includes(pin) && !pin.classList.contains('dragging')) continue;
    if (a && a.kind !== 'page' && !heldPin(pin)) moves.push([id, pin, position(a)]); // (the page's own pins too: drawn on its frame, mock/page-board-zoom)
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
      by(floatBox(), dx, dy);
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
  for (const t of ['pointerover', 'pointerout']) W.layer.addEventListener(t, (e: PointerEvent) => {
    const pin = (e.target as Element).closest?.('.pin');
    if (pin) showSame(t === 'pointerover' ? W.pinData.get(pin)?.c.id : undefined);
  });
  if (!S.board && self === top && !globalThis.__LAB_CO__) { // colabit has no boards
    watchBoards();
    void loadBoards();
    Object.assign(window, { __labBoardView: { show: showBoard } });
    const bn = /^#board=([a-z0-9][a-z0-9_-]*)/i.exec(location.hash)?.[1];
    if (bn) showBoard(bn, '', false);
    // Zooming out of a lab page (⌘− / Ctrl−) opens its board, its first one, or one made on the spot from the page, its
    // widths and the pages beside it. labit on top of a real project (data-view="page") leaves ⌘− to the browser.
    // (mock/page-board-zoom)
    const pageOnly = document.querySelector<HTMLScriptElement>('script[data-live]')?.dataset.view === 'page';
    const here = String(S.page || '').replace(/\.html?$/i, '').replace(/\/index$/, '') || '/';
    // mock/page-board-zoom: the board opens as the page zooming out of itself: hidden for the frames it waits for its
    // page's frame (at most half a second), then the camera starts exactly where the page is and draws back.
    const zoomOut = (name: string, still = false) => {
      const y = scrollY;
      Object.assign(window, { __labZoomOut: true });
      showBoard(name);
      const view = () => document.querySelector('[data-lab-board-view]') as HTMLElement | null;
      const t0 = performance.now();
      const tryIt = () => {
        const B = theBoard() as { zoomFrom?: (p: string, y: number, still?: boolean) => boolean } | undefined;
        if (B?.zoomFrom?.(here, y, still) || performance.now() - t0 > 1500) return void (Object.assign(window, { __labZoomOut: false }), view()?.style.removeProperty('--bv-o')); // (no fade: the board starts as the page's own picture, its bar coming with the zoom, api.zoomFrom)
        requestAnimationFrame(tryIt);
      };
      requestAnimationFrame(tryIt);
    };
    const openMine = (still = false) => {
      // Come here by zooming into a frame of a board: out again goes back to that board, not this page's own.
      let back: { page?: string; board?: string } | null = null;
      try { back = JSON.parse(sessionStorage.getItem('lab-zoom-back') || 'null'); } catch {}
      if (back?.page === here && back.board) return void zoomOut(back.board, still);
      const has = (S.pageBoards as Listed[])[0];
      if (has) return void zoomOut(has.name, still);
      void fetch('/_lab/api/board', { method: 'POST', headers: W.headers(), body: JSON.stringify({ action: 'new', of: S.page, beside: true }) })
        .then((r) => (r.ok ? r.json() : null), () => null)
        .then((made) => (made?.board ? (void loadBoards(), zoomOut(made.board.name)) : W.say("the board couldn't be made")));
    };
    // The board's view fading over the page in the move's first (or last) few frames, which hides what a frame can't match
    // (the board's bar, the space beside a frame narrower than the window, a header that sticks).
    const fadeView = (v: HTMLElement | null, from: number, to: number, done?: () => void) => {
      if (!v || matchMedia('(prefers-reduced-motion: reduce)').matches) return void (v?.style.removeProperty('--bv-o'), done?.());
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 140);
        v.style.setProperty('--bv-o', String(from + (to - from) * k));
        if (k < 1) requestAnimationFrame(step);
        else (to === 1 && v.style.removeProperty('--bv-o'), done?.());
      };
      requestAnimationFrame(step);
    };
    // …and into a frame: the camera to the frame, then its page (api.zoomInto); this page's own frame: the board just goes.
    const zoomInto = (id: string) => {
      const B = theBoard() as { zoomInto?: (id: string, here: string, leave: (y: number) => void) => boolean } | undefined;
      return !!B?.zoomInto?.(id, here, (y) => (scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }), dispatchEvent(new Event('lab-board-cut')))); // (landed 1:1 on the page: the page in its place in the same frame, no fade, which read as a second settle after the move)
    };
    if (!pageOnly) Object.assign(window, { __labBoardZoomInto: zoomInto });
    // A move between the page and its board (api.ts glide): its pins drawn by the board for the move's length, as through
    // a zoom with many pins (no pin's own place written each frame: Leo, 11 Dec, "120 fps").
    addEventListener('lab-board-glide', (e) => ((e as CustomEvent).detail ? ghost() : unghost()));
    // The board's code fetched while the page is idle, so the first zoom out doesn't wait for it.
    if (!pageOnly) (window.requestIdleCallback || ((f: () => void) => setTimeout(f, 1500)))(() => void W.part('boardview').then((m: { prewarm?: () => void }) => m.prewarm?.(), () => {}));
    // The board's own way back (its ‹ back), so the corner button goes back exactly as it does.
    const backToPage = () => (document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('.bv-close') as HTMLElement | null)?.click();
    if (!pageOnly) addEventListener('keydown', (e) => {
      // (In a field too, a comment's or the chat's: ⌘− types nothing, and there it was the browser's zoom: Leo, 11 Dec, "cmd zoom out should exit page too".)
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== '-' && e.code !== 'Minus' && e.code !== 'NumpadSubtract') || theBoard()) return;
      e.preventDefault();
      openMine();
    }, true);
    // mock/page-board-zoom (Leo, 11 Dec: "cmd mouse zoom out?"): ⌘ or ⌃ with the wheel down, or a trackpad's pinch out (the
    // browser's ⌃ wheel; Safari's gesture), on a page goes out to its board, as ⌘− does. Zooming in is the browser's still.
    if (!pageOnly) {
      let sum = 0, at = 0;
      addEventListener('wheel', (e) => {
        if (!(e.metaKey || e.ctrlKey) || theBoard() || document.fullscreenElement) return;
        if (e.deltaY <= 0) return void (sum = 0);
        e.preventDefault(); // (not the browser's zoom out meanwhile)
        if (e.timeStamp - at > 300) sum = 0;
        at = e.timeStamp;
        if ((sum += e.deltaMode ? e.deltaY * 16 : e.deltaY) >= 4) (sum = -1e9), openMine(true); // (once per gesture: the board comes at 1:1 where the page is, and the gesture zooms it on)
      }, { capture: true, passive: false });
      // (A Mac's trackpad only: on a phone a pinch is the browser's, in and back out, and a zoomed page scrolls as it
      // should. Leo, 11 Dec: "if page is zoomed on mobile it breaks scroll": pinching a zoomed page back out took it to the
      // board, the browser's own zoom stopped midway.)
      const fine = matchMedia('(pointer: fine)');
      addEventListener('gesturechange', (e) => {
        if (!fine.matches || (visualViewport?.scale ?? 1) > 1.01 || theBoard() || (e as unknown as { scale: number }).scale > 0.9) return;
        e.preventDefault();
        openMine(true);
      }, { capture: true, passive: false } as AddEventListenerOptions);
    }
    // mock/page-board-zoom (Leo, 11 Dec: "also escape exit from zoomed in"): Esc on a page goes out to its board, as the
    // corner button does, once nothing is open that Esc would close first (a comment, a menu, the chat, the list, labs),
    // and never while typing. Read before the widget's own Esc closes anything (capture, first): one Esc does one thing.
    if (!pageOnly) addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || theBoard() || e.defaultPrevented) return;
      const path = e.composedPath() as Element[];
      if (path.some((n) => n?.matches?.('input,textarea,select,[contenteditable=""],[contenteditable=true]'))) return;
      const r = W.host.shadowRoot as ShadowRoot | null;
      const menu = r?.querySelector('.more-menu:not([hidden]), .motion-menu:not([hidden])');
      if (S.draft || S.openId || S.chatOpen || S.pinsOpen || S.labsOpen || S.motionOpen || menu || document.fullscreenElement) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setTimeout(openMine); // (after this Esc has gone by: the board's own Esc, as it opened, closed it again)
    }, true);
    // A small corner button, the same on a phone and a laptop: on a page it opens the page's board, on the board it goes
    // back to the page. Bottom left, level with the bar (bottom right): clear of it and of a phone browser's own bars.
    if (!pageOnly) {
      const r = W.host.shadowRoot as ShadowRoot;
      // The bar's twin (Leo, 11 Dec: "same as menu pill style", "align zoom pls to pill menu", "behave same on scroll"): its
      // tile, shadow, height and edge distance are the bar's own, read from it (bottom, right, height: phones and narrow
      // windows move the bar), mirrored to the left; it steps away with the bar under a sheet and when a scroll tucks it.
      r.append(Object.assign(document.createElement('style'), { textContent: `.zb{position:fixed;left:16px;bottom:16px;width:var(--_pill-h);height:var(--_pill-h);display:grid;place-items:center;padding:0;border:0;border-radius:var(--_radius);background:var(--_bg);color:var(--_muted);box-shadow:var(--_shadow);cursor:pointer;z-index:2147483646;-webkit-tap-highlight-color:transparent;transition:transform var(--_t-slow) var(--_ease-settle),opacity var(--_t-base) var(--_ease-out),color var(--_t-quick)}
.zb:focus-visible{outline:2px solid currentColor;outline-offset:2px}
@media (hover:hover){.zb:hover{color:color-mix(in srgb,var(--_fg) 75%,var(--_muted))}}
.zb svg{width:13px;height:13px;display:block;overflow:visible}.zb svg *{fill:none;stroke:currentColor;stroke-width:1.2;stroke-linejoin:round}
.zb .in{display:none}:host([data-board]) .zb .in{display:block}:host([data-board]) .zb .out{display:none}
@media (pointer:coarse) and (max-width:560px),(pointer:coarse) and (max-height:500px){.zb{box-shadow:var(--_shadow-low)}
:host([data-sheet]) .zb{transform:translateY(calc((100% + 16px + env(safe-area-inset-bottom,0px)) * (1 - var(--lab-p,0))));opacity:var(--lab-p,0);pointer-events:none;transition:transform var(--_t-base) var(--_ease-in),opacity calc(var(--_t-quick) / 2) var(--_ease-out)}
:host([data-tucked]) .zb{opacity:0;transform:scale(.6);pointer-events:none}}
@media (prefers-reduced-motion:reduce){.zb{transition:opacity var(--_t-base)}:host([data-tucked]) .zb{transform:none}}` }));
      const zb = Object.assign(document.createElement('button'), { type: 'button', className: 'zb' });
      zb.setAttribute('data-lab-off', '');
      zb.setAttribute('aria-label', 'board');
      // mock/page-board-zoom (Leo, 11 Dec: "propose different icon for zoom in out"): six pairs, ?icon=N tries one (kept).
      const ICONS: string[] = ["<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2' y='2' width='6' height='6' rx='1.5'/><rect x='10' y='2' width='6' height='6' rx='1.5'/><rect x='2' y='10' width='6' height='6' rx='1.5'/><rect x='10' y='10' width='6' height='6' rx='1.5'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M2 6.5h4.5V2M16 6.5h-4.5V2M2 11.5h4.5V16M16 11.5h-4.5V16'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M6.5 2H2v4.5M11.5 2H16v4.5M6.5 16H2v-4.5M11.5 16H16v-4.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='1.5' y='1.5' width='15' height='15' rx='3' stroke-dasharray='2 2.2'/><rect x='6' y='6' width='6' height='6' rx='1.2'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/><rect x='6' y='6' width='6' height='6' rx='1.2' opacity='.45'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><circle cx='7.5' cy='7.5' r='5.5'/><path d='M11.5 11.5l5 5M5 7.5h5'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><circle cx='7.5' cy='7.5' r='5.5'/><path d='M11.5 11.5l5 5M5 7.5h5M7.5 5v5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='5.5' y='1.5' width='11' height='11' rx='2'/><path d='M3.5 4.5v9a2 2 0 0 0 2 2h9'/><path d='M1.5 7v8.5a1 1 0 0 0 1 1H11'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='6' y='6' width='6' height='6' rx='1.2'/><g fill='currentColor' stroke='none'><circle cx='2.5' cy='2.5' r='.9'/><circle cx='9' cy='2.5' r='.9'/><circle cx='15.5' cy='2.5' r='.9'/><circle cx='2.5' cy='9' r='.9'/><circle cx='15.5' cy='9' r='.9'/><circle cx='2.5' cy='15.5' r='.9'/><circle cx='9' cy='15.5' r='.9'/><circle cx='15.5' cy='15.5' r='.9'/></g></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M16 2l-5 5M11 3.5V7h3.5M2 16l5-5M7 14.5V11H3.5'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M11 7l5-5M12.5 2H16v3.5M7 11l-5 5M5.5 16H2v-3.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M2 5.5V3a1 1 0 0 1 1-1h2.5M12.5 2H15a1 1 0 0 1 1 1v2.5M16 12.5V15a1 1 0 0 1-1 1h-2.5M5.5 16H3a1 1 0 0 1-1-1v-2.5'/><rect x='6.5' y='6.5' width='5' height='5' rx='1'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M2 5.5V3a1 1 0 0 1 1-1h2.5M12.5 2H15a1 1 0 0 1 1 1v2.5M16 12.5V15a1 1 0 0 1-1 1h-2.5M5.5 16H3a1 1 0 0 1-1-1v-2.5'/><rect x='4.5' y='4.5' width='9' height='9' rx='1.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M2 6.5h2.5a2 2 0 0 0 2-2V2M16 6.5h-2.5a2 2 0 0 1-2-2V2M2 11.5h2.5a2 2 0 0 1 2 2V16M16 11.5h-2.5a2 2 0 0 0-2 2V16'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M6.5 2H4a2 2 0 0 0-2 2v2.5M11.5 2H14a2 2 0 0 1 2 2v2.5M6.5 16H4a2 2 0 0 1-2-2v-2.5M11.5 16H14a2 2 0 0 0 2-2v-2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M15.5 2.5l-6 6M9.5 4v4.5H14'/><rect x='2.5' y='9.5' width='6' height='6' rx='1.2'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M8.5 9.5l6-6M10 3.5h4.5V8'/><rect x='2.5' y='9.5' width='6' height='6' rx='1.2'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M3 3l3 3M15 3l-3 3M3 15l3-3M15 15l-3-3M3.5 6h2.5V3.5M14.5 6H12V3.5M3.5 12H6v2.5M14.5 12H12v2.5'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M6 6L3 3M12 6l3-3M6 12l-3 3M12 12l3 3M3 6V3h3M15 6V3h-3M3 12v3h3M15 12v3h-3'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M5 7.5V6a1 1 0 0 1 1-1h1.5M10.5 5H12a1 1 0 0 1 1 1v1.5M13 10.5V12a1 1 0 0 1-1 1h-1.5M7.5 13H6a1 1 0 0 1-1-1v-1.5'/><path d='M2 2l2 2M16 2l-2 2M2 16l2-2M16 16l-2-2' opacity='.5'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><path d='M2 5.5V3a1 1 0 0 1 1-1h2.5M12.5 2H15a1 1 0 0 1 1 1v2.5M16 12.5V15a1 1 0 0 1-1 1h-2.5M5.5 16H3a1 1 0 0 1-1-1v-2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><g fill='currentColor' stroke='none'><circle cx='2' cy='2' r='0.8'/><circle cx='2' cy='6.7' r='0.8'/><circle cx='2' cy='11.3' r='0.8'/><circle cx='2' cy='16' r='0.8'/><circle cx='6.7' cy='2' r='0.8'/><circle cx='6.7' cy='16' r='0.8'/><circle cx='11.3' cy='2' r='0.8'/><circle cx='11.3' cy='16' r='0.8'/><circle cx='16' cy='2' r='0.8'/><circle cx='16' cy='6.7' r='0.8'/><circle cx='16' cy='11.3' r='0.8'/><circle cx='16' cy='16' r='0.8'/></g><rect x='5.5' y='5.5' width='7' height='7' rx='1.4'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='5' y='5' width='8' height='8' rx='1.6'/><g fill='currentColor' stroke='none'><circle cx='2' cy='2' r='1.1'/><circle cx='16' cy='2' r='1.1'/><circle cx='2' cy='16' r='1.1'/><circle cx='16' cy='16' r='1.1'/></g></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='1.5' y='1.5' width='15' height='15' rx='3.5'/><g fill='currentColor' stroke='none'><circle cx='5' cy='5' r='0.75'/><circle cx='9' cy='5' r='0.75'/><circle cx='13' cy='5' r='0.75'/><circle cx='5' cy='9' r='0.75'/><circle cx='13' cy='9' r='0.75'/><circle cx='5' cy='13' r='0.75'/><circle cx='9' cy='13' r='0.75'/><circle cx='13' cy='13' r='0.75'/></g><rect x='7.2' y='7.2' width='3.6' height='3.6' rx='.8'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='6' y='6' width='6' height='6' rx='1.2'/><g fill='currentColor' stroke='none'><circle cx='9' cy='2' r='0.9'/><circle cx='14' cy='4' r='0.9'/><circle cx='16' cy='9' r='0.9'/><circle cx='14' cy='14' r='0.9'/><circle cx='9' cy='16' r='0.9'/><circle cx='4' cy='14' r='0.9'/><circle cx='2' cy='9' r='0.9'/><circle cx='4' cy='4' r='0.9'/></g></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/><g fill='currentColor' stroke='none'><circle cx='9' cy='9' r='0.9'/></g></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='1.5' y='1.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='1.5' y='7.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='1.5' y='13.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='7.5' y='1.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='7.5' y='7.5' width='3' height='3' rx='.7' /><rect x='7.5' y='13.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='13.5' y='1.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='13.5' y='7.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/><rect x='13.5' y='13.5' width='3' height='3' rx='.7' fill=\"currentColor\" stroke=\"none\" opacity=\".55\"/></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>", "<svg class=\"out\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><g fill='currentColor' stroke='none'><circle cx='2' cy='2' r='0.8'/><circle cx='2' cy='5.5' r='0.8'/><circle cx='2' cy='9' r='0.8'/><circle cx='2' cy='12.5' r='0.8'/><circle cx='2' cy='16' r='0.8'/><circle cx='5.5' cy='2' r='0.8'/><circle cx='5.5' cy='5.5' r='0.8'/><circle cx='5.5' cy='9' r='0.8'/><circle cx='5.5' cy='12.5' r='0.8'/><circle cx='5.5' cy='16' r='0.8'/><circle cx='9' cy='2' r='0.8'/><circle cx='9' cy='5.5' r='0.8'/><circle cx='9' cy='9' r='0.8'/><circle cx='9' cy='12.5' r='0.8'/><circle cx='9' cy='16' r='0.8'/><circle cx='12.5' cy='2' r='0.8'/><circle cx='12.5' cy='5.5' r='0.8'/><circle cx='12.5' cy='9' r='0.8'/><circle cx='12.5' cy='12.5' r='0.8'/><circle cx='12.5' cy='16' r='0.8'/><circle cx='16' cy='2' r='0.8'/><circle cx='16' cy='5.5' r='0.8'/><circle cx='16' cy='9' r='0.8'/><circle cx='16' cy='12.5' r='0.8'/><circle cx='16' cy='16' r='0.8'/></g></svg><svg class=\"in\" viewBox=\"0 0 18 18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.5\"><rect x='2.5' y='2.5' width='13' height='13' rx='2.5'/></svg>"];
      const qi = new URLSearchParams(location.search).get('icon');
      if (qi) try { localStorage.setItem('lab-zb-icon', qi); } catch {}
      const pick = Math.min(ICONS.length, Math.max(1, Number(qi || localStorage.getItem('lab-zb-icon')) || 9)); // (9: 2c, rounded corners, Leo's pick 11 Dec);
      zb.innerHTML = ICONS[pick - 1];
      // On the board: the page most in view now grows out of its frame and opens (api.openMost); on a page: its board.
      zb.addEventListener('click', (e) => {
        e.stopPropagation();
        const B = theBoard() as { mostInView?: () => { id: string } | null } | undefined;
        if (!B) return openMine();
        const m = B.mostInView?.();
        if (!m || !zoomInto(m.id)) backToPage();
      });
      r.append(zb);
      // Where the bar is, mirrored: its bottom and its distance from the right edge (layout values, not its rect: a sheet
      // or a tuck moves it by a transform, and the button makes the same move by the same rule).
      const bar = r.querySelector('.bar') as HTMLElement | null;
      const sync = () => {
        if (!bar) return;
        const cs = getComputedStyle(bar);
        const h = bar.offsetHeight || 37;
        Object.assign(zb.style, { bottom: cs.bottom, left: cs.right, width: `${h}px`, height: `${h}px` });
      };
      sync();
      if (bar) new ResizeObserver(sync).observe(bar);
      addEventListener('resize', sync);
    }
  }
  Object.assign(window, { __labBoardWidget: { menuPress: (e: Event) => Boolean(S.motionPress?.(e)) /* a press on the board while labit's right-click menu is open: it only closes it */, pinning: () => W.commenting() /* the pin tool picked (C): a plain click on the board comments */, drawing: () => S.dKey || S.penTool /* D held, or the board's draw tool (⋯ → draw) */, holding: () => S.on /* a phone's hold comments in either mode, as on a page */, hold: (x: number, y: number, lift?: boolean) => { if (S.draft || S.openId) W.closeOrNudge(); else { S.pinnedByHold = Boolean(lift); W.begin(anchorAt(x, y)); } } /* lift: opened in the finger's lift, whose touchend puts the cursor in (comments.js), as a page's hold does: iOS opens the keyboard only for a focus in the touch */, place: (x: number, y: number) => (S.draft || S.openId ? W.closeOrNudge() : W.begin(anchorAt(x, y))), dismiss, panned, pointer: (e: PointerEvent) => S.followMouse?.(e) /* a move the board's pan eats: the drawn pin follows it (comments.js) */ } });
  addEventListener('pointermove', pointed, { passive: true, capture: true });
  addEventListener('lab-board-moved', (e) => {
    const d = (e as CustomEvent).detail;
    if (!S.on) return;
    S.ptrRecheck?.(); // the drawn pin pointer or the browser's, never both, as things slide under a still mouse (comments.js)
    // (a whole redraw says no camera: the board's; not while the board draws the pins: each write works out every pin's and
    // drawing's style again, 0.8 s a frame by 998 drawings, and the pins are placed and sized once the camera rests)
    if (!ghosting || !d?.camera) sizePins(d?.camera || [0, 0, theBoard()?.camera?.().z ?? 1]);
    // The camera alone: no redraw. (The page's own pins are hidden under the view all at once, by the host's
    // data-board: styles.css, .onp.)
    if (d?.camera && followCamera(d.camera, d.box)) return;
    unslide();
    unghost();
    S.moveFrame ||= requestAnimationFrame(() => ((S.moveFrame = 0), W.render()));
  });
}
