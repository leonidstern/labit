// art: SVGs read from a real page by dom2lay (parts/art/<page>.json), drawn whole like icons. `art <key> w= h= [colour]`
import fs from 'node:fs';
const dir = new URL('./art/', import.meta.url);
const ART = {};
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []) Object.assign(ART, JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8')));
export default {
  art: (n, { N, strs, words, T, col }) => {
    const key = strs(n)[0] ?? words(n)[0];
    const a = ART[key];
    const w = +(n.opt.w ?? a?.vb[2] ?? 16), h = +(n.opt.h ?? a?.vb[3] ?? 16);
    if (!a) return N('box', { w, h, r: 3, bg: 'quiet' });
    const c = words(n).find((x) => T[x]);
    return N('draw', { w, h }, [], { shapes: [{ t: 'svg', x: 0, y: 0, w, h, vb: a.vb, color: c ? col(c) : a.color || '#fff', paths: a.els }] });
  },
};
