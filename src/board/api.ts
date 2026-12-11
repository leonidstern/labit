// What the frames and the widget see of a board (window.__labBoard, pinhold.ts, pinghost.ts): where a point on the screen is
// on the board, where a board pin is now, and the camera brought to one. One part of a board (state.ts).
import { pinScale } from './camera.ts';
import { inkHit } from './ink.ts';
import { READ } from './move.ts';
import { applyWorking, type Working } from './working.ts';
import type { Card, Ctx, Frame, FramePin, Key, Spot } from './state.ts';
import type { Ghost } from '../widget/pinghost.ts';
import type { InkPin } from '../widget/boardcam.ts';

// Where a point of a picture's frame is on the picture itself: shares of the file's width and height (the picture sits in its
// frame whole, centred, so a frame of another shape has bars the point may be on: held to the edge), and the file's name and size.
const kx = (f: Frame) => (f.ow ? f.ow / f.w : 1); // stored px per drawn px (a phone draws every frame 390 wide)
const ky = (f: Frame) => (f.oh ? f.oh / f.h : 1);
const onPicture = (f: Frame, x: number, y: number) => {
  const k = Math.min(f.w / f.iw!, f.h / f.ih!);
  const [dw, dh] = [f.iw! * k, f.ih! * k];
  const share = (v: number) => Math.min(1, Math.max(0, v));
  return { file: f.file, nw: f.iw, nh: f.ih, imgX: share((x - (f.w - dw) / 2) / dw), imgY: share((y - (f.h - dh) / 2) / dh) };
};
// A pin on a page's frame keeps what it is on in that page (its element, words, section: what a page's own pin keeps): the
// lab asks the page as the pin goes down (POST /_lab/api/shot, in the browser it takes the pictures with), and finds that
// element again each time it takes the page's picture (its spots). Its px in the frame stay, for a page that no longer has it.
// What a page's pin says of its element, taken onto a board pin (not its kind, its picture or its area: the board's own).
const ON_PAGE = ['selector', 'x', 'y', 'docX', 'docY', 'width', 'height', 'element', 'eh', 'text', 'fp', 'quote', 'word', 'inside', 'section', 'block', 'shadow', 'component', 'source', 'looks', 'rules', 'box', 'chosen', 'state', 'cssText', 'gapAbove', 'gapBelow', 'gapN', 'gapOf', 'gapDy', 'sx', 'scheme', 'background', 'build'];
const askKey = (a: FramePin) => `${a.frame},${a.fx},${a.fy}`;
// Where a frame's pin is now in the frame as stored (fx, fy): on its element as the page's last picture found it, else as put.
const inFrame = (c: Card | undefined, a: FramePin): [number, number] | null => {
  if (!c || a.fx === undefined) return null;
  const s = a.selector && !a.zw ? c.f.shot?.spots?.[`${a.fx},${a.fy},${a.selector}`] : null;
  if (!s) return [a.fx, a.fy || 0];
  const k = (c.s.ow || c.s.w) / c.f.shot!.w; // stored px per page px (1, unless the frame was made wider since)
  return [s[0] * k, s[1] * k];
};

export function boardApi(b: Ctx) {
  setInterval(() => applyWorking(b), 60000); // (a placeholder turns "not built yet" with time alone)
  const asked = new Map<string, Promise<Record<string, unknown>>>(); // a new pin's point -> what it is on in its page
  const onPage = (c: Card, x: number, y: number, key: string) => {
    const q = fetch('/_lab/api/shot', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ src: c.s.src, w: c.s.ow || c.s.w, h: c.s.oh || c.s.h, x, y }) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const a = d?.anchor as Record<string, unknown> | undefined;
        return a?.selector ? Object.fromEntries(ON_PAGE.filter((n) => a[n] !== undefined).map((n) => [n, a[n]])) : {};
      })
      .catch(() => ({}));
    asked.set(key, q);
    if (asked.size > 20) asked.delete(asked.keys().next().value!);
  };
  // mock/page-board-zoom: the camera's move between a page and its frame (Leo, 11 Dec: "more seamless", "from place i
  // zoomed in"). A point of the frame (its left edge, at the line at the window's top) goes from where it is on the screen
  // to where it ends, the zoom growing evenly, one continuous move; the page and the frame meet pixel for pixel at its
  // end (the frame drawn the window's width, its line at the window's top, as the page is scrolled there).
  let zooming = 0;
  const glide = (px: number, py: number, s0: [number, number], z0: number, s1: [number, number], z1: number, done?: () => void, tick?: (t: number) => void) => {
    cancelAnimationFrame(zooming);
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 420;
    const t0 = performance.now();
    dispatchEvent(new CustomEvent('lab-board-glide', { detail: true }));
    const step = (now: number) => {
      if (b.signal.aborted) return void dispatchEvent(new CustomEvent('lab-board-glide', { detail: false }));
      const t = ms ? Math.min(1, (now - t0) / ms) : 1;
      // Out only (Leo, 11 Dec: "much smoother"): moving from the first frame, as the click or key asked, and settling softly;
      // in and out sat still for its first 3 frames and read as a lag, then a rush.
      const e = 1 - (1 - t) ** 4;
      const z = z0 * (z1 / z0) ** e;
      const [sx, sy] = [s0[0] + (s1[0] - s0[0]) * e, s0[1] + (s1[1] - s0[1]) * e];
      b.go({ ...b.cam, z, x: (sx - b.ox) / z - px, y: (sy - b.oy) / z - py }, false, false, true);
      tick?.(t);
      if (t < 1) zooming = requestAnimationFrame(step);
      else {
        dispatchEvent(new CustomEvent('lab-board-glide', { detail: false }));
        done?.();
      }
    };
    step(t0);
  };
  // The frame as the page is drawn (Leo, 11 Dec: "should be surgical"): one of its px to one of the page's, centred in the
  // window as a page narrower than the window is (a window narrower than the frame: the frame drawn its width). A frame
  // stretched to the window's width showed bigger than the page, which jumped smaller as it took over.
  const one = (c: Card) => {
    const W = document.documentElement.clientWidth || innerWidth;
    const wst = c.s.ow || c.s.w;
    const s = Math.min(1, W / wst); // css px per stored px
    return { s, z: s * kx(c.f), left: (W - wst * s) / 2 };
  };
  // The frame that shows this page as the window does: the widest no wider than the page is drawn, else the narrowest.
  const pageCard = (page: string) => {
    const W = document.documentElement.clientWidth || innerWidth;
    const mine = b.cards.filter((c) => c.f.kind !== 'image' && c.f.src.split(/[?#]/)[0].replace(/\.html?$/i, '').replace(/\/index$/, '') === page);
    const w = (c: Card) => c.s.ow || c.s.w;
    return mine.filter((c) => w(c) <= W).sort((p, q) => w(q) - w(p))[0] || mine.sort((p, q) => w(p) - w(q))[0];
  };
  // The page's scroll that keeps the frame's line at the window's middle where it is (a zoom in about the middle: a zoom
  // out and straight back in comes back to the same scroll).
  const pageY = (c: Card) => Math.round(Math.max(0, ((innerHeight / 2 - b.oy) / b.cam.z - b.cam.y - c.f.y) * ky(c.f) * one(c).s - innerHeight / 2));
  const ZOOM_IN = 'lab-zoom-in';
  const ZOOM_BACK = 'lab-zoom-back'; // the board view a zoom into a frame left, for the zoom out from that frame's page
  return {
    /** mock/page-board-zoom: from the page, scrolled to y, out to the board: the board's camera as it opened is where it ends;
     *  it starts with the page's frame exactly where the page is. False till the frame is on the board. */
    // mock/page-board-zoom (Leo, 11 Dec: "i think fade can be smother more seamless"): no fade of the page and its frame at
    // the swap (at 1:1 they are the same picture); only the board's own bar comes and goes, with the zoom, over the whole move.
    zoomFrom: (page: string, y: number, still = false) => {
      b.measure();
      const c = pageCard(page);
      if (!c || !c.tex) return false; // (till its picture is drawn: an empty board at the page's size was a flash of grey)
      const o = one(c);
      const z1 = o.z;
      const [px, py] = [c.f.x, c.f.y + y / o.s / ky(c.f)];
      // A ⌘ wheel or a pinch (Leo, 11 Dec: "cmd mouse zoom out?"): the board where the page is, 1:1, and the gesture zooms it on.
      const view = document.querySelector<HTMLElement>('[data-lab-board-view]');
      const chrome = (k: number) => (k >= 1 ? view?.style.removeProperty('--bv-chrome') : view?.style.setProperty('--bv-chrome', String(Math.max(0, k))));
      if (still) {
        // (the bar comes in as the gesture draws back: in full by three quarters of 1:1)
        chrome(0);
        const follow = () => {
          if (b.signal.aborted) return;
          const k = (z1 - b.cam.z) / (z1 * 0.25);
          chrome(k);
          if (k < 1) requestAnimationFrame(follow);
        };
        return b.go({ ...b.cam, z: z1, x: (o.left - b.ox) / z1 - px, y: (0 - b.oy) / z1 - py }, false, false, true), requestAnimationFrame(follow), true;
      }
      chrome(0);
      const bar = (t: number) => chrome(1 - (1 - t) ** 4);
      // Where it ends (Leo, 11 Dec: "remember where user were, if no a bit out"): the camera this board was left at here
      // (kept as it closed: b.moved says it was put back), else the page drawn back a little, about its middle (three
      // quarters of the window: the frames beside it show).
      // Revised (Leo, 11 Dec: "moving camera randomly to places"): it always draws back around the page you are on, its
      // frame staying where the page is; only the zoom you last had on this board is remembered (else ¾ of the window).
      // Zoomed in from this board onto this very page, and out again: exactly the view zoomed in from.
      let back: { page?: string; board?: string; cam?: { x: number; y: number; z: number } } | null = null;
      try { back = JSON.parse(sessionStorage.getItem(ZOOM_BACK) || 'null'); sessionStorage.removeItem(ZOOM_BACK); } catch {}
      if (back?.page === page && back.board === b.name && back.cam) {
        const e = back.cam;
        return glide(px, py, [o.left, 0], z1, [b.ox + (px + e.x) * e.z, b.oy + (py + e.y) * e.z], e.z, undefined, bar), true;
      }
      const zEnd = Math.min(b.moved ? b.cam.z : z1 * 0.72, z1 * 0.9);
      const k = zEnd / z1;
      glide(px, py, [o.left, 0], z1, [innerWidth / 2 + (o.left - innerWidth / 2) * k, (innerHeight / 2) * (1 - k)], zEnd, undefined, bar);
      return true;
    },
    /** mock/page-board-zoom: into a page's frame and on to the page, at the line at the window's top now (the corner button,
     *  a double click). Its own page: the board goes at the end of the move, the page scrolled to that line; another: it
     *  opens there (the lab's boot script scrolls it before it is drawn, and the two cross-fade). */
    zoomInto: (id: string, here: string, leave: (y: number) => void) => {
      b.measure();
      const c = b.find(id);
      if (!c || c.f.kind === 'image') return false;
      // (demo) a page of shapes (a lay screen): nothing to enter, it only fits the view (Leo, 11 Dec: "we should avoid
      // entering to level like this", a lay frame's bare page)
      if (c.shp || c.shpBusy) return (b.focusOn(id), true);
      const f = c.f;
      const o = one(c);
      const z1 = o.z;
      const y = Math.min(pageY(c), Math.max(0, Math.round(f.h * ky(f) * o.s - innerHeight)));
      const [px, py] = [f.x, f.y + y / o.s / ky(f)];
      const z0 = b.cam.z;
      const s0: [number, number] = [b.ox + (px + b.cam.x) * z0, b.oy + (py + b.cam.y) * z0];
      const path = new URL(f.src, location.href).pathname;
      const mine = path.replace(/\.html?$/i, '').replace(/\/index$/, '') === here;
      [b.moved] = [true];
      try { sessionStorage.setItem(ZOOM_BACK, JSON.stringify({ page: path.replace(/\.html?$/i, '').replace(/\/index$/, '') || '/', board: b.name, cam: { ...b.cam } })); } catch {}
      b.keepCam(); // (back to the board comes back to where it was, not zoomed in…)
      b.moved = false; // (…and not kept again as it closes, zoomed in)
      // Into this very page: the page waits under the board, scrolled where the frame lands, and the board gives way to it
      // over the move's last part, where the frame is within a px of the page each frame (out-eased): one motion, no swap
      // after it (Leo, 11 Dec: "zooming in page still not smooth"; a fade after the stop read as a second settle, a cut as a
      // pop of the board's bar and margins and the page's own sticky header).
      const view = mine ? document.querySelector<HTMLElement>('[data-lab-board-view]') : null;
      if (mine) scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
      glide(px, py, s0, z0, [o.left, 0], z1, () => {
        if (mine) return leave(y);
        try { sessionStorage.setItem(ZOOM_IN, JSON.stringify({ p: path, y })); } catch {}
        document.head.append(Object.assign(document.createElement('style'), { textContent: '@view-transition{navigation:auto}' }));
        location.assign(f.src);
      }, (t) => view && view.style.setProperty('--bv-chrome', String(Math.max(0, 1 - (1 - (1 - t) ** 4) / 0.8)))); // (the bar goes with the zoom, gone a little before the end; then the page in one frame, the same picture)
      return true;
    },
    name: b.name,
    /** The frames Claude is changing now, from the widget's pins (widget/boardcam.ts): drawn as updating (working.ts). */
    working: (w: Working) => {
      b.working = w;
      applyWorking(b);
    },
    /** The picture drawn at a screen point (a picture's frame, or a page's screenshot; not a video): its file, at full size,
     *  for the right-click menu's "copy picture" (widget/motion.ts). */
    pictureAt: (sx: number, sy: number) => {
      b.measure();
      const f = b.inBox(sx, sy) ? b.cardAt(sx, sy)?.f : undefined;
      if (!f || f.video) return null;
      const url = f.kind === 'image' ? `${f.src}${f.v ? `?v=${f.v}` : ''}` : f.shot ? `/_lab/shot/${f.shot.key}?v=${f.shot.v}` : '';
      return url ? { url, name: f.label || f.file || f.id } : null;
    },
    /** mock/page-board-zoom (Leo, 11 Dec: "make context menu on pages, to zoom in for example"): a page's frame's own rows,
     *  first in its right-click menu: into the page (the corner button's move), the frame filling the screen, its link. */
    pageMenu: (sx: number, sy: number): [string, () => void, string?][] => {
      b.measure();
      const f = b.inBox(sx, sy) ? b.cardAt(sx, sy)?.f : undefined;
      if (!f || f.kind === 'image' || f.video || !f.src || f.src.startsWith('/_lab/')) return [];
      const id = f.id;
      const into = (window as unknown as { __labBoardZoomInto?: (id: string) => boolean }).__labBoardZoomInto;
      const link = new URL(f.src, location.href).href;
      return [
        ['open page', () => void (into?.(id) || b.open(id)), 'dbl-click'],
        ['fit to screen', () => b.focusOn(id)],
        ['copy link', () => void navigator.clipboard?.writeText(link)],
      ];
    },
    /** What the right-click menu offers for the frame at a screen point (widget/motion.ts): its status, and its row on a
     *  board of rows. The same as labit board set, from the board (Leo, 10 Dec: tools for people and agents alike). */
    frameMenu: (sx: number, sy: number): [string, () => void][] => {
      b.measure();
      const f = b.inBox(sx, sy) ? b.cardAt(sx, sy)?.f : undefined;
      if (!f || !b.latest) return [];
      const id = f.id;
      // (No status rows: "needs a pick / built, not shipped / the app today" went, Leo 11 Dec: "remove this feature".)
      const rows: [string, () => void][] = [];
      const names = (Array.isArray(b.latest.rows) ? (b.latest.rows as unknown[]) : []).filter((r): r is string => typeof r === 'string' && Boolean(r));
      const mine = f.row || names.find((r) => f.label?.startsWith(`${r} · `)) || '';
      // Moved to another row: after that row's last frame, its name losing the old row in front.
      for (const r of names) if (r !== mine) rows.push([`move to ${r}`, () => {
        const there = b.cards.map((c) => c.f).filter((g) => g.id !== id && (g.row || names.find((n) => g.label?.startsWith(`${n} · `))) === r);
        const at = there.length ? { x: Math.max(...there.map((g) => g.x + g.w)) + 40, y: Math.min(...there.map((g) => g.y)) } : null;
        const label = mine && f.label?.startsWith(`${mine} · `) ? f.label.slice(mine.length + 3) : f.label;
        void b.write((g) => (g.id === id ? { row: r, label, ...(at && { ...at, auto: false }) } : undefined));
      }]);
      return rows;
    },
    /** The widget's drawings, drawn by the board from now on (true), or not: no WebGPU (ink.ts). */
    inks: (list: InkPin[]) => {
      if (!b.gl?.ink) return false;
      const was = b.inks;
      b.inks = list;
      if (!was || was.length !== list.length || list.some((g, i) => g.ink !== was[i].ink || g.a !== was[i].a || g.alpha !== was[i].alpha || g.color !== was[i].color)) b.paint(); // (one moved, done, or new)
      return true;
    },
    /** The drawings with a line within a fingertip of a point on the screen, as last drawn: their pins (the page takes the
     *  pointer on its own copy of those lines, 28 px wide). */
    inkNear: (x: number, y: number) => {
      const out: HTMLElement[] = [];
      const z = b.inkZones;
      const [l, t] = [x - b.ox, y - b.oy];
      (b.inks || []).forEach((g, k) => {
        const o = k * 8;
        if (z?.[o + 7] && l > z[o] - 16 && l < z[o] + z[o + 2] + 16 && t > z[o + 1] - 16 && t < z[o + 1] + z[o + 3] + 16 && inkHit(g.ink as never, z[o], z[o + 1], z[o + 2], z[o + 3], l, t, 16)) out.push(g.pin);
      });
      return out;
    },
    /** The widget's pins drawn by the board (a zoom: widget/pinghost.ts), or not (null); drawn now, in this frame. */
    ghost: (list: Ghost[] | null) => {
      b.ghosts = list;
      b.root.classList.toggle('ghosting', Boolean(list)); // (a live page would hide the pins drawn under it: its picture meanwhile)
      b.paintNow();
    },
    /** The copies of the pin open or pointed at, found on other frames (lib/same.ts: [frame, x, y, w, h] in each frame's px),
     *  outlined faintly; null: none. A picture's frame has its picture whole and centred in it (paint.ts). */
    same: (list: [string, number, number, number, number][] | null) => {
      for (const d of b.world.querySelectorAll('.f>.same')) d.remove();
      for (const [id, x, y, w, h] of list || []) {
        const c = b.find(id);
        if (!c) continue;
        const { f, s } = c;
        const k = f.kind === 'image' && f.iw && f.ih ? Math.min(f.w / f.iw, f.h / f.ih) : 0;
        const z = k ? (f.iw! / s.w) * k : f.w / s.w; // drawn px per frame px
        const [ox, oy] = k ? [(f.w - f.iw! * k) / 2, (f.h - f.ih! * k) / 2] : [0, 0];
        const d = document.createElement('div');
        d.className = 'same';
        Object.assign(d.style, { left: `${((ox + x * z) / f.w) * 100}%`, top: `${((oy + y * z) / f.h) * 100}%`, width: `${((w * z) / f.w) * 100}%`, height: `${((h * z) / f.h) * 100}%` });
        c.box.append(d);
      }
    },
    /** A board pin's size at zoom z (1: as on a page, 0: not shown): camera.ts pinScale. */
    pinScale,
    /** When the newest move or take-off ⌘Z would put back was made (0: none): one ⌘Z undoes only the newest thing, the board's or a pin's. */
    undoAt: () => b.taken.at(-1)?.at || 0,
    back: b.back,
    /** A key as if pressed on the board (tests). */
    key: (k: Key) => b.press(k),
    /** A page's frame opened: its page, in this tab. */
    open: b.open,
    // a frame's box in the world: what the widget ties a board pin to (kept in the page from then on: move.ts boxesNear)
    box: (id: string) => {
      const c = b.find(id);
      if (!c) return null;
      c.held = true;
      if (!c.box.isConnected) b.world.append(c.box);
      return c.box;
    },
    size: (id: string) => { const c = b.find(id); return c ? { w: c.s.ow || c.s.w, h: c.s.oh || c.s.h, t: c.f.oh || c.f.h } : null; }, // its size in world px, read without laying the page out: h as stored (an area's shares), t as drawn (its whole page)
    /** A screen point is on this board (a page's view is less than the window). Its box read now: read as the view slid
     * in, it was still below the screen on a busy machine, and an ⌥-click on the board went to the page. */
    contains: (x: number, y: number) => (b.measure(), b.inBox(x, y)),
    // Where a point on the screen is on the board: the frame under it (else, for an area's corner, the nearest), by px from its top left, and the point.
    anchor: (sx: number, sy: number, page = false) => {
      b.measure();
      const { cam, view } = b;
      const [wx, wy] = [Math.round((sx - b.ox) / cam.z - cam.x), Math.round((sy - b.oy) / cam.z - cam.y)];
      const gap = (c: Card) => Math.hypot(Math.max(c.f.x - wx, 0, wx - c.f.x - c.f.w), Math.max(c.f.y - wy, 0, wy - c.f.y - c.f.h));
      const near = [...b.cards].reverse().sort((p, q) => gap(p) - gap(q))[0]; // (a picture over other frames is on top: the newer one wins a tie)
      // A pin (page: the widget's own point) is on a frame only when it is on it: one put in the space beside a picture is on the
      // board, not held to the picture nearby (Leo, 8 Dec: "pinning outside attaching to the pictures nearby"). An area's corners
      // still take the nearest frame, so a box drawn a little past a picture's edge stays on the picture.
      const f = near && (!page || !gap(near)) ? near.f : undefined;
      // A point on a frame is its px of the frame as stored (the same on every device); a phone draws it at 390 wide, so it is scaled up
      // from there, and says it was laid out so (lay).
      const on = f && { frame: f.id, fx: Math.round((wx - f.x) * kx(f)), fy: Math.round((wy - f.y) * ky(f)), ...(f.kind !== 'image' && f.src.startsWith('/') && !f.src.startsWith('/_lab/') && { page: f.src.split(/[?#]/)[0] }) }; // page: one set of pins (mock/page-board-zoom)
      // A pin (not an area's corners) on a page's frame: what it is on in the page too, asked for now and taken on as it is sent (settled).
      if (page && on && f.kind !== 'image' && b.latest?.shots && !gap(near)) onPage(near, on.fx, on.fy, askKey(on));
      return { kind: 'board', board: b.name, ...(on && { ...on, ...(f.ow && { lay: f.w }) }), ...(f?.kind === 'image' && onPicture(f, wx - f.x, wy - f.y)), bx: wx, by: wy, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: view.w, height: view.h };
    },
    /** A new pin's anchor with what it is on in its frame's page, once the lab has told (anchor(), above): a pin waits for it as it is sent. */
    settled: async <A extends FramePin>(a: A): Promise<A> => {
      const q = asked.get(askKey(a));
      return q ? { ...a, ...(await q) } : a;
    },
    // Where a board pin is, in page px (the pins' layer is the page's): with its frame, else at the point it was put.
    spot: (a: FramePin & { bx?: number; by?: number; zh?: number; docW?: number; docH?: number; pinX?: number; pinY?: number; imgX?: number; imgY?: number; imgX2?: number; imgY2?: number }): Spot => {
      const { cam, ox, oy } = b;
      const c = b.find(a.frame || '');
      const f = c?.f;
      // A pin on a picture holds to the picture where it sits in its frame (whole, centred: paint.ts), not to the frame's box: a
      // phone draws a wide picture's frame 390 × 844, the picture a strip across its middle (Leo, 5 Dec: pins off on mobile).
      const pic = f?.kind === 'image' && f.iw && f.ih && a.imgX !== undefined ? (() => {
        const k = Math.min(f.w / f.iw!, f.h / f.ih!);
        return { x: (f.w - f.iw! * k) / 2, y: (f.h - f.ih! * k) / 2, w: f.iw! * k, h: f.ih! * k };
      })() : null;
      const p = inFrame(c, a);
      const [wx, wy] = f && pic ? [f.x + pic.x + a.imgX! * pic.w, f.y + pic.y + (a.imgY || 0) * pic.h] : f && p ? [f.x + p[0] / kx(f), f.y + p[1] / ky(f)] : [a.bx || 0, a.by || 0];
      const [sx, sy] = [ox + (wx + cam.x) * cam.z, oy + (wy + cam.y) * cam.z];
      // An area or a drawing on a frame: its box is its shares of the frame (as drawn, whatever the device), from its corner, and its
      // pin where the drag ended; on a picture, its shares of the picture.
      // One on the board itself (not within one frame): its size is in the board's px.
      const zone = pic && a.zw && a.imgX2 !== undefined ? { left: sx + scrollX, top: sy + scrollY, width: (a.imgX2 - a.imgX!) * pic.w * cam.z, height: ((a.imgY2 ?? a.imgY ?? 0) - (a.imgY || 0)) * pic.h * cam.z }
        : f && p && a.zw ? { left: sx + scrollX, top: sy + scrollY, width: a.zw * f.w * cam.z, height: (a.zh || 0) * c!.s.h * cam.z }
        : !a.frame && a.zw && a.docW ? { left: sx + scrollX, top: sy + scrollY, width: a.docW * cam.z, height: (a.docH || 0) * cam.z } : null;
      // Out of sight by the pin's own point, not the area's corner: an area's pin sits at the corner where its drag ended, and
      // zoomed in on a big area its first corner went off the screen, hiding the pin, its box and its card's ring with it
      // (Leo, 9 Dec: "pin on zoom it disappears", "selection - - - disappears").
      const [px, py] = [sx + (zone && a.pinX ? zone.width : 0), sy + (zone && a.pinY ? zone.height : 0)];
      const seen = b.inBox(px, py) || Boolean(zone && sx < b.ox + b.view.w && sy < b.oy + b.view.h && sx + zone.width > b.ox && sy + zone.height > b.oy);
      // Gone from its picture's new version (lib/refind.ts): lost, as a page's pin whose spot was removed.
      return { left: px + scrollX, top: py + scrollY, zone, ...((!seen || !b.shown || !pinScale(cam.z)) && { clipped: true }), ...(a.gone && { moved: true }) }; // (far out, where pins are not shown: camera.ts pinScale)
    },
    /** The board's videos to labit's motion (widget/motion.ts): hold one on a pin's moment (its sync group too) and letGo;
     *  all now, the one drawn at a screen point or in a frame, a video's frame (videos.ts). */
    ...b.vids,
    camera: () => ({ ...b.cam, ox: b.ox, oy: b.oy }),
    /** mock/page-board-zoom: the page frame that takes the most of the screen now (none in sight: the one nearest the middle). */
    mostInView: () => {
      b.measure();
      const { cam, view } = b;
      const pages = b.cards.filter((c) => c.f.kind !== 'image' && !c.f.building && !c.f.video && c.f.src.startsWith('/'));
      const seen = (c: Card) => {
        const [x0, y0] = [(c.f.x + cam.x) * cam.z, (c.f.y + cam.y) * cam.z];
        const [x1, y1] = [x0 + c.f.w * cam.z, y0 + c.f.h * cam.z];
        return Math.max(0, Math.min(x1, view.w) - Math.max(x0, 0)) * Math.max(0, Math.min(y1, view.h) - Math.max(y0, 0));
      };
      const mid = (c: Card) => Math.hypot((c.f.x + c.f.w / 2 + cam.x) * cam.z - view.w / 2, (c.f.y + c.f.h / 2 + cam.y) * cam.z - view.h / 2);
      const best = [...pages].sort((p, q) => seen(q) - seen(p) || mid(p) - mid(q))[0];
      return best ? { id: best.f.id, page: best.f.src.split(/[?#]/)[0] } : null;
    },
    /** mock/page-board-zoom: the frame that shows this page, the one nearest the window's width (a page's own pins are drawn
     *  on it, so the page and its board have one set of pins), with its stored width. */
    // (and the page the board is kept on: a board's own pins and drawings are stored there, whichever page it is opened
    // over: Leo, 11 Dec, "after entering board drawings disappear")
    framePages: () => [...new Set([...(b.latest?.of ? [b.latest.of.split(/[?#]/)[0].replace(/\.html?$/i, '').replace(/\/index$/, '') || '/'] : []), ...b.cards.filter((c) => c.f.kind !== 'image' && c.f.src && !c.f.src.startsWith('/_lab/')).map((c) => c.f.src.split(/[?#]/)[0].replace(/\.html?$/i, '').replace(/\/index$/, '') || '/')])],
    pageFrame: (page: string) => {
      const c = pageCard(page.replace(/\.html?$/i, '').replace(/\/index$/, '') || '/');
      return c ? { id: c.f.id, w: c.s.ow || c.s.w } : null;
    },
    /** A pin opened (a click on it, W, a pick in the list): the camera brings its spot into view, at the same zoom, when it is
     *  off the screen; zoomed out past where a page can be read, it flies in to its spot at READ (Leo, 6 Dec: "zoom in
     *  comments after click in readable zoom %"). A frame is drawn whole now, so a spot far down it is far down the board. */
    look: (a: { frame?: string; fx?: number; fy?: number; bx?: number; by?: number }) => {
      b.measure();
      const { cam, view } = b;
      const c = b.find(a.frame || '');
      const f = c?.f;
      const p = inFrame(c, a as FramePin); // where its element is now, as spot draws it (an edit may have moved it far)
      const [wx, wy] = f && p ? [f.x + p[0] / kx(f), f.y + p[1] / ky(f)] : [a.bx || 0, a.by || 0];
      const [sx, sy] = [(wx + cam.x) * cam.z, (wy + cam.y) * cam.z];
      if (cam.z < READ) b.fly(wx, wy, READ);
      else if (sx < 40 || sy < 60 || sx > view.w - 40 || sy > view.h - 60) b.go({ ...cam, x: view.w / 2 / cam.z - wx, y: view.h / 3 / cam.z - wy });
    },
    /** The camera glides by dy screen px (the keyboard is up: a draft pin comes above its sheet), past the board's edges if it must. */
    nudge: b.nudge,
    nudgeRest: b.nudgeRest,
    /** …and back to where it was before; done once it is there (at once when it never left). */
    nudgeBack: b.nudgeBack,
    selected: () => b.selected,
    /** A phone's swipe, as if made (tests): dx 1 the next frame in the row, dy 1 the row below. */
    swipe: b.swipe,
    /** A phone's rows: their names and frames (tests). */
    rows: () => b.rows,
    /** The pages live in their frames now (tests): live.ts. */
    live: b.live.state,
    /** What the board draws now (tests, the bench): with what, and each frame's picture (its address) or its title card. */
    drawn: () => ({ gpu: b.gl?.kind || '', shown: b.shown, inks: (b.inkZones?.length ? Array.from({ length: b.inkZones.length / 8 }, (_, i) => b.inkZones!.subarray(i * 8, i * 8 + 8)) : []).filter((z) => z[7]).map((z) => ({ x: z[0] + b.ox, y: z[1] + b.oy, width: z[2], height: z[3] })) /* (the drawings the GPU draws, on the screen) */, frames: b.cards.map((c) => ({ id: c.f.id, pic: c.v || '', from: c.from || '', w: c.tex?.w || 0, h: c.tex?.h || 0, near: Boolean(c.near), fh: c.f.h, strips: c.strips?.map((p) => (p.tex ? [p.tex.w, p.tex.h] : 0)), named: c.f.kind !== 'image' || Boolean(c.f.label) || b.picks.has(c.f.id) || c.f.id === b.pressed, ...(c.f.video && { video: c.vid ? { t: c.vid.currentTime, playing: !c.vid.paused, drawn: Boolean(c.vok) } : null }) })) }),
  };
}
