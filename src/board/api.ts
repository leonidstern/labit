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
  return {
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
    /** What the right-click menu offers for the frame at a screen point (widget/motion.ts): its status, and its row on a
     *  board of rows. The same as labit board set, from the board (Leo, 10 Dec: tools for people and agents alike). */
    frameMenu: (sx: number, sy: number): [string, () => void][] => {
      b.measure();
      const f = b.inBox(sx, sy) ? b.cardAt(sx, sy)?.f : undefined;
      if (!f || !b.latest) return [];
      const id = f.id;
      const mark = (status?: 'pick' | 'built') => () => void b.write((g) => (g.id === id ? { status, ...(status !== 'built' && { branch: undefined }) } : undefined));
      const now = f.status || 'today';
      const said = (s: string, l: string) => `${now === s ? '✓ ' : ''}${l}`;
      const rows: [string, () => void][] = [[said('pick', 'needs a pick'), mark('pick')], [said('built', 'built, not shipped'), mark('built')], [said('today', 'the app today'), mark(undefined)]];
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
    box: (id: string) => b.find(id)?.box || null, // a frame's box in the world: what the widget ties a board pin to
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
      return { left: px + scrollX, top: py + scrollY, zone, ...((!seen || !b.shown || !pinScale(cam.z)) && { clipped: true }) }; // (far out, where pins are not shown: camera.ts pinScale)
    },
    /** The board's videos to labit's motion (widget/motion.ts): hold one on a pin's moment (its sync group too) and letGo;
     *  all now, the one drawn at a screen point or in a frame, a video's frame (videos.ts). */
    ...b.vids,
    camera: () => ({ ...b.cam }),
    /** mock/page-board-zoom, the corner button on a board: the page whose frame takes the most of the screen now (none in
     *  sight: the one nearest the middle) grows to fill the view with the board's own camera, then opens; this page's
     *  own frame goes back to it (same). False when the board has no page. */
    openMost: (page: string, same: () => void) => {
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
      if (!best) return false;
      const f = best.f;
      const z1 = Math.min(view.w / f.w, 4);
      b.fly(f.x + f.w / 2, f.y + view.h / 3 / z1, z1); // (fly puts the point a third down: the frame's top at the top)
      const mine = f.src.split(/[?#]/)[0].replace(/\.html?$/i, '').replace(/\/index$/, '') === page;
      setTimeout(() => (mine ? same() : b.open(f.id)), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 440);
      return true;
    },
    /** mock/page-board-zoom: the frame that shows this page, the one nearest the window's width (a page's own pins are drawn
     *  on it, so the page and its board have one set of pins), with its stored width. */
    pageFrame: (page: string) => {
      const mine = b.cards.filter((c) => c.f.kind !== 'image' && c.f.src.split(/[?#]/)[0] === page);
      const c = mine.sort((p, q) => Math.abs((p.s.ow || p.s.w) - innerWidth) - Math.abs((q.s.ow || q.s.w) - innerWidth))[0];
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
