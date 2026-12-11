// Boards: a board is a set of frames, each a lab page at a device size. It lives in .lab/boards/<name>.json
// and owns no page content. Variants are copies of a page in .lab/boards/<name>/<frame>.html, served by the lab at
// /_lab/board/<name>/<frame>. The lab places frames; callers only give an order.
import fs from 'node:fs';
import path from 'node:path';
import { putAside, writeAtomic } from './files.ts';
import { boardScale, IMAGE_FILE, imageInfo } from './images.mjs';

export type Frame = { id: string; src: string; kind?: 'image'; building?: string; for?: string; option?: number; picked?: number[]; options?: Opt[]; file?: string; video?: string; sync?: string; iw?: number; ih?: number; guest?: boolean; w: number; h: number; x?: number; y?: number; label?: string; variantOf?: string; state?: 'live' | 'picked' | 'archived'; auto?: boolean } & Big;
/** A frame on a big board (an app's screens, in rows): its row, its status (none: the app as it is today; pick: waits for
 *  someone to pick; built: done on a branch, not shipped) and the pictures it had before (versions, oldest first, each a
 *  file <id>-<n>.<ext> beside its own). */
export type Big = { row?: string; status?: 'pick' | 'built'; branch?: string; versions?: Version[] };
/** One of a proposal's options, read from its page's first numbered list (optionsIn): its title (its bold words, or all of
 *  it), the rest as its description, and whether its words say it is recommended. */
export type Opt = { t: string; d?: string; r?: true };
export type Version = { file: string; at: string; label?: string; iw?: number; ih?: number };
export type Board = { v: 1; name: string; rev: number; title?: string; of?: string; rows?: string[]; frames: Frame[] }; // rows: the names of its rows, top to bottom (a phone shows them over each row)

// (the commands: lib/boardact.ts)
export const NAME = /^[a-z0-9][a-z0-9_-]{0,79}$/;
export const FRAME = /^[a-z][a-z0-9]{0,5}$/;
export const SIZES: Record<number, number> = { 390: 844, 820: 1180, 1280: 800, 1440: 900 }; // phone, tablet, laptop, desktop
const GAP = 80;
export const VIDEO_FILE = /^[a-z0-9-]{1,24}\.(mp4|webm)$/;
const SYNC = /^[a-z0-9_-]{1,24}$/;
const ROW = 4800;
export const MAX_VERSIONS = 20; // a frame's old pictures kept

/** The name of the board of a page: /a/b is a--b, / is index. The file also says `of`, so the name is never read back.
 *  A page whose own path has -- in it (/a--b) gets a short hash of it after, so it never shares /a/b's board. */
export const nameOf = (page: string) => {
  const p = page.replace(/^\/+|\/+$/g, '');
  if (!p.includes('--')) return p.replace(/\//g, '--').slice(0, 80) || 'index';
  let h = 5381;
  for (const c of p) h = (h * 33 + c.codePointAt(0)!) >>> 0;
  return `${p.replace(/\//g, '--').slice(0, 73)}-${h.toString(36).padStart(6, '0').slice(-6)}`;
};
/** The height a width gets: its preset, else the nearest one's. */
export const heightFor = (w: number) => SIZES[w] ?? (w <= 500 ? 844 : w <= 1000 ? 1180 : w <= 1360 ? 800 : 900);
const idOf = (n: number) => (n < 26 ? String.fromCharCode(97 + n) : `z${n - 24}`);
/** The next free frame id (a, b, … z, z2, …), skipping any `taken` one too. */
export const nextId = (frames: Frame[], taken?: (id: string) => boolean) => {
  for (let n = frames.length; ; n++) if (!frames.some((f) => f.id === idOf(n)) && !taken?.(idOf(n))) return idOf(n);
};
/** A proposal's options: the items of its page's first numbered list (<ol>), in order (Leo, 10 Dec: proposals are pages,
 *  as everything else on a board, "remove it redo things"). Plain markup only: a list in a comment or a script is none. */
export function optionsIn(html: string): Opt[] {
  const clean = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  const start = /<ol\b[^>]*>/i.exec(clean);
  if (!start) return [];
  const items: string[] = [];
  const tag = /<(\/?)(ol|ul|li)\b[^>]*>/gi;
  tag.lastIndex = start.index + start[0].length;
  let depth = 0;
  let at = -1;
  let end = clean.length;
  // (an item ends at its </li>, at the next item's <li> (HTML lets </li> go unsaid), or at the list's own </ol>)
  const close = (to: number) => {
    if (at >= 0) items.push(clean.slice(at, to));
    at = -1;
  };
  for (let m = tag.exec(clean); m; m = tag.exec(clean)) {
    const [shut, name] = [m[1] === '/', m[2].toLowerCase()];
    if (name !== 'li') depth += shut ? -1 : 1;
    if (depth < 0) {
      end = m.index;
      break;
    }
    if (depth || name !== 'li') continue;
    close(m.index);
    if (!shut) at = m.index + m[0].length;
  }
  close(end);
  const words = (h: string) => one(h.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&'), 400);
  const unrec = (t: string) => t.replace(/\s*\(?\brecommended\b[^).]*\)?\.?/i, '').replace(/\s+([.,;:])/g, '$1').trim();
  return items.slice(0, 20).map((item) => {
    const h = item.replace(/<(ul|ol)\b[\s\S]*?<\/\1\s*>/gi, ' '); // (a list inside an option is its detail, not its words)
    const bold = /^\s*(?:<p\b[^>]*>\s*)?<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>([\s\S]*)$/i.exec(h);
    const all = words(h);
    const [t, d] = bold ? [words(bold[2]), words(bold[3]).replace(/^[\s:.\u2013\u2014-]+/, '')] : [all, ''];
    const o: Opt = { t: one(unrec(t).replace(/[.:]$/, ''), 120) || one(all, 120) };
    if (unrec(d)) o.d = one(unrec(d), 300);
    if (/\brecommended\b/i.test(all)) o.r = true;
    return o;
  });
}
const optsSeen = new Map<string, { at: number; opts: Opt[] }>();
/** A proposal's options: a frame joined to a screen (--for) that is a page, read from that page's file (a copy in the board's
 *  folder, or a page of the lab: fileOf), again only once the file changed. */
export function optionsOf(root: string, b: Board, f: Frame, fileOf?: (page: string) => string | null | undefined): Opt[] {
  if (!f.for || f.kind || f.option) return [];
  const own = `/_lab/board/${b.name}/`;
  const rel = f.src.startsWith(own) ? frameFile(root, b.name, f.src.slice(own.length)) : fileOf?.(f.src);
  if (!rel) return [];
  const file = path.isAbsolute(rel) ? rel : path.join(root, rel);
  try {
    const at = fs.statSync(file).mtimeMs;
    const had = optsSeen.get(file);
    if (had?.at === at) return had.opts;
    const opts = optionsIn(fs.readFileSync(file, 'utf8'));
    optsSeen.set(file, { at, opts });
    return opts;
  } catch {
    return [];
  }
}
export const one = (t: unknown, max: number) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const px = (v: unknown, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(Math.max(Math.round(v as number), lo), hi) : undefined);
/** A picture's frame about w wide for a picture iw × ih: its sides held to 200..4000 together, so the frame keeps the
 *  picture's shape (each side held alone, a picture drawn 140 px tall had a frame 200 tall, bands over and under it; Leo,
 *  11 Dec: "frames bigger than images"). Only a picture longer than 20:1 can't keep it. */
export const shapeOf = (w: number, iw: number, ih: number) => {
  let [W, H] = [w, (w * ih) / iw];
  const lo = Math.min(W, H);
  if (lo < 200) [W, H] = [(W * 200) / lo, (H * 200) / lo];
  const hi = Math.max(W, H);
  if (hi > 4000) [W, H] = [(W * 4000) / hi, (H * 4000) / hi];
  return { w: px(W, 200, 4000)!, h: px(H, 200, 4000)! };
};

/** A page on this lab: a path, never another origin. */
export const labPath = (s: unknown) => typeof s === 'string' && s.length <= 300 && /^\/(?!\/)[^\\\s<>"']*$/.test(s) && !/(^|\/)\.\.?(\/|$)/.test(s);

/** The board a request describes, or the reason it is refused. `was` is the stored one: no frame may go. */
export function check(raw: any, name: string, was?: Board | null): Board | string {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.frames)) return 'a board is {"v":1,"frames":[…]}';
  const frames: Frame[] = [];
  for (const f of raw.frames) {
    if (!f || typeof f.id !== 'string' || !FRAME.test(f.id) || frames.some((g) => g.id === f.id)) return `frame ids are lowercase letters and digits, each once (got ${JSON.stringify(f?.id)})`;
    if (!labPath(f.src)) return `frame ${f.id}: src is a path on this lab, like /pricing (got ${String(JSON.stringify(f.src)).slice(0, 60)})`;
    if (f.src.startsWith('/_lab/') && !f.src.startsWith(`/_lab/board/${name}/`)) return `frame ${f.id}: src may only be a page or one of this board's own variants`;
    const image = f.kind === 'image';
    if (image && (f.src !== `/_lab/board/${name}/${f.id}` || typeof f.file !== 'string' || !IMAGE_FILE.test(f.file) || f.file.split('.')[0] !== f.id)) return `frame ${f.id}: an image frame is its own file <id>.<ext>`;
    const w = px(f.w, 200, 4000) ?? 1280;
    const out: Frame = { id: f.id, src: f.src, w, h: px(f.h, 200, 4000) ?? heightFor(w) };
    // A proposal: a page joined to the screen it changes (drawn beside it), and the options set on it (its numbered items, from 1).
    const page = f.kind !== 'image';
    if (page && typeof f.for === 'string' && FRAME.test(f.for)) out.for = f.for;
    if (page && out.for && Array.isArray(f.picked)) {
      const ns = [...new Set(f.picked.filter((n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 99))].sort((p: any, q: any) => p - q).slice(0, 20) as number[];
      if (ns.length) out.picked = ns;
    }
    // A mock of one of a proposal's options: laid beside it in that option's column (layOptions), or, not laid yet, kept off
    // the board and shown as the option is hovered.
    if (image && typeof f.for === 'string' && FRAME.test(f.for) && Number.isInteger(f.option) && f.option >= 1 && f.option <= 99) Object.assign(out, { for: f.for, option: f.option });
    if (image) Object.assign(out, { kind: 'image', file: f.file, iw: px(f.iw, 1, 16384), ih: px(f.ih, 1, 16384), ...(f.guest === true ? { guest: true } : {}) });
    if (image && out.iw && out.ih) Object.assign(out, shapeOf(out.w, out.iw, out.ih));
    // A video frame is a picture frame (its poster) with the video beside it, <id>.mp4 or .webm; frames of one sync group play together.
    if (image && typeof f.video === 'string' && VIDEO_FILE.test(f.video) && f.video.split('.')[0] === f.id) Object.assign(out, { video: f.video, ...(typeof f.sync === 'string' && SYNC.test(f.sync) && { sync: f.sync }) });
    const auto = f.auto === true || !Number.isFinite(f.x) || !Number.isFinite(f.y);
    if (!auto) [out.x, out.y] = [px(f.x, -1e6, 1e6)!, px(f.y, -1e6, 1e6)!];
    if (one(f.label, 80)) out.label = one(f.label, 80);
    if (typeof f.variantOf === 'string' && FRAME.test(f.variantOf)) out.variantOf = f.variantOf;
    out.state = f.state === 'picked' || f.state === 'archived' ? f.state : 'live';
    if (one(f.row, 80)) out.row = one(f.row, 80);
    if (f.status === 'pick' || f.status === 'built') out.status = f.status;
    if (out.status === 'built' && one(f.branch, 100)) out.branch = one(f.branch, 100);
    // A placeholder for a screen Claude is building (board add <board> placeholder): when it was laid down; the picture that
    // replaces it (--replaces) clears it.
    if (image && typeof f.building === 'string' && !Number.isNaN(Date.parse(f.building))) out.building = f.building.slice(0, 30);
    if (image && Array.isArray(f.versions)) {
      const vs = f.versions.filter((v: any) => v && typeof v.file === 'string' && IMAGE_FILE.test(v.file) && v.file.startsWith(`${f.id}-`)).slice(-MAX_VERSIONS);
      if (vs.length) out.versions = vs.map((v: any) => ({ file: v.file, at: one(v.at, 30), ...(one(v.label, 80) && { label: one(v.label, 80) }), ...(px(v.iw, 1, 16384) && { iw: px(v.iw, 1, 16384), ih: px(v.ih, 1, 16384) }) }));
    }
    frames.push(out);
  }
  for (const f of frames) if (f.variantOf && !frames.some((g) => g.id === f.variantOf)) delete f.variantOf;
  for (const f of frames) if (f.for && (f.for === f.id || !frames.some((g) => g.id === f.for))) delete f.for;
  for (const f of frames) if (f.option && (!f.for || frames.find((g) => g.id === f.for)?.kind)) delete f.option; // (a mock of a proposal page's option)
  const gone = was?.frames.find((f) => !frames.some((g) => g.id === f.id));
  if (gone) return `frame ${gone.id} cannot be removed: archive it (state "archived")`;
  const board: Board = { v: 1, name, rev: (was?.rev ?? 0) + 1, frames };
  if (one(raw.title, 80)) board.title = one(raw.title, 80);
  if (Array.isArray(raw.rows)) board.rows = raw.rows.slice(0, 500).map((r: unknown) => one(r, 80));
  if (raw.of !== undefined) {
    const of = typeof raw.of === 'string' ? raw.of.split('#')[0] : '';
    if (!labPath(of)) return '"of" is the page the board is about, like /pricing or /pricing#hero';
    board.of = one(raw.of, 200);
  }
  return board;
}

/** Every frame that is drawn gets x and y: its own, or the next spot in the rows (array order, 80 px apart). The rows start
 * under the frames that have places of their own: a frame added after one was moved went to 0,0, on top of frame a (Leo,
 * 26 Nov: two names drawn over each other). */
export function place(board: Board): Board {
  const put = board.frames.filter((f) => f.state !== 'archived' && Number.isFinite(f.x) && Number.isFinite(f.y));
  // The rows laid out from 0 first, to know how tall they are.
  let x = 0;
  let y = 0;
  let row = 0;
  const rows = new Map<string, { x: number; y: number }>();
  for (const f of board.frames) {
    if (f.state === 'archived' || (Number.isFinite(f.x) && Number.isFinite(f.y)) || f.option) continue; // (an option's mock not laid yet: shown on hover)
    if (x && x + f.w > ROW) [x, y, row] = [0, y + row + GAP * 2, 0];
    rows.set(f.id, { x, y });
    x += f.w + GAP;
    row = Math.max(row, f.h);
  }
  const tall = y + row;
  // Under the placed frames, or above them when that would run past the board's last places (1e6): never over one.
  const bottom = put.length ? Math.max(...put.map((f) => f.y! + f.h)) + GAP * 2 : 0;
  const top = bottom + tall > 1e6 ? Math.max(Math.min(...put.map((f) => f.y!)) - GAP * 2 - tall, -1e6) : bottom;
  const frames = board.frames.map((f) => {
    if (f.state === 'archived') return { ...f, x: undefined, y: undefined };
    const at = rows.get(f.id);
    return at ? { ...f, x: at.x, y: top + at.y, auto: true } : f;
  });
  return { ...board, frames };
}

// ---------- the files ----------
export const dirOf = (root: string) => path.join(root, '.lab', 'boards');
// A name becomes a path here and nowhere else, and only a plain one does: "../../package" (from a command, or from the
// board a pin says it was made on) reached any .json file of the project, which read() then moved aside as damaged.
const safeName = (name: string) => {
  if (!NAME.test(name)) throw new Error(`not a board name: ${String(name).slice(0, 80)}`);
  return name;
};
const fileOf = (root: string, name: string) => path.join(dirOf(root), `${safeName(name)}.json`);
export const frameFile = (root: string, name: string, id: string) => path.join(dirOf(root), safeName(name), `${id}.html`);
/** Whether a frame id still has files in its board's folder (a picture, a clip, a page's copy of a frame taken off): such an
 *  id is not given out again, or the new frame showed the old one's picture (Leo, 9 Dec: "looks not good as page was"). */
export const leftIn = (root: string, name: string) => {
  let names: string[] = [];
  try {
    names = fs.readdirSync(path.join(dirOf(root), safeName(name)));
  } catch {}
  return (id: string) => names.some((n) => n.startsWith(`${id}.`));
};
/** An image frame's file, in its board's folder: a plain <id>.<ext> and nothing else. */
export const imageFile = (root: string, name: string, file: string) => {
  if (!IMAGE_FILE.test(file) && !VIDEO_FILE.test(file)) throw new Error(`not an image file name: ${String(file).slice(0, 40)}`);
  return path.join(dirOf(root), safeName(name), file);
};
const ser = (b: Board) => `{"v":1,"name":${JSON.stringify(b.name)},"rev":${b.rev}${b.title ? `,"title":${JSON.stringify(b.title)}` : ''}${b.of ? `,"of":${JSON.stringify(b.of)}` : ''}${b.rows ? `,"rows":${JSON.stringify(b.rows)}` : ''},\n"frames":[\n${b.frames.map((f) => '  ' + JSON.stringify({ ...f, auto: undefined })).join(',\n')}\n]}\n`;
/** The stored board; null when there is none; a file that can't be read is put aside (never overwritten) and counts as none. */
export function read(root: string, name: string): Board | null {
  if (!NAME.test(name)) return null; // no board has such a name
  const file = fileOf(root, name);
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
  const b = (() => {
    try {
      return check(JSON.parse(text), name);
    } catch {
      return 'not json';
    }
  })();
  if (typeof b === 'string') {
    putAside(file);
    console.log(`[lab] board ${name} was damaged (${b}); moved it aside`);
    return null;
  }
  return { ...b, rev: Number(JSON.parse(text).rev) || 1 };
}
export const save = (root: string, b: Board) => writeAtomic(fileOf(root, b.name), ser(b));
export const names = (root: string): string[] => {
  try {
    return fs.readdirSync(dirOf(root)).filter((n) => n.endsWith('.json') && NAME.test(n.slice(0, -5))).map((n) => n.slice(0, -5)).sort();
  } catch {
    return [];
  }
};

/** Puts a frame after the one named, or last. */
export const insert = (b: Board, f: Frame, after?: string) => {
  const at = after ? b.frames.findIndex((g) => g.id === after) : -1;
  b.frames.splice(at < 0 ? b.frames.length : at + 1, 0, f);
};

// ---------- big boards: rows, names, versions ----------
/** The words a frame's name never carries: its status is a mark on it (status), never a word in it. */
const STATUS_WORDS = /\b(built|fixed|shipped|wip|picked|before|after|option\s*\d+|v\d+)\b/i;
export const NAME_MAX = 40;
/** Why a name won't do on a board of rows, or ''. Short, what differs first, no row name and no status word: a board of 365
 *  screens cut 310 names before the part that told them apart (Leo, 10 Dec: "names also useful in beginning to find"). */
export const badName = (b: Board, label: string) => {
  if (!b.rows?.length) return '';
  const row = b.rows.find((r) => r && label.toLowerCase().startsWith(r.toLowerCase()) && /^\s*[·:\-–]/.test(label.slice(r.length)));
  if (row) return `the row already says "${row}": "${label.slice(row.length).replace(/^\s*[·:\-–]\s*/, '')}" alone shows more of what differs`;
  const word = STATUS_WORDS.exec(label);
  if (word) return `"${word[0]}" reads as a status: --status pick or --status built puts a dot on the frame instead, and the name keeps what differs`;
  if (label.length > NAME_MAX) return `names over ${NAME_MAX} characters are cut to the frame's width: what differs first shows best`;
  return '';
};
/** A frame's row: its own, else its name's start before " · " (boards made before rows were kept on frames). */
export const rowOf = (b: Board, f: Frame) => f.row || (b.rows?.find((r) => f.label?.startsWith(`${r} · `)) ?? '');
/** A proposal's options as screens, all in view at once (Leo, 10 Dec: "better show options right away and description
 *  somewhere on top of them not endless html canvas"): right of the proposal, one column per option in its order, the
 *  option's mocks one under another, room above each column for its title and words (drawn by the board). The frames of
 *  its row after it move right to make room, and everything under the row moves down when the columns are taller than it.
 *  Laid again from scratch each time (a mock added, board options): nothing moves that already has room. */
export const OPTION_CAP = 180; // world px above a column: the option's number, title and two lines of its words
export function layOptions(b: Board, p: Frame) {
  if (p.kind || !p.for || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  const mocks = b.frames.filter((f) => f.for === p.id && f.option && f.state !== 'archived');
  if (!mocks.length) return false;
  const cols = [...new Set(mocks.map((f) => f.option!))].sort((a, c) => a - c).map((o) => mocks.filter((f) => f.option === o));
  const cw = Math.max(...mocks.map((f) => f.w));
  const x0 = p.x! + p.w + GAP;
  const y0 = p.y! + OPTION_CAP;
  const row = rowOf(b, p);
  let tall = 0;
  cols.forEach((col, i) => {
    let y = y0;
    for (const f of col) {
      Object.assign(f, { x: x0 + i * (cw + GAP), y, ...(row && { row }) });
      delete f.auto;
      y += f.h + GAP;
    }
    tall = Math.max(tall, y - GAP - p.y!);
  });
  const right = x0 + cols.length * (cw + GAP);
  const placed = b.frames.filter((f) => f.state !== 'archived' && Number.isFinite(f.x) && Number.isFinite(f.y) && f !== p && !mocks.includes(f));
  // The rest of its row: on its band (its row, or across the proposal's top on a board without rows), right of the proposal.
  const inRow = (f: Frame) => (row ? rowOf(b, f) === row : f.y! < p.y! + p.h && f.y! + f.h > p.y!) && f.x! >= p.x! + p.w;
  const after = placed.filter(inRow);
  const dx = after.length ? right - Math.min(...after.map((f) => f.x!)) : 0;
  if (dx > 0) for (const f of after) f.x! += dx;
  const band = [p, ...placed.filter((f) => (row ? rowOf(b, f) === row : f.y! < p.y! + p.h && f.y! + f.h > p.y!))];
  const bottom = Math.max(...band.map((f) => f.y! + f.h));
  const under = placed.filter((f) => !band.includes(f) && f.y! >= bottom);
  const dy = under.length ? p.y! + tall + GAP * 2 - Math.min(...under.map((f) => f.y!)) : 0;
  if (dy > 0) for (const f of under) f.y! += dy;
  return true;
}
/** Where a new frame of a row goes: right of the row's last frame; a row with none yet goes under everything. */
export const spotIn = (b: Board, row: string) => {
  const placed = b.frames.filter((f) => f.state !== 'archived' && Number.isFinite(f.x) && Number.isFinite(f.y));
  const mine = placed.filter((f) => rowOf(b, f) === row);
  if (mine.length) return { x: Math.max(...mine.map((f) => f.x! + f.w)) + GAP, y: Math.min(...mine.map((f) => f.y!)) };
  return { x: placed.length ? Math.min(...placed.map((f) => f.x!)) : 0, y: placed.length ? Math.max(...placed.map((f) => f.y! + f.h)) + GAP * 4 : 0 };
};
/** A frame's picture replaced by a new one: the old one kept as its last version (<id>-<n>.<ext>), the frame keeping its
 *  place, width, id and pins. Saved; or why not, and nothing changed. */
export function replaceImage(root: string, b: Board, f: Frame, bytes: Buffer, info: { ext: string; w: number; h: number }, opts: { label?: string; big?: Big }): { frame: Frame } | { error: string } {
  if (f.kind !== 'image' || !f.file || f.video) return { error: `frame ${f.id} is not a picture: only a picture's frame keeps versions` };
  // A placeholder's blank is no version: the picture takes its place, and it is no longer being built.
  if (f.building) {
    const blank = f.file;
    const file = `${f.id}.${info.ext}`;
    const was = { ...f };
    Object.assign(f, { file, iw: info.w, ih: info.h, ...shapeOf(f.w, info.w, info.h), status: undefined, branch: undefined, ...(opts.label && { label: one(opts.label, 80) }), ...opts.big });
    delete f.building;
    try {
      writeAtomic(imageFile(root, b.name, file), bytes);
      if (blank !== file) fs.rmSync(imageFile(root, b.name, blank), { force: true });
      b.rev++;
      save(root, b);
    } catch (e) {
      Object.assign(f, was);
      return { error: `could not save the board: ${(e as Error).message}` };
    }
    return { frame: f };
  }
  const dir = path.join(dirOf(root), safeName(b.name));
  const ext = f.file.split('.').pop();
  let n = (f.versions?.length || 0) + 1;
  while (fs.existsSync(path.join(dir, `${f.id}-${n}.${ext}`))) n++;
  const keep = `${f.id}-${n}.${ext}`;
  const was = { ...f, versions: f.versions && [...f.versions] };
  fs.renameSync(imageFile(root, b.name, f.file), imageFile(root, b.name, keep));
  const versions = [...(f.versions || []), { file: keep, at: new Date().toISOString().slice(0, 10), ...(f.label && { label: f.label }), iw: f.iw, ih: f.ih }].slice(-MAX_VERSIONS);
  const file = `${f.id}.${info.ext}`;
  Object.assign(f, { file, iw: info.w, ih: info.h, ...shapeOf(f.w, info.w, info.h), versions, status: undefined, branch: undefined, ...(opts.label && { label: one(opts.label, 80) }), ...opts.big });
  try {
    writeAtomic(imageFile(root, b.name, file), bytes);
    b.rev++;
    save(root, b);
  } catch (e) {
    Object.assign(f, was);
    fs.rmSync(imageFile(root, b.name, file), { force: true });
    fs.renameSync(imageFile(root, b.name, keep), imageFile(root, b.name, was.file!));
    return { error: `could not save the board: ${(e as Error).message}` };
  }
  return { frame: f };
}

// ---------- pictures ----------
/** What a file's first 64 KB say it is (never its name): lib/images.mjs imageInfo, null when it is no picture. */
export const imageAt = (file: string) => {
  const head = Buffer.alloc(65536);
  const fd = fs.openSync(file, 'r');
  const n = fs.readSync(fd, head, 0, head.length, 0);
  // Its last 64 KB too: a png cut short (no IEND) is no picture.
  const size = fs.fstatSync(fd).size;
  const end = Buffer.alloc(Math.min(65536, size));
  fs.readSync(fd, end, 0, end.length, size - end.length);
  fs.closeSync(fd);
  return imageInfo(head.subarray(0, n), end);
};
/** A picture as a new frame of a stored board: its file is written, the frame put (at the given centre or top-left corner, or placed by the lab),
 *  rev and file saved. All of it is synchronous, so nothing can come between the read and the write. */
export function addImage(root: string, b: Board, bytes: Buffer, info: { ext: string; w: number; h: number }, at?: { x: number; y: number; corner?: boolean }, opts?: { label?: string; after?: string; guest?: boolean; width?: number; video?: { from: string; ext: string; sync?: string }; big?: Big }): { frame: Frame } | { error: string } {
  const dir = path.join(dirOf(root), safeName(b.name));
  const id = nextId(b.frames, leftIn(root, b.name));
  const file = `${id}.${info.ext}`;
  // The size it is drawn at: the width asked for, else as a 2x picture (images.mjs boardScale); its sides held to 200..4000 together (shapeOf).
  const k = opts?.width ? opts.width / info.w : boardScale(info.w, info.h);
  const { w, h } = shapeOf(info.w * k, info.w, info.h);
  const f: Frame = { id, src: `/_lab/board/${b.name}/${id}`, kind: 'image', file, iw: info.w, ih: info.h, w, h, state: 'live', ...(opts?.guest ? { guest: true } : {}), ...(opts?.label ? { label: one(opts.label, 80) } : {}), ...opts?.big };
  if (at) [f.x, f.y] = at.corner ? [px(at.x, -1e6, 1e6)!, px(at.y, -1e6, 1e6)!] : [px(at.x - w / 2, -1e6, 1e6)!, px(at.y - h / 2, -1e6, 1e6)!]; // its centre, or (corner) its top left
  const v = opts?.video;
  if (v) {
    Object.assign(f, { video: `${id}.${v.ext}`, ...(v.sync && SYNC.test(v.sync) && { sync: v.sync }) });
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(v.from, imageFile(root, b.name, f.video!));
  }
  writeAtomic(imageFile(root, b.name, file), bytes);
  insert(b, f, opts?.after);
  b.rev++;
  try {
    save(root, b);
  } catch (e) {
    // The board not saved: the picture goes too, and the board is as it was.
    for (const n of [file, f.video]) if (n) fs.rmSync(imageFile(root, b.name, n), { force: true });
    b.frames.splice(b.frames.indexOf(f), 1);
    b.rev--;
    return { error: `could not save the board: ${(e as Error).message}` };
  }
  return { frame: f };
}
