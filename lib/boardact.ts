// What the board commands do (labit board new / add / move / pick / list), on the stored board.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';
import path from 'node:path';
import { boardScale, imageInfo, MAX_IMAGE } from './images.mjs';
import { writeAtomic } from './files.ts';
import { type Opt, layOptions, optionsOf, NAME, addImage, badName, check, heightFor, insert, leftIn, nextId, labPath, names, nameOf, one, read, replaceImage, rowOf, save, spotIn, frameFile, type Big, type Board, type Frame } from './board.ts';

const MAX_VARIANTS = 6;
/** The query parameter that tells a live page which variant it is drawing (boards of a page that cannot be copied). */
const VARIANT = 'lab-variant';
const live = (f: Frame) => new RegExp(`[?&]${VARIANT}=`).test(f.src);
const LIVE_SAID = `Each variant frame is the live page with ?${VARIANT}=<frame>; branch on new URLSearchParams(location.search).get('${VARIANT}') in the page's source (frame a is the page as it is: leave it). Remove the branching when one is picked.`;
/** The text a person gave, as a board name: "Pricing hero" is pricing-hero. */
const slug = (t: string) => dashed(t).slice(0, 60) || 'board';
/** Lowercase letters and digits, joined by dashes (a published page's folder name too, lib/commands.ts). */
export const dashed = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const route = (name: string, id: string) => `/_lab/board/${name}/${id}`;

/** A plain page as a variant: the same page, its relative links kept by a base at the page's own folder. */
export const seed = (html: string, rel: string) => {
  if (/<base\b/i.test(html)) return html;
  const dir = path.posix.dirname(rel.split(path.sep).join('/'));
  const tag = `<base href="${dir === '.' ? '/' : `/${dir.split('/').map(encodeURIComponent).join('/')}/`}">`;
  return atTop(html, tag);
};
/** html with tag put first in it: right after <head>, else after the doctype, else at the very top. The lab's page
 *  dressing (local.mjs: the icon, the dev-server reload hold) goes in the same way. */
export const atTop = (html: string, tag: string) => {
  const at = /<head(\s[^>]*)?>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  return at ? html.slice(0, at.index + at[0].length) + tag + html.slice(at.index + at[0].length) : tag + html;
};

// ---------- what an agent reads ----------
/** What a frame is called to an agent: a picture says its file, a copy its .html, a page its path. */
export const shown = (b: Board, f: Frame) => (f.video ? `video .lab/boards/${b.name}/${f.video} (poster ${f.file}${f.sync ? `, sync ${f.sync}` : ''})` : f.kind === 'image' ? `pasted image .lab/boards/${b.name}/${f.file}${f.guest ? ' from a wifi guest' : ''}` : f.src.startsWith('/_lab/') ? `${f.id}.html` : f.src);
/** A frame's size: a picture says its file's own pixels first. */
export const sized = (f: Frame) => `${f.kind === 'image' ? `${f.iw}×${f.ih} px shown at ` : ''}${f.w}×${f.h}`;
/** Where a board is opened: over its page when it is about one this lab has (one set of pins, the page's), else at its own address. */
const where = (origin: string, b: Board, home?: boolean) => (home && b.of ? `${origin}${b.of.split('#')[0]}#board=${b.name}` : `${origin}/_lab/board/${b.name}`);
/** The board as plain text: one line per frame, in order. `pins(frame)` is its open pins. */
/** A proposal's options on its line: how many, the recommended ones, and any set with board set --picked. The page
 * has no ticks: the person answers with a pin on an option. */
const isProposal = (f: Frame) => Boolean(f.for && !f.kind && !f.option);
const opts = (f: Frame, os: Opt[]) => {
  if (!os.length) return '';
  const rec = os.flatMap((o, i) => (o.r ? [i + 1] : []));
  return `${os.length} option${os.length > 1 ? "s" : ""}${rec.length ? `, recommended ${rec.join(', ')}` : ''}${f.picked?.length ? `, picked ${f.picked.map((n) => `${n} "${os[n - 1]?.t || '?'}"`).join(', ')}` : ''}`;
};
/** One frame as a line of the board's text: its id, what it is, size, row, name, status, versions, pins. */
const line = (b: Board, f: Frame, open = 0, o: { options?: (f: Frame) => Opt[] } = {}) => [f.id, shown(b, f), `${f.w}×${f.h}`, b.rows?.length && !f.option && `row ${rowOf(b, f) || '(none)'}`, f.label && `"${f.label}"`, f.status && (f.branch ? `${f.status} on ${f.branch}` : f.status), f.versions?.length && `${f.versions.length} earlier`, f.for && (f.option ? `mock of ${f.for} option ${f.option}${Number.isFinite(f.x) ? '' : ', shown on hover'}` : `for ${f.for}`), isProposal(f) && opts(f, o.options?.(f) || []), isProposal(f) && b.frames.some((m) => m.for === f.id && m.option) && ((n) => `${n} mock${n > 1 ? 's' : ''}`)(b.frames.filter((m) => m.for === f.id && m.option).length), f.variantOf && `variant of ${f.variantOf}`, f.state && f.state !== 'live' && f.state, open && `${open} open`].filter(Boolean).join('  ');
export function text(b: Board, o: { origin: string; file?: string | null; json?: boolean; home?: boolean; pins?: (f: Frame) => number; only?: (f: Frame) => boolean; options?: (f: Frame) => Opt[] }): string {
  const lines = [`# Board ${b.name}${b.title ? ` · ${b.title}` : ''}`, `url: ${where(o.origin, b, o.home)}${o.home ? ' (the board opens over its page: its pins are that page\'s)' : ''}`];
  if (b.of) lines.push(`of: ${b.of.replace('#', ' #')}${o.file ? ` (file ${o.file})` : ''}`);
  if (o.json) lines.push(`file: .lab/boards/${b.name}.json`);
  if (b.frames.some((f) => f.src.startsWith('/_lab/') && !f.kind)) lines.push(`folder: .lab/boards/${b.name}/ (edit a frame's file; it reloads)`);
  if (b.frames.some(live)) lines.push(LIVE_SAID);
  if (b.rows?.length) lines.push(`rows: ${b.rows.join(' · ')} (a frame goes in one: --row; a screen already there is replaced: --replaces <frame>)`);
  for (const f of b.frames) if (!o.only || o.only(f)) lines.push(line(b, f, o.pins?.(f) || 0, o));
  return lines.join('\n') + '\n';
}
/** The line a pin on a frame carries: which frame, of which board. A picked frame also says what to do. */
export const frameLine = (b: Board, f: Frame, file?: string | null) => {
  const beside = b.frames.filter((g) => g.id !== f.id && g.state !== 'archived').map((g) => g.id);
  const gone = b.frames.filter((g) => g.state === 'archived').map((g) => g.id);
  const line = `frame: ${f.id} of board ${b.name} (${[b.of && `variant of ${b.of.replace('#', ' #')}`, sized(f), f.guest && 'from a wifi guest', f.state === 'archived' && 'archived', f.label && `"${f.label}"`, beside.length && `beside ${beside.slice(0, 6).join(', ')}`].filter(Boolean).join(', ')})`;
  const copy = (g: Frame) => g.src.startsWith('/_lab/') && !g.kind;
  const others = b.frames.filter((g) => g.id !== f.id);
  const page = file || b.of?.split('#')[0] || 'the page';
  // What to do about the pick. A copy's change goes into the page; a live variant's code is a branch in the page's own
  // source (keep that one, drop the branching); frame a, the page as it is now, is the page itself: nothing to put in, the
  // others' files or branching to clean up.
  const gonecopies = b.frames.filter((g) => g.state === 'archived' && copy(g)).map((g) => g.id);
  const gonelive = b.frames.some((g) => g.state === 'archived' && live(g));
  const done = 'resolve it with no words (resolve <id>).';
  const put = f.kind === 'image'
    ? `${f.id} is a pasted image (.lab/boards/${b.name}/${f.video || f.file}): make ${page} match it, then ${done}`
    : live(f)
    ? `Keep the ${f.id} branch (?${VARIANT}=${f.id}) in ${page}'s source and remove the ${VARIANT} branching, then ${done}`
    : copy(f) || !others.some((g) => copy(g) || live(g))
      ? `Put ${f.id}'s change into ${page}, then ${done}`
      : `Keep ${page} as it is: change nothing in it.${gonecopies.length ? ` Delete the variant files (.lab/boards/${b.name}/${gonecopies.map((i) => `${i}.html`).join(', ')}).` : ''}${gonelive ? ` Remove any ${VARIANT} branching you added to its source.` : ''} Then ${done}`;
  const kept = gonecopies.length ? ', files kept' : '';
  return f.state === 'picked' ? `${line}\npicked: ${gone.length ? `${gone.join(', ')} archived${kept}. ` : ''}${b.of ? put : ''}`.trimEnd() : line;
};

// ---------- videos ----------
const MAX_VIDEO = 300 * 1024 * 1024;
/** What a file's first bytes say: an mp4 (or QuickTime) or a webm video, or nothing (a heic or avif picture is an ftyp file too). */
export const videoExt = (h: Buffer) => (h.length > 12 && h.toString('latin1', 4, 8) === 'ftyp' && !/^(hei|hev|mif|msf|avi)/.test(h.toString('latin1', 8, 11)) ? 'mp4' : h.length > 4 && h.readUInt32BE(0) === 0x1a45dfa3 ? 'webm' : '');
/** A video's poster: its frame at `at` seconds (the middle when not given), a jpeg from ffmpeg; or why there is none. */
export function poster(file: string, at?: number): Buffer | string {
  const ff = (args: string[]) => spawnSync(process.env.LABIT_FFMPEG || 'ffmpeg', ['-hide_banner', ...args], { maxBuffer: 1 << 26 });
  const i = ff(['-i', file]);
  if (i.error) return 'adding a video needs ffmpeg (brew install ffmpeg, or LABIT_FFMPEG=<path>)';
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(String(i.stderr));
  const len = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  const t = Math.max(0, Math.min(Number.isFinite(at) ? at! : len / 2, len - 0.05));
  const out = ff(['-v', 'error', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', '-q:v', '3', '-f', 'image2', '-c:v', 'mjpeg', 'pipe:1']).stdout;
  return out?.length ? out : 'ffmpeg found no picture in it';
}

// ---------- has a branch shipped ----------
/** Whether a branch is merged in the repo at `repo`: its pull request merged (gh), else the branch inside the default
 *  branch (git, for a merge that kept its commits); null when neither can tell. */
export function merged(branch: string, repo: string): boolean | null {
  if (!/^[\w./-]{1,100}$/.test(branch) || branch.startsWith('-')) return null;
  const gh = spawnSync('gh', ['pr', 'list', '--head', branch, '--state', 'merged', '--json', 'number', '-q', 'length'], { cwd: repo, encoding: 'utf8', timeout: 15000 });
  if (!gh.error && gh.status === 0 && /^\d+$/.test(gh.stdout.trim())) return Number(gh.stdout.trim()) > 0;
  const git = (...args: string[]) => spawnSync('git', args, { cwd: repo, encoding: 'utf8', timeout: 15000 });
  const main = git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD').stdout?.trim() || 'main';
  if (git('rev-parse', '--verify', '-q', branch).status !== 0) return null;
  return git('merge-base', '--is-ancestor', branch, main).status === 0;
}

// ---------- the changes ----------
/** A see-through PNG w×h: a placeholder's picture (board add <board> placeholder), drawn as a dashed "building" box. */
function blankPng(w: number, h: number): Buffer {
  const crcT = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const x of buf) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h); // every row: filter 0, then see-through pixels
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

type Ask = { for?: string; option?: string | number; picked?: string | number[]; query?: string; repo?: string; rows?: string; row?: string; status?: string; branch?: string; replaces?: string; sync?: string; posterAt?: number | string; name?: string; topic?: string; of?: string; variants?: number; widths?: string; flow?: string; beside?: boolean; target?: string; label?: string; width?: number; after?: string; first?: boolean; frame?: string; frames?: string[] };
type Env = { merged?: (branch: string, repo: string) => boolean | null; root: string; origin: string; open: (key: string) => number; titleOf: (page: string) => string; fileOf: (page: string) => string | null; proxied: boolean; guest?: boolean; pins?: (b: Board, f: Frame) => number; looks?: Record<string, number[]> };
type Done = { text: string; board?: Board; picked?: Frame; error?: string };

const no = (error: string): Done => ({ text: error, error });
const frameOf = (b: Board, id: unknown) => b.frames.find((f) => f.id === id);
const copyIn = (e: Env, name: string, id: string, html: string) => writeAtomic(frameFile(e.root, name, id), html);

/** What a board of rows suggests about a frame just added or changed: never a refusal (Leo, 10 Dec: "need to give users
 *  better tools not grab their processes"), only what would keep the board easy to find things on. */
let tips: string[] = [];
/** On a board laid out by hand (its frames have x and y), a frame added or moved --after another (or --for a screen) goes
 *  right beside it, in its row, and the frames to its right in that band move over to make room. Without this it had no
 *  place and was drawn far off from the frame it was put after (Leo, 10 Dec: 23 mocks put after a proposal were not there). */
const beside = (b: Board, f: Frame, to: Frame | null | undefined) => {
  if (!to || to === f || to.auto || !Number.isFinite(to.x) || !Number.isFinite(to.y)) return false; // (laid out by the board itself: its order places it)
  const [x0, y0] = [to.x!, to.y!];
  for (const o of b.frames) if (o !== to && o !== f && !o.auto && Number.isFinite(o.x) && o.x! > x0 && Number.isFinite(o.y) && o.y! < y0 + to.h && o.y! + o.h > y0) o.x! += f.w + 40;
  Object.assign(f, { x: x0 + to.w + 40, y: y0, auto: false });
  if (b.rows?.length && rowOf(b, to)) f.row = rowOf(b, to);
  return true;
};
/** --option N with --for <proposal>: the picture is a mock of that option, laid in that option's column beside the
 *  proposal (layOptions; a proposal with no place yet: off the board, shown as the option is hovered). The gap it leaves on
 *  a board laid out by hand closes. Why not, or ''. */
const asMock = (b: Board, f: Frame, a: Ask, e: Env) => {
  if (a.option === undefined) return '';
  const p = frameOf(b, a.for);
  if (!p || !isProposal(p)) return `--option goes with --for <proposal>: the proposal page whose numbered option this picture shows.`;
  if (f.kind !== 'image') return `${f.id} is no picture: only a picture is an option's mock.`;
  const n = Math.round(Number(a.option));
  const most = optionsOf(e.root, b, p, e.fileOf).length;
  if (!(n >= 1 && n <= most)) return `--option is one of ${p.id}'s options, 1 to ${most}.`;
  if (!f.auto && Number.isFinite(f.x) && Number.isFinite(f.y)) for (const o of b.frames) if (o !== f && !o.auto && Number.isFinite(o.x) && o.x! > f.x! && Number.isFinite(o.y) && o.y! < f.y! + f.h && o.y! + o.h > f.y!) o.x! -= f.w + 40;
  Object.assign(f, { for: p.id, option: n });
  delete f.x;
  delete f.y;
  delete f.row;
  delete f.status;
  delete f.branch;
  layOptions(b, p);
  return '';
};
const mockSaid = (f: Frame) => (Number.isFinite(f.x) ? `in option ${f.option}'s column beside ${f.for}` : `off the board, shown as that option is hovered`);
/** One command's work (new, add, move, pick) on the stored board; the answer is what the agent reads, its tips after it. */
// Two frames whose pictures are the same screen (board tidy; looks: lib/shots.ts lookOf, by frame id): their edges laid
// out alike (correlation 0.98 or more) and no cell's brightness off by 8% of the brightest. On a board of 305 phone screens
// these were its 8 pairs, each the same screen by eye (Leo, 11 Dec).
const alike = (frames: Frame[], looks: Record<string, number[]>) => {
  const c = frames.flatMap((f) => {
    const l = looks[f.id];
    if (l?.length !== 1536) return [];
    const m = l.slice(0, 768).reduce((x, y) => x + y, 0) / 768;
    const d = l.slice(0, 768).map((v) => v - m);
    return [{ f, d, n: Math.sqrt(d.reduce((x, y) => x + y * y, 0)), light: l.slice(768), top: Math.max(...l.slice(768)) || 1 }];
  });
  const out: [Frame, Frame, number][] = [];
  for (let i = 0; i < c.length; i++)
    for (let j = i + 1; j < c.length; j++) {
      const [p, q] = [c[i], c[j]];
      let r = 0;
      for (let k = 0; k < 768; k++) r += p.d[k] * q.d[k];
      r = p.n && q.n ? r / (p.n * q.n) : p.n === q.n ? 1 : 0;
      if (r >= 0.98 && p.light.every((v, k) => Math.abs(v - q.light[k]) < 0.08 * p.top)) out.push([p.f, q.f, r]);
    }
  return out;
};
export function act(action: string, a: Ask, e: Env): Done {
  tips = [];
  const d = work(action, a, e);
  return d.error || !tips.length ? d : { ...d, text: `${d.text}\n${tips.map((t) => `tip: ${t}`).join('\n')}` };
}
function work(action: string, a: Ask, e: Env): Done {
  const only = a.status === undefined ? undefined : a.status === 'today' ? (f: Frame) => !f.status && f.state !== 'archived' : (f: Frame) => f.status === a.status;
  if (a.status !== undefined && !['pick', 'built', 'today'].includes(String(a.status)) && (action === 'list' || action === 'find')) return no('--status is pick, built or today.');
  const view = (b: Board, file: string | null) => text(b, { options: (f) => optionsOf(e.root, b, f, e.fileOf), origin: e.origin, file, json: true, home: Boolean(b.of && (file || e.proxied)), pins: (f) => (f.src.startsWith('/_lab/') ? e.open(`/_board/${b.name}/${f.id}`) : 0), only });
  // What an agent looks for before it adds a screen (one already there is replaced, not added twice): frames whose name, row
  // or id has the words (a proposal's words too), on one board or on all of them.
  if (action === 'find') {
    const words = one(a.query, 80).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return no('Say what to look for: labit board find [<board>] "limit form"');
    const boards = a.name ? [read(e.root, a.name)].filter((b): b is Board => Boolean(b)) : names(e.root).flatMap((n) => read(e.root, n) || []);
    if (a.name && !boards.length) return no(`No board ${a.name}. See: labit board list`);
    const hits = boards.flatMap((b) => b.frames.filter((f) => f.state !== 'archived' && (!only || only(f)) && words.every((w) => `${f.id} ${rowOf(b, f)} ${f.label || ''} ${optionsOf(e.root, b, f, e.fileOf).map((o) => `${o.t} ${o.d || ''}`).join(' ')}`.toLowerCase().includes(w))).map((f) => `${a.name ? '' : `${b.name}  `}${line(b, f)}`));
    return { text: hits.length ? `${hits.length} found:\n${hits.slice(0, 50).join('\n')}${hits.length > 50 ? `\n… and ${hits.length - 50} more: say more words` : ''}` : `Nothing has "${words.join(' ')}"${a.name ? ` on ${a.name}` : ''}.` };
  }
  if (action === 'list') {
    if (!a.name) return { text: names(e.root).map((n) => { const b = read(e.root, n); return b ? `${n}  ${b.frames.filter((f) => f.state !== 'archived').length} frames${b.of ? `  of ${b.of}` : ''}  ${where(e.origin, b, Boolean(b.of && (e.proxied || e.fileOf(b.of.split('#')[0]))))}` : ''; }).filter(Boolean).join('\n') || 'No boards yet. Make one: labit board new "<topic>" --of /page --variants 3' };
    const b = read(e.root, a.name);
    return b ? { text: view(b, b.of ? e.fileOf(b.of.split('#')[0]) : null), board: b } : no(`No board ${a.name}. See: labit board list`);
  }
  if (action === 'new') {
    const topic = one(a.topic, 80);
    const name = a.of && !topic ? nameOf(a.of.split('#')[0]) : slug(topic);
    if (!NAME.test(name)) return no('Give the board a topic: labit board new "Pricing hero" --of /pricing --variants 3');
    let into = name;
    for (let n = 2; read(e.root, into); n++) into = `${name}-${n}`;
    const of = a.of ? one(a.of, 200) : '';
    const page = of.split('#')[0];
    if (of && !labPath(page)) return no(`--of is a page of this lab, like /pricing (got ${of.slice(0, 60)})`);
    const rows = [...new Set(String(a.rows || '').split(',').map((r) => one(r, 40)).filter(Boolean))];
    if (rows.length && (a.variants !== undefined || a.widths || a.flow)) return no('--rows makes a board of an app\'s screens, row by row: no --variants, --widths or --flow with it.');
    const b: Board = { v: 1, name: into, rev: 0, ...(topic ? { title: topic } : {}), ...(of ? { of } : {}), ...(rows.length ? { rows } : {}), frames: [] };
    const left = leftIn(e.root, into);
    const add = (f: Omit<Frame, 'id' | 'h'> & { h?: number }) => b.frames.push({ ...f, id: nextId(b.frames, left), h: f.h ?? heightFor(f.w), state: 'live' });
    if (a.variants !== undefined) {
      const n = Math.round(Number(a.variants));
      if (!of || !(n >= 1 && n <= MAX_VARIANTS)) return no(`--variants takes 1 to ${MAX_VARIANTS} and goes with --of /page: labit board new "<topic>" --of /pricing --variants 3`);
      const rel = e.fileOf(page);
      if (!e.proxied && !rel) return no(`${page} is not a page of this lab. Use a page from: labit list`);
      add({ src: page, w: 1280, label: 'now' }); // frame a: the page as it is now (the real page, not a copy), the variants beside it
      if (e.proxied || !/\.html?$/i.test(rel!)) {
        // Behind a dev server (or a page that is no plain .html file) it cannot be copied: each variant is the live page
        // itself with ?lab-variant=<frame>, and the page's own source branches on it.
        for (let i = 0; i < n; i++) add({ src: `${page}${page.includes('?') ? '&' : '?'}${VARIANT}=${nextId(b.frames, left)}`, w: 1280 });
      } else {
        const html = fs.readFileSync(path.join(e.root, rel!), 'utf8');
        for (let i = 0; i < n; i++) {
          const id = nextId(b.frames, left);
          copyIn(e, into, id, seed(html, rel!));
          add({ src: route(into, id), w: 1280 });
        }
      }
    } else if (a.widths) {
      const ws = String(a.widths).split(',').map((s) => Math.round(Number(s))).filter((w) => w >= 200 && w <= 4000);
      if (!of || !ws.length || ws.length > MAX_VARIANTS) return no(`--widths goes with --of /page and takes up to ${MAX_VARIANTS} widths: --widths 390,820,1280`);
      for (const w of ws.sort((x, y) => x - y)) add({ src: page, w });
    } else if (a.flow) {
      const pages = String(a.flow).split(',').map((s) => s.trim()).filter(Boolean);
      if (!pages.length || pages.some((p) => !labPath(p))) return no('--flow takes pages of this lab in order: --flow /cart,/checkout,/thanks');
      pages.forEach((p, i) => add({ src: p, w: 1280, label: `${i + 1} ${e.titleOf(p) || p.slice(1) || 'home'}` }));
    } else if (a.beside) {
      // Made on the spot when a lab page is zoomed out of and has no board yet (mock/page-board-zoom): the page, its 820
      // and 390 widths, and the pages beside it in its folder, so zooming out of a page never shows nothing.
      const rel = e.fileOf(page);
      if (!of || !rel) return no('--beside goes with --of /page');
      add({ src: page, w: 1280, label: path.basename(rel) });
      for (const w of [820, 390]) add({ src: page, w, label: `${w} wide` });
      const dir = path.dirname(rel);
      const near = fs.readdirSync(path.join(e.root, dir)).filter((f) => /\.html?$/i.test(f) && f !== path.basename(rel)).sort();
      for (const f of near.slice(0, 12)) {
        const p = '/' + path.posix.join(dir === '.' ? '' : dir.split(path.sep).join('/'), f.replace(/\.html?$/i, '').replace(/^index$/, ''));
        if (labPath(p)) add({ src: p.replace(/\/$/, '') || '/', w: 1280, label: f });
      }
    } // else it starts empty: the person or agent adds what goes on it (Leo, 24 Nov: a new board "should be empty").
    // Saved only as the reader takes it (a board it would put aside as damaged is never written).
    const bad = check({ ...b, rev: 1 }, into);
    if (typeof bad === 'string') return no(`Not saved: ${bad}.`);
    save(e.root, { ...b, rev: 1 });
    const done = read(e.root, into)!;
    return { text: view(done, page ? e.fileOf(page) : null), board: done };
  }
  const b = a.name ? read(e.root, a.name) : null;
  if (!b) return no(a.name ? `No board ${a.name}. See: labit board list` : 'Name the board first: labit board <new|add|move|pick> <board> …');
  const done = (t: string, extra: Partial<Done> = {}): Done => {
    // Saved only as the reader takes it: no page of the lab's own (/_lab/…).
    const bad = check(b, b.name, read(e.root, b.name));
    if (typeof bad === 'string') return no(`Not saved: ${bad}.`);
    b.rev++;
    save(e.root, b);
    return { text: t, board: b, ...extra };
  };
  // A board of rows (an app's screens): a frame's row, status and branch, and tips on what would keep the board easy to
  // read (a new row is made by naming it). Only a status that is none of the three is refused: a typo, not a habit.
  const big = (f: Frame | null): Big | string => {
    if (a.status !== undefined && !['pick', 'built', 'today'].includes(String(a.status))) return '--status is pick (waits for a pick), built (on a branch, not shipped) or today (the app as it is).';
    const row = a.row !== undefined ? one(a.row, 40) : f ? rowOf(b, f) : '';
    if (row && !(b.rows || []).includes(row)) {
      b.rows = [...(b.rows || []), row];
      if ((b.rows.length > 1)) tips.push(`made a new row "${row}" (rows: ${b.rows.join(', ')})`);
    }
    const rows = b.rows || [];
    if (rows.length && !f && !row && a.option === undefined) {
      // Mocks of a proposal's options came in as a dozen loose frames under everything (Leo's board, 10 Dec: "Island · A1 …"):
      // the tip names the way to keep them with their option.
      const props = b.frames.filter((x) => isProposal(x) && x.state !== 'archived' && x.status === 'pick').slice(-3).map((x) => x.id);
      tips.push(`--row puts it in its area (${rows.join(', ')}); without one it goes under everything. A mock of a proposal's option goes in that option's column beside it instead: --for <proposal> --option N${props.length ? ` (open proposals: ${props.join(', ')})` : ''}`);
    }
    const label = a.label !== undefined ? one(a.label, 80) : f?.label || '';
    if (rows.length && !label) tips.push('--label "what differs", like "Limit 50%", names it on the board');
    const bad = a.label !== undefined && label && badName(b, label);
    if (bad) tips.push(bad);
    const status = a.status === undefined ? f?.status : a.status === 'today' ? undefined : (a.status as 'pick' | 'built');
    const branch = a.branch !== undefined ? one(a.branch, 100) : f?.branch;
    if (status === 'built' && !branch) tips.push('--branch <branch> says where it is built, so it can go back to today once that ships');
    return { ...(row && { row }), status, branch: status === 'built' ? branch : undefined };
  };
  // Built frames whose branch has shipped go back to the app as it is today (their dot goes): asked of the repo the
  // branches are in (--repo, else the lab's folder), by gh, else git.
  if (action === 'sync') {
    const repo = path.resolve(e.root, one(a.repo, 400) || '.');
    const built = b.frames.filter((f) => f.status === 'built' && f.branch);
    if (!built.length) return { text: `No built frames with a branch on ${b.name}.`, board: b };
    const asked = new Map<string, boolean | null>();
    const shipped = built.filter((f) => {
      if (!asked.has(f.branch!)) asked.set(f.branch!, (e.merged || merged)(f.branch!, repo));
      return asked.get(f.branch!) === true;
    });
    const unknown = [...asked].filter(([, v]) => v === null).map(([k]) => k);
    const said = unknown.length ? ` Could not tell for ${unknown.join(', ')} (is ${repo} their repo? --repo <folder>).` : '';
    if (!shipped.length) return { text: `Nothing shipped yet: ${built.length} built frame${built.length > 1 ? 's' : ''} still on their branch.${said}`, board: b };
    for (const f of shipped) {
      delete f.status;
      delete f.branch;
    }
    return done(`${shipped.length} shipped, back to today: ${shipped.map((f) => f.id).join(', ')}.${said}`);
  }
  if (action === 'set') {
    const f = frameOf(b, a.frame);
    if (!f) return no(`No frame ${a.frame} on ${b.name}.`);
    const g = big(f);
    if (typeof g === 'string') return no(g);
    Object.assign(f, g);
    if (a.label !== undefined) f.label = one(a.label, 80) || undefined;
    for (const k of ['row', 'status', 'branch'] as const) if (f[k] === undefined) delete f[k];
    if (a.picked !== undefined) {
      if (!isProposal(f)) return no(`${f.id} is no proposal: --picked sets the numbered options of a proposal page.`);
      const n = optionsOf(e.root, b, f, e.fileOf).length;
      const ns = String(a.picked) === 'none' ? [] : String(a.picked).split(',').map((s) => Math.round(Number(s.trim())));
      if (ns.some((x) => !(x >= 1 && x <= n))) return no(`--picked takes option numbers 1 to ${n} (or none).`);
      f.picked = [...new Set(ns)].sort((p, q) => p - q);
      if (!f.picked.length) delete f.picked;
    }
    const bad = asMock(b, f, a, e);
    if (bad) return no(bad);
    // A proposal set: its options' mocks laid out again beside it (an older board kept them off it, shown on hover).
    if (isProposal(f)) layOptions(b, f);
    return done(f.option && a.option !== undefined ? `${f.id} is now a mock of ${f.for}'s option ${f.option}: ${mockSaid(f)}.` : `Changed ${f.id}.`);
  }
  if (action === 'add') {
    const t = String(a.target || '');
    const had = frameOf(b, t);
    // --for <frame>: in that screen's row unless told another.
    const forF = a.for !== undefined ? frameOf(b, a.for) : null;
    if (a.option !== undefined && !(forF && isProposal(forF))) return no('--option goes with --for <proposal>: the proposal page whose numbered option this picture shows.');
    if (forF && a.option === undefined && a.row === undefined && b.rows?.length && rowOf(b, forF)) a.row = rowOf(b, forF);
    // A placeholder goes in the row of the screen it follows.
    if (t === 'placeholder' && a.row === undefined && a.after && b.rows?.length && frameOf(b, a.after)) a.row = rowOf(b, frameOf(b, a.after)!) || undefined;
    const old = a.replaces !== undefined ? frameOf(b, a.replaces) : null;
    if (a.replaces !== undefined && !old) return no(`No frame ${a.replaces} on ${b.name} to replace.`);
    const g = had ? null : big(old);
    if (typeof g === 'string') return no(g);
    if (g && !old && b.rows?.length) {
      const same = b.frames.find((f) => f.state !== 'archived' && rowOf(b, f) === g.row && f.label?.toLowerCase() === one(a.label, 80).toLowerCase());
      if (same) tips.push(`${same.id} is "${same.label}" in ${g.row} too: --replaces ${same.id} swaps its picture and keeps the old one as a version, one frame per screen`);
    }
    if (a.after && !frameOf(b, a.after)) return no(`No frame ${a.after} on ${b.name}.`);
    const w = a.width === undefined ? undefined : Math.round(Number(a.width));
    if (w !== undefined && !(w >= 200 && w <= 4000)) return no('--width is 200 to 4000.');
    if (had) {
      if (a.label !== undefined) had.label = one(a.label, 80) || undefined;
      // (a picture keeps its shape: its height from its own, not a page's)
      if (w) [had.w, had.h] = [w, had.kind === 'image' && had.iw && had.ih ? Math.round((w * had.ih) / had.iw) : heightFor(w)];
      if (a.after) {
        b.frames.splice(b.frames.indexOf(had), 1);
        insert(b, had, a.after);
      }
      return done(`Changed ${had.id}.`);
    }
    const id = nextId(b.frames, leftIn(e.root, b.name));
    const f: Frame = { id, src: '', w: w ?? 1280, h: 0, state: 'live', ...(a.label ? { label: one(a.label, 80) } : {}) };
    // /cart is a path on this lab, below the lab's folder (path.resolve would read it from the disk's root: "/" always exists there).
    const file = t.startsWith('/') ? path.join(e.root, t) : path.resolve(e.root, t);
    // A phone with a pass adds only what is in the lab's folder: ../ or a link out of it reads nothing on this computer.
    const outside = () => {
      try {
        const rel = path.relative(fs.realpathSync(e.root), fs.realpathSync(file));
        return rel.startsWith('..') || path.isAbsolute(rel);
      } catch {
        return false;
      }
    };
    if (e.guest && t && outside()) return no(`${t}: only a file in the lab's folder.`);
    const isFile = Boolean(t) && fs.existsSync(file) && fs.statSync(file).isFile();
    // A picture: its bytes say what it is (never the name), read once. The lab copies it into the board's folder as a frame of its own.
    const size = isFile ? fs.statSync(file).size : 0;
    if (isFile && size > MAX_IMAGE && /\.(png|jpe?g|webp|gif)$/i.test(t)) return no(`${t}: a picture is at most ${MAX_IMAGE / 1048576} MB.`);
    const head = isFile ? Buffer.alloc(16) : null;
    if (head) {
      const fd = fs.openSync(file, 'r');
      fs.readSync(fd, head, 0, 16, 0);
      fs.closeSync(fd);
    }
    const vext = head && videoExt(head);
    if (vext) {
      if (old) return no('--replaces takes a picture, not a video.');
      if (size > MAX_VIDEO) return no(`${t}: a video is at most ${MAX_VIDEO / 1048576} MB.`);
      const jpg = poster(file, a.posterAt === undefined ? undefined : Number(a.posterAt));
      const info = typeof jpg !== 'string' && imageInfo(jpg);
      if (!info) return no(`${t}: ${typeof jpg === 'string' ? jpg : 'its poster could not be read'}.`);
      const spot = g?.row && !a.after ? { ...spotIn(b, g.row), corner: true } : undefined;
      const added = addImage(e.root, b, jpg as Buffer, info, spot, { label: a.label, after: a.after, width: w, video: { from: file, ext: vext, sync: one(a.sync, 24) }, big: g || undefined });
      if (!('error' in added) && beside(b, added.frame, frameOf(b, a.after))) {
        b.rev++; // (a picture's board is saved as it is added)
        save(e.root, b);
      }
      return 'error' in added ? no(added.error) : { text: `Added ${added.frame.id} (${shown(b, added.frame)})${a.after ? ` after ${a.after}` : ''}.`, board: b };
    }
    // A placeholder for a screen Claude is about to build (Leo, 10 Dec: "add placeholder for screens, so user would know it
    // would be there while waiting"): an empty frame where it will go, shaped like the screen it sits after, drawn as a dashed
    // "building" box until its picture comes with --replaces.
    if (t === 'placeholder' && !old) {
      const next = frameOf(b, a.after);
      const [pw, ph] = next?.kind === 'image' && next.iw && next.ih ? [360, Math.round((360 * next.ih) / next.iw)] : [360, 783];
      const spot = g?.row && !a.after ? { ...spotIn(b, g.row), corner: true } : undefined;
      const added = addImage(e.root, b, blankPng(pw, ph), { ext: 'png', w: pw, h: ph }, spot, { label: a.label || 'New screen', after: a.after, width: w ?? (next?.kind === 'image' ? next.w : 360), big: g || undefined });
      if ('error' in added) return no(added.error);
      added.frame.building = new Date().toISOString();
      beside(b, added.frame, next);
      b.rev++;
      save(e.root, b);
      return { text: `Added ${added.frame.id}, a placeholder "${added.frame.label}"${a.after ? ` after ${a.after}` : ''}: the board shows it being built. Put its picture in with board add ${b.name} <image> --replaces ${added.frame.id}.`, board: b };
    }
    const bytes = isFile && size <= MAX_IMAGE ? fs.readFileSync(file) : null;
    const pic = bytes && imageInfo(bytes);
    if (bytes && pic && old) {
      const placeholder = Boolean(old.building);
      const put = replaceImage(e.root, b, old, bytes, pic, { label: a.label, big: g || undefined });
      return 'error' in put ? no(put.error) : { text: placeholder ? `Put the picture in placeholder ${old.id} (${shown(b, old)}).` : `Replaced ${old.id}'s picture (${shown(b, old)}); the one before is kept as version ${old.versions!.length}.`, board: b };
    }
    // A proposal page given again (--replaces): its copy's words are the new ones, the frame and its mocks stay.
    if (old && !old.kind && old.src === route(b.name, old.id) && isFile && /\.html?$/i.test(t)) {
      copyIn(e, b.name, old.id, fs.readFileSync(file, 'utf8'));
      if (a.label !== undefined) old.label = one(a.label, 80) || undefined;
      return done(`Changed ${old.id}'s page (${old.id}.html).`);
    }
    if (old) return no('--replaces takes a picture (a new screenshot of the same screen) or, for a page in the board\'s folder, its new .html.');
    if (bytes && pic) {
      const spot = g?.row && !a.after ? { ...spotIn(b, g.row), corner: true } : undefined;
      // No --width: a picture shaped like the ones already on the board (a phone shot among phone shots) is drawn at their
      // width, its row's first, else the board's most common, so a 3x shot doesn't come out bigger than the rest (Leo, 10 Dec:
      // "random bigger pictures appearing").
      let fit = w;
      if (fit === undefined && b.rows?.length) {
        const like = b.frames.filter((f) => f.kind === 'image' && f.state !== 'archived' && !f.building && f.iw && f.ih && Math.abs(f.ih! / f.iw! - pic.h / pic.w) < 0.08 * (pic.h / pic.w));
        const inRow = g?.row ? like.filter((f) => rowOf(b, f) === g.row) : [];
        const counts = new Map<number, number>();
        for (const f of inRow.length ? inRow : like) counts.set(f.w, (counts.get(f.w) || 0) + 1);
        const most = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
        if (most && Math.abs(most - Math.min(Math.max(pic.w * boardScale(pic.w, pic.h), 200), 4000)) > 4) {
          fit = most;
          tips.push(`drawn ${most} wide, as the ${inRow.length ? `other screens in ${g!.row}` : 'screens like it on the board'} are (--width N for another size)`);
        }
      }
      const added = addImage(e.root, b, bytes, pic, spot, { label: a.label, after: a.after, width: fit, big: g || undefined });
      if (!('error' in added) && a.option !== undefined) {
        const bad = asMock(b, added.frame, a, e);
        if (bad) return no(bad); // (the picture stays, a frame on the board: set it again)
        b.rev++;
        save(e.root, b);
        return { text: `Added ${added.frame.id}, a mock of ${added.frame.for}'s option ${added.frame.option}: ${mockSaid(added.frame)}.`, board: b };
      }
      if (!('error' in added) && beside(b, added.frame, frameOf(b, a.after))) {
        b.rev++; // (a picture's board is saved as it is added)
        save(e.root, b);
      }
      return 'error' in added ? no(added.error) : { text: `Added ${added.frame.id} (${shown(b, added.frame)})${a.after ? ` after ${a.after}` : ''}.`, board: b };
    }
    if (labPath(t) && !isFile) f.src = t;
    else {
      if (!t || !/\.html?$/i.test(file) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return no(`${t || 'nothing'}: give a frame id, a page like /cart, an .html file to copy in, a picture or a video.`);
      copyIn(e, b.name, id, fs.readFileSync(file, 'utf8'));
      f.src = route(b.name, id);
    }
    f.h = heightFor(f.w);
    // --for <screen>: a proposal, the page beside the screen it changes, its first numbered list its options (each one's mocks:
    // board add <board> mock.png --for <proposal> --option N).
    const scr = a.for !== undefined && a.option === undefined ? frameOf(b, a.for) : null;
    if (a.for !== undefined && a.option === undefined && !scr) return no(`No frame ${a.for} on ${b.name} for the proposal to sit beside.`);
    if (scr) {
      f.for = scr.id;
      if (!a.width) f.w = 640;
      f.h = heightFor(f.w);
      if (b.rows?.length) tips.push(`its options are its page's first numbered list (<ol>); each one's mocks go in a column beside it: board add ${b.name} mock.png --for ${id} --option N`);
    } else if (b.rows?.length) tips.push(`a page on an app's board is one screenshot. A proposal for a screen goes beside it: board add ${b.name} proposal.html --for <screen> --status pick, its options its first numbered list, each option's mocks with board add ${b.name} mock.png --for <proposal> --option N`);
    if (g) {
      Object.assign(f, g);
      for (const k of ['row', 'status', 'branch'] as const) if (f[k] === undefined) delete f[k];
      if (g.row && !a.after) Object.assign(f, spotIn(b, g.row));
    }
    beside(b, f, scr || frameOf(b, a.after));
    insert(b, f, a.after || scr?.id);
    return done(`Added ${id} (${f.src.startsWith('/_lab/') ? `${id}.html` : f.src})${scr ? ` beside ${scr.id}` : a.after ? ` after ${a.after}` : ''}.`);
  }
  if (action === 'move') {
    const f = frameOf(b, a.frame);
    if (!f) return no(`No frame ${a.frame} on ${b.name}.`);
    if (!a.first && !frameOf(b, a.after)) return no('Say where: labit board move <board> <frame> --after <frame> (or --first).');
    if (a.after === f.id) return no('A frame cannot go after itself.');
    b.frames.splice(b.frames.indexOf(f), 1);
    const to = a.first ? null : frameOf(b, a.after);
    if (to && !to.auto && Number.isFinite(to.x) && Number.isFinite(to.y)) {
      // (a board laid out by hand: the gap it leaves closes, and it goes in beside the other, as a proposal does)
      if (!f.auto && Number.isFinite(f.x) && Number.isFinite(f.y)) for (const o of b.frames) if (!o.auto && Number.isFinite(o.x) && o.x! > f.x! && Number.isFinite(o.y) && o.y! < f.y! + f.h && o.y! + o.h > f.y!) o.x! -= f.w + 40;
      beside(b, f, to);
    } else {
      delete f.x;
      delete f.y;
    }
    if (a.first) b.frames.unshift(f);
    else insert(b, f, a.after);
    return done(`${f.id} is now ${a.first ? 'first' : `after ${a.after}`}.`);
  }
  // Clearing a board up, safely: archive takes frames off the board and keeps their files, places and versions, so restore
  // puts them back where they stood. A frame with open pins, or one waiting on the person's pick, stays: archiving it would
  // hide a question or an answer. tidy only says what could go and why; it changes nothing (Leo, 10 Dec: "super safe").
  if (action === 'archive' || action === 'restore') {
    const ids = [...new Set(a.frames || [])];
    const gone = b.frames.filter((f) => f.state === 'archived');
    if (action === 'restore' && !ids.length) return { text: gone.length ? `${gone.length} archived on ${b.name} (restore puts one back where it stood):\n${gone.map((f) => line(b, f)).join('\n')}` : `Nothing is archived on ${b.name}.` };
    const bad = ids.find((i) => !frameOf(b, i));
    if (!ids.length || bad) return no(bad ? `No frame ${bad} on ${b.name}.` : `Name the frames: labit board ${action} <board> <frame>…`);
    if (action === 'restore') {
      const back = ids.filter((i) => frameOf(b, i)!.state === 'archived');
      for (const i of back) frameOf(b, i)!.state = 'live';
      return back.length ? done(`Back on ${b.name}: ${back.join(', ')}.`) : { text: `${ids.join(', ')} ${ids.length > 1 ? 'are' : 'is'} not archived.`, board: b };
    }
    const kept: string[] = [];
    const off: string[] = [];
    for (const i of ids) {
      const f = frameOf(b, i)!;
      const open = e.pins?.(b, f) || 0;
      if (f.state === 'archived') continue;
      if (open) kept.push(`${i} (${open} open pin${open > 1 ? 's' : ''}: answer or resolve them first)`);
      else if (f.status === 'pick') kept.push(`${i} (waits for the person's pick: archive it only once they say so, then board set ${b.name} ${i} --status today first)`);
      else off.push(i);
    }
    for (const i of off) frameOf(b, i)!.state = 'archived';
    const said = `${off.length ? `Archived ${off.join(', ')}: off the board, files kept; labit board restore ${b.name} ${off.join(' ')} puts ${off.length > 1 ? 'them' : 'it'} back.` : 'Nothing archived.'}${kept.length ? `\nKept: ${kept.join('; ')}.` : ''}`;
    return off.length ? done(said) : { text: said, board: b };
  }
  if (action === 'tidy') {
    const live = b.frames.filter((f) => f.state !== 'archived');
    const why = new Map<string, string>();
    const say = (f: Frame, w: string) => !why.has(f.id) && why.set(f.id, w);
    const hour = 3600e3;
    for (const f of live) {
      if (f.building && Date.now() - Date.parse(f.building) > 2 * hour) say(f, 'a placeholder never filled (over 2 h old)');
      if (/\b(debug|overlay|test shot|before|old|draft|tmp|temp)\b/i.test(f.label || '')) say(f, `its name says "${(f.label || '').match(/\b(debug|overlay|test shot|before|old|draft|tmp|temp)\b/i)![0]}"`);
    }
    // A proposal that's built: its options the person didn't pick are history.
    for (const p of live.filter((f) => isProposal(f) && f.status === 'built' && f.picked?.length))
      for (const m of live.filter((f) => f.for === p.id && f.option && !p.picked!.includes(f.option))) say(m, `option ${m.option} of ${p.id}, built with ${p.picked!.join(', ')}`);
    // The same screen twice in a row: the older ones (the newest stays).
    const seen = new Map<string, Frame>();
    for (const f of [...live].reverse()) {
      if (!f.label || f.option || isProposal(f)) continue;
      const k = `${rowOf(b, f)}|${f.label.toLowerCase()}`;
      if (seen.has(k)) say(f, `the same name as ${seen.get(k)!.id}, newer, in its row (replace keeps the old one as a version)`);
      else seen.set(k, f);
    }
    const rows: string[] = [];
    const held: string[] = [];
    for (const f of live) {
      const w = why.get(f.id);
      if (!w) continue;
      const open = e.pins?.(b, f) || 0;
      if (open || f.status === 'pick') held.push(`${f.id} (${open ? `${open} open pin${open > 1 ? 's' : ''}` : 'waits for a pick'})`);
      else rows.push(`${f.id}${f.label ? ` "${f.label}"` : ''}: ${w}`);
    }
    const twins = alike(live, e.looks || {}).filter(([f, g]) => !why.get(f.id)?.includes(g.id) && !why.get(g.id)?.includes(f.id));
    const pairs = twins.map(([f, g, r]) => `${f.id}${f.label ? ` "${f.label}"` : ''} and ${g.id}${g.label ? ` "${g.label}"` : ''} look the same (layout ${r.toFixed(2)})`);
    if (!rows.length && !pairs.length) return { text: `Nothing on ${b.name} looks ready to go${held.length ? ` (kept, they have open pins or wait for a pick: ${held.join(', ')})` : ''}. Nothing changed.`, board: b };
    return { text: `${rows.length ? `Could go from ${b.name} (${rows.length} of ${live.length} frames). Nothing changed:\n${rows.join('\n')}` : `Nothing changed on ${b.name}.`}${held.length ? `\nKept whatever they look like, they have open pins or wait for a pick: ${held.join(', ')}` : ''}${pairs.length ? `\nThe same screen twice (one of each could go; which is the person's call):\n${pairs.join('\n')}` : ''}\nThese are guesses from names, state and a coarse look at the pictures: open each before you propose it. Ask the person first (a proposal on the board, or in your reply), archive only what they agree to (labit board archive ${b.name} <frame>…), never all of it on your own. Archived frames keep their files; labit board restore ${b.name} lists them and puts any back.`, board: b };
  }
  if (action === 'pick') {
    const ids = [...new Set(a.frames || [])];
    const bad = ids.find((i) => !frameOf(b, i));
    if (!ids.length || bad) return no(bad ? `No frame ${bad} on ${b.name}.` : 'Name the frame to keep: labit board pick <board> <frame>');
    const same = b.frames.every((f) => f.state === (ids.includes(f.id) ? (ids.length === 1 ? 'picked' : 'live') : 'archived'));
    if (same) return { text: `${ids.join(', ')} is already ${ids.length === 1 ? 'picked' : 'kept'}.`, board: b };
    for (const f of b.frames) f.state = ids.includes(f.id) ? (ids.length === 1 ? 'picked' : 'live') : 'archived';
    const gone = b.frames.filter((f) => f.state === 'archived').map((f) => f.id);
    return done(`${ids.length === 1 ? `Picked ${ids[0]}` : `Kept ${ids.join(', ')}`}.${gone.length ? ` Archived ${gone.join(', ')}${b.frames.some((f) => gone.includes(f.id) && f.src.startsWith('/_lab/') && !f.kind) ? ' (files kept)' : ''}.` : ''}`, ids.length === 1 ? { picked: frameOf(b, ids[0]) } : {});
  }
  return no(`Unknown board action ${action}. Use new, add, set, move, pick, archive, restore, tidy, list, find or sync.`);
}
