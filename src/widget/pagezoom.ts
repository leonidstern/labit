// Part of the comment widget (boardcam.ts loads it on a lab page): the page zooming out to its board and back in. ⌘−,
// Esc, ⌘/⌃ wheel out or a trackpad's pinch out go out to the page's board (its first, the one zoomed in from, or one made
// on the spot); the corner button goes either way. In the board's part (overlay.ts), so the page script stays small.
type Ctx = { W: any; S: any; showBoard: (name: string) => void; loadBoards: () => unknown; theBoard: () => any; ghost: () => void; unghost: () => void };
export function bindPageZoom({ W, S, showBoard, loadBoards, theBoard, ghost, unghost }: Ctx) {
  type Listed = { name: string };
  const here = String(S.page || '').replace(/\.html?$/i, '').replace(/\/index$/, '') || '/';
  // mock/page-board-zoom: the board opens as the page zooming out of itself: hidden for the frames it waits for its
  // page's frame (at most half a second), then the camera starts exactly where the page is and draws back.
  const zoomOut = (name: string, still = false) => {
    const y = scrollY;
    Object.assign(window, { __labZoomOut: true });
    W.host.setAttribute('data-zoomout', '');
    showBoard(name);
    const view = () => document.querySelector('[data-lab-board-view]') as HTMLElement | null;
    const t0 = performance.now();
    // (Placed once the move ends, not as it starts: hidden while the view moves anyway, and placing them all in its first
    // frame made it 30 to 45 ms in Safari.)
    const placeAfter = () => {
      let done = false;
      const go = () => { if (done) return; done = true; removeEventListener('lab-board-glide', end); W.reflow(); };
      const end = (e: Event) => { if (!(e as CustomEvent).detail) go(); };
      addEventListener('lab-board-glide', end);
      setTimeout(go, 1200); // (no move: the board shown at once)
    };
    const tryIt = () => {
      const B = theBoard() as { zoomFrom?: (p: string, y: number, still?: boolean) => boolean } | undefined;
      // (Its pins placed again once it starts: placed while it waited they were the page's (comments.js onBoard), and in
      // Safari nothing placed them again after, so the board showed none of its pins till something changed.)
      if (B?.zoomFrom?.(here, y, still) || performance.now() - t0 > 1500) return void (Object.assign(window, { __labZoomOut: false }), W.host.removeAttribute('data-zoomout'), view()?.style.removeProperty('--bv-o'), placeAfter()); // (no fade: the board starts as the page's own picture, its bar coming with the zoom, api.zoomFrom)
      requestAnimationFrame(tryIt);
    };
    requestAnimationFrame(tryIt);
  };
  // Come here by zooming into a frame of a board: the board it came from (out again goes back to it, not this page's own).
  const cameFrom = () => {
    try {
      const back = JSON.parse(sessionStorage.getItem('lab-zoom-back') || 'null');
      // (a frame's own file is served at /_lab/board/<board>/<id> but named /_board/<board>/<id>: either is this page)
      const at = location.pathname.replace(/\.html?$/i, '');
      if ((back?.page === here || back?.page === at) && typeof back.board === 'string') return back.board;
    } catch {}
    // A frame's own page (opened from its board, or by its address): its board is the one it is a frame of, never a new one
    // made for it ("the board couldn't be made").
    const own = /^\/(?:_lab\/board|_board)\/([^/]+)\//.exec(location.pathname);
    try {
      return own ? decodeURIComponent(own[1]) : '';
    } catch {
      return '';
    }
  };
  const openMine = (still = false) => {
    const back = cameFrom();
    if (back) return void zoomOut(back, still);
    const has = (S.pageBoards as Listed[])[0] || (S.frameBoards as Listed[] | undefined)?.[0]; // (its own board, else one it is a frame on)
    if (has) return void zoomOut(has.name, still);
    void fetch('/_lab/api/board', { method: 'POST', headers: W.headers(), body: JSON.stringify({ action: 'new', of: S.page, beside: true }) })
      .then((r) => (r.ok ? r.json() : null), () => null)
      .then((made) => (made?.board ? (void loadBoards(), zoomOut(made.board.name)) : W.say("the board couldn't be made")));
  };
  // …and into a frame: the camera to the frame, then its page (api.zoomInto); this page's own frame: the board just goes.
  const zoomInto = (id: string) => {
    const B = theBoard() as { zoomInto?: (id: string, here: string, leave: (y: number) => void) => boolean } | undefined;
    return !!B?.zoomInto?.(id, here, (y) => (scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }), dispatchEvent(new Event('lab-board-cut')))); // (landed 1:1 on the page: the page in its place in the same frame, no fade, which read as a second settle after the move)
  };
  Object.assign(window, { __labBoardZoomInto: zoomInto, __labZoomOutMine: () => openMine() });
  // A move between the page and its board (api.ts glide): its pins drawn by the board for the move's length, as through
  // a zoom with many pins (no pin's own place written each frame: Leo, 11 Dec, "120 fps").
  addEventListener('lab-board-glide', (e) => ((e as CustomEvent).detail ? ghost() : unghost()));
  // The board's code fetched while the page is idle, so the first zoom out doesn't wait for it.
  // The board's own way back (its ‹ back), so the corner button goes back exactly as it does.
  const backToPage = () => (document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('.bv-close') as HTMLElement | null)?.click();
  addEventListener('keydown', (e) => {
    // (In a field too, a comment's or the chat's: ⌘− types nothing, and there it was the browser's zoom: Leo, 11 Dec, "cmd zoom out should exit page too".)
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || (e.key !== '-' && e.code !== 'Minus' && e.code !== 'NumpadSubtract') || theBoard()) return;
    e.preventDefault();
    openMine();
  }, true);
  // mock/page-board-zoom (Leo, 11 Dec: "cmd mouse zoom out?"): ⌘ or ⌃ with the wheel down, or a trackpad's pinch out (the
  // browser's ⌃ wheel; Safari's gesture), on a page goes out to its board, as ⌘− does. Zooming in is the browser's still.
  {
    let sum = 0, at = 0;
    // (a wheel listener that may cancel makes WebKit wait on it for every plain scroll: it is there only while ⌘ or ⌃ is
    // held; a pinch in Chrome, ⌃ wheel with no key, comes to the passive one and still goes out to the board)
    const wheel = (e: WheelEvent) => {
      if (!(e.metaKey || e.ctrlKey) || theBoard() || document.fullscreenElement) return;
      if (e.deltaY <= 0) return void (sum = 0);
      if (held) e.preventDefault(); // (not the browser's zoom out meanwhile)
      if (e.timeStamp - at > 300) sum = 0;
      at = e.timeStamp;
      if ((sum += e.deltaMode ? e.deltaY * 16 : e.deltaY) >= 4) {
        sum = -1e9;
        openMine(true);
      } // (once per gesture: the board comes at 1:1 where the page is, and the gesture zooms it on)
    };
    let held = false;
    const hold = (on: boolean) => {
      if (on === held) return;
      held = on;
      if (on) addEventListener('wheel', wheel, { capture: true, passive: false });
      else removeEventListener('wheel', wheel, { capture: true });
    };
    addEventListener('keydown', (e) => hold(e.metaKey || e.ctrlKey), true);
    addEventListener('keyup', (e) => hold(e.metaKey || e.ctrlKey), true);
    addEventListener('blur', () => hold(false));
    addEventListener('wheel', (e) => held || wheel(e), { capture: true, passive: true });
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
  addEventListener('keydown', (e) => {
    // (Only on a page zoomed into from its board, as asked: "escape exit from zoomed in". A page opened as itself keeps
    // Esc as it was: closing what is open, and nothing else.)
    if (e.key !== 'Escape' || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat || theBoard() || e.defaultPrevented || !cameFrom()) return;
    const path = e.composedPath() as Element[];
    if (path.some((n) => n?.matches?.('input,textarea,select,[contenteditable=""],[contenteditable=true]'))) return;
    const r = W.host.shadowRoot as ShadowRoot | null;
    const menu = r?.querySelector('[class$="-menu"]:not([hidden])');
    if (S.draft || S.openId || S.chatOpen || S.pinsOpen || S.labsOpen || S.motionOpen || menu || document.fullscreenElement) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    setTimeout(openMine); // (after this Esc has gone by: the board's own Esc, as it opened, closed it again)
  }, true);
  // On the board: the page most in view now grows out of its frame and opens (api.openMost); on a page: its board.
  corner(W, () => {
    const B = theBoard() as { mostInView?: (prefer?: string) => { id: string } | null; pageFrame?: (p: string) => { id: string } | null } | undefined;
    if (!B) return openMine();
    const m = B.mostInView?.(B.pageFrame?.(here)?.id);
    if (!m || !zoomInto(m.id)) backToPage();
  });
}

// The corner button (Leo, 11 Dec), made for a page with its board (bindPageZoom) and for a board opened by its own link
// (bindBoardCorner): bottom left, the bar's twin.
const corner = (W: Ctx['W'], click: () => void) => {
  // A small corner button, the same on a phone and a laptop: on a page it opens the page's board, on the board it goes
  // back to the page. Bottom left, level with the bar (bottom right): clear of it and of a phone browser's own bars.
    const r = W.host.shadowRoot as ShadowRoot;
    // The bar's twin (Leo, 11 Dec: "same as menu pill style", "align zoom pls to pill menu", "behave same on scroll"): its
    // tile, shadow, height and edge distance are the bar's own, read from it (bottom, right, height: phones and narrow
    // windows move the bar), mirrored to the left; it steps away with the bar under a sheet and when a scroll tucks it.
    r.append(Object.assign(document.createElement('style'), { textContent: `.zb{position:fixed;left:16px;bottom:16px;width:var(--_pill-h);height:var(--_pill-h);display:grid;place-items:center;padding:0;border:0;border-radius:var(--_radius);background:var(--_bg);color:var(--_muted);box-shadow:var(--_shadow);cursor:pointer;z-index:2147483646;-webkit-tap-highlight-color:transparent;transition:transform var(--_t-slow) var(--_ease-settle),opacity var(--_t-base) var(--_ease-out),color var(--_t-quick)}
  .zb:focus-visible{outline:2px solid currentColor;outline-offset:2px}
  @media (hover:hover){.zb:hover{color:color-mix(in srgb,var(--_fg) 75%,var(--_muted))}}
  .zb svg{width:13px;height:13px;display:block;overflow:visible}.zb svg *{fill:none;stroke:currentColor;stroke-width:1.2;stroke-linejoin:round}
  .zb .in{display:none}:host([data-board]) .zb .in,.zb.own .in{display:block}:host([data-board]) .zb .out,.zb.own .out{display:none}
  @media (pointer:coarse) and (max-width:560px),(pointer:coarse) and (max-height:500px){.zb{box-shadow:var(--_shadow-low)}
  :host([data-sheet]) .zb{transform:translateY(calc((100% + 16px + env(safe-area-inset-bottom,0px)) * (1 - var(--lab-p,0))));opacity:var(--lab-p,0);pointer-events:none;transition:transform var(--_t-base) var(--_ease-in),opacity calc(var(--_t-quick) / 2) var(--_ease-out)}
  :host([data-tucked]) .zb{opacity:0;transform:scale(.6);pointer-events:none}}
  @media (prefers-reduced-motion:reduce){.zb{transition:opacity var(--_t-base)}:host([data-tucked]) .zb{transform:none}}` }));
    const zb = Object.assign(document.createElement('button'), { type: 'button', className: 'zb' });
    zb.setAttribute('data-lab-off', '');
    zb.setAttribute('aria-label', 'board');
    // Its icon: two rounded corners, in (on a page: out to the board) and out (Leo's pick, 11 Dec).
    zb.innerHTML = "<svg class=\"out\" viewBox=\"0 0 18 18\"><path d='M2 6.5h2.5a2 2 0 0 0 2-2V2M16 6.5h-2.5a2 2 0 0 1-2-2V2M2 11.5h2.5a2 2 0 0 1 2 2V16M16 11.5h-2.5a2 2 0 0 0-2 2V16'/></svg><svg class=\"in\" viewBox=\"0 0 18 18\"><path d='M6.5 2H4a2 2 0 0 0-2 2v2.5M11.5 2H14a2 2 0 0 1 2 2v2.5M6.5 16H4a2 2 0 0 1-2-2v-2.5M11.5 16H14a2 2 0 0 0 2-2v-2.5'/></svg>";
    zb.addEventListener('click', (e) => (e.stopPropagation(), click()));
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
  return zb;
};

// A board opened by its own link (/_lab/board/<name>, no page under it): the corner button too, into the frame most in view
// (Leo, 12 Dec, "zoom corner button" on such a board: yes).
export function bindBoardCorner({ W, theBoard }: Pick<Ctx, 'W' | 'theBoard'>) {
  const zb = corner(W, () => {
    const B = theBoard() as { mostInView?: () => { id: string } | null; zoomInto?: (id: string, here: string, leave: (y: number) => void) => boolean } | undefined;
    const m = B?.mostInView?.();
    if (m) B?.zoomInto?.(m.id, '', () => {});
  });
  zb.classList.add('own'); // (its icon: into a frame)
}
