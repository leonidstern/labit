// Save = on the board: watches a folder of .lay files; each save compiles the file, and each screen in it is a frame of the
// board "lay <file>" in the lab (made the first time; then its frames' files are written in place, and the lab reloads them).
//   node watch.mjs <folder>      (run from the lab's folder's lay/; LAB = the lab's folder, LABIT = its local.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compile, DEPS } from './lay.mjs';
import { blitzCheck, hasBlitz } from './blitz.mjs';
// (a frame already on the board is sent to the lab, which draws it at once; a file written is the way when that fails)
const dir = path.resolve(process.argv[2] || 'live');
const LAB = path.resolve(process.env.LAB || '..');
const LABIT = process.env.LABIT || path.join(LAB, '../labit-race-nopics/local.mjs');
const { findLab, labCall } = await import(path.join(path.dirname(LABIT), 'lib/labcall.ts'));
fs.mkdirSync(path.join(dir, '.out'), { recursive: true });
const run = (...a) => execFileSync('node', [LABIT, ...a], { cwd: LAB, encoding: 'utf8' });
const seen = new Map();
const sent = new Map(); // board/frame -> the drawing last sent
const send = async (board, id, html) => {
  const lab = findLab(LAB);
  try {
    const r = lab && (await labCall(lab.server, '/_lab/api/board', { action: 'frame', name: board, id, html }, { name: 'lay' }));
    if (r?.status === 200) return 'sent';
  } catch {}
  fs.writeFileSync(path.join(LAB, '.lab/boards', board, `${id}.html`), html);
  return 'file';
};
const save = (file) => {
  const t0 = performance.now();
  const base = path.basename(file, '.lay');
  const src = fs.readFileSync(file, 'utf8');
  if (!src.trim() || seen.get(file) === src) return; // (empty: caught between an editor's truncate and its write)
  seen.set(file, src);
  let screens;
  try { screens = compile(src, path.dirname(path.resolve(file)), { mark: hasBlitz() }); } catch (e) { return console.log(`${base}: ${e.message}`); }
  for (const d of DEPS) watchDep(d, file); // (an included part or a for's .json: its save is this file's save too)
  const mapFile = path.join(dir, '.out', `${base}.json`);
  const map = fs.existsSync(mapFile) ? JSON.parse(fs.readFileSync(mapFile, 'utf8')) : null;
  let board = map?.board;
  if (!board) board = /boards\/([^/]+)\.json/.exec(run('board', 'new', `lay ${base}`, '--of', '/index'))[1];
  const ids = map?.ids || [];
  const jf = path.join(LAB, '.lab/boards', `${board}.json`);
  const sends = [];
  screens.forEach((sc, i) => {
    if (!ids[i]) {
      const tmp = path.join(dir, '.out', `${base}-${i + 1}.html`);
      fs.writeFileSync(tmp, sc.svg);
      ids[i] = /Added (\S+)/.exec(run('board', 'add', board, tmp, '--width', String(sc.w), '--label', sc.name))[1];
    } else if (sent.get(`${board}/${ids[i]}`) !== sc.svg) sends.push(send(board, ids[i], sc.svg).then((how) => (sent.set(`${board}/${ids[i]}`, sc.svg), how))); // (a screen that came out the same is not sent)
  });
  // sizes and names as the file says; the frames side by side
  const b = JSON.parse(fs.readFileSync(jf, 'utf8'));
  let changed = false;
  screens.forEach((sc, i) => {
    const f = b.frames.find((x) => x.id === ids[i]);
    if (f && (f.h !== sc.h || f.w !== sc.w || f.label !== sc.name)) Object.assign(f, { h: sc.h, w: sc.w, label: sc.name, x: 40 + i * (sc.w + 40), y: 40 }), (changed = true);
  });
  if (changed) fs.writeFileSync(jf, JSON.stringify(b, null, 2));
  fs.writeFileSync(mapFile, JSON.stringify({ board, ids }));
  // the HTML export beside it (after the frames are on their way: the board's send goes first)
  setImmediate(() => screens.forEach((sc, i) => fs.writeFileSync(path.join(dir, '.out', `${base}-${i + 1}.web.html`), sc.html)));
  Promise.all(sends).then((how) => console.log(`${base}: ${screens.length} screen(s) → board ${board} in ${Math.round(performance.now() - t0)} ms (${how.join(', ') || 'new'})`));
  // the drift check on every save, after the board has it: lay's boxes against Blitz's layout of the same HTML (blitz.mjs)
  // and, from the same layout, each screen's picture and its boxes, for an agent to look at with no browser:
  // .out/<file>-N.png (2x) and .out/<file>-N.boxes.json ([kind, text or component, x, y, w, h] each, in lay's px)
  if (hasBlitz()) blitzCheck(screens, { png: path.join(dir, '.out'), name: (i) => `${base}-${i + 1}`, scale: 2 }).then((rs) => { screens.forEach((sc, i) => fs.writeFileSync(path.join(dir, '.out', `${base}-${i + 1}.boxes.json`), JSON.stringify({ screen: sc.name, w: sc.w, h: sc.h, boxes: sc.marks.map((m) => [m.kind, m.s ?? m.comp ?? null, +m.x.toFixed(1), +m.y.toFixed(1), +m.w.toFixed(1), +m.h.toFixed(1)]) }))); for (const r of rs) if (r.off.length) console.log(`  ${base} · ${r.name}: ${r.off.length} box(es) more than 2px off the browser's: ${r.off.slice(0, 3).map((o) => `${o.m.s ? `"${o.m.s.slice(0, 20)}"` : o.m.kind} ${o.d === Infinity ? 'missing' : Math.round(o.d) + 'px'}`).join(', ')}`); }, () => {});
};
// Each file watched on its own (kqueue: told in ~0.1 ms) and the folder too, for new files (FSEvents: ~12 ms on a Mac, so
// not the way a save comes). An editor that saves by writing a new file and renaming it ends a file's watch: watched again.
const files = new Map();
const watchFile = (f) => {
  if (files.has(f) || !fs.existsSync(f)) return;
  const w = fs.watch(f, (ev) => {
    if (ev === 'rename') { w.close(); files.delete(f); setTimeout(() => { watchFile(f); fs.existsSync(f) && save(f); }, 1); return; }
    save(f);
  });
  files.set(f, w);
};
// (a file another includes: watched for them, not drawn itself unless it is in the folder)
const deps = new Map(); // dep -> the files that read it
const watchDep = (d, by) => {
  if (!deps.has(d)) {
    deps.set(d, new Set());
    if (!fs.existsSync(d)) return;
    const again = () => { for (const f of deps.get(d)) { seen.delete(f); save(f); } };
    const w = fs.watch(d, (ev) => { if (ev === 'rename') { w.close(); deps.delete(d); setTimeout(again, 1); return; } again(); });
  }
  deps.get(d).add(by);
};
for (const f of fs.readdirSync(dir)) if (f.endsWith('.lay')) { save(path.join(dir, f)); watchFile(path.join(dir, f)); }
fs.watch(dir, (ev, f) => { if (!f?.endsWith('.lay')) return; const p = path.join(dir, f); if (fs.existsSync(p)) { watchFile(p); save(p); } });
console.log(`watching ${dir}`);
