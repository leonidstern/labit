// A board's frames on one canvas you pan and zoom, mounted into a box: the box of a board view (overlay.ts), over the
// page that links the board (Leo, 19 Nov: "can board be part of same page?") or, at the board's own address
// (/_lab/board/<name>), over an empty page. The board file and its API come from the lab (lib/board.ts, GET
// /_lab/api/board). A page's frame is a picture of the page the lab takes and takes again when it is saved (lib/shots.ts),
// sharp at any zoom (a long page's in strips: pictures.ts); clicked into, zoomed in, it is the page itself, live in an iframe
// (live.ts; Leo, 9 Dec). A double click opens a frame's page in the tab.
//
// Camera: cam = { x, y, z }, box = (world + cam) * z, the box's own px from its top left. What is seen is drawn on one canvas
// (draw.ts: WebGPU, or 2D where there is none). The world is one element with one transform, a box per frame in it, empty
// and never painted: what the widget ties a board's pins to (pinhold.ts), so the browser carries them with the camera.
import { changedOutlines } from './changed.ts';
import { fitAll, zoomAt } from './camera.ts';
import type { Box } from './camera.ts';
import { grid } from './grid.ts';
import type { Ctx, MountOpts } from './state.ts';
import { pictures } from './pictures.ts';
import { painter } from './paint.ts';
import { mover } from './move.ts';
import { frames } from './frames.ts';
import { input } from './input.ts';
import { keys } from './keys.ts';
import { adder } from './add.ts';
import { boardApi } from './api.ts';
import { videos } from './videos.ts';
import { lives } from './live.ts';

// The boxes are empty and see-through: the canvas under them draws (paintAll). They are hidden too, all but those something
// is drawn in or a pin is held on: over the GPU's canvas every visible box was laid into Chrome's layers again on each frame
// of a move, empty as it was (30 ms a frame with 2000 frames, 126 ms with 4000: 120 fps up to ~300; Leo, 11 Dec). Nothing
// finds a frame by its box under a point: the board says what is there (api.ts anchor). .pick: a selected frame is dragged, with the
// others selected. A live page's iframe (live.ts) shows and takes the pointer only in the frame it was handed to (.in), and
// never under the pin or draw pointer (.alt), the hand (.grab), or while the board draws the pins itself (.ghosting: a zoom).
// It is light, as the page's picture is (lib/shots.ts): an iframe's page takes its colour scheme from the iframe's. Hidden by
// opacity, not visibility: WebKit runs no animation frame in a hidden iframe, and its page was never laid out (live.ts grow).
const css = `
#lab-board{position:fixed;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;cursor:default;background:#f7f7f7;color:#1d1d1b;font:13px/1.35 system-ui,-apple-system,sans-serif;overscroll-behavior:none}
@media (prefers-color-scheme:dark){#lab-board{background:#1b1b1a;color:#e9e8e4}}
#lab-board .gl{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
#lab-board .world{position:absolute;left:0;top:0;transform-origin:0 0}
#lab-board.alt{cursor:inherit}
#lab-board.grab,#lab-board.grab *{cursor:grab!important}
#lab-board.grab.grabbing,#lab-board.grab.grabbing *{cursor:grabbing!important}
#lab-board .f{position:absolute}
#lab-board .f:not([data-lab-anchor],.hot,.upd,.bld,.in,.fresh){visibility:hidden}
#lab-board .f>*{visibility:visible}
#lab-board .f>.same{position:absolute;pointer-events:none;outline:calc(1.5px*var(--iz,1)) solid rgba(127,127,127,.55);outline-offset:calc(2px*var(--iz,1));border-radius:calc(3px*var(--iz,1));z-index:2}
#lab-board .f>.chg{position:absolute;pointer-events:none;outline:calc(2px*var(--iz,1)) solid rgb(47,143,78);outline-offset:calc(2px*var(--iz,1));border-radius:calc(3px*var(--iz,1));background:rgba(47,143,78,.12);z-index:2}
#lab-board .f.hot::after{content:'';position:absolute;inset:0;pointer-events:none;background:rgb(47,143,78);opacity:0;transition:opacity var(--lab-t-base,.2s) var(--lab-ease,cubic-bezier(.2,.8,.2,1))}
#lab-board .heat .f.hot::after{opacity:var(--heat)}
#lab-board .f.upd::before{content:'';position:absolute;inset:0;pointer-events:none;background:rgba(255,255,255,.1);border-radius:inherit;opacity:0;will-change:opacity;animation:lab-upd 2.4s ease-in-out infinite alternate}
#lab-board .f.upd-stale::before{animation:none;opacity:1;background:rgba(127,127,127,.12)}
#lab-board .f.bld{outline:2px dashed rgba(47,143,78,.6);outline-offset:-2px;background:rgba(47,143,78,.06);border-radius:12px}
#lab-board .f.bld:not(.upd){outline-color:rgba(138,138,142,.6);background:rgba(138,138,142,.06)}
#lab-board .f .bldl{position:absolute;left:16px;right:16px;top:50%;transform:translateY(-50%);text-align:center;font-size:15px;line-height:20px;color:#2f8f4e;pointer-events:none}
#lab-board .f.bld:not(.upd) .bldl{color:#8a8a8e}
@keyframes lab-upd{to{opacity:1}}
@media (prefers-reduced-motion:reduce){#lab-board .f.upd::before{animation:none;opacity:1}#lab-board .f.hot::after{transition:none}}
#lab-board .oc{position:absolute;left:0;bottom:100%;width:100%;margin-bottom:calc(22px*var(--oz,1));font:15px/1.4 system-ui,-apple-system,sans-serif;color:#1d1d1b;pointer-events:auto}
#lab-board .oc b{display:block;font-size:max(18px,calc(13px*var(--oz,1)));font-weight:600;line-height:1.3;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lab-board .oc:hover b{white-space:normal}
#lab-board .oc b i{font-style:normal;font-weight:500;opacity:.45;margin-right:8px}
#lab-board .oc.rec b i{opacity:1;color:#d4a500}
#lab-board .oc p{margin:0;opacity:.7;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#lab-board .oc:hover p{-webkit-line-clamp:unset;overflow:visible}
#lab-board .far .oc,#lab-board .zooming .oc{visibility:hidden}
@media (prefers-color-scheme:dark){#lab-board .oc{color:#ecece9}}
#lab-board .f>.chg.tint{outline:0;background:rgba(47,143,78,.28)}
#lab-board .f>.peek{position:absolute;overflow:hidden;pointer-events:none;z-index:2}
#lab-board .peek>img{position:absolute;max-width:none}
#lab-board .vo{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;pointer-events:none}
/* (as a frame's name: 12 px on the screen at any zoom, cut to the frame's width, gone once the frame is under 40 px: Leo, 10 Dec "should be same behavior as text") */
#lab-board .vf{--vz:var(--iz,1);max-width:70%;overflow:hidden;position:absolute;right:0;bottom:100%;margin-bottom:calc(2px*var(--vz));display:flex;align-items:center;gap:calc(2px*var(--vz));font:500 calc(12px*var(--vz))/1 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;white-space:nowrap;opacity:.7}
#lab-board .vf button{font:inherit;color:inherit;background:none;border:0;border-radius:calc(6px*var(--vz));padding:calc(4px*var(--vz)) calc(8px*var(--vz));cursor:pointer}
#lab-board .vf button:hover{background:rgba(127,127,127,.15)}
#lab-board .vf button:disabled{opacity:.3;cursor:default;background:none}
#lab-board .vf.one .vb,#lab-board .vf.one .vn{display:none}
#lab-board .vf .vb,#lab-board .vf .vn{padding:calc(4px*var(--vz))}
#lab-board .vf:not(.one) .vm{pointer-events:none}
#lab-board .fd{position:absolute;left:max(10px,env(safe-area-inset-left));top:10px;z-index:5;display:flex;align-items:center;gap:8px;padding:4px 10px 4px 4px;border-radius:var(--_radius,12px);background:#fff;box-shadow:0 1px 0 rgba(0,0,0,.06),0 4px 16px rgba(0,0,0,.1);font:500 12px/1 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums}
#lab-board .fd input{width:220px;font:400 14px/1.2 system-ui,-apple-system,sans-serif;color:inherit;background:none;border:0;outline:0;padding:6px 8px}
#lab-board .fd span{opacity:.55;min-width:2.5em;text-align:right}
@media (prefers-color-scheme:dark){#lab-board .fd{background:#2a2a28}}
#lab-board .small .vf{display:none}
#lab-board .scaling .chg{visibility:hidden}
#lab-board .vf .vm{overflow:hidden;text-overflow:ellipsis;min-width:0}
#lab-board .mo{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;pointer-events:none;z-index:2}
#lab-board .f>iframe.live{position:absolute;left:0;top:0;margin:0;padding:0;border:0;transform-origin:0 0;background:#fff;color-scheme:light;opacity:0;pointer-events:none}
#lab-board .f.in>iframe.live.on,#lab-board .f.fresh>iframe.live.on{opacity:1}
#lab-board:not(.alt,.grab,.ghosting) .f.in>iframe.live{pointer-events:auto}
#lab-board.ghosting .f.in>iframe.live.on,#lab-board.ghosting .f.fresh>iframe.live.on{visibility:hidden}
#lab-board .marq{position:absolute;z-index:4;box-sizing:border-box;border:1px solid #1f7a4d;background:color-mix(in srgb,#1f7a4d 8%,transparent);pointer-events:none}
#lab-board .none{position:absolute;inset:0;display:grid;place-items:center;opacity:.7}
#lab-hand{position:fixed;z-index:2147483647;cursor:grab;touch-action:none}
#lab-hand.grabbing{cursor:grabbing}
#lab-board .zm{position:absolute;right:max(10px,env(safe-area-inset-right));top:10px;z-index:5;display:flex;flex-direction:row-reverse;align-items:center;gap:2px;font:500 12px/1 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;color:inherit}
#lab-board .zm button{font:inherit;color:inherit;background:none;border:0;border-radius:var(--_radius,12px);padding:6px 8px;cursor:pointer;opacity:.55}
#lab-board .zm button:hover,#lab-board .zm.open button{opacity:1;background:rgba(0,0,0,.06)}
#lab-board .zm .zi{white-space:nowrap}
#lab-board .zm .zo{min-width:3.2em;text-align:right}
#lab-board .zm:not(.open) .zc{display:none}
#lab-board .zm .key{display:flex;gap:10px;margin-right:6px;opacity:.6;white-space:nowrap;pointer-events:none}
#lab-board .zm .key:empty{display:none}
#lab-board .zm .key span::before{content:'';display:inline-block;width:6px;height:6px;border-radius:50%;background:var(--dot);margin-right:5px;vertical-align:1px}
#lab-board .zm.open .key{display:none}
@media (prefers-color-scheme:dark){#lab-board .zm button:hover,#lab-board .zm.open button{background:rgba(255,255,255,.08)}}
#lab-board.drop{outline:2px solid #1f7a4d;outline-offset:-2px}
#lab-board .ghost{position:absolute;width:200px;height:120px;margin:-60px 0 0 -100px;display:grid;place-items:center;border:calc(1px*var(--iz,1)) dashed currentColor;background:rgba(127,127,127,.12);font-size:calc(14px*var(--iz,1));opacity:.8;pointer-events:none}
#lab-board .note{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:6;max-width:calc(100% - 32px);padding:8px 12px;border-radius:var(--_r-s,6px);background:#1d1d1b;color:#fff;pointer-events:none}
`;

// The zoom, quiet in the top-right corner (the widget has both bottom ones) (Leo, 19 Nov: "show zoom somewhere"); a tap offers fit · 50% · 100%.
const zoomMenu = (b: Ctx) => {
  const box = document.createElement('div');
  box.className = 'zm';
  box.setAttribute('data-lab-off', '');
  const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'zo', textContent: '100%' });
  btn.setAttribute('aria-label', 'zoom');
  btn.addEventListener('click', () => box.classList.toggle('open'));
  box.append(btn);
  for (const [t, to] of [['fit', 0], ['50%', 0.5], ['100%', 1]] as const) {
    const z = Object.assign(document.createElement('button'), { type: 'button', className: 'zc', textContent: t });
    z.addEventListener('click', () => {
      b.measure();
      b.go(to ? zoomAt(b.cam, b.view.w / 2, b.view.h / 2, to, b.boxes(), b.view) : fitAll(b.boxes(), b.view));
      box.classList.remove('open');
    });
    box.append(z);
  }
  b.root.append(box);
  return { box, btn };
};

/** The board called name in root (an element with id lab-board, positioned: it is the board's box). destroy() lets go of
 * every listener and the frames. Its parts share one Ctx (state.ts); they are made here in the order their listeners go on. */
export function mountBoard(root: HTMLElement, name: string, opts: MountOpts = {}) {
  // Its parts live in a shadow root when the view has one (overlay.ts): the sheet goes there, and what the page's event
  // listeners see of a press is the host, so a press is read from its composed path (inside()).
  const scope = root.getRootNode() as Document | ShadowRoot;
  if (!scope.getElementById('lab-board-css')) (scope instanceof ShadowRoot ? scope : document.head).append(Object.assign(document.createElement('style'), { id: 'lab-board-css', textContent: css }));
  const ac = new AbortController();
  const signal = ac.signal;
  const on: Ctx['on'] = (type, fn, o = {}) => addEventListener(type, fn as EventListener, { ...(typeof o === 'boolean' ? { capture: o } : o), signal });
  root.id = 'lab-board';
  // Not shown until the board has been read and fitted (or has failed to be): before, a reload drew the empty board at 100 %,
  // its dots and "100%" label at full size, and a moment later fitted it to 40 % with the frames in (Leo, 21 Nov: "when
  // reloading page its blinking like zoomed and elements appears weird").
  root.style.visibility = 'hidden';
  const world = document.createElement('div');
  world.className = 'world';
  root.append(world);
  const b = {
    root, world, scope, name, opts, signal, on,
    inside: (e, n) => Boolean(n) && e.composedPath().includes(n!),
    hovers: matchMedia('(hover: hover)').matches,
    gl: null, of: opts.of || '', latest: null, cards: [], laid: 0, rows: null, areas: null, edited: {},
    cam: { x: 0, y: 0, z: 1 }, view: { w: 1, h: 1 }, ox: 0, oy: 0,
    shown: false, moved: false, kept: false, focus: false, whole: false,
    selected: '', picks: new Set(), hover: '', pressed: '', down: null, space: false, last: null, alt: false, ghosts: null, taken: [],
  } as Partial<Ctx> as Ctx;
  // A part's jobs put on the board for the other parts.
  const fill = (part: Partial<Ctx>) => Object.assign(b, part);
  const boxed: { of: unknown; laid: number; list: Box[] } = { of: null, laid: -1, list: [] };
  fill({
    measure: () => {
      const r = root.getBoundingClientRect();
      [b.ox, b.oy, b.view] = [r.left, r.top, { w: r.width || innerWidth, h: r.height || innerHeight }];
    },
    reveal: () => {
      if (b.shown) return;
      b.shown = true;
      root.style.removeProperty('visibility');
      b.paint();
      dispatchEvent(new Event('lab-board-moved')); // the widget draws the board's pins now: until here they are told as out of sight (api.ts spot), not left hanging over an empty board
    },
    // By the box as last measured (its size changing, a press, a gesture starting): asked for every pin in every frame.
    inBox: (x, y) => x >= b.ox && x <= b.ox + b.view.w && y >= b.oy && y <= b.oy + b.view.h,
    cardAt: (sx, sy) => {
      const [x, y] = [(sx - b.ox) / b.cam.z - b.cam.x, (sy - b.oy) / b.cam.z - b.cam.y];
      return b.inRect(x, y, x, y).findLast((c) => x >= c.f.x && x <= c.f.x + c.f.w && y >= c.f.y && y <= c.f.y + c.f.h);
    },
    // The same list till the frames change (camera.ts keeps their extent by it); a new one each time while frames are dragged.
    boxes: () => {
      if (boxed.of !== b.cards || boxed.laid !== b.laid || b.down?.mode === 'move') Object.assign(boxed, { of: b.cards, laid: b.laid, list: b.cards.map((c) => c.f) });
      return boxed.list;
    },
    ...grid(b),
  });
  const pics = pictures(b);
  const vids = videos(b);
  const live = lives(b);
  b.changed = changedOutlines(b);
  fill({ release: (c) => (pics.release(c), vids.drop(c), live.drop(c)), pictureOf: pics.pictureOf, videos: vids.pick, tapped: vids.tap, vids: vids.api, live });
  const canvas = painter(b);
  fill({ paintNow: canvas.paintNow });
  // ?gpu=2d in the address, or localStorage lab-board-gpu = 2d, draws without WebGPU (to compare).
  let want = new URLSearchParams(location.search).get('gpu');
  try {
    want ||= localStorage.getItem('lab-board-gpu');
  } catch {}
  void canvas.start(want);
  b.measure();
  const { watch, stop: stopMoving, ...moves } = mover(b);
  fill(moves);
  fill(frames(b));
  const zoom = zoomMenu(b);
  fill({ zoomBox: zoom.box, zoomBtn: zoom.btn });
  const { stop: stopInput, ...inputs } = input(b);
  fill(inputs);
  fill(keys(b));
  adder(b); // (on a shared board too: colabit keeps a visitor's pictures beside the share, co/cf/worker.mjs)
  const api = boardApi(b);
  fill({ spot: api.spot });
  watch();
  // The board file changed (the agent added a frame, a person moved one elsewhere): read it again. The lab's state says so.
  let bver: number | undefined;
  let started = false;
  on('lab-state', (e: CustomEvent) => {
    live.saved(e.detail || {}); // (a save: its live pages take it at once)
    if (typeof e.detail?.boards === 'number' && e.detail.boardNames?.includes?.(name) !== false && e.detail.boards !== bver) {
      const was = bver;
      bver = e.detail.boards;
      // The first state this page hears may already be a change (a tab that joins the lab's stream hears none until
      // one comes): it names this board then, and the board is read again.
      if (started && (was !== undefined || e.detail.boardNames?.includes?.(name))) b.load();
    }
  });
  b.load().then(() => (started = true));
  const destroy = () => {
    b.keepCam();
    ac.abort();
    stopMoving();
    stopInput();
    for (const c of b.cards) b.release(c);
    canvas.stop();
    b.gl?.destroy();
    b.gl = null;
    pics.stop();
    root.replaceChildren();
  };
  return { api, destroy };
}
