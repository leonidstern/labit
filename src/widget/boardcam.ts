// Part of the comment widget (src/comments.js bundles it). Uses the widget's own parts through W, set once at startup.
//
// A board in the page, and the widget's part in it: showing a board, a tap on it that closes a comment, the board's camera
// moving the pins with it, and the page's pins hiding under a board's view.
import { heldPin } from './pinhold.ts';
import { anchorAt, boxTo, position } from './anchoring.ts';
import { fitInk } from './ink.ts';
import type { bindFollow } from './boardfollow.ts';
import { lineUp } from './list.ts';
import { placeCard } from './thread.ts';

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
type Listed = { name: string; of?: string; title?: string; frames: number; pages?: string[] };
const loadBoards = () =>
  fetch('/_lab/api/board', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null), () => null).then((d) => {
    if (!d?.boards) return;
    const mine = (d.boards as Listed[]).filter((b) => (b.of || '').split('#')[0] === S.page);
    // Boards this page is a frame on (not its own): where ⌘− goes when it has none of its own (pagezoom.ts), not a new one.
    S.frameBoards = (d.boards as Listed[]).filter((b) => !mine.includes(b) && b.pages?.includes(S.page));
    const was = JSON.stringify(S.pageBoards);
    S.pageBoards = mine;
    if (JSON.stringify(mine) !== was) W.render();
    const its = mine[0] || S.frameBoards[0]; // (a page that is only a frame of a board counts with that board: one new count)
    if (its) void boardPagesOf(its.name);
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
  cam()?.drawn(); // (the pins are drawn again: the drawings the board draws, boardfollow.ts)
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
// A pan with a thread open: it stays open, carried along with its pin (Leo, 12 Dec: "panning on board closing comment
// dialog"; it closed unless something was typed in it).
const panned = () => {};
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
const theBoard = () => (window as unknown as { __labBoard?: { working?: (w: Map<string, { line: string; stale: boolean }>) => void; ghost?: (g: unknown) => void; inks?: (l: InkPin[]) => boolean; inkNear?: (x: number, y: number) => HTMLElement[]; pinScale?: (z: number) => number; camera?: () => { x: number; y: number; z: number }; size?: (id: string) => unknown; same?: (l: unknown) => void } }).__labBoard;
// The camera's part (boardfollow.ts) comes with the board's code (overlay.ts puts it on window as it loads: on a board's
// own page that code is the page's, not one the widget loads), bound the first time it is there.
let follow: ReturnType<typeof bindFollow> | undefined;
const cam = () => (follow ||= (window as unknown as { __labFollow?: typeof bindFollow }).__labFollow?.({ W, theBoard, heldPin, position, boxTo, fitInk, placeCard }));
/** The page's own lines of a drawing the board draws, kept out of the page (comments.js puts none in for it). */
export const inkParked = (pin: HTMLElement) => Boolean(follow?.parked(pin));
/** The board is open and draws the drawings (WebGPU): a parked one can be left as it is (comments.js render). */
export const inksOnBoard = () => Boolean(follow?.inks() && theBoard()?.inks);
/** The open board has this frame. */
export const boardHas = (id: string) => Boolean(theBoard()?.size?.(id));
/** A drawing handed to the board to draw (boardfollow.ts syncInk, board/ink.ts). */
export type InkPin = { a: unknown; ink: unknown; pin: HTMLElement; color: string; alpha: number };
export function bindBoardCam(w: unknown) {
  W = w;
  S = W.S;
  W.boardWorking = boardWorking;
  W.cardBack = () => cam()?.cardBack(); // (once a thread is drawn on the board too: comments.js)
  // A board page (src/board/): a tap in comment mode puts a pin on the board (anchoring.ts asks the board where a point is
  // and where a pin sits), and the pins move with the camera.
  S.pageBoards = [] as Listed[];
  for (const t of ['pointerover', 'pointerout']) W.layer.addEventListener(t, (e: PointerEvent) => {
    const pin = (e.target as Element).closest?.('.pin');
    if (pin) showSame(t === 'pointerover' ? W.pinData.get(pin)?.c.id : undefined);
  });
  // A board opened by its own link: the corner button into the frame in view (pagezoom.ts bindBoardCorner).
  if (S.board && self === top && !globalThis.__LAB_CO__) void W.part('boardview').then((m: { bindBoardCorner?: (c: unknown) => void }) => m.bindBoardCorner?.({ W, theBoard }), () => {});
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
    // The page zooming out to its board and back (⌘−, Esc, ⌘ wheel, a pinch, the corner button: pagezoom.ts) comes with
    // the board's code, fetched as soon as the page is idle (at most 800 ms in), its GPU made ready, so the first zoom out
    // doesn't wait for it.
    if (!pageOnly) (window.requestIdleCallback || ((f: () => void, _o?: unknown) => setTimeout(f, 300)))(() => void W.part('boardview').then((m: { prewarm?: () => void; bindPageZoom: (c: unknown) => void }) => (m.bindPageZoom({ W, S, showBoard, loadBoards, theBoard, ghost: () => cam()?.ghost(), unghost: () => cam()?.unghost() }), m.prewarm?.()), () => {}), { timeout: 800 });
  }
  Object.assign(window, { __labBoardWidget: { S, render: W.render, menuPress: (e: Event) => Boolean(S.motionPress?.(e)) /* a press on the board while labit's right-click menu is open: it only closes it */, pinning: () => W.commenting() /* the pin tool picked (C): a plain click on the board comments */, drawing: () => S.dKey || S.penTool /* D held, or the board's draw tool (⋯ → draw) */, holding: () => S.on /* a phone's hold comments in either mode, as on a page */, hold: (x: number, y: number, lift?: boolean) => { if (S.draft || S.openId) W.closeOrNudge(); else { S.pinnedByHold = Boolean(lift); W.begin(anchorAt(x, y)); } } /* lift: opened in the finger's lift, whose touchend puts the cursor in (comments.js), as a page's hold does: iOS opens the keyboard only for a focus in the touch */, place: (x: number, y: number) => (S.draft || S.openId ? W.closeOrNudge() : W.begin(anchorAt(x, y))), dismiss, panned, pointer: (e: PointerEvent) => S.followMouse?.(e) /* a move the board's pan eats: the drawn pin follows it (comments.js) */ } });
  addEventListener('lab-board-leaving', () => W.render()); // the page's pins back on the page as the board starts to leave (overlay.ts close)
  addEventListener('lab-board-moved', (e) => {
    const d = (e as CustomEvent).detail;
    if (!S.on) return;
    S.ptrRecheck?.(); // the drawn pin pointer or the browser's, never both, as things slide under a still mouse (comments.js)
    if (cam()?.moved(d)) return; // the camera alone: no redraw (boardfollow.ts)
    S.moveFrame ||= requestAnimationFrame(() => ((S.moveFrame = 0), W.render()));
  });
}
