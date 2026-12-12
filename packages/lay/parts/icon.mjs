// icons: `icon <name> [size] [colour]` (16 px, dim).
// Line icons drawn on a 24-unit grid (like Lucide) from the shapes the GPU board draws: circle, rect, line, poly.
// Stroke is 1.5 px at 16 px and scales with size.
const arc = (cx, cy, rx, ry, a0, a1, steps = 10) => {
  const p = [];
  for (let i = 0; i <= steps; i++) { const a = ((a0 + ((a1 - a0) * i) / steps) * Math.PI) / 180; p.push(cx + rx * Math.cos(a), cy + ry * Math.sin(a)); }
  return p;
};
const L = (x1, y1, x2, y2) => ({ t: 'line', x1, y1, x2, y2 });
const P = (...points) => ({ t: 'poly', points: points.flat() });
const C = (cx, cy, r, fill) => ({ t: 'circle', cx, cy, r, fill });
const R = (x, y, w, h, r) => ({ t: 'rect', x, y, w, h, r });
const star = () => { const p = []; for (let i = 0; i <= 10; i++) { const a = ((-90 + i * 36) * Math.PI) / 180, r = i % 2 ? 4.2 : 9.5; p.push(12 + r * Math.cos(a), 12.8 + r * Math.sin(a)); } return P(p); };
const gear = () => { const s = [C(12, 12, 6.3), C(12, 12, 2.5)]; for (let i = 0; i < 6; i++) { const a = ((i * 60 + 30) * Math.PI) / 180; s.push({ ...L(12 + 6.3 * Math.cos(a), 12 + 6.3 * Math.sin(a), 12 + 8.8 * Math.cos(a), 12 + 8.8 * Math.sin(a)), w: 1.9 }); } return s; };

export const ICONS = {
  search: () => [C(10.5, 10.5, 6.8), L(15.5, 15.5, 20.5, 20.5)],
  'chevron-down': () => [P(6, 9, 12, 15, 18, 9)],
  'chevron-up': () => [P(6, 15, 12, 9, 18, 15)],
  'chevron-right': () => [P(9, 6, 15, 12, 9, 18)],
  'chevron-left': () => [P(15, 6, 9, 12, 15, 18)],
  'arrow-up-right': () => [L(7, 17, 17, 7), P(8, 7, 17, 7, 17, 16)],
  close: () => [L(6, 6, 18, 18), L(18, 6, 6, 18)],
  plus: () => [L(12, 5, 12, 19), L(5, 12, 19, 12)],
  star: () => [star()],
  copy: () => [R(8.5, 8.5, 12.5, 12.5, 2.2), P(4.5, 15.5, 3, 15.5, 3, 3, 15.5, 3, 15.5, 4.5)],
  clock: () => [C(12, 12, 9), P(12, 7, 12, 12, 15.5, 14)],
  user: () => [C(12, 8, 4), P(arc(12, 21, 8, 7.5, 180, 360, 12))],
  trophy: () => [P(7, 4, 7, 9, arc(12, 9, 5, 5.5, 180, 0, 10).slice(2), 17, 4, 7, 4), P(7, 5.5, 4, 5.5, 4, 7.5, 7.6, 11), P(17, 5.5, 20, 5.5, 20, 7.5, 16.4, 11), L(12, 14.5, 12, 19), L(8, 20, 16, 20)],
  fuel: () => [R(4.5, 3, 9, 18, 2), L(3, 21, 15, 21), L(4.5, 10, 13.5, 10), P(13.5, 12.5, 16.5, 12.5, 16.5, 17.5, arc(18.25, 17.5, 1.75, 1.75, 180, 0, 6).slice(2), 20, 8.5, 17, 5.5)],
  layers: () => [P(12, 3, 21, 8, 12, 13, 3, 8, 12, 3), P(3, 12.5, 12, 17.5, 21, 12.5), P(3, 16.5, 12, 21.5, 21, 16.5)],
  settings: gear,
  bell: () => [P(4, 17, 6, 14.5, 6, 10, arc(12, 10, 6, 6.5, 180, 360, 10).slice(2), 18, 14.5, 20, 17, 4, 17), L(10, 20.5, 14, 20.5)],
  wallet: () => [R(3, 6, 18, 14.5, 2.5), P(5.5, 6, 15.5, 3, 16.5, 6), R(15, 10.5, 6, 5.5, 1.5), C(17.8, 13.25, 0.9, true)],
  chart: () => [P(3, 3, 3, 21, 21, 21), P(7, 16, 11, 11, 14, 14, 20, 7)],
  swap: () => [L(4, 8, 20, 8), P(16, 4, 20, 8, 16, 12), L(20, 16, 4, 16), P(8, 12, 4, 16, 8, 20)],
  check: () => [P(5, 12.5, 10, 17.5, 19, 7)],
  info: () => [C(12, 12, 9), L(12, 11, 12, 16.5), C(12, 7.8, 1.25, true)],
  external: () => [P(18, 13.5, 18, 21, 3, 21, 3, 6, 10.5, 6), P(15, 3, 21, 3, 21, 9), L(10, 14, 21, 3)],
  menu: () => [L(4, 6, 20, 6), L(4, 12, 20, 12), L(4, 18, 20, 18)],
  dot: () => [C(12, 12, 4, true)],
};

// Each icon is one <svg viewBox> of paths: the project's own pack where it has one (a theme's `icons "file.json"`
// line, or a file's `icons <theme>`: themes/cooking-icons.json is Cooking's, from cooking-frontend's src/shared/ui/icons,
// drawn at xs 14 / s 18 / m 24), else the shapes above as a single stroked path. lay itself holds no project's icons.
// The board draws it whole, like a word (labit: nested <svg> → Path2D). A pack: { alias: {our name: its name}, icons }.
const f2 = (v) => +v.toFixed(2);
const circ = (cx, cy, r) => `M${f2(cx - r)} ${f2(cy)}a${f2(r)} ${f2(r)} 0 1 0 ${f2(2 * r)} 0a${f2(r)} ${f2(r)} 0 1 0 ${f2(-2 * r)} 0z`;
const rrect = (x, y, w, h, r = 0) => (r ? `M${f2(x + r)} ${f2(y)}h${f2(w - 2 * r)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(r)} ${f2(r)}v${f2(h - 2 * r)}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-r)} ${f2(r)}h${f2(-(w - 2 * r))}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-r)} ${f2(-r)}v${f2(-(h - 2 * r))}a${f2(r)} ${f2(r)} 0 0 1 ${f2(r)} ${f2(-r)}z` : `M${x} ${y}h${w}v${h}h${-w}z`);
const pathsOf = (name) => {
  const strokes = [], fills = [];
  for (const q of ICONS[name]()) {
    if (q.t === 'circle') (q.fill ? fills : strokes).push(circ(q.cx, q.cy, q.r));
    else if (q.t === 'rect') strokes.push(rrect(q.x, q.y, q.w, q.h, q.r));
    else if (q.t === 'line') strokes.push(`M${f2(q.x1)} ${f2(q.y1)}L${f2(q.x2)} ${f2(q.y2)}`);
    else strokes.push('M' + q.points.map(f2).reduce((a, v, i) => a + (i % 2 ? ` ${v}` : i ? `L${v}` : `${v}`), ''));
  }
  return [...(strokes.length ? [{ d: strokes.join(''), fill: 'none', stroke: 'currentColor', sw: 1.6, cap: 'round', join: 'round' }] : []), ...fills.map((d) => ({ d, fill: 'currentColor' }))];
};
// (the drawing made for this size: xs 14, s 18, m 24 — else the nearest)
const drawingFor = (sizes, z) => { const at = { xs: 14, s: 18, m: 24 }; return Object.keys(sizes).sort((a, b) => Math.abs(at[a] - z) - Math.abs(at[b] - z))[0]; };
export const iconNames = (pack) => [...new Set([...Object.keys(pack?.icons || {}), ...Object.keys(pack?.alias || {}), ...Object.keys(ICONS)])];
const iconNode = (n, { N, nums, words, T, col, icons: pack }, dflt = 16) => {
  const COOK = pack?.icons || {}, ALIAS = pack?.alias || {};
  const z = nums(n)[0] ?? dflt;
  const name = words(n).find((w) => COOK[ALIAS[w]] || COOK[w] || ICONS[w]) || 'dot';
  const c = words(n).find((w) => w !== name && (T[w] || /^#|^rgb/.test(w))) || 'dim';
  const ck = COOK[ALIAS[name]] || COOK[name];
  const icon = ck ? ck[drawingFor(ck, z)] : { vb: [0, 0, 24, 24], els: pathsOf(name) };
  const [vw, vh] = [icon.vb[2], icon.vb[3]];
  const k = z / Math.max(vw, vh);
  return N('draw', { w: z, h: z }, [], { shapes: [{ t: 'svg', x: (z - vw * k) / 2, y: (z - vh * k) / 2, w: vw * k, h: vh * k, vb: icon.vb, color: col(c), paths: icon.els }] });
};

export default {
  icon: (n, ctx) => iconNode(n, ctx),
};
