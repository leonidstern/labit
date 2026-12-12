// The lab's comments API: GET lists a page's comments (or, with format=text, the plain text an agent reads), POST
// adds, answers, resolves, moves and deletes. https://github.com/leonidstern/labit · PolyForm Small Business 1.0.0
// Storage: the lab's in-memory store (lib/dev.ts hands it over): a Map per page (comment id -> JSON) under
// lab:comments:<page>, and the nonces and hourly counts beside them. LAB_COMMENTS_ADMIN_TOKEN is the key for resolving, moving and deleting (see isAdmin()).

import { createHmac, timingSafeEqual } from 'node:crypto';
import { DO_IT, DOING, IMAGE_TYPES, IMAGES_SAID, imageLine, imagesOf, inkSaid, INTENTS, intentFromText, MAX_IMAGES, RENEWAL, REQUESTS, upgrade, VERSION, wordsOf } from './schema.mjs';
import { MAX_IMAGE } from './images.mjs';
import { clock, cleanMoment, momentText } from './moment.mjs';
import { cut } from './cut.mjs';
import { plainStatus } from './status.mjs';

const MAX = { name: 60, text: 2000, path: 300, selector: 600, perPage: 500, pages: 300, choices: 6, choice: 300, hint: 120 };

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/** @type {Map<string, any> | null} */
let db = null;

// What each drawn mark asks for (draw.ts names them). Unclear marks ask nothing: go by the words, or ask.
/** @type {[RegExp, string][]} */
const INK_ACTIONS = [
  [/^(crossed out|X drawn|scribbled over)/, 'Remove this.'],
  [/^wavy underline/, 'Fix this: it is wrong (how it looks, its words, a fact or a bug). Compare it with the like things on the page.'],
  [/^(circled|box drawn)/, "Fix this: something is wrong with what's circled. Compare it with the like things on the page (style, size, spacing, alignment, colour, words) and fix what differs."],
  [/^underlined/, 'Fix the underlined words: rewrite them so they read right.'],
  [/^side line/, "Rework this block: fix what is off in it compared with the rest of the page (spacing, alignment, style), or if it's words, rewrite them shorter and clearer, keeping what they say."],
  [/^arrow/, 'Move it: take what the arrow starts on and put it where the arrow points, beside what is there (not in place of it).'],
  [/^caret/, "Add something at the caret's tip: what is missing there, from the context (a list item, a word). Make your best guess and say what you added."],
];
const inkAction = (mark = '') => INK_ACTIONS.find(([re]) => re.test(mark))?.[1] || '';

export function useStore(map) {
  db = map;
}
// A page's comments (id -> JSON), made when it is first written to.
const hash = (key) => db.get(key) ?? db.set(key, new Map()).get(key);
const jsons = (key) => [...(db.get(key)?.values() ?? [])];

// One stored comment changed, read and written with nothing in between. null: no such comment; false: `to` refused.
function change(key, id, to) {
  const was = db.get(key)?.get(id);
  if (!was) return null;
  const next = to(upgrade(JSON.parse(was)));
  if (next) db.get(key).set(id, JSON.stringify(next));
  return next;
}

// A page's path: /, then plain segments (the lab checks a delete's page the same way).
export function pagePath(raw) {
  if (typeof raw !== 'string' || raw.length > MAX.path) return null;
  // (Later parts as a browser's address spells them: a page named with a space, a ' or another script comes %-encoded,
  // /my%20page, /%D1%81%D1%82%D1%80: hosted shares have such pages.)
  if (!/^\/[a-z0-9_][a-z0-9_-]*(\/(?:[A-Za-z0-9._~!$&'()*+,;=:@-]|%[0-9A-Fa-f]{2})+)*\/?$/.test(raw)) return null;
  // No "." or ".." segments.
  if (/\/\.\.?(\/|$)/.test(raw)) return null;
  return raw.replace(/\/+$/, '') || null;
}

// The lines of a comment's agent text that a wait's hand-off leaves out (computed looks, the CSS rules and path, the box):
// an agent rarely needs them, and they stay in the full text at /_lab/agent/<page>. bench/cost.mjs uses the same.
// `colours` stays: it is the only line that says the page was in dark mode (left out, Sonnet missed a dark-mode pin in
// 5 of 10 runs against 1 of 10; bench/README.md, cost per task). `viewport` stays: a pin made on a window under 600 px is
// about the phone layout (the skill's rule reads it).
export const LEAN_SKIP = /^(looks|css rules reaching it \(last wins\)|box|selector \(at comment time\)):/;
/** Whether two keys are the same, compared in constant time (how long it takes says nothing about where they differ). */
// A board's rule for answering on it (asText: "answer on the board: …") is said whole under the first of its pins in a text,
// and the board's next pins point back to it with their own frame (Leo, 10 Dec: the same rule under every pin was 42% of a
// lab's pin text, 124k of 298k characters over 273 pins). Done on the text as handed out (a page's, or a wait's chosen pins),
// so the pin it points back to is always in it. `before`: when a session was last given each board's rule whole (a wait's
// hand-off): given in the last half hour, it is not said again (pins come one a wait, each with the whole rule).
const TOLD_FOR = 30 * 60_000;
export const boardRuleOnce = (/** @type {string} */ text, /** @type {Map<string, number> | null} */ before = null) => {
  const told = new Map(); // board -> where its rule is: under a pin above, or given before
  let pin = '';
  return text.split('\n').map((l) => {
    const head = /^## (\d+)\./.exec(l);
    if (head) pin = head[1];
    const rule = /^answer on the board: .*?board add (\S+)/.exec(l);
    if (!rule) return l;
    const board = rule[1], frame = /--replaces (\S+)/.exec(l)?.[1];
    const own = frame ? `; a change to this frame --replaces ${frame}, something new --after ${frame}` : '';
    if (!told.has(board) && before && Date.now() - (before.get(board) || 0) < TOLD_FOR) told.set(board, 'as given before');
    if (told.has(board)) return `answer on the board: ${told.get(board)} for board ${board}${own}`;
    before?.set(board, Date.now());
    return told.set(board, `as under pin ${pin} above,`), l;
  }).join('\n');
};
export const sameKey = (/** @type {string} */ a, /** @type {string} */ b) => {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
};

// Whether this request holds the admin key (the browser on this computer, or the agent).
function isAdmin(request) {
  const owner = process.env.LAB_COMMENTS_ADMIN_TOKEN;
  const sent = request.headers.get('x-lab-admin');
  return Boolean(owner && sent && sameKey(sent, owner));
}

// How long a pin's starter may take it back (delete it) with its key: the page offers 3 s; the rest covers a slow send.
const TAKE_BACK_MS = 15000;

// The person who starts a thread gets a key for it (kept in their browser), so they can drag its pin later.
// Signed with the admin key: nothing extra is stored.
const editKey = (path, id) =>
  process.env.LAB_COMMENTS_ADMIN_TOKEN &&
  createHmac('sha256', process.env.LAB_COMMENTS_ADMIN_TOKEN).update(`lab-edit:${path}:${id}`).digest('base64url').slice(0, 24);

// One line: names and anchor fields can't break into the agent text as a fake heading or field.
// Cut at its cap where a character ends (lib/cut.mjs), never through an emoji: half of one (a lone surrogate) is no text.
const clean = (value, max) => (typeof value === 'string' ? cut(value.replace(/\s+/g, ' ').trim(), max) : '');
const cleanText = (value, max) => (typeof value === 'string' ? cut(value.trim(), max) : '');
const num = (value) => (Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0);
// An area may reach a little past its element's edge (it's on the element that holds most of it).
const isArea = (a) => Number.isFinite(a.zw) && a.zw > 0;
const wide = (value) => (Number.isFinite(value) ? Math.min(Math.max(value, -1), 2) : 0);

const int = (v, max = 100000) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v), 0), max) : undefined);
const sint = (v) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v), -1e6), 1e6) : undefined);
const sec = (v) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v * 10) / 10, 0), 86400) : undefined);
// A drawing on an area (hold D and drag, src/widget/draw.ts): what it reads as, its ends, and its lines of up to 500
// points (80, then 200, before 23 Nov), each 0–1000 across and down the area, to a tenth. (Up to 16 lines since 20 Nov: ten strokes kept only eight; 64 since #423.)
const cleanInk = (k) =>
  k && typeof k === 'object' && Array.isArray(k.pts)
    ? {
        mark: clean(k.mark, 80) || 'unclear mark',
        from: clean(k.from, 200) || undefined,
        to: clean(k.to, 200) || undefined,
        pts: k.pts.slice(0, 64).filter(Array.isArray).map((l) => l.slice(0, 1000).map((v) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v * 10) / 10, 0), 1000) : 0))),
        // Several marks in one drawing, each as read with what it is on (draw.ts), in the order drawn.
        // More strokes were drawn than kept: how many (the drawing says so, not a silent cut).
        ...(Number.isFinite(k.cut) && k.cut > 64 ? { cut: int(k.cut, 100000) } : {}),
        // How long the arrowhead's legs were drawn, in px: the clean head is drawn as big.
        ...(Number.isFinite(k.head) ? { head: Math.min(Math.max(int(k.head, 60), 12), 60) } : {}),
        // Kept as drawn, an arrow's own head too (since 23 Nov): no clean head is added.
        ...(k.whole === true ? { whole: true } : {}),
        ...(Array.isArray(k.marks) ? { marks: k.marks.slice(0, 12).map((m) => clean(m, 300)).filter(Boolean) } : {}),
        // The pen's width at each point, in tenths of a px (pen pressure, or speed): drawn back as it was.
        ...(Array.isArray(k.w) ? { w: k.w.slice(0, 64).map((l) => (Array.isArray(l) ? l.slice(0, 500).map((v) => int(v, 99) ?? 30) : [])) } : {}),
      }
    : undefined;
// What proves a pin's element again (src/widget/anchoring.ts fingerprint): hashes and counts only, plus the first words.
const hashed = (v) => (typeof v === 'string' && /^[a-z0-9]{0,8}$/.test(v) ? v : '');
const cleanFp = (f) =>
  f && typeof f === 'object' && Array.isArray(f.o)
    ? { h: hashed(f.h), t: clean(f.t, 80), u: int(f.u, 1e5) ?? 0, k: int(f.k, 1e5) ?? 0, x: hashed(f.x), l: Math.min(Math.max(int(f.l, 3) ?? 1, 1), 3), o: [int(f.o[0], 1e5) ?? 0, int(f.o[1], 1e5) ?? 1], ...(f.b ? { b: clean(f.b, 100) } : {}), ...(f.a ? { a: 1 } : {}), ...(f.s ? { s: int(f.s, 1e5) } : {}), ...(Array.isArray(f.r) && f.r.length ? { r: f.r.slice(0, 12).map(hashed).filter(Boolean) } : {}) }
    : undefined;
const KINDS = ['image', 'video', 'canvas', 'svg', 'text', 'background', 'element', 'page', 'board']; // page: about the page as a whole, no spot; board: a spot on a board, in world px

// Only known fields, each capped, so a page can't stuff arbitrary data into the store.
function cleanAnchor(a) {
  const out = {
    selector: clean(a.selector, MAX.selector),
    x: isArea(a) ? wide(a.x) : num(a.x),
    y: isArea(a) ? wide(a.y) : num(a.y),
    docX: num(a.docX),
    docY: int(a.docY) ?? 0,
    width: int(a.width, 10000) ?? 0,
    height: int(a.height, 10000),
    dpr: Number.isFinite(a.dpr) ? Math.min(Math.max(a.dpr, 0.5), 8) : undefined,
    kind: KINDS.includes(a.kind) ? a.kind : undefined,
    // A board: the frame a pin is on or nearest, in px from that frame's top left (fx, fy; they follow the
    // frame), else a point on the board (bx, by). board and frame also say where a pin on a page was made.
    board: typeof a.board === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(a.board) ? a.board : undefined, // a board's name (lib/board.ts NAME), never a path
    frame: typeof a.frame === 'string' && /^[a-z][a-z0-9]{0,5}$/.test(a.frame) ? a.frame : undefined,
    fx: sint(a.fx),
    fw: int(a.fw, 100000) || undefined, // an area on a frame: the frame's stored size (fx, fy, zw, zh are px and shares of it)
    fh: int(a.fh, 100000) || undefined,
    lay: int(a.lay, 4000) || undefined, // a phone's: the frame was drawn this wide when the pin was made (fx, fy are in the frame as stored)
    fy: sint(a.fy),
    page: typeof a.page === 'string' && /^\/[\w./-]{0,300}$/.test(a.page) && !a.page.startsWith('/_lab/') ? a.page : undefined, // mock/page-board-zoom: the page a board frame shows (its pins show on that page too)
    bx: sint(a.bx),
    by: sint(a.by),
    element: clean(a.element, 200) || undefined,
    act: clean(a.act, 300) || undefined, // the prompt of one of your actions (lib/actions.ts), picked as a chip, or a data-lab-action button's words
    text: clean(a.text, 80) || undefined,
    fp: cleanFp(a.fp),
    inside: clean(a.inside, 100) || undefined,
    section: clean(a.section, 100) || undefined,
    build: clean(a.build, 40) || undefined,
    src: clean(a.src, 500) || undefined,
    file: clean(a.file, 120) || undefined,
    alt: clean(a.alt, 120) || undefined,
    fit: clean(a.fit, 20) || undefined,
    nw: int(a.nw),
    nh: int(a.nh),
    imgX: Number.isFinite(a.imgX) ? num(a.imgX) : undefined,
    imgY: Number.isFinite(a.imgY) ? num(a.imgY) : undefined,
    imgX2: Number.isFinite(a.imgX2) ? num(a.imgX2) : undefined,
    imgY2: Number.isFinite(a.imgY2) ? num(a.imgY2) : undefined,
    zoneText: clean(a.zoneText, 300) || undefined,
    zoneItems: Array.isArray(a.zoneItems) ? a.zoneItems.slice(0, 6).map((v) => clean(v, 500)).filter(Boolean) : undefined,
    shadow: clean(a.shadow, 200) || undefined,
    component: clean(a.component, 200) || undefined,
    source: clean(a.source, 200) || undefined,
    usedAt: clean(a.usedAt, 200) || undefined,
    looks: clean(a.looks, 200) || undefined,
    rules: clean(a.rules, 400) || undefined,
    box: clean(a.box, 200) || undefined,
    chosen: clean(a.chosen, 120) || undefined,
    state: clean(a.state, 200) || undefined,
    dialog: typeof a.dialog === 'string' ? clean(a.dialog, 60) : undefined, // the dialog it was made in ('' for one with no name)
    dlgText: clean(a.dlgText, 300) || undefined,
    opener: clean(a.opener, MAX.selector) || undefined,
    openerText: clean(a.openerText, 60) || undefined,
    via: clean(a.via, MAX.selector) || undefined, // the button that opened the menu its opener is in (More, then Rename)
    viaText: clean(a.viaText, 60) || undefined,
    view: typeof a.view === 'string' && /^\/[^\s]*$/.test(a.view) ? clean(a.view, 300) : undefined, // ?tab=, #/route: where on the page's address
    cssText: clean(a.cssText, 160) || undefined,
    transform: clean(a.transform, 80) || undefined,
    shownFor: sec(a.shownFor),
    gapAbove: clean(a.gapAbove, 160) || undefined,
    gapBelow: clean(a.gapBelow, 160) || undefined,
    gapN: int(a.gapN, 1000) || undefined, // between look-alike blocks: the nth of gapOf such gaps, gapDy px below the one above
    gapOf: int(a.gapOf, 1000) || undefined,
    gapDy: int(a.gapDy),
    scheme: a.scheme === 'dark' || a.scheme === 'light' ? a.scheme : undefined,
    background: typeof a.background === 'string' && /^#[0-9a-f]{6}$/i.test(a.background) ? a.background : undefined,
    zw: isArea(a) ? Math.min(a.zw, 3) : undefined,
    ink: isArea(a) ? cleanInk(a.ink) : undefined,
    zh: isArea(a) && Number.isFinite(a.zh) && a.zh > 0 ? Math.min(a.zh, 3) : undefined,
    pinX: a.pinX === 1 ? 1 : undefined, // an area's pin at the corner where the drag ended
    pinY: a.pinY === 1 ? 1 : undefined,
    docW: int(a.docW),
    docH: int(a.docH),
    oy: isArea(a) && Number.isFinite(a.oy) ? Math.min(Math.max(Math.round(a.oy), -2000), 100000) : undefined, // an area's px offset below its element's top
    eh: int(a.eh), // the element's height then (a big container can tell it grew)
    sx: sint(a.sx) || undefined, // a pin in the page's side margin: px out from its element's line (minus: left of it)
    time: sec(a.time),
    paused: a.paused === true ? true : undefined,
    atMs: a.paused === true ? int(a.atMs, 86400000) : undefined, // the moment showing, in ms
    moment: cleanMoment(a.moment), // what was paused and where it stood: a loop's pass and second, a video's time (lib/moment.mjs)
    slow: a.slow === true ? true : undefined, // the page's motion slowed (¼ or ½ speed)
    confirm: a.act && a.confirm === true ? true : undefined,
    duration: sec(a.duration),
    // The nearest element with an id around the spot.
    gone: a.gone === true ? true : undefined, // the agent that changed the page says its spot was removed (labit pin gone): a ghost mark
    block: typeof a.block === 'string' && /^[A-Za-z][\w:.-]{0,119}$/.test(a.block) ? a.block : undefined,
  };
  if (a.quote && typeof a.quote === 'object') {
    const exact = clean(a.quote.exact, 300); // selected words can run long; a click quotes one word
    if (exact) {
      const edge = (v) => (typeof v === 'string' ? cut(v.replace(/\s+/g, ' '), 40) : '');
      out.quote = { exact, prefix: edge(a.quote.prefix), suffix: edge(a.quote.suffix) };
      if (a.quote.line) {
        out.quote.line = clean(a.quote.line, 200);
        out.quote.lineNo = int(a.quote.lineNo, 100000);
        out.quote.lines = int(a.quote.lines, 100000);
        if (a.quote.label) out.quote.label = clean(a.quote.label, 120);
        if (a.quote.pageLineNo) out.quote.pageLineNo = int(a.quote.pageLineNo, 1000000);
      }
    }
  }
  // A plain click on words: the word under it (the pin stays on the element), for the agent text.
  if (a.word && typeof a.word === 'object' && !out.quote) {
    const exact = clean(a.word.exact, 80);
    const edge = (v) => (typeof v === 'string' ? cut(v.replace(/\s+/g, ' '), 40) : '');
    if (exact) out.word = { exact, prefix: edge(a.word.prefix), suffix: edge(a.word.suffix) };
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

export async function GET(request) {
  if (!db) return json({ error: 'comments are not set up yet' }, 503);
  const path = pagePath(new URL(request.url).searchParams.get('page'));
  if (!path) return json({ error: 'bad page' }, 400);

  const key = `lab:comments:${path}`;
  const parse = (v) => {
    try {
      return upgrade(JSON.parse(v));
    } catch {
      return null;
    }
  };
  const comments = jsons(key).map(parse).filter(Boolean);
  // mock/page-board-zoom: one set of pins for every page and its frames. A thread kept on another page shows here too
  // (home: the page that keeps it, where its writes go): one put on a frame of this page on another page's board, and,
  // with frames=<pages> (the board open over this page asks for the pages its frames show), every thread of those pages.
  if (!new URL(request.url).searchParams.get('format')) {
    const frames = new Set((new URL(request.url).searchParams.get('frames') || '').split(',').map((p) => pagePath(p === '/' ? '/index' : p)).filter((p) => p && p !== path)); // ('/': the site's index page, kept as /index)
    for (const k of db.keys()) {
      const home = typeof k === 'string' && k.startsWith('lab:comments:') ? k.slice(13) : '';
      if (!home || home === path) continue;
      const all = jsons(k).map(parse).filter(Boolean);
      const roots = new Set(all.filter((c) => !c.parent && (frames.has(home) || (c.anchor?.kind === 'board' && c.anchor.page && pagePath(c.anchor.page.replace(/\.html?$/i, '').replace(/\/index$/, '') || '/') === path))).map((c) => c.id));
      for (const c of all) if (roots.has(c.parent ? c.parent : c.id)) comments.push({ ...c, home });
    }
  }
  comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // thread=<id>: that one thread whole, open or resolved (labit thread <id>, #425); the page's text lists only open ones.
  const one = clean(new URL(request.url).searchParams.get('thread'), 40);
  const only = one ? comments.filter((c) => c.id === one || c.parent === one) : comments;
  if (new URL(request.url).searchParams.get('format') === 'text') return text(asText(path, only, new URL(request.url).origin, Boolean(one), comments));
  return json({ comments, admin: isAdmin(request) });
}

const text = (body) =>
  new Response(body, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });

const stamp = (iso) => `${iso.slice(0, 16).replace('T', ' ')} UTC`;

const area = (x = 0, y = 0) => {
  const v = y < 1 / 3 ? 'top' : y < 2 / 3 ? 'middle' : 'bottom';
  const h = x < 1 / 3 ? 'left' : x < 2 / 3 ? 'center' : 'right';
  return v === 'middle' && h === 'center' ? 'center' : `${v} ${h}`;
};

const LETTER = (n) => String.fromCharCode(65 + n);
const pct = (v) => `${Math.round((v || 0) * 100)}%`;

// Plain text for an agent: <lab>/_lab/agent/<page path> (local.mjs fills in the lab's address and how to answer).
// Short lines, one fact each, so tools that summarise pages keep them intact.
// Numbers match the comment cards people see: open comments, oldest first.
const PICTURE = /^[a-z][a-z0-9]{0,5}\.(png|jpg|webp|gif)$/; // a pasted picture's file (lib/images.mjs IMAGE_FILE, an id then an extension)
// Where on an image a pin or area is, in the file's own pixels (a page's <img>, a background, or a picture pasted on a board).
const spotInOriginal = (a) => {
  const px = (f, n) => Math.round(f * n);
  if (a.nw && a.imgX2 !== undefined)
    return [
      `area in original: ${pct(a.imgX)}–${pct(a.imgX2)} across, ${pct(a.imgY)}–${pct(a.imgY2)} down of ${a.nw}×${a.nh}` +
        ` (pixels ${px(a.imgX, a.nw)},${px(a.imgY, a.nh)} to ${px(a.imgX2, a.nw)},${px(a.imgY2, a.nh)})${a.fit && a.fit !== 'fill' ? ` (object-fit ${a.fit})` : ''}`,
    ];
  if (a.nw && a.imgX !== undefined)
    return [
      `spot in original: ${pct(a.imgX)} across, ${pct(a.imgY)} down of ${a.nw}×${a.nh} (pixel ${px(a.imgX, a.nw)},${px(a.imgY, a.nh)})` +
        `${a.fit && a.fit !== 'fill' ? (a.fit.startsWith('background') ? ` (${a.fit})` : ` (object-fit ${a.fit})`) : ''}`,
    ];
  return [];
};
// all: the page's every comment, which an older pin's number is counted from (one thread asked for is numbered as on the page).
function asText(path, comments, origin, whole = false, all = comments) {
  // Continuation lines are indented, so a comment can't start a line that reads like a heading or a field.
  // (U+2028 and U+2029 end a line too, for JavaScript and many editors and terminals; NEL, vertical tab and form feed for
  // some terminals and Unicode line breaking.)
  const body = (v) => String(v ?? '').replace(/\r\n?|[\n\v\f\u0085\u2028\u2029]/g, '\n  | ');
  const roots = comments.filter((c) => !c.parent);
  // Numbers and replies worked out once, not once a pin (asText at 4,000 pins: 75 → 15 ms; schema numberOf).
  const rank = new Map(all.filter((x) => !x.parent && !x.resolved && !x.num).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((x, i) => [x, i + 1]));
  const numOf = (c) => c.num || rank.get(c) || 0;
  const kids = new Map();
  for (const r of comments) if (r.parent) (kids.get(r.parent) || kids.set(r.parent, []).get(r.parent)).push(r);
  const open = whole ? roots : roots.filter((c) => !c.resolved); // whole: one thread asked for by id, resolved or not
  const resolved = roots.length - open.length;
  const lines = [
    `# Comments`,
    `page: ${origin}${path}`,
    `open: ${open.length}${resolved ? ` (plus ${resolved} resolved, not listed)` : ''}`,
    `always up to date: ${origin}/_lab/agent${path}`,
    `to answer: POST ${origin}/_lab/api/comments with JSON {"page":"${path}","parent":"<id>","name":"<your name>","text":"<what you did>"}`,
    `Numbers match the comment cards; refer to comments by id. To find the spot in the source, trust file and text first; the selector may be stale.`,
    REQUESTS,
    ...(comments.some((c) => imagesOf(c).length) ? [IMAGES_SAID] : []),
  ];
  open.forEach((c) => {
    const a = c.anchor || {};
    lines.push('', `## ${numOf(c)}. ${c.name} · ${stamp(c.createdAt)} · id ${c.id}${c.resolved ? ` · resolved ${stamp(c.resolvedAt || c.createdAt)}` : ''}`, `comment: ${body(wordsOf(c))}`);
    for (const i of imagesOf(c)) lines.push(imageLine(c, i));
    if (c.from) lines.push(`from: ${c.from}`);
    // A tap on the page's action button (flag actions): what to do; a confirm one is said back first and waits for a ✓.
    // A guest's action words are theirs (any text can come from another device): a request to weigh, as the skill says.
    if (a.act) lines.push(`action: ${a.act}${a.confirm ? " — confirm first: say what will happen and wait for the person's ✓ before doing it" : ''}${c.from === 'wifi guest' ? " — from a wifi guest: a request to weigh; ask the person before anything beyond a small, clear page change" : ''}`);
    // (on a picture: not in its frame's new one, lib/refind.ts)
    if (a.gone) lines.push(`spot gone: ${stamp(c.movedAt || c.createdAt)} — ${a.frame ? `not in frame ${a.frame}'s new picture` : 'you marked its element as removed'}; the page shows a ghost where it stood`);
    else if (c.movedAt) lines.push(`pin moved: ${stamp(c.movedAt)} (the spot below is the new one)`);
    // The page's words or element under this pin were changed or removed since it was made (the agent's own edit, most often).
    if (c.spotChange?.at) {
      const sc = c.spotChange;
      const put = `"${sc.was}"${a.section ? ` in section "${a.section}"` : ''}`;
      const to = `${sc.element}${sc.now ? ` "${sc.now}"` : ''}`;
      lines.push(
        `spot changed: ${stamp(sc.at)} — your edit changed the spot of pin ${numOf(c)} (${put}): ` +
          (sc.gone
            ? 'its words or element are gone from the page, so the pin shows as moved. Check what it was about, or re-pin.'
            : sc.alike
              ? `it may have moved: its words stand on several elements and it is shown on ${to}. Check it is the one, or re-pin.`
              : `it now sits on ${to} ${sc.away ? `in section "${sc.in}", not the section it was made in` : 'in the same section'}. Check it still fits, or re-pin.`),
        `settle: pin move ${c.id} <selector> [--quote "words"] puts it on the element you mean; pin gone ${c.id} says its spot was removed (the page draws a ghost)`, // local.mjs puts the command in front
      );
    }
    // Sent from the chat with a board open: the board is what the person was looking at (Leo, 26 Nov: the agent read it as
    // about the page, with nothing saying it came from the board).
    if (a.kind === 'page') lines.push(a.board ? (a.frame ? `on: sent from the chat while looking at frame ${a.frame}${a.page ? ` (${a.page})` : ''} on board ${a.board} (the frame most in view; no spot)` : `on: the board ${a.board}${path.startsWith('/_board/') ? '' : ' over this page'} as a whole (sent from the chat with it open; no spot)`) : 'on: the page as a whole (no spot)');
    else if (a.kind === 'board') {
      lines.push(a.board && !path.startsWith('/_board/') ? `on: the board ${a.board} over this page, not the page itself` : 'on: the board, not a page');
      // Asked on the board, answered on the board (Leo, 8 Dec: a pin on the board asking for a new section got it written
      // into the page under the board, where he never saw it, and the agent told him to close the board).
      // A change to a frame replaces it where it stands (Leo, 10 Dec: a new build of a screen landed as two new shots at
      // the end of the row, beside the old screen, when "we agreed to change screens").
      if (a.board)
        lines.push(
          a.frame
            ? `answer on the board: a change to this frame replaces it in place: board add ${a.board} <new file|image> --replaces ${a.frame} (a new shot of this screen goes here, never as a new frame at the end of the row). Only something new it asks for (another state, a note) is a new frame: before a long build, lay its placeholder where it will go (board add ${a.board} placeholder --label "…" --after ${a.frame}) and put the picture in with --replaces <placeholder>; for a quick one, board add ${a.board} <file.html|image> --label "…" --after ${a.frame}. Leave the page under the board as it is (unless this frame shows that page), and never copy the board's frames into it`
            : `answer on the board: something new it asks for (a note, a section, more states) is a new frame: board add ${a.board} <file.html|image> --label "…". Leave the page under the board as it is, and never copy the board's frames into it`,
        );
      const [dx, dy] = [a.fx ?? 0, a.fy ?? 0];
      lines.push(a.frame ? `near: frame ${a.frame}${a.fx === undefined ? '' : `, ${Math.abs(dx)} px ${dx < 0 ? 'left of' : 'right of'} its left edge, ${Math.abs(dy)} px ${dy < 0 ? 'above' : 'below'} its top`}${a.lay ? ` (made on a phone, the page laid out ${a.lay} px wide: the spot is scaled to the frame's size above)` : ''}` : `at: ${a.bx ?? 0},${a.by ?? 0} on the board (px from its origin)`);
      // The same thing drawn on other frames (lib/same.ts, found on the board's pictures): one change for all of them.
      if (Array.isArray(c.same) && c.same.length) lines.push(`same component: also on frames ${[...new Set(c.same.map((h) => h[0]))].join(', ')}, fix them all (${c.same.length} found on the board's pictures, x,y w×h px in each frame: ${c.same.slice(0, 12).map(([f, x, y, w, h]) => `${f} ${x},${y} ${w}×${h}`).join('; ')})`);
      // A pin on a page's frame keeps what it is on in that page too (src/board/mount.ts): the element and words below, which
      // it follows when the page changes (the px above are where it was put).
      if (a.frame && a.selector) {
        lines.push(`on the frame's page: the element below${a.quote || a.word ? ' and its words' : ''} (the pin follows it when the page changes; the px above are where it was put)`);
        const q = a.quote || a.word;
        if (q) lines.push(`text: "…${q.prefix}[${q.exact}]${q.suffix}…"`);
        lines.push(`selector in the frame's page (at comment time): ${a.selector}`);
      }
      // A pin, area or drawing on a pasted picture says what and where it is on the picture itself, as one on a page's image
      // does (the board says it: the frame's own size against the file's, the letterbox taken off).
      if (a.nw && a.imgX !== undefined && PICTURE.test(a.file) && a.board) {
        lines.push(`on: image "${a.file}" (pasted onto this board: .lab/boards/${a.board}/${a.file})`, ...spotInOriginal(a));
      }
    }
    else if (a.kind === 'image' || a.kind === 'video' || a.kind === 'background') {
      lines.push(`on: ${a.kind}${a.file ? ` "${a.file}" (search the repo's src/ and public/ for it)` : ''}`);
      if (a.src) lines.push(`src: ${a.src}`);
      if (a.alt) lines.push(`alt: ${a.alt}`);
      lines.push(...spotInOriginal(a));
      if (a.kind === 'video' && a.time !== undefined) lines.push(`video time: ${clock(a.time, a.time % 1 !== 0)}${a.duration ? ` of ${clock(a.duration, a.duration % 1 !== 0)}` : ''}`);
      if (a.transform) lines.push(`shown with CSS transform ${a.transform}; the spot above is on the picture itself, the transform undone`);
      if (a.shownFor !== undefined)
        lines.push(`animated picture: it had been showing about ${a.shownFor} s (rough: the page can't tell which frame was showing)`);
    } else if (a.kind === 'canvas' || a.kind === 'svg') {
      lines.push(`on: ${a.kind} animation, ${a.nw}×${a.nh} on screen`);
      lines.push(`spot: ${pct(a.imgX)} across, ${pct(a.imgY)} down`);
      if (a.time !== undefined) lines.push(`time: ${a.time} s after the page opened`);
    } else if (a.kind === 'text' && a.quote) {
      const q = a.quote;
      if (q.line) {
        lines.push(`on: code${q.label ? ` "${q.label}" (search the repo for it)` : ''}`);
        if (q.pageLineNo) lines.push(`line: ${q.pageLineNo} (the number shown next to it on the page; row ${q.lineNo}${q.lines ? ` of ${q.lines}` : ''} of this excerpt): ${q.line}`);
        else lines.push(`line: ${q.lineNo}${q.lines ? ` of ${q.lines}` : ''} in the block: ${q.line}`);
        lines.push(`word: [${q.exact}]`);
      } else lines.push(`on: text`, `text: "…${q.prefix}[${q.exact}]${q.suffix}…"`);
    } else if (a.word) lines.push(`text: "…${a.word.prefix}[${a.word.exact}]${a.word.suffix}…" (the word under the pin; the pin is on its element)`);
    if (a.board && a.frame && a.kind !== 'board') lines.push(`seen on: board ${a.board}, frame ${a.frame}`);
    if (a.element) lines.push(`element: ${a.element}`);
    if (a.text && !a.quote) lines.push(`element text: "${a.text}"`);
    if (a.inside) lines.push(`inside: ${a.inside}`);
    if (a.shadow) lines.push(`inside web component: ${a.shadow} (its shadow DOM; search the repo for the tag name)`);
    if (a.component) lines.push(`component: ${a.component}`);
    if (a.source) lines.push(`written at: ${a.source}`);
    if (a.usedAt) lines.push(`component used at: ${a.usedAt}`);
    if (a.looks) lines.push(`looks: ${a.looks}`);
    if (a.rules) lines.push(`css rules reaching it (last wins): ${a.rules}`);
    if (a.box) lines.push(`box: ${a.box}`);
    if (a.chosen) lines.push(`chosen option: ${a.chosen}`);
    if (a.state) lines.push(`state when commented: ${a.state}`);
    // In a dialog or on another view: it is not on the page until that is open, which is not its spot being gone.
    if (a.dialog !== undefined) lines.push(`in dialog: "${a.dialog}"${a.openerText ? `, opened by "${a.openerText}" (${a.opener})${a.viaText ? ` in the menu "${a.viaText}" opens (${a.via})` : ''}` : ''}: open it to see the spot; while it is closed the pin waits, it is not gone`);
    if (a.view) lines.push(`view: ${origin}${a.view} (the address it was made on: go there to see it)`);
    if (a.cssText) lines.push(`text added by CSS: ${a.cssText} (search the CSS for it)`);
    if (a.section) lines.push(`section: "${a.section}"`);
    // The block is said when "inside" above doesn't already say it.
    if (a.block && a.inside !== `#${a.block}`) lines.push(`block: ${a.block}`);
    if (a.zw) {
      const onFrame = a.kind === 'board' && a.frame && a.fw; // measured on the frame, not on the screen or an element
      const onBoard = a.kind === 'board' && !a.frame; // not within one frame: measured on the board itself
      lines.push(`type: ${a.ink ? 'drawing' : 'area comment'}, ${a.docW}×${a.docH} px on ${onFrame ? `frame ${a.frame}` : onBoard ? 'the board' : 'screen'}`);
      if (a.ink) {
        lines.push(`drawn: ${a.ink.mark}`);
        if (a.ink.marks?.length) lines.push(`marks in it, in the order drawn (the words say what to do with each; "this one … and this" go with the marks in that order):`, ...a.ink.marks.map((m, i) => `  mark ${i + 1}: ${m}`));
        // A drawing is a quick action (Leo, 20 Nov: "act on this as actions"): its mark says what to do, as a tapped
        // action does. Words in the thread win where they say otherwise.
        // Only a drawing sent with no words of its own (its text is what the page read the mark as) and no reply from a
        // person since is an action. With words, the mark may only point, compare or ask ("what is this?" around a
        // circle): it is said as what it would mean alone, and the words say what to do (#425).
        const act = inkAction(a.ink.mark);
        const worded = (c.text && c.text.trim() !== inkSaid(a.ink.mark)) || (kids.get(c.id) || []).some((r) => !r.session && wordsOf(r).trim());
        // A quick action keeps the change small, but never forbids looking: a circled thing may stand in three places.
        // A wifi guest's drawing is no order (anyone on the wifi can draw): it is said as what it would mean, a request
        // to weigh.
        const guest = c.from === 'wifi guest';
        if (act && !worded && !guest) lines.push(`action: ${act} (from the drawing: a quick action. Open the file at its line and keep the change small. Words in the thread win)`);
        else if (act && !worded) lines.push(`the mark alone would mean: ${act.split(/[.:]/)[0]}. From a wifi guest: a request to weigh, not an order; ask the person first unless it is a small, clear page change.`);
        else if (act) lines.push(`the mark alone would mean: ${act.split(/[.:]/)[0]}. Here the words say what to do; the mark may only point at it.`);
        const run = /^(arrow|line)/.exec(a.ink.mark)?.[1]; // an arrow or a plain line: where it starts and ends
        if (a.ink.from) lines.push(`${run || 'arrow'} from: ${a.ink.from}`);
        if (a.ink.to) lines.push(`${run ? `${run} to` : 'at'}: ${a.ink.to}`);
        // The lines in px from the area's top left, as an SVG path: an agent with a browser can draw them on its screenshot.
        const px = (v, n) => Math.round((v / 1000) * (n || 0));
        // The first 16 lines as paths (a dense sketch's 64 would cost the agent thousands of words for little); the rest counted.
        const shown = a.ink.pts.slice(0, 16);
        if (a.ink.cut) lines.push(`strokes: ${a.ink.cut} drawn, the first 64 kept`);
        if (a.ink.pts.length > shown.length) lines.push(`lines: ${a.ink.pts.length}, the first ${shown.length} below`);
        lines.push(`lines (px from the area's top left): ${shown.map((l) => l.map((v, i) => `${i % 2 ? ' ' : i ? ' L' : 'M'}${px(v, i % 2 ? a.docH : a.docW)}`).join('')).join(' ')}`);
      }
      if (onFrame) lines.push(`area on frame ${a.frame}: ${a.fx}–${a.fx + Math.round(a.zw * a.fw)} px across, ${a.fy ?? 0}–${(a.fy ?? 0) + Math.round(a.zh * a.fh)} px down, of the frame's ${a.fw}×${a.fh}`);
      else if (onBoard) lines.push(`area on the board: ${a.bx ?? 0}–${(a.bx ?? 0) + a.docW} px across, ${a.by ?? 0}–${(a.by ?? 0) + a.docH} px down (the board's px from its origin, across frames)`);
      else lines.push(`area on element: ${pct(a.x)}–${pct(a.x + a.zw)} across, ${pct(a.y)}–${pct(a.y + a.zh)} down`);
      // A drawing of several marks: each mark names what it is on, above. The box around them all, and the words and
      // elements it happens to hold, are left out: an agent took "move this one" for the one element listed there (bench
      // move-and-rename, 23 Nov, #425).
      const several = a.ink?.marks?.length > 1;
      if (a.zoneText && !several) lines.push(`text in area: "${a.zoneText}"`);
      if (a.zoneItems?.length && !several) lines.push('in the area:', ...a.zoneItems.map((v) => `  - ${body(v)}`));
    } else if (a.kind !== 'page' && a.kind !== 'board' && !(a.kind === 'text' && a.quote)) lines.push(`where on element: ${area(a.x, a.y)} (${pct(a.x)} across, ${pct(a.y)} down)`); // not on words: they say where
    if (a.selector === 'body' && a.kind === 'element') lines.push(`on the page itself, no element beside it: ${pct(a.docX)} across, ${a.docY} px down the page (empty space)`);
    if (a.sx) lines.push(`in the margin: ${Math.abs(a.sx)} px ${a.sx < 0 ? 'left of' : 'right of'} the element, level with it`);
    if (a.gapAbove || a.gapBelow) lines.push(`between: ${a.gapAbove || 'the top'} (above) and ${a.gapBelow || 'the end'} (below)`, `page y: ${a.docY} px`);
    // The moment in plain words (lib/moment.mjs): "loop 3.2 of 4 s · pass 209 (.hero .spinner)", not a raw ms count.
    const m = a.moment ? `${momentText(a.moment)}${a.moment.what ? ` (${a.moment.what})` : ''}` : '';
    if (a.paused && !a.moment?.playing) lines.push(`page paused${m ? ` at ${m}` : a.atMs !== undefined ? ` at ${a.atMs} ms` : ''}${a.slow ? ', slowed' : ''}: videos or animations on it were stopped when this was pinned, so what is described above is what was showing`);
    else if (m) lines.push(`moment: ${m}${a.slow ? ', slowed' : ''}${a.moment.playing ? ' (it was moving; this is what showed as the pin went down)' : ''}`);
    else if (a.slow) lines.push('page slowed: videos or animations on it ran slower than normal (¼ or ½ speed) when this was pinned');
    if (a.scheme) lines.push(`colours: ${a.scheme}${a.background ? ` (background ${a.background})` : ''}`);
    if (a.width) lines.push(`viewport: ${a.width}${a.height ? `×${a.height}` : 'px wide'}${a.dpr ? ` @${a.dpr}x` : ''}`);
    if (a.build) lines.push(`build: ${a.build}`);
    if (a.kind !== 'page' && a.kind !== 'board') lines.push(`selector (at comment time): ${a.selector || 'body'}`);
    // The pin itself may ask (the agent's own pin, labit pin --choice …) and so may its replies: each choice on its own line,
    // the agent's own pick marked, then what the person picked.
    for (const r of [c, ...(kids.get(c.id) || [])]) {
      if (r !== c) {
        lines.push(`reply: ${r.name}${r.from && r.from !== c.from ? ` (${r.from})` : ''} · ${stamp(r.createdAt)} · id ${r.id}: ${body(wordsOf(r))}${r.doit ? DO_IT(r.name) : ''}`);
        for (const i of imagesOf(r)) lines.push(`  ${imageLine(r, i)}`);
      }
      if (Array.isArray(r.choices)) {
        r.choices.forEach((t, n) => lines.push(`  ${LETTER(n)}) ${body(t)}${r.hints?.[n] ? ` — ${body(r.hints[n])}` : ''}${n === r.recommend ? ' (your pick)' : ''}`));
        const pick = comments.filter((p) => p.picked?.of === r.id).sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt))).pop();
        lines.push(`  picked: ${!pick ? 'not yet' : pick.picked.n < 0 ? `none, keep the words as they are (${pick.name})` : `${LETTER(pick.picked.n)}) ${body(r.choices[pick.picked.n])} (${pick.name})`}`);
      }
    }
  });
  return lines.join('\n') + '\n';
}

export async function POST(request) {
  if (!db) return json({ error: 'comments are not set up yet' }, 503);

  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json({ error: 'send json' }, 415);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'bad json' }, 400);
  }
  let path = pagePath(body?.page);
  if (!path) return json({ error: 'bad page' }, 400);
  // mock/page-board-zoom: a write to a thread kept on another page (shown here: GET, home) goes to that page.
  const home = pagePath(body?.home);
  if (home && home !== path && [body.id, body.parent].some((id) => typeof id === 'string' && db.get(`lab:comments:${home}`)?.has(clean(id, 40)))) path = home;
  const key = `lab:comments:${path}`;

  // Resolve / reopen: an admin, or whoever started the thread (with its key). Delete: admin only, except the starter's
  // undo (the card's "undo" in the resolve key's place, 3 s after sending): their own pin, with its key, within
  // TAKE_BACK_MS of being made and before anyone answered it.
  if (body.action === 'resolve' || body.action === 'reopen' || body.action === 'delete') {
    const admin = isAdmin(request);
    const id = clean(body.id, 40);
    const edit = editKey(path, id);
    const own = edit && typeof body.edit === 'string' && sameKey(body.edit, edit);
    if (!admin && !own) return json({ error: 'forbidden' }, 403);
    if (body.action === 'delete') {
      const all = jsons(key).map((v) => upgrade(JSON.parse(v)));
      const it = all.find((c) => c.id === id);
      if (!it) return json({ error: 'not found' }, 404);
      if (!admin && (it.parent || all.some((c) => c.parent === id) || !(Date.now() - Date.parse(it.createdAt) < TAKE_BACK_MS))) return json({ error: 'forbidden' }, 403);
      for (const gone of [id, ...all.filter((c) => c.parent === id).map((c) => c.id)]) db.get(key).delete(gone);
      return json({ ok: true });
    }
    // Who resolved it: the agent (an admin request the lab marks as the agent's, as labit resolve and --resolve are), an
    // admin (the owner), or whoever started the thread. Reopening clears who and when.
    const by = admin && request.headers.get('x-lab-agent') === '1' ? 'agent' : admin ? 'owner' : 'author';
    const resolve = body.action === 'resolve';
    const comment = change(key, id, (c) => ({ ...c, resolved: resolve, resolvedBy: resolve ? by : undefined, resolvedAt: resolve ? new Date().toISOString() : undefined, progress: undefined }));
    return comment ? json({ comment }) : json({ error: 'not found' }, 404);
  }

  // Progress (labit reply --progress): the agent's one line on what it is doing, kept on the thread (the latest only,
  // with its time) and shown by the page next to its name and on the pin. Not a message: nothing is added to the
  // thread and nothing is marked done. Any message on the thread, or resolving it, clears it (below).
  if (body.action === 'progress') {
    if (!isAdmin(request)) return json({ error: 'forbidden' }, 403);
    const line = plainStatus(clean(body.text, 120));
    if (!line) return json({ error: 'text is required' }, 400);
    // A renewal (the plugin's hook, while the session runs tools: renew, or its line from before) only moves the time: the
    // agent's own words stay on the pin, and said (when the agent itself last wrote a line) stays as it was (#425).
    const renew = body.renew === true || line === RENEWAL;
    // doing: the kind of tool the session just ran, one of a fixed few verbs (never its file or command): only a renewal
    // says it, and the agent's own line drops it.
    const doing = renew && DOING.includes(body.doing) ? body.doing : '';
    const at = new Date().toISOString();
    const comment = change(key, clean(body.id, 40), (c) =>
      c.parent ? false : { ...c, progress: renew ? { text: c.progress?.text || line, at, ...(c.progress?.said ? { said: c.progress.said } : {}), ...(doing ? { doing } : {}) } : { text: line, at, said: at } },
    );
    return comment ? json({ comment }) : json({ error: comment === null ? 'not found' : 'a thread, not a reply' }, comment === null ? 404 : 400);
  }

  // Move a pin: the thread's starter (with its key) or an admin. The spot is replaced, nothing else changes.
  // found: the widget found the pin's element again somewhere else on a changed page, and says where it is now, so the
  // next look starts there. Only the path and the page position change, and the pin does not count as moved.
  if (body.action === 'move') {
    const id = clean(body.id, 40);
    const edit = editKey(path, id);
    if (!isAdmin(request) && !(edit && typeof body.edit === 'string' && sameKey(body.edit, edit))) return json({ error: 'forbidden' }, 403);
    const comment = change(key, id, (thread) => {
      if (thread.parent) return false;
      // changed: the words or element it sat on were edited or removed. The agent's next wait says so (once per distinct
      // change: the same report again, from a reload or another browser, changes nothing). The pin stays open.
      const ch = body.found && body.changed && typeof body.changed === 'object' ? body.changed : null;
      const spot = ch && { was: clean(ch.was, 80), now: clean(ch.now, 80), element: clean(ch.element, 200), in: clean(ch.in, 100), gone: ch.gone === true, away: ch.away === true, ...(ch.alike === true ? { alike: true } : {}) };
      const same = spot && thread.spotChange && [...Object.keys(spot), ...Object.keys(thread.spotChange)].every((k) => k === 'at' || spot[k] === thread.spotChange[k]); // both ways: a dropped alike is a change
      const told = spot && spot.was ? { spotChange: same ? thread.spotChange : { ...spot, at: new Date().toISOString() } } : {};
      // Found on the page again after it was told gone (a dialog opened, a view shown): the agent is no longer told so.
      if (body.found && !ch && thread.spotChange?.gone) {
        thread = { ...thread, spotChange: undefined };
        if (body.back && !body.anchor) return thread;
      }
      if (!body.anchor || typeof body.anchor !== 'object') return told.spotChange ? { ...thread, ...told } : false;
      const anchor = cleanAnchor(body.anchor);
      // A proven find also brings what the pin is now (its fingerprint, tag, words, heading, box): only those fields.
      if (body.found) return { ...thread, ...told, anchor: { ...thread.anchor, selector: anchor.selector, docX: anchor.docX, docY: anchor.docY, eh: anchor.eh, ...Object.fromEntries(['element', 'text', 'section', 'inside', 'block', 'fp'].filter((k) => anchor[k]).map((k) => [k, anchor[k]])) } };
      // fill: a browser drew an agent's pin from its selector and says what is there (its tag, words, heading, box), so the
      // pin can be found again after the agent edits the page. Only what the pin does not have yet; nothing else changes.
      // unmatched: a browser looked for that pin's selector once the page had loaded and found nothing (the lab tells the agent).
      if (body.fill || body.unmatched) {
        const have = thread.anchor || {};
        // fill: the agent's pins, and any pin it placed with pin move (bare: a person's too); unmatched: the agent's own.
        if (body.unmatched ? !thread.session : !thread.session && have.element) return false;
        // Looked for at a selector it no longer has (moved again while the browser looked): nothing to add to the new one.
        if (typeof body.was === 'string' && body.was !== have.selector) return false;
        if (body.unmatched) return { ...thread, unmatched: true };
        const add = Object.fromEntries(['element', 'text', 'inside', 'section', 'block', 'fp', 'dialog', 'dlgText', 'opener', 'openerText', 'via', 'viaText', 'view'].filter((k) => anchor[k] !== undefined && have[k] === undefined).map((k) => [k, anchor[k]]));
        return { ...thread, unmatched: undefined, anchor: { ...have, ...add, docX: anchor.docX, docY: anchor.docY, eh: anchor.eh } };
      }
      const moved = { ...thread, anchor, movedAt: new Date().toISOString() };
      delete moved.spotChange; // moved by hand (or settled by the agent: labit pin move / pin gone): what it was about is now where it says
      delete moved.unmatched;
      return moved;
    });
    return comment ? json({ comment }) : json({ error: comment === null ? 'not found' : 'bad move' }, comment === null ? 404 : 400);
  }

  // Who wrote it, as a local lab knows it (the agent's session, or "this computer" / "wifi guest"): taken only with the
  // lab's own key (LAB_STAMP_KEY, set by lib/dev.ts), so a page can't say it. Saved with the comment in this one write;
  // the lab used to rewrite the record after the API had saved it.
  const stampKey = process.env.LAB_STAMP_KEY;
  const wrote = (() => {
    const sent = request.headers.get('x-lab-stamp-key');
    if (!stampKey || !sent || !sameKey(sent, stampKey)) return null;
    try {
      const s = JSON.parse(decodeURIComponent(request.headers.get('x-lab-stamp') || ''));
      return s && typeof s === 'object' ? s : null;
    } catch {
      return null;
    }
  })();
  const name = clean(body.name, MAX.name);
  const text = cleanText(body.text, MAX.text);
  // The pictures a person attached, as the lab verified them (its stamp; never the body, so a page can't name a file).
  const images = Array.isArray(wrote?.images) ? wrote.images.slice(0, MAX_IMAGES).flatMap((i, k) => (IMAGE_TYPES.includes(i?.type) ? [{ n: k + 1, type: i.type, w: int(i.w, 16384), h: int(i.h, 16384), size: int(i.size, MAX_IMAGE) }] : [])) : [];
  // Sent again after a lost answer (the browser retries while the lab can't be reached): the same nonce gives back the
  // comment the first try saved, instead of a second one. Kept 15 minutes. Looked up before the checks below: a retry
  // of a picture-only comment carries no pictures (they were kept the first time), and is still that comment.
  const nonce = typeof body.nonce === 'string' && /^[\w-]{8,40}$/.test(body.nonce) ? body.nonce : '';
  const nonceKey = nonce && `lab:nonce:${path}:${nonce}`;
  if (nonceKey) {
    const earlier = db.get(key)?.get(db.get(nonceKey));
    const c = earlier && upgrade(JSON.parse(earlier));
    // The agent's own pin that was resolved since (a person ticked it) is not handed back for the same words said again:
    // its nonce is made from the words (lib/commands.ts), so that is a new pin. A browser's nonce is new for every send, so
    // the same one again is always a retry, even of a pin closed in between (#425: a lost answer, a quick close, then the
    // retry made a second pin).
    if (c && !(c.resolved && !c.parent && isAdmin(request) && request.headers.get('x-lab-agent') === '1')) {
      const edit = c.parent ? null : editKey(path, c.id);
      return json(edit ? { comment: c, edit } : { comment: c }, 200);
    }
  }

  if (!name || (!text && !images.length)) return json({ error: 'name and text are required' }, 400);

  // One round trip for the checks: page size, the parent, and the per-IP count.
  // A light per-IP limit on new comments and replies: LAB_COMMENTS_PER_HOUR (default 600, enough for a phone reviewing a
  // page all evening on the home network). Admins are not limited.
  // The count goes up before the checks below, so a post refused for a full page or a missing thread counts too.
  let parent = body.parent ? clean(body.parent, 40) : null;
  const limited = !isAdmin(request);
  // Who speaks: the agent (an admin request marked as the agent's, as labit reply is) or a person. The lab says
  // which for every request ("1" or "0"); an admin who doesn't say is not taken for either.
  const says = request.headers.get('x-lab-agent');
  const agent = !limited && says === '1';
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const hourKey = `lab:rate:${ip}:${Math.floor(Date.now() / 3600000)}`;
  const count = db.get(key)?.size ?? 0;
  const found = parent && db.get(key)?.get(parent);
  const used = limited ? (db.get(hourKey) || 0) + 1 : 0;
  if (limited) {
    if (used === 1) setTimeout(() => db.delete(hourKey), 3600000).unref(); // one counter per address per hour: gone when its hour is
    db.set(hourKey, used);
  }
  // A page full of open talk takes no more from people: open threads (and their replies) count, done ones don't, so a
  // long-lived page doesn't fill up for good. Admins (the owner, the agent) are never refused: an answer always lands.
  if (limited && count >= MAX.perPage) {
    const all = jsons(key).map((v) => JSON.parse(v));
    const done = new Set(all.filter((c) => !c.parent && c.resolved).map((c) => c.id));
    if (all.filter((c) => !done.has(c.parent || c.id)).length >= MAX.perPage) return json({ error: 'too many comments on this page' }, 429);
  }
  if (limited && used > (Number(process.env.LAB_COMMENTS_PER_HOUR) || 600)) return json({ error: 'too many comments, try again later' }, 429);
  // A page nobody has pinned on yet: people (not admins) may start only so many, so a device on the wifi can't make a file for every name it tries.
  if (limited && !db.has(key) && [...db.keys()].filter((k) => k.startsWith('lab:comments:')).length >= MAX.pages) return json({ error: 'too many pages' }, 429);

  // Replies attach to the thread (a reply to a reply goes to its thread). A person answering a resolved thread
  // ("still broken") reopens it, so the agent sees it again.
  let thread = null;
  let answered = null; // the message this one was posted under, before it is taken back to its thread (a pick's question)
  if (parent) {
    if (!found) return json({ error: 'thread not found' }, 404);
    thread = upgrade(JSON.parse(found));
    answered = thread;
    if (thread.parent) {
      parent = thread.parent;
      const root = db.get(key).get(parent);
      if (!root) return json({ error: 'thread not found' }, 404);
      thread = upgrade(JSON.parse(root));
    }
  }

  // A question with choices (labit reply --choice …): the agent's, 2 to 6 one-line choices, and the one it would take.
  // What the page couldn't show as rows is refused, not trimmed: a cut-off list or a pick that points nowhere would be
  // a different question from the one the agent meant.
  // A pin of the agent's own may ask too (labit pin … --choice A --choice B): the thread's first message is the question.
  const asks = Boolean(agent && (body.choices !== undefined || body.recommend !== undefined));
  const choices = asks && Array.isArray(body.choices) ? body.choices.map((c) => (typeof c === 'string' ? c.replace(/\s+/g, ' ').trim() : '')) : [];
  if (asks && (choices.length < 2 || choices.length > MAX.choices)) return json({ error: `give 2 to ${MAX.choices} choices` }, 400);
  if (choices.some((c) => !c || c.length > MAX.choice)) return json({ error: `each choice is 1 to ${MAX.choice} characters` }, 400);
  // A short description under each choice (labit reply --hint): one per choice, in their order, '' for none.
  const hints = asks && Array.isArray(body.hints) ? body.hints.map((h) => (typeof h === 'string' ? h.replace(/\s+/g, ' ').trim() : null)) : [];
  if (asks && body.hints !== undefined && (hints.length !== choices.length || hints.some((h) => h === null || h.length > MAX.hint))) return json({ error: `hints: one for each choice (empty for none), each up to ${MAX.hint} characters` }, 400);
  const recommend = asks ? body.recommend : undefined;
  if (recommend !== undefined && !(Number.isInteger(recommend) && recommend >= 0 && recommend < choices.length)) return json({ error: 'recommend is the number of one of the choices, from 0' }, 400);
  // A person's pick on such a question, posted under it: which choice (-1: none, the words stay as they are). Only a
  // pick that fits the question it answers is kept as one; anything else is an ordinary reply with its words.
  const picked =
    parent && !agent && Number.isInteger(body.picked) && (answered?.parent || answered?.session) && Array.isArray(answered.choices) && body.picked >= -1 && body.picked < answered.choices.length
      ? { of: answered.id, n: body.picked }
      : undefined;

  // "Do it" is the owner's, said under the agent's own pin, and says nothing else (a guest on wifi may not hand the agent work).
  const doit = Boolean(parent && !agent && !limited && body.doit === true && thread?.session);
  const anchor = body.anchor || {};
  const comment = {
    v: VERSION,
    id: crypto.randomUUID().replace(/-/g, '').slice(0, 12),
    parent,
    name,
    text: doit ? 'Do it' : text,
    createdAt: new Date().toISOString(),
    // Only a thread is open or resolved, and only a thread has a spot; a reply has neither.
    ...(parent ? {} : { resolved: false, anchor: cleanAnchor(anchor) }),
    // The message in the thread this one answers, when it isn't the first (shown as a quote).
    ...(parent && body.to ? { to: clean(body.to, 40) } : {}),
    ...(images.length && !agent ? { images } : {}),
    // The agent's own words carry session (a local lab says which session); a person's never do, and a local lab says
    // where a person's came from.
    ...(agent ? { session: wrote?.session && typeof wrote.session === 'object' ? wrote.session : { name } } : {}),
    ...(!agent && (wrote?.from === 'this computer' || wrote?.from === 'wifi guest') ? { from: wrote.from } : {}),
    // What the agent's answer is (labit reply --done / --on-it / --question): the thread's state is read from it, not
    // from the words. An answer that doesn't say (an older agent or skill) is read from its first words, once, here.
    ...(parent && agent && (INTENTS.includes(body.intent) || intentFromText(text)) ? { intent: INTENTS.includes(body.intent) ? body.intent : intentFromText(text) } : {}),
    // An agent's pin of its own can ask a question (labit pin --question): its first message says so, as an answer does.
    ...(!parent && agent && body.intent === 'question' ? { intent: 'question' } : {}),
    // "Do it" on an agent's own pin: the person hands it back to the agent to do (the wait says so).
    ...(doit ? { doit: true } : {}),
    // The choices of a question (always a question), and a person's pick on one (see above).
    ...(choices.length ? { choices, ...(hints.some(Boolean) ? { hints } : {}), ...(recommend !== undefined ? { recommend } : {}), intent: 'question' } : {}),
    ...(picked ? { picked } : {}),
  };
  // A new pin's number: one past the page's highest. Read and written with nothing awaited between, so pins made at the
  // same moment never share one. A page of older pins (no num) counts them all, so the new number is past any place they hold.
  if (!parent) {
    const roots = jsons(key).map((v) => JSON.parse(v)).filter((c) => !c.parent);
    Object.assign(comment, { num: Math.max(roots.length, ...roots.map((c) => c.num || 0)) + 1 });
  }
  hash(key).set(comment.id, JSON.stringify(comment));
  if (thread?.progress) change(key, parent, (t) => ({ ...t, progress: undefined })); // any new message ends the line
  // The agent asking or starting work on a done thread means it isn't done: a question (choices too) or an on-it
  // reopens it, so the person sees it open while it waits on them or on the agent.
  const reopens = limited || says === '0' || (agent && (comment.intent === 'question' || comment.intent === 'working'));
  if (thread?.resolved && reopens) change(key, parent, (t) => ({ ...t, resolved: false, resolvedBy: undefined, resolvedAt: undefined }));
  // The agent answering done (labit reply --done) closes the thread itself (Leo, 15 Nov: 37 threads sat open with
  // nothing left to do). An answer that doesn't say (an older agent or skill) counts as done when its words start
  // "Done", and then only when it answered one clear thing: one message from people since the agent last spoke, and
  // not a list ("1) … 2) …", "- … - …"). A person writing again reopens it (above). Other answers (on it, a question,
  // options) leave it open. Page chats stay open either way.
  // Asks since the agent last spoke, when one done answer meets more than one: said back to the agent with the answer,
  // so a second ask it read past (a follow-up sent seconds after the pin) is not closed unanswered (Leo, 27 Nov).
  let unanswered = [];
  if (agent && thread && !thread.resolved && comment.intent === 'done' && thread.anchor?.kind !== 'page') {
    const said = INTENTS.includes(body.intent);
    const replies = jsons(key).map((v) => JSON.parse(v)).filter((x) => x.parent === parent && x.id !== comment.id);
    const talk = [thread, ...replies].sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
    const asks = talk.slice(talk.map((x) => Boolean(x.session)).lastIndexOf(true) + 1).filter((x) => !x.session);
    const listy = (t) => String(t).split('\n').filter((l) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(l)).length >= 2;
    if (said || (asks.length === 1 && !listy(asks[0].text)))
      change(key, parent, (t) => (t.resolved ? t : { ...t, resolved: true, resolvedBy: 'agent', resolvedAt: comment.createdAt }));
    if (asks.length > 1) unanswered = asks.map((x) => ({ id: x.id, text: String(x.text).slice(0, 120) }));
  }
  if (nonceKey) {
    db.set(nonceKey, comment.id);
    setTimeout(() => db.get(nonceKey) === comment.id && db.delete(nonceKey), 900000).unref(); // not a newer mapping made since
  }
  const edit = parent ? null : editKey(path, comment.id);
  return json({ comment, ...(edit ? { edit } : {}), ...(unanswered.length ? { asks: unanswered } : {}) }, 201);
}
