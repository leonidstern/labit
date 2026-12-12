// art: SVGs read from a real page by dom2lay (the project's art/<page>.json), drawn whole like icons. `art <key> w= h= [colour]`
import fs from 'node:fs';
import path from 'node:path';
const ARTS = new Map(); // (each project's art, read once: dir → key → svg)
const artOf = (dir) => {
  if (!ARTS.has(dir)) {
    const d = path.join(dir, 'art'), all = {};
    for (const f of fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort() : []) Object.assign(all, JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')));
    ARTS.set(dir, all);
  }
  return ARTS.get(dir);
};
export default {
  art: (n, { N, strs, words, T, col, dir }) => {
    const key = strs(n)[0] ?? words(n)[0];
    const a = artOf(dir)[key];
    const w = +(n.opt.w ?? a?.vb[2] ?? 16), h = +(n.opt.h ?? a?.vb[3] ?? 16);
    if (!a) return N('box', { w, h, r: 3, bg: 'quiet' });
    const c = words(n).find((x) => T[x]);
    return N('draw', { w, h }, [], { shapes: [{ t: 'svg', x: 0, y: 0, w, h, vb: a.vb, color: c ? col(c) : a.color || '#fff', paths: a.els }] });
  },
};
