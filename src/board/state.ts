// What the parts of one board share. mountBoard (mount.ts) makes one Ctx and hands it to each part: pictures.ts (the
// pages' pictures), live.ts (a page live in its frame, zoomed in), paint.ts (the canvas), move.ts (the camera), frames.ts (the board read, laid out and written back),
// input.ts (pointer, wheel, pinch), keys.ts, add.ts (pictures put on the board) and api.ts (what the widget asks). Each
// reads and writes the board's state on it, and its jobs are put on it for the others to call.
import type { Box, Cam } from './camera.ts';
import type { Renderer, Tex } from './draw.ts';
import type { Ghost } from '../widget/pinghost.ts';
import type { InkPin } from '../widget/boardcam.ts';
import type { Row } from './rows.ts';

type Shot = { key: string; preview?: string; v: number; w: number; h: number; iw: number; ih: number; tiles?: { n: number; sh: number; s: number }; spots?: Record<string, [number, number]>; changed?: { v: number; boxes: number[][] | null }; past?: { v: number; at: number }[] }; // a page's picture (lib/shots.ts): h, the page's height at its width
export type Frame = { id: string; src: string; building?: string; auto?: boolean; ow?: number; oh?: number; kind?: string; for?: string; options?: { t: string; d?: string; r?: true }[]; option?: number; picked?: number[]; file?: string; video?: string; videoSrc?: string; previewSrc?: string; sync?: string; iw?: number; ih?: number; v?: number; guest?: boolean; w: number; h: number; x: number; y: number; label?: string; state?: string; variantOf?: string; shot?: Shot; row?: string; versions?: { file: string; at: string; label?: string; iw?: number; ih?: number }[] };
export type Board = { rev: number; frames: Frame[]; of?: string; shots?: boolean } & Record<string, unknown>;
export type Pic = { tex?: Tex; at?: number; job?: number; want?: number; near?: boolean; v?: string; wantV?: string; from?: string }; // (from: the address fetched for the one drawn: v's preview while it is drawn small)
export type Card = Pic & { gi?: number; held?: boolean; liveH?: number; shp?: import('./draw.ts').Shp; shpData?: Float32Array; shpVars?: import('./pictures.ts').Vars; shpWords?: import('./pictures.ts').Words[]; shpAnim?: import('./pictures.ts').Track[]; shpT0?: number; wordsAt?: { base: Float32Array; anim: import('./pictures.ts').Track[] }; words?: { tex: import('../../packages/lay/gpu/draw.ts').Tex; items: { x: number; y: number; w: number; h: number; uv: readonly [number, number, number, number]; str: string; sdf?: [number, number, number, number]; cl?: number[]; z?: number }[]; layout?: import('../../packages/lay/gpu/shapes.ts').WordsLayout }; shpV?: string; shpBusy?: boolean; strips?: Pic[]; s: Frame; f: Frame; box: HTMLElement; small?: boolean; tall?: boolean; cap?: { n: number; title: string; desc: string; rec: boolean }; vid?: HTMLVideoElement; vok?: boolean; vcv?: HTMLCanvasElement; live?: HTMLIFrameElement; vfw?: number }; // (vid: a video frame's video while it plays, vok: it has a frame to draw, vcv: that frame at its size on the screen, in 2D) // (tex: its picture on the GPU; v, wantV: the address of the one drawn, or being drawn; tall: it has had its page's picture)
export type Spot = { left: number; top: number; zone: { left: number; top: number; width: number; height: number } | null; clipped?: boolean; moved?: boolean }; // moved: lost (anchoring.ts), a pin whose spot left its picture
export type Undo = { items: { id: string; x?: number; y?: number }[]; archived: boolean; at?: number };
export type FramePin = { frame?: string; fx?: number; fy?: number; selector?: string; zw?: number; gone?: boolean };
// down.hand: this press pans (Space, the middle button, a finger); else (a mouse or pen, the primary button) it draws a box on the
// canvas (marq) or, on a frame, moves the picked ones (move), once it has gone 4 px. mid: the middle or a side button (the hand without Space).
export type Down = { x: number; y: number; id: string; far: boolean; at: number; t: number; held?: boolean; hand?: boolean; mid?: boolean; shift?: boolean; mode?: 'marq' | 'move'; head?: boolean; inside?: boolean; inks?: string; base?: Set<string>; start?: Map<string, { x: number; y: number }> };
export type Key = Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'> & { repeat?: boolean };
// The widget's side of the board (comments.js sets it): what a press on the board can be for it.
export type BoardWidget = { S?: { inkSel?: string | null; comments?: { id: string; parent?: string; anchor?: { ink?: unknown } }[] }; render?: () => void; dismiss?: () => boolean; panned?: () => void; menuPress?: (e: Event) => boolean; pinning: () => boolean; drawing?: () => boolean; holding?: () => boolean; hold?: (x: number, y: number, lift?: boolean) => void; place: (x: number, y: number) => void; pointer?: (e: PointerEvent) => void };

export type MountOpts = {
  of?: string; // the page this board is about (the API's ?page=, and where back goes on the board page)
  back?: () => void; // ⇧B and Esc on an empty board: back to the page (the board page) or closing the view (a page's)
  view?: boolean; // a shared board on colabit: nothing it would write back (pictures pasted there go to co.vc.cv)
  hash?: boolean; // the camera is kept in the address's #x,y,z (the board page; a page's view keeps #board=<name>)
  keep?: string; // the camera is kept in localStorage under this key (a page's view), for the next time it opens
  home?: (key: string, of: string) => void; // told once which page this board lives on (its pins are that page's) and its address
};

export const coarse = matchMedia('(pointer: coarse)').matches;

export const label = (f: Frame) => f.label || (f.kind === 'image' ? f.file : f.src);
export const text = (tag: string, t: string, to: Node) => to.appendChild(Object.assign(document.createElement(tag), { textContent: t }));

export type Ctx = {
  // ---------- set once ----------
  root: HTMLElement; // the board's box
  world: HTMLElement; // one element with one transform, an empty box per frame in it (what the widget ties pins to)
  scope: Document | ShadowRoot; // where its parts live: a view's shadow root, or the page
  name: string;
  working?: Map<string, { line: string; stale: boolean }>; // frames Claude is changing now (working.ts)
  opts: MountOpts;
  signal: AbortSignal; // aborted by destroy(): every listener goes with it
  on: <K extends string>(type: K, fn: (e: never) => void, o?: AddEventListenerOptions | boolean) => void; // a window listener, let go on destroy()
  inside: (e: Event, n: Node | null) => boolean; // a press is in n, read from its composed path (the page's listeners see the shadow root's host)
  hovers: boolean; // a mouse that hovers: the frame under it wears the ring
  zoomBox: HTMLElement; // the zoom, top right (mount.ts)
  zoomBtn: HTMLElement; // …its "100%"

  // ---------- the board as it is now ----------
  gl: Renderer | null; // what draws the canvas (draw.ts), once started
  of: string; // the page the board is about
  latest: Board | null; // the board as last read: its rev and frames, for a change written back (a picture taken off)
  cards: Card[];
  laid: number; // counts the frames being laid out again (frames.ts lay: each frame's place and size anew): grid.ts sorts them again
  rows: Row[] | null; // a phone's rows (rows.ts), top to bottom
  edited: Record<string, string>; // page path -> when its file was saved
  cam: Cam;
  view: { w: number; h: number };
  ox: number; // where the box is on the screen
  oy: number;
  shown: boolean; // the board has been read and fitted (or failed to be): shown
  moved: boolean; // the person moved the camera: a resize no longer fits everything again
  kept: boolean; // the person arranged the board: its zoom stays from then on
  focus: boolean; // the camera is fitted to one frame (a phone's first view, Tab): a swipe goes to the next
  whole: boolean; // the next camera write is not the camera alone
  selected: string; // the frame Tab last moved to
  marks?: { words: string[]; hits: Set<string> } | null; // ⌘F's words, marked in the names of the frames it found
  renamed?: Map<string, string>; // a frame's name for now (an option's mock shown in its place): drawn instead of its own
  picks: Set<string>; // the frames a click or a box picked (their ring): Backspace or Delete takes them off the board, a drag moves them
  hover: string; // the frame under a mouse (Leo, 21 Nov: "cursor should have selection")
  pressed: string; // the frame a press started on: a picture's name shows as the press starts (Leo, 23 Nov: "it appears with delay?")
  down: Down | null; // the press going on
  space: boolean; // Space held: the hand
  last: { x: number; y: number } | null; // where the pointer last was on the board (null once it left: a paste then belongs to what is under it)
  alt: boolean; // ⌥ held (a paste event doesn't carry it: the keys before it do)
  ghosts: Ghost[] | null; // the widget's pins, drawn by the board while it zooms
  inks?: InkPin[]; // the widget's drawings, drawn by the board (WebGPU: ink.ts)
  inkZones?: Float32Array; // where each was drawn last (ink.ts)
  taken: Undo[]; // what this browser took off or moved, newest last: ⌘Z puts the last one back

  // ---------- jobs, put here by the parts ----------
  measure: () => void; // mount.ts
  relay?: () => void; // frames.ts: the frames laid out again (a live page's height came: live.ts)
  reveal: () => void;
  inBox: (x: number, y: number) => boolean;
  cardAt: (x: number, y: number) => Card | undefined; // mount.ts: the frame drawn at a screen point (the top one)
  boxes: () => Box[];
  extent: () => { l: number; t: number; r: number; b: number }; // grid.ts: the box round all the frames
  inRect: (l: number, t: number, r: number, b: number) => Card[]; // grid.ts: the frames in that part of the world, back to front
  release: (c: Pic) => void; // pictures.ts
  pictureOf: (c: Card, settled: boolean, ahead?: number) => void;
  paintNow: () => void; // paint.ts
  draw: () => void; // move.ts
  paint: () => void;
  flush: () => void;
  go: (next: Cam, user?: boolean, pan?: boolean, camOnly?: boolean) => void;
  wake: (load?: boolean) => void;
  boxesNear: (rest: boolean) => void; // move.ts: on a big board, only the frames near the view have their box in the page
  keepCam: () => void;
  keptCam: () => Cam | null;
  writeHash: () => void;
  fly: (wx: number, wy: number, z1: number) => void;
  nudge: (dy: number) => void;
  nudgeRest: () => number;
  nudgeBack: (done?: () => void) => void;
  find: (id: string) => Card | undefined; // frames.ts
  pickFrames: (ids: Iterable<string>) => void;
  open: (id: string) => void;
  load: () => Promise<void>;
  note: (t: string) => void;
  write: (patch: (f: Frame) => Partial<Frame> | undefined, undo?: Undo) => Promise<boolean>;
  placed: (at: { id: string; x?: number; y?: number }[]) => (f: Frame) => Partial<Frame> | undefined;
  hand: () => void; // input.ts
  drop: (d: Down, cancel: boolean) => void;
  mine: (e: Event) => boolean;
  eat: (e: Event) => void;
  widget: () => BoardWidget | undefined;
  back: () => void; // keys.ts
  step: (by: number) => void;
  swipe: (dx: number, dy: number) => void;
  focusOn: (id: string) => void;
  press: (e: Key) => boolean;
  spot: (a: FramePin) => Spot; // api.ts
  videos: () => void; // videos.ts
  tapped: (id: string) => void;
  tapOver?: (x: number, y: number) => boolean; // a tap someone else takes first (an option's mocks on a phone: frames.ts)
  vids: ReturnType<typeof import('./videos.ts').videos>['api']; // what labit's motion sees of the videos (api.ts)
  live: ReturnType<typeof import('./live.ts').lives>; // live.ts: the pages live in their frames, zoomed in
  changed?: () => void; // changed.ts: a save's changes outlined once (after each read of the board)
};
