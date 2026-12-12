// A board in the page it is linked from (Leo, 19 Nov: "can board be part of same page?", "should not have
// separate labit page and controls, should have resizable window tho and share comments with main page"). A part the
// widget loads when a board link is clicked (src/comments.js, part('boardview')): a view over the same page, the board
// drawn in it by mount.ts. No second widget: the page's own one stays on top and its pins on the board's frames are the
// page's comments (anchor kind board, with the board's name). The address gets #board=<name>, so back closes it and a
// reload opens it again; closing leaves the page where it was scrolled. The view's height is kept per page.
//
// The board's own address (/_lab/board/<name>, a direct link) is this same view, by itself: the lab serves a page with
// nothing else on it, and own() below puts the view over all of it (no half, nothing is under it). That is for a board
// with no page of its own to be over; one that is about a page goes there (the lab redirects), so it has one set of pins.
import { mountBoard } from './mount.ts';
export { prewarm } from './draw.ts';
export { bindPageZoom, bindBoardCorner } from '../widget/pagezoom.ts'; // (the page zooming out to its board: loaded with it, boardcam.ts)
import { bindFollow } from '../widget/boardfollow.ts';
// The widget's pins going with the board's camera (widget/boardfollow.ts): the widget finds it here (boardcam.ts cam), the
// first copy of this file in the page, as it is only there with a board.
(window as unknown as { __labFollow?: typeof bindFollow }).__labFollow ||= bindFollow;

type Opts = { page: string; of?: string; push?: boolean; onClose?: () => void; own?: boolean; view?: boolean }; // own: the board's own address (own() below)
type Open = { name: string; view: HTMLElement; destroy: () => void; onClose?: () => void; restoration: ScrollRestoration; pushed: boolean };
let cur: Open | null = null;
let lastOpts: Opts | null = null; // a forward to #board=<name> opens it as the last one was
let restoreTo: ScrollRestoration | null = null; // what a closed view puts back a moment later: a view opened before then takes it over

// The view is a shadow host (like the comment widget, src/widget/styles.css): the board, its bar and its frames' labels are
// drawn inside it, so no rule of the page's (div, button, *, all: unset, !important) reaches them. !important on :host beats
// the page's own !important on the host (an inner shadow context wins the important declarations); the height is the
// --bv-h variable, set inline by paintSize. cursor: inherit keeps the page's pin pointer over the board.
const CSS = `
:host{--_radius:var(--lab-radius,12px);--_r-s:6px;all:initial!important;opacity:var(--bv-o,1)!important;translate:0 calc(var(--bv-pan,0px) + var(--bv-y,0px))!important;transition:translate var(--bv-t,0ms) var(--bv-e,cubic-bezier(.32,.72,0,1))!important;display:flex!important;flex-direction:column!important;position:fixed!important;left:0!important;right:0!important;bottom:0!important;height:var(--bv-h,100%)!important;zoom:var(--bv-z,1)!important;z-index:2147482000!important;overscroll-behavior:none!important;background:#f7f7f7!important;color:#1d1d1b!important;box-shadow:0 -1px 0 rgba(0,0,0,.12),0 -8px 24px rgba(0,0,0,.08)!important;font:500 13px/1 system-ui,-apple-system,sans-serif!important;direction:ltr!important;cursor:inherit!important}
.bv-bar{opacity:var(--bv-chrome,1);position:relative;flex:none;touch-action:none;display:flex;align-items:center;gap:6px;height:40px;padding:0 8px;background:inherit;border-bottom:1px solid rgba(0,0,0,.08)}
:host(.full) .bv-bar{height:calc(40px + env(safe-area-inset-top,0px));padding-top:env(safe-area-inset-top,0px)}
.bv-bar button{font:400 14px/1.4 var(--lab-font,system-ui,-apple-system,sans-serif);letter-spacing:-.011em;color:inherit;background:transparent;border:0;border-radius:var(--_r-s,6px);padding:5px 10px;cursor:pointer;transition:background-color var(--lab-t-quick,120ms) var(--lab-ease-out,cubic-bezier(0,0,.58,1))}
.bv-bar button:hover{background:var(--lab-hover,rgba(0,0,0,.10))}
.bv-bar button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.bv-name{position:absolute;left:50%;translate:-50% 0;width:calc(100% - 220px);pointer-events:none;text-align:center;font:400 14px/1.4 var(--lab-font,system-ui,-apple-system,sans-serif);letter-spacing:-.011em;opacity:.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:normal}
.bv-box{position:relative;flex:1;min-height:0}
.bv-box #lab-board{position:absolute}
@media (pointer:coarse){.bv-bar{z-index:1}.bv-bar button{position:relative;z-index:2;min-width:44px}.bv-bar button::before{content:"";position:absolute;left:0;right:0;top:-9px;bottom:-12px}}
:host([data-kb])::after{content:'';position:absolute;left:0;right:0;top:100%;height:100vh;background:inherit;pointer-events:none}
@media (prefers-color-scheme:dark){:host{background:#1b1b1a!important;color:#e9e8e4!important}.bv-bar button:hover{background:var(--lab-hover,rgba(255,255,255,.10))}.bv-bar{border-color:rgba(255,255,255,.08)}}
@supports (corner-shape:squircle){:host{--_radius:calc(var(--lab-radius,12px)*1.8);--_r-s:11px}*{corner-shape:squircle}}
`;
const nameInHash = () => /^#board=([a-z0-9][a-z0-9_-]*)/i.exec(location.hash)?.[1] || '';
const moved = () => dispatchEvent(new Event('lab-board-moved')); // the widget draws the pins again

/** The board called name in a view over this page. */
export function show(name: string, o: Opts) {
  lastOpts = o;
  if (!document.body) return void addEventListener('DOMContentLoaded', () => show(name, o), { once: true });
  if (cur?.name === name) return;
  if (cur) teardown();
  const pushed = o.push !== false;
  if (pushed) history.pushState({ ...(history.state && typeof history.state === 'object' ? history.state : {}), labBoard: name }, '', `${location.pathname}${location.search}#board=${name}`);
  const restoration = restoreTo ?? history.scrollRestoration; // (another board just closed: the page's own, not its 'manual')
  restoreTo = null;
  history.scrollRestoration = 'manual'; // back from #board=… keeps the page where it is now, not where it was when the view opened

  const view = document.createElement('div');
  view.setAttribute('data-lab-board-view', name);
  if ((window as unknown as { __labZoomOut?: boolean }).__labZoomOut) view.style.setProperty('--bv-o', '0'); // mock/page-board-zoom: unseen till the camera starts where the page is
  view.setAttribute('role', 'dialog');
  view.setAttribute('aria-label', `board ${name}`);
  const bar = document.createElement('div');
  bar.className = 'bv-bar';
  bar.setAttribute('data-lab-off', '');
  const btn = (t: string, label: string, fn: () => void) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: t });
    b.setAttribute('aria-label', label);
    b.addEventListener('click', (e) => (e.stopPropagation(), fn()));
    return b;
  };
  const title = Object.assign(document.createElement('span'), { className: 'bv-name', textContent: `board ${name}` });
  // Every board fills the window, over its page or at its own address, so only one thing takes the presses (Leo, 23 Nov,
  // #422 pick 3B: no half view, no edge to drag). Back goes to the page where it was left.
  const closeBtn = o.own ? btn('‹ back', 'back to the page', () => backTo(o.of || '')) : btn('‹ back', 'back to the page', () => close());
  closeBtn.className = 'bv-close';
  if (!o.own) closeBtn.style.display = "none"; // over a page: a page and its board are one, no "back" (Leo, 11 Dec); a board page of its own (no corner button) keeps it; the corner button and zooming in go to a page. (Still clicked by the corner button: the way back as it was.)
  // The board's own address: the way back only when it says which page it is about.
  bar.append(...(!o.own || o.of ? [closeBtn] : []), title);
  const box = document.createElement('div');
  box.className = 'bv-box';
  const root = document.createElement('div');
  box.append(root);
  view.attachShadow({ mode: 'open' }).append(Object.assign(document.createElement('style'), { textContent: CSS }), bar, box);
  view.classList.add('full');
  // The view's bar never scrolls the page behind (the board itself pans on the wheel).
  bar.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  // A page's zoom on <html> or <body> scales what is drawn in the view: it zooms the other way, by what 100 px comes out as
  // (a probe, left in the shadow root).
  document.body.append(view);
  document.documentElement.classList.remove('lab-boot'); // (local.mjs: the page stayed hidden till the board was here)
  const k = view.shadowRoot!.appendChild(Object.assign(document.createElement('i'), { style: 'position:absolute;width:100px;height:0;visibility:hidden' })).getBoundingClientRect().width / 100;
  if (k > 0 && Math.abs(k - 1) > 0.001) view.style.setProperty('--bv-z', String(Math.min(10, Math.max(0.1, 1 / k))));
  // A phone's keyboard: iOS pans what the screen shows up by its height (visualViewport.offsetTop) and scrolls the page
  // under the fixed view, so the view slid up with it and came back down once the comment was sent (Leo, 21 Nov: "placing
  // pin shifts canvas when opening keyboard", "canvas still shifts after i drop comment"). The view goes down by the pan
  // instead, so the board holds its place on the screen; a draft pin that the sheet or the keyboard would cover is
  // brought above them by the camera (and the camera goes back when the keyboard goes). A half view whose top is under
  // what the keyboard leaves keeps sliding: there is nothing of it to hold.
  const vv = window.visualViewport;
  let pan = 0;
  let nudged = false; // the camera has glided to show a draft pin
  let fitTop = Infinity; // the sheet's top it was fitted to
  let lastTop = -1; // the sheet's top a frame ago
  let settling = false; // …and is gliding back
  let scrollFrom = -1; // where the page was when the keyboard came up
  let typed = false; // the keyboard has been up since scrollFrom was taken
  let loop = 0;
  let quiet = 0;
  const follow = () => {
    if (!vv || !matchMedia('(pointer: coarse)').matches) return;
    const typing = Math.abs(vv.scale - 1) < 0.01 && innerHeight - vv.height > 60; // the keyboard is up
    const sr = document.querySelector('[data-lab-comments]')?.shadowRoot;
    // (A sheet on its way out is no sheet: the camera goes back as it slides away, not once it has gone.)
    // mock/page-board-zoom (Leo, 11 Dec: "pinning on mobile underneath… not move camera… seamless everywhere"): any sheet
    // a pin opened (a new comment's box, a thread), with or without the keyboard, and any pin on the board (the page's too).
    // (Its bottom is at what the keyboard leaves, not at the window's: with the keyboard up the sheet was never found.)
    const low = Math.min(innerHeight, vv.offsetTop + vv.height) - 40;
    const sheet = sr?.host.hasAttribute('data-leaving') || !sr?.host.hasAttribute('data-sheet') ? undefined : [...(sr?.querySelectorAll<HTMLElement>('.float:not(.out), .card:not(.out)') || [])].map((n) => n.getBoundingClientRect()).filter((r) => r.height && r.bottom >= low).sort((a, b) => a.top - b.top)[0];
    const draft = sr?.querySelector<HTMLElement>('.pin.draft, .pin.open');
    const pin = draft?.getClientRects().length ? draft.getBoundingClientRect() : null;
    let changed = false;
    // mock/page-board-zoom (iPhone, keyboard up): under the input bar above the keyboard the page showed below the view.
    view.toggleAttribute('data-kb', typing);
    if (typing) {
      typed = true;
      if (scrollFrom < 0) scrollFrom = scrollY;
      if (settling) {
        settling = nudged = false; // typing again before the camera was back: it goes to the new pin from where it is
      }
    } else if (typed && !sheet && scrollFrom >= 0 && !vv.offsetTop) {
      if (Math.abs(scrollY - scrollFrom) > 1) scrollTo({ top: scrollFrom, behavior: 'instant' as ScrollBehavior }); // the page iOS scrolled for the keyboard goes back
      scrollFrom = -1;
      typed = false;
    }
    const next = Math.round(vv.offsetTop); // (the view fills the window: never a half view under the keyboard)
    if (next !== pan) {
      pan = next;
      view.style.setProperty('--bv-pan', `${pan}px`);
      const host = document.querySelector<HTMLElement>('[data-lab-comments]');
      host?.style.setProperty('--lab-pan', `${pan}px`); // the board's pins and its draft move down with the view (styles.css)
      host?.toggleAttribute('data-pan', pan > 0);
      quiet = 0;
      changed = true;
    }
    // (The pin was read before the view grew; the board holds it there on the screen, and a glide under way moves with the box.)
    // mock/page-board-zoom (Leo, 11 Dec, iPhone: "pins is about placing them on ios and context window with it and keyboard"):
    // looked at as the sheet opens, and again once it has risen and stopped (the keyboard comes up a moment after the sheet:
    // fitted only once, to the sheet at the bottom, the pin went under the keyboard). From where a glide under way will leave it.
    const top = sheet ? Math.round(sheet.top) : -1;
    const still = top === lastTop;
    lastTop = top;
    if (pin && sheet && sheet.top > 0 && (!nudged || (still && top < fitTop - 8))) {
      const rest = (board.api as unknown as { nudgeRest?: () => number }).nudgeRest?.() || 0;
      const over = pin.bottom + rest + 16 - sheet.top;
      const dy = over > 0 ? -over - 24 : !nudged && pin.top + rest < 56 ? 56 - pin.top - rest : 0;
      nudged = true; // the pin is not chased down as the sheet goes lower (a drag): only up, above it
      fitTop = top;
      if (dy) board.api.nudge(dy);
    } else if (!sheet && nudged) {
      nudged = settling = false; // the sheet has gone: the camera stays where it brought the pin (nothing jumps back)
      fitTop = Infinity;
    }
    // Only when the view moved or changed its size: drawn again on every frame, the comment's box was made anew and took
    // the cursor again each time, which came back here as a focus and kept this going for as long as the box was open.
    if (changed) moved();
  };
  // Where the page was before the keyboard: taken as a field is focused, before iOS scrolls for it (taken when the keyboard
  // was already up, it was the scrolled place, and the page was put back there: 21 Nov simulator, 423 instead of 0).
  const focused = () => {
    if (scrollFrom < 0 && matchMedia('(pointer: coarse)').matches) scrollFrom = scrollY;
    watch();
  };
  addEventListener('focusin', focused);
  // iOS pans the screen in steps that come as events only now and then: the view follows every frame while it moves.
  const tick = () => {
    const before = pan;
    follow();
    quiet = before === pan ? quiet + 1 : 0;
    // …and for as long as the camera or the view is away for a keyboard: the sheet's going is no event.
    loop = quiet < 20 || (nudged && !settling) ? requestAnimationFrame(tick) : 0;
  };
  const watch = () => {
    quiet = 0;
    follow(); // now too, not only next frame: a frame late the view showed 323 px low for three frames as the keyboard went
    loop ||= requestAnimationFrame(tick);
  };
  vv?.addEventListener('resize', watch);
  vv?.addEventListener('scroll', watch);
  // A sheet opening (a tap on a pin, a new comment) moves no viewport: watched for here too.
  const sheetWatch = new MutationObserver(watch);
  const host0 = document.querySelector('[data-lab-comments]');
  if (host0) sheetWatch.observe(host0, { attributes: true, attributeFilter: ['data-sheet', 'data-leaving'] });
  // A board that is about another page lives there (one set of pins): opened from this one, it goes over its own page.
  const home = (key: string, of: string) => {
    const flat = (p: string) => p.replace(/(\.html?|\/)$/i, '');
    if (o.own || key === o.page || flat(new URL(of, location.href).pathname) === flat(location.pathname)) return; // already on it
    if ((window as unknown as { __labZoomOut?: boolean }).__labZoomOut || zoomedOutHere) return void (zoomedOutHere = true); // mock/page-board-zoom: zoomed out of a page shown on it: it stays over this page
    history.replaceState(history.state, '', `${location.pathname}${location.search}`);
    location.assign(`${of.split('#')[0]}#board=${name}`);
  };
  const board = mountBoard(root, name, o.own ? { of: o.of, back: o.of ? () => backTo(o.of || '') : undefined, hash: true, view: o.view } : { of: o.of, back: () => close(), home, keep: `lab-board-cam:${o.page}:${name}` });
  Object.assign(window, { __labBoard: board.api });
  // mock/page-board-zoom: once its frames are in, the widget asks for the threads of the pages they show (comments.js).
  if (!o.own) {
    const t0 = performance.now();
    const ask = () => (window as unknown as { __labBoard?: unknown }).__labBoard === board.api && ((board.api as unknown as { framePages: () => string[] }).framePages().length ? dispatchEvent(new Event('lab-board-pages')) : performance.now() - t0 < 4000 && requestAnimationFrame(ask));
    requestAnimationFrame(ask);
  }
  // Reduced motion: it fades in (started once the board is mounted: that blocks the page for a while) (Apple: a crossfade, not a pop of the whole window). Its opacity is !important in :host (all: initial),
  // which an animation or a transition can't beat, so --bv-o is stepped here, one frame at a time.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const d = token('calm');
    let t0 = 0;
    const fade = (now: number) => {
      const k = Math.min(1, ((t0 ||= now) === now ? 0 : now - t0) / d);
      if (k < 1) {
        view.style.setProperty('--bv-o', String(k));
        requestAnimationFrame(fade);
      } else view.style.removeProperty('--bv-o');
    };
    view.style.setProperty('--bv-o', '0');
    requestAnimationFrame(fade);
  }
  // Open over a page, the widget hides the page's pins all at once (styles.css, .onp), however it was opened (a link,
  // back, forward).
  if (!o.own) document.querySelector('[data-lab-comments]')?.setAttribute('data-board', '');
  noBar(true);
  cur = { name, view, destroy: () => (sheetWatch.disconnect(), removeEventListener('focusin', focused), vv?.removeEventListener('resize', watch), vv?.removeEventListener('scroll', watch), cancelAnimationFrame(loop), board.destroy()), onClose: o.onClose, restoration, pushed };
  moved();
}

// The page's scrollbar goes while a board is over it (Leo, 11 Dec: "what is this extra scroll": it showed beside the board,
// which stopped short of it). Its width is given to <html> as padding meanwhile, so the page is laid out as wide as it
// was: nothing jumps as it goes and comes back, and the scroll is where it was.
let barWas: [string, string] | null = null;
function noBar(on: boolean) {
  const h = document.documentElement;
  // (An overlay scrollbar, a Mac's with a trackpad, takes no width but still shows as the page scrolls under the board, grey
  // on the board's dark: Leo, 12 Dec, "make board scroll fit to theme". It goes too; the ::-webkit rule for a Safari before
  // scrollbar-width.)
  if (on && !barWas) {
    const w = Math.max(0, innerWidth - h.clientWidth);
    barWas = [h.style.scrollbarWidth, h.style.paddingRight];
    if (w) h.style.paddingRight = `${parseFloat(getComputedStyle(h).paddingRight) + w}px`;
    h.style.scrollbarWidth = 'none';
    h.classList.add('lab-nobar');
    if (!document.getElementById('lab-nobar')) document.head.append(Object.assign(document.createElement('style'), { id: 'lab-nobar', textContent: 'html.lab-nobar::-webkit-scrollbar{display:none}' }));
  } else if (!on && barWas) {
    [h.style.scrollbarWidth, h.style.paddingRight] = barWas;
    h.classList.remove('lab-nobar');
    barWas = null;
  }
}
function teardown() {
  const c = cur;
  if (!c) return;
  cur = null;
  zoomedOutHere = false;
  c.destroy();
  c.view.remove();
  const host = document.querySelector('[data-lab-comments]');
  host?.removeAttribute('data-board-slide');
  host?.removeAttribute('data-board');
  noBar(false);
  delete (window as unknown as { __labBoard?: unknown }).__labBoard;
  dispatchEvent(new Event('lab-board-pages')); // (the other pages' threads go: comments.js)
  const y = keepY;
  keepY = null;
  const hold = () => y !== null && Math.abs(scrollY - y) > 1 && scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
  hold();
  requestAnimationFrame(() => (hold(), requestAnimationFrame(hold)));
  restoreTo = c.restoration;
  setTimeout(() => {
    if (restoreTo && !cur) history.scrollRestoration = restoreTo;
    restoreTo = null;
  }, 0);
  c.onClose?.();
  moved();
}

// The view's slide down off the screen as it closes, the chat sheet's own way out (Leo, 21 Nov: "do same easing for open
// close as we do for chat for board drawer", "slower opened fast closed"): over --lab-t-quick on --lab-ease-in. Its
// length in ms. It opens with no slide, there in the frame of the click (26 Nov: "can be snappier?", option B).
// What the widget holds to the board (its pins, an open card) goes with its first frame (21 Nov: "closing board have
// pins not immediately hidden"); teardown lets go of it.
function slide(view: HTMLElement) {
  const ms = token('quick');
  document.querySelector('[data-lab-comments]')?.setAttribute('data-board-slide', '');
  view.style.setProperty('--bv-e', ease('ease-in', 'cubic-bezier(.4, 0, 1, 1)'));
  view.style.setProperty('--bv-t', `${ms}ms`);
  view.style.setProperty('--bv-y', `${view.getBoundingClientRect().height + 8}px`);
  return ms;
}
// A motion token of lab.css (--lab-t-quick, -base, -slow, -calm) in ms, as the comment widget has them (lab.css is served
// minified: .12s).
const token = (k: string) => {
  const v = /^\s*([\d.]+)(m?s)\s*$/.exec(getComputedStyle(document.documentElement).getPropertyValue(`--lab-t-${k}`));
  return v ? parseFloat(v[1]) * (v[2] === 's' ? 1000 : 1) : ({ quick: 120, base: 200, slow: 300 } as Record<string, number>)[k] || 120;
};
// A curve of lab.css (--lab-ease, --lab-ease-in), as the comment widget has them.
const ease = (k: string, or: string) => getComputedStyle(document.documentElement).getPropertyValue(`--lab-${k}`).trim() || or;
let closing = false;
let zoomedOutHere = false; // (home is told again as the board reloads: still this page)
/** Close the view: it slides down, then back, when it was opened here (the entry it added goes), else the address loses
 * its #board. The browser's own back takes it down at once (its own gesture is the motion). */
function close() {
  if (!cur || closing) return;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !lastOpts?.own) {
    closing = true;
    // The page's pins come back as it starts to leave, not once it is gone (Leo, 26 Nov: "appearing with lag now").
    document.querySelector('[data-lab-comments]')?.removeAttribute('data-board');
    // (the page's scrollbar comes back once the board is gone, teardown: as it left, the bar showed grey on it)
    dispatchEvent(new Event('lab-board-leaving')); // (the widget lays the page's pins out on the page again, in this frame)
    const was = cur;
    return void setTimeout(() => ((closing = false), cur === was && now()), slide(cur.view)); // (not a board opened meanwhile)
  }
  now();
}
// Closing leaves the page where it is now, wherever it was scrolled to under the view: never back at the board's section
// (Leo, 21 Nov: "closing board by clicking on canvas after scrolled a bit should not return to board section").
let keepY: number | null = null;
let goingTo = false; // closed by a link to a place on the page: the page goes there, not back to where it was
function now() {
  if (!cur) return;
  keepY = goingTo ? null : scrollY;
  goingTo = false;
  if (cur.pushed && nameInHash() === cur.name) return history.back(); // popstate (below) takes it down
  try {
    history.replaceState(history.state, '', `${location.pathname}${location.search}`);
  } catch {}
  teardown();
}

// A link to this page in a pin's card or the chat (#queue, or the page's own address), with the board open over it: the
// board closes and the page shows, at that place for a #link (Leo, 8 Dec: "link to page from board should close board";
// the link scrolled the page hidden under the board).
addEventListener('lab-goto', (e) => {
  if (!cur || lastOpts?.own || !document.getElementById(String((e as CustomEvent).detail))) return;
  goingTo = true;
  close();
});
addEventListener('lab-board-leave', () => cur && !lastOpts?.own && close());
// mock/page-board-zoom: the camera has just zoomed into this page's own frame, which now lies exactly over the page: the
// board goes at once, no slide (the page under it, scrolled to the same line).
addEventListener('lab-board-cut', () => cur && !lastOpts?.own && now());

// Back and forward: the view follows the address's #board=<name>.
addEventListener('popstate', () => {
  if (lastOpts?.own) return; // the board's own address keeps the camera there instead
  const want = nameInHash();
  if (cur && want !== cur.name) teardown();
  if (want && !cur && lastOpts) show(want, { ...lastOpts, push: false });
});

// Back to the page this board is about, from the board's own address. Opened from that page in this tab: the browser's
// own back, which gives the page back where it was (bfcache / scroll restoration; Leo, 19 Nov: "closing board should
// back me from where i opened"). Otherwise a plain visit, and the page puts its scroll back from the key it left on its
// way here (the one a reload uses).
function backTo(of: string) {
  let came = false;
  try {
    const r = document.referrer && new URL(document.referrer);
    came = !!r && r.origin === location.origin && r.pathname === new URL(of, location.href).pathname && history.length > 1;
  } catch {}
  if (came) return history.back();
  // Only a page of this lab: ?of= comes from the address, so a javascript: or another site's link goes nowhere.
  try {
    const to = new URL(of, location.href);
    if (to.origin === location.origin) location.href = to.href;
  } catch {}
}

/** The board called name at its own address (/_lab/board/<name>[?of=/page]): the view over the whole of an empty page.
 * ⇧B, Esc on an empty board, "‹ back" and the browser's own back go to the page it is about, when the address names one. */
export function own(name: string, o: { view?: boolean } = {}) {
  show(name, { page: '', of: new URLSearchParams(location.search).get('of') || '', push: false, own: true, view: o.view });
}

