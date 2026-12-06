<script>
{
const D = JSON.parse(document.getElementById('data').textContent);
const M = JSON.parse(document.getElementById('map').textContent);
const PALETTE = { browser: '#0b6bcb', front: '#0b6bcb', server: '#e07b00', cli: '#c2410c', design: '#e0458f', agents: '#e5484d', hosted: '#12a594', checks: '#28a745', tests: '#28a745', docs: '#b8930a', ci: '#5e5ce6', bench: '#8e44ad', examples: '#a2845e', other: '#8e8e93' };
const colorOf = (g) => PALETTE[g] || inkA(.42);
const DARKQ = matchMedia('(prefers-color-scheme: dark)'); let T;
function theme() { T = DARKQ.matches
  ? { dark: 1, rgb: '244,244,245', page: '#1b1b1a', card: '#1c1c1e', ink: '#f4f4f5', mute: 'rgba(255,255,255,.5)', hair: 'rgba(244,244,245,.16)', shadow: 'rgba(0,0,0,.6)', veil: 'rgba(0,0,0,.72)', green: '#34c759', amber: '#f0a040', str: '#7ee787', kw: '#d2a8ff' }
  : { dark: 0, rgb: '20,20,20', page: '#f7f7f7', card: '#ffffff', ink: '#141414', mute: 'rgba(0,0,0,.5)', hair: 'rgba(20,20,20,.14)', shadow: 'rgba(0,0,0,.10)', veil: 'rgba(247,247,247,.78)', green: 'rgb(36,160,70)', amber: '#e08a1a', str: '#1a7f37', kw: '#a626a4' }; }
theme();
const inkA = (a) => `rgba(${T.rgb},${a})`;
// ---------- files, and the links read from code (or guessed) between them; the same in both views ----------
const CW = 200, CHH = 116, HEAD = 16;
const CH = 0.55, COLL = 100, COLW = 84 * CH, CG = 4, RG = 6;
const files = D.files.map((f) => {
  const cols = Math.max(1, Math.ceil(f.L.length / COLL)), want = CW / (CHH - HEAD);
  const r = Math.min(cols, Math.max(1, Math.round(Math.sqrt(cols * (COLL + RG) / (COLW + CG) * want)))), rows = Math.ceil(cols / r);
  const wc = r * (COLW + CG) - CG, hc = rows > 1 ? rows * (COLL + RG) - RG : Math.max(1, Math.min(COLL, f.L.length));
  return { ...f, hs: f.h, kind: 'file', cols, r, wc, hc, sc: Math.min((CW - 8) / wc, (CHH - HEAD - 6) / hc), w: CW, h: CHH, fn: f.s.filter((x) => !x.t).length, tn: f.s.filter((x) => x.t).length };
});
const byPath = new Map(files.map((f) => [f.p, f]));
const WAYS = { import: 'imports', name: 'named after', mention: 'names the path of', route: 'uses a route of' };
const WAY = { import: 'imports it', name: 'named after it', mention: 'names its path', route: 'uses a /_lab/ route it serves' };
// k: imp (imports, with the functions it calls), test, http. guess: true when not read from code.
const edges = [];
for (const f of files) {
  const tw = new Map((f.t || []).map((t, i) => [t, (f.tw || [])[i] || 'name']));
  for (const t of f.i) { const b = byPath.get(t); if (!b) continue; const cs = (f.c || []).filter((c) => c.to === t);
    edges.push({ a: f, b, k: f.a === 'tests' && tw.get(t) === 'import' ? 'test' : 'imp', fns: [...new Set(cs.map((c) => c.fn))], n: cs.reduce((s, c) => s + c.n, 0), guess: false, way: 'import' }); }
  for (const [t, w] of tw) if (w !== 'import' && byPath.has(t)) edges.push({ a: f, b: byPath.get(t), k: 'test', fns: [], guess: true, way: w });
  if (f.hs.length && ['front', 'hosted', 'agents'].includes(f.a) && byPath.has('local.mjs')) edges.push({ a: f, b: byPath.get('local.mjs'), k: 'http', why: f.hs, fns: [], guess: false, way: 'http' });
}
const outE = new Map(files.map((f) => [f, []])), inE = new Map(files.map((f) => [f, []]));
for (const e of edges) { outE.get(e.a).push(e); inE.get(e.b).push(e); }
const stem = (p) => p.split('/').pop().replace(/\.(test|spec)?\.?(ts|mjs|js|md|yml|css|html|json|sh)$/, '').replace(/\.test$/, '');
// ---------- automatic parts: Louvain communities on the code graph, named from their hub file (no LLM) ----------
function louvain(n, adj, gamma) {
  let map = [...Array(n).keys()], G = adj;
  for (let level = 0; level < 12; level++) {
    const N = G.length, k = G.map((m) => [...m.values()].reduce((s, w) => s + w, 0)), m2 = k.reduce((s, x) => s + x, 0) || 1;
    const c = [...Array(N).keys()], tot = k.slice(); let moved = true, any = false;
    for (let pass = 0; moved && pass < 30; pass++) { moved = false;
      for (let i = 0; i < N; i++) {
        const wc = new Map(); for (const [j, w] of G[i]) if (j !== i) wc.set(c[j], (wc.get(c[j]) || 0) + w);
        tot[c[i]] -= k[i]; let best = c[i], bg = (wc.get(c[i]) || 0) - gamma * tot[c[i]] * k[i] / m2;
        for (const [cc, w] of wc) { const g = w - gamma * tot[cc] * k[i] / m2; if (g > bg + 1e-9) { bg = g; best = cc; } }
        tot[best] += k[i]; if (best !== c[i]) { c[i] = best; moved = true; any = true; }
      } }
    const ids = new Map(); c.forEach((x, i) => { if (!ids.has(x)) ids.set(x, ids.size); c[i] = ids.get(x); });
    map = map.map((x) => c[x]); if (!any || ids.size === N) break;
    const NG = [...Array(ids.size)].map(() => new Map());
    G.forEach((m, i) => { for (const [j, w] of m) NG[c[i]].set(c[j], (NG[c[i]].get(c[j]) || 0) + w); }); G = NG;
  }
  return map;
}
function autoModel() {
  const src = files.filter((f) => f.a !== 'tests'), ix = new Map(src.map((f, i) => [f, i])), adj = src.map(() => new Map());
  for (const e of edges) { if (e.k === 'test' || !ix.has(e.a) || !ix.has(e.b) || e.a === e.b) continue; if (e.k === 'http') continue;
    const i = ix.get(e.a), j = ix.get(e.b), w = 1 + Math.log2(1 + (e.n || 0)); adj[i].set(j, (adj[i].get(j) || 0) + w); adj[j].set(i, (adj[j].get(i) || 0) + w); }
  const cm = louvain(src.length, adj, 1.0), buckets = new Map();
  src.forEach((f, i) => { const alone = !adj[i].size; const key = alone ? 'dir:' + (f.p.includes('/') ? f.p.split('/')[0] : '(root)') : 'c' + cm[i]; if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(f); });
  // a lone file joins the folder bucket of its area
  for (const [key, ff] of [...buckets]) if (ff.length === 1 && !key.startsWith('dir:')) { const f = ff[0], k2 = 'dir:' + (f.p.includes('/') ? f.p.split('/')[0] : '(root)'); if (buckets.has(k2)) { buckets.get(k2).push(f); buckets.delete(key); } }
  const comps = [], gOf = new Map();
  const groupFor = (area) => { if (!gOf.has(area)) gOf.set(area, { id: area, label: (D.meta.areas.find((a) => a[0] === area) || [, area])[1], description: '', kind: 'group', comps: [] }); return gOf.get(area); };
  const inDeg = (f, set) => edges.filter((e) => e.k !== 'test' && ((e.a === f && set.has(e.b)) || (e.b === f && set.has(e.a)))).length;
  let n = 0;
  for (const [key, ff] of buckets) {
    const set = new Set(ff), ranked = ff.map((f) => [f, inDeg(f, set)]).sort((a, b) => b[1] - a[1] || b[0].L.length - a[0].L.length).map((x) => x[0]);
    const area = Object.entries(ff.reduce((m, f) => ((m[f.a] = (m[f.a] || 0) + f.L.length + 1), m), {})).sort((a, b) => b[1] - a[1])[0][0];
    const dirs = Object.entries(ff.reduce((m, f) => ((m[f.d] = (m[f.d] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
    const label = key.startsWith('dir:') ? key === 'dir:(root)' ? 'Files at the top' : `${key.slice(4)}/` : (dirs[0][0] === '.' ? '' : dirs[0][0].split('/').slice(-2).join('/') + ': ') + [...new Set(ranked.map((f) => stem(f.p)))].slice(0, 2).join(', ') + (ff.length > 2 ? ` +${ff.length - 2}` : '');
    const desc = key.startsWith('dir:') ? `${ff.length} file${ff.length > 1 ? 's' : ''} with no code links, kept by folder.` : `${ff.length} files that use each other most, around ${ranked[0].p}${dirs.length ? `; mostly in ${dirs[0][0]}/` : ''}.`;
    const c = { id: 'a' + n++, label, description: desc, kind: 'comp', files: ff, hub: ranked[0], parent: groupFor(area), paths: dirs.slice(0, 4).map((d) => d[0] + '/') };
    c.parent.comps.push(c); comps.push(c); for (const f of ff) f.parent = c;
  }
  // tests sit next to each other, grouped by the part they test most
  const tByPart = new Map();
  for (const t of files.filter((f) => f.a === 'tests')) {
    const votes = new Map(); for (const e of outE.get(t)) if (e.b.a !== 'tests' && e.b.parent) votes.set(e.b.parent, (votes.get(e.b.parent) || 0) + (e.guess ? 1 : 3));
    const best = [...votes].sort((a, b) => b[1] - a[1])[0]; const key = best ? best[0] : null;
    if (!tByPart.has(key)) tByPart.set(key, []); tByPart.get(key).push(t);
  }
  for (const [p, ff] of tByPart) { const c = { id: 'a' + n++, label: p ? `Tests of ${p.label}` : 'Tests linked to nothing', description: p ? `${ff.length} test files whose links point most at ${p.label}.` : `${ff.length} test files with no link to a source file (they drive the lab through its pages).`, kind: 'comp', files: ff, parent: groupFor('tests'), paths: [], of: p };
    c.parent.comps.push(c); comps.push(c); for (const f of ff) f.parent = c; }
  for (const g of gOf.values()) g.description = `${g.comps.length} parts found from the code`;
  const order = [['front', 'server', 'hosted'], ['agents', 'ci', 'docs'], ['tests', 'bench', 'examples', 'other']];
  const groups = order.flat().map((id) => gOf.get(id)).filter(Boolean);
  // part links = the file links between them, named by what is called
  const m = new Map();
  for (const e of edges) { const A = e.a.parent, B = e.b.parent; if (A === B) continue; const key = A.id + '>' + B.id;
    const v = m.get(key) || { a: A, b: B, es: [], fns: new Set() }; v.es.push(e); for (const f of e.fns) v.fns.add(f); m.set(key, v); }
  const links = [...m.values()].map((v) => { const fns = [...v.fns], read = v.es.filter((e) => !e.guess), k = v.es[0].k;
    const label = k === 'test' ? 'tests' : k === 'http' ? 'calls over HTTP' : fns.length ? fns.slice(0, 2).map((x) => x + '()').join(', ') + (fns.length > 2 ? ` +${fns.length - 2}` : '') : `imports ${v.es.length}`;
    return { a: v.a, b: v.b, label, ev: (read[0] || v.es[0]).a.p, proof: v.es, dashed: !read.length, how: read.length ? `${read.length} link${read.length > 1 ? 's' : ''} read from code` : 'guessed (' + [...new Set(v.es.map((e) => WAY[e.way]))].join(', ') + ')' }; });
  return { groups, comps, actors: [], links, rows: order.map((r) => r.map((id) => gOf.get(id)).filter(Boolean)).filter((r) => r.length), title: M.title + ' (parts found from code)', about: `${comps.length} parts found by clustering the import and call graph` };
}
function writtenModel() {
  const groups = M.groups.map((g) => ({ ...g, kind: 'group', comps: [] })), gById = new Map(groups.map((g) => [g.id, g]));
  const comps = M.components.filter((c) => c.spec !== 'ds:undrawn' || (typeof DS !== 'undefined' && DS.undrawn.length)).map((c) => ({ ...c, kind: 'comp', files: [], parent: gById.get(c.group) }));
  for (const c of comps) c.parent.comps.push(c);
  const actors = (M.actors || []).map((a) => ({ ...a, kind: 'actor' })), nodeById = new Map([...comps, ...actors].map((n) => [n.id, n]));
  let other = null;
  for (const f of files) {
    let best = null, score = -1;
    for (const c of comps) for (const p of c.paths || []) { const sc = p === f.p ? 1e4 : p.endsWith('/') && f.p.startsWith(p) ? p.length : -1; if (sc > score) { score = sc; best = c; } }
    if (!best) { if (!other) { const g = { id: 'other', label: 'Not on the map yet', description: 'Files no part names.', kind: 'group', comps: [] }; groups.push(g); gById.set('other', g); other = { id: 'otherfiles', label: 'Other files', description: '', kind: 'comp', files: [], parent: g, paths: [] }; g.comps.push(other); comps.push(other); } best = other; }
    best.files.push(f); f.parent = best;
  }
  // each written link is checked against the code: read if files of one part really import, call or test files of the other
  const links = M.edges.filter((e) => nodeById.has(e.from) && nodeById.has(e.to)).map((e) => {
    const a = nodeById.get(e.from), b = nodeById.get(e.to);
    const proof = a.kind === 'comp' && b.kind === 'comp' ? edges.filter((x) => !x.guess && ((x.a.parent === a && x.b.parent === b) || (x.a.parent === b && x.b.parent === a))) : [];
    const evOk = e.evidence && byPath.has(e.evidence), read = !e.dashed && (proof.length > 0 || evOk);
    return { a, b, quiet: !!e.quiet, label: e.label, ev: e.evidence, proof, dashed: !read, how: proof.length ? `${proof.length} link${proof.length > 1 ? 's' : ''} read from code` : evOk && !e.dashed ? `read in ${e.evidence}` : 'guessed (no file shows it)' };
  });
  const rows = (M.rows || [groups.map((g) => g.id)]).map((r) => r.map((id) => gById.get(id)).filter(Boolean)); if (other) rows.push([gById.get('other')]);
  return { groups, comps, actors, links, rows, title: M.title, about: M.about };
}
// ---------- layout ----------
function layer(ff) {
  const set = new Set(ff), lvl = new Map(ff.map((f) => [f, 0]));
  for (let pass = 0; pass < ff.length; pass++) { let moved = false; for (const e of edges) if (e.k === 'imp' && set.has(e.a) && set.has(e.b) && lvl.get(e.b) < lvl.get(e.a) + 1 && lvl.get(e.a) < 12) { lvl.set(e.b, lvl.get(e.a) + 1); moved = true; } if (!moved) break; }
  const wrap = Math.max(4, Math.ceil(Math.sqrt(ff.length * 1.7))), rows = [];
  for (const L of [...new Set(lvl.values())].sort((a, b) => a - b)) { const row = ff.filter((f) => lvl.get(f) === L).sort((a, b) => b.L.length - a.L.length); for (let i = 0; i < row.length; i += wrap) rows.push(row.slice(i, i + wrap)); }
  const GX = 44, GY = 74; let y = 0, W = 0;
  for (const row of rows) { row.rw = row.length * CW + (row.length - 1) * GX; W = Math.max(W, row.rw); }
  for (const row of rows) { let x = (W - row.rw) / 2; for (const f of row) { f.x = x; f.y = y; x += CW + GX; } y += CHH + GY; }
  return { w: W, h: Math.max(0, y - GY) };
}
function shelf(items, gap, target) {
  let x = 0, y = 0, row = 0, W = 0;
  for (const it of items) { if (x > 0 && x + it.w > target) { x = 0; y += row + gap; row = 0; } it.x = x; it.y = y; x += it.w + gap; row = Math.max(row, it.h); W = Math.max(W, it.x + it.w); }
  return { w: W, h: y + row };
}
// ---------- Design: every labit component, drawn from its CSS, each linked to its rules and the code that builds it ----------
// A family is a part of the Design area; its components are tiles. Zoom: a tile's name → the drawing → its states and
// sources → the CSS rules themselves, line by line.
const CSSR = (D.meta.css && D.meta.css.rules) || [], CSSU = (D.meta.css && D.meta.css.use) || {}, CSSL = (D.meta.css && D.meta.css.lit) || [];
const bn = (p) => p.slice(p.lastIndexOf('/') + 1), pl = (n, w) => `${n} ${n === 1 ? w : w + 's'}`;
const DW = 460, DH = 230, TW = 460, TH = 700, TG = 44, TCOLS = 4;
// ---- drawing kit, in CSS pixels of the real widget (the tile scales it) ----
let S = 1; // screen px per tile unit, for shadows and the smallest text
const K = () => ({ bg: T.card, fg: T.ink, mute: T.mute, soft: inkA(.05), hover: inkA(.1), line: inkA(.15), edge: T.dark ? '#48484a' : '#c7c7cc', green: T.dark ? 'rgb(52,199,89)' : 'rgb(36,160,70)', gpin: 'rgb(52,199,89)', gsoft: T.dark ? 'rgba(52,199,89,.22)' : 'rgba(52,199,89,.15)', amber: T.dark ? '#f0a040' : '#e08a1a', red: '#e5484d', bgOn: T.dark ? '#2c2c2e' : '#fff' });
let C;
const g = {
  box(x, y, w, h, r, o = {}) {
    if (o.sh) { ctx.save(); ctx.shadowColor = T.dark ? 'rgba(0,0,0,.5)' : 'rgba(0,0,0,.12)'; ctx.shadowBlur = (o.sh === 2 ? 26 : 10) * S; ctx.shadowOffsetY = (o.sh === 2 ? 8 : 2) * S; }
    ctx.beginPath(); if (Array.isArray(r)) ctx.roundRect(x, y, w, h, r); else rr(x, y, w, h, r);
    if (o.fill !== null) { ctx.fillStyle = o.fill || C.bg; ctx.fill(); }
    if (o.sh) ctx.restore();
    if (o.edge || o.sh) { ctx.strokeStyle = o.edge === true || !o.edge ? inkA(.14) : o.edge; ctx.lineWidth = o.lw || Math.max(.5, .6 / S); if (o.dash) ctx.setLineDash(o.dash); ctx.stroke(); ctx.setLineDash([]); }
  },
  t(s, x, y, size = 13, col, wt = 400, al = 'left', mono) { if (size * S < 2.2) { if (size * S > .6) { ctx.fillStyle = inkA(.12); const w = s.length * size * .5; ctx.fillRect(al === 'right' ? x - w : al === 'center' ? x - w / 2 : x, y - size * .3, w, size * .55); } return; }
    ctx.font = `${wt} ${size}px ${mono ? MONOF : SANS}`; ctx.fillStyle = col || C.fg; ctx.textAlign = al; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; return ctx.measureText(s).width; },
  w(s, size = 13, wt = 400) { ctx.font = `${wt} ${size}px ${SANS}`; return ctx.measureText(s).width; },
  dot(x, y, r, col) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); },
  line(x1, y1, x2, y2, col, w = 1, dash) { ctx.strokeStyle = col; ctx.lineWidth = w; if (dash) ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]); },
  tear(x, y, s, r2) { ctx.beginPath(); ctx.roundRect(x, y, s, s, [s / 2, s / 2, s / 2, r2 ?? s * .07]); },
  // a pin: x, y = its box's top-left (the tip is the bottom-left corner)
  pin(x, y, o = {}) {
    const s = 28 * (o.sc || 1); ctx.save(); ctx.globalAlpha *= o.a ?? 1;
    if (o.ring) { const R = s + 8; g.tear(x - 4, y - 4, R, 6); ctx.lineWidth = 2; if (o.ring === 'work') { ctx.strokeStyle = inkA(.08); ctx.stroke(); ctx.save(); ctx.clip(); ctx.strokeStyle = C.gpin; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, R * .7, -1.2, 1.1); ctx.stroke(); ctx.restore(); }
      else { ctx.strokeStyle = { got: 'rgba(52,199,89,.35)', wait: inkA(.25), stale: C.mute, asks: C.amber }[o.ring]; ctx.stroke(); } }
    if (o.halo) for (let i = 1; i <= 2; i++) { g.tear(x - i * 6, y - i * 6, s + i * 12, 6 + i * 4); ctx.strokeStyle = `rgba(52,199,89,${.45 / i})`; ctx.lineWidth = 1.5; ctx.stroke(); }
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.16)'; ctx.shadowBlur = 8 * S; ctx.shadowOffsetY = 2 * S;
    g.tear(x, y, s); ctx.fillStyle = o.done ? (T.dark ? 'rgba(52,199,89,.28)' : 'rgb(214,240,220)') : o.fill || C.bgOn; ctx.fill(); ctx.restore();
    ctx.strokeStyle = o.done ? 'rgba(52,199,89,.5)' : C.edge; ctx.lineWidth = 1; ctx.stroke();
    if (o.unsure) { g.tear(x - 3.5, y - 3.5, s + 7, 5); ctx.strokeStyle = C.amber; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]); }
    if (o.agent) logo(x + s * .5 - s * .3, y + s * .2, s * .6, C.fg);
    else if (o.done) g.t('✓', x + s / 2, y + s / 2 + 1, 14 * (o.sc || 1), C.green, 700, 'center');
    else g.t(o.L || 'L', x + s / 2, y + s / 2 + 1, 12 * (o.sc || 1), o.lc || C.fg, 600, 'center');
    if (o.nw) g.dot(x + s, y, 4.5, C.gpin);
    ctx.restore();
  },
  send(x, y, ready) { g.dot(x + 12, y + 12, 12, ready ? C.fg : C.soft); ctx.fillStyle = ready ? C.bg : C.mute; ctx.beginPath(); const px = x + 6.5, py = y + 6.5; ctx.moveTo(px, py + 4.6); ctx.lineTo(px + 12, py); ctx.lineTo(px + 7.9, py + 11); ctx.lineTo(px + 5.5, py + 6.6); ctx.closePath(); ctx.fill(); },
  chip(s, x, y, o = {}) { const fs = o.fs || 12, w = g.w(s, fs, o.on ? 600 : 400) + 16, h = fs + 12; g.box(x, y, w, h, 6, { fill: o.on === 'green' ? C.gsoft : o.on ? C.fg : C.soft }); g.t(s, x + 8, y + h / 2, fs, o.on === 'green' ? C.green : o.on ? C.bg : C.fg, o.on ? 600 : 400); return w; },
  kbd(s, x, y) { return g.t(s, x, y, 12, C.mute, 400, 'right'); },
  bubble(x, y, w, lines, o = {}) { const h = 14 + lines.length * 18 + (o.name ? 16 : 0); g.box(x, y, w, h, 12, { fill: o.fill || C.soft }); let ty = y + 16; if (o.name) { g.t(o.name, x + 10, ty - 2, 12, o.nc || C.fg, 600); ty += 16; } for (const l of lines) { g.t(l, x + 10, ty, 13, C.fg); ty += 18; } if (o.stamp) g.t(o.stamp, x + w - 10, y + h - 9, 10, C.mute, 400, 'right'); return h; },
  thumb(x, y, w, h, hue) { const gr = ctx.createLinearGradient(x, y, x + w, y + h); gr.addColorStop(0, `hsl(${hue},55%,70%)`); gr.addColorStop(1, `hsl(${hue + 40},60%,45%)`); g.box(x, y, w, h, 6, { fill: gr }); },
  page(x, y, w, h) { g.box(x, y, w, h, 8, { fill: T.dark ? '#1c1c1e' : '#fff', edge: true }); for (let i = 0; i < 4; i++) { ctx.fillStyle = inkA(.08); rr(x + 14, y + 16 + i * 16, (w - 28) * (i === 0 ? .5 : .9 - i * .12), 7, 3.5); ctx.fill(); } },
};
const BRAND = [['Claude', '#d97757'], ['Codex', '#10a37f'], ['Gemini', '#4285f4'], ['Copilot', '#8957e5'], ['Amp', '#f34e3f'], ['Cursor', '#8a8a8e'], ['opencode', '#8a8a8e']];
const wash = (hex, a) => tint(hex, a);
// ---- the catalog: family → components. cls: the CSS classes it is made of; in: only rules from that file; code: what builds it ----
const DS = {
  tokens: [
    { n: 'Base colours', what: 'White and ink, and see-through steps of black and white (5, 10, 15, 50%): every grey in labit is one of these.', tok: ['white', 'ink', 'paper-dark', 'black', 'black-1', 'black-2', 'black-3', 'black-4', 'white-1', 'white-2', 'white-3', 'white-4'], cls: [], code: ['src/lab.css'], st: ['light', 'dark'],
      d() { this.tok.forEach((n, i) => { const x = 22 + (i % 6) * 72, y = 30 + Math.floor(i / 6) * 100; g.box(x, y, 56, 56, 12, { fill: tokv(n) || '#fff', edge: true }); g.t(n, x + 28, y + 70, 11, C.mute, 500, 'center'); }); } },
    { n: 'Green and amber', what: 'Green says done, picked or new (four steps); amber says not yet: the agent asks, reconnecting, nobody listening.', tok: ['green-1', 'green-2', 'green-3', 'green-4', 'amber'], cls: [], code: ['src/lab.css'], st: ['done', 'picked', 'not yet'],
      d() { this.tok.forEach((n, i) => { const x = 30 + i * 82; g.box(x, 70, 64, 64, 12, { fill: tokv(n), edge: true }); g.t(n, x + 32, 152, 11, C.mute, 500, 'center'); }); } },
    { n: 'What things use', what: 'The names parts actually use: box, text, page, muted, line, soft, hover. Dark mode only re-points these.', tok: ['bg', 'fg', 'page', 'muted', 'line', 'soft', 'hover', 'green', 'green-soft'], cls: [], code: ['src/lab.css'], st: ['light', 'dark'],
      d() { this.tok.forEach((n, i) => { const x = 18 + (i % 5) * 86, y = 24 + Math.floor(i / 5) * 104; g.box(x, y, 64, 52, 12, { fill: tokv(n) || '#fff', edge: true }); g.t(n, x + 32, y + 68, 11, C.mute, 500, 'center'); }); } },
    { n: 'Shadow and hairline', what: 'Boxes float on one soft shadow; dividers are one device pixel, as Apple’s separators.', tok: ['shadow', 'hair'], cls: [], code: ['src/lab.css'], st: ['box', 'divider'],
      d() { g.box(60, 50, 160, 110, 12, { sh: 2 }); g.t('shadow', 140, 105, 13, C.mute, 500, 'center'); g.box(260, 50, 160, 110, 12, { fill: C.bg, edge: true }); g.line(276, 105, 404, 105, C.line, .5); g.t('hair', 340, 130, 13, C.mute, 500, 'center'); } },
  ],
  shape: [
    { n: 'Corners', what: 'Two sizes only: 6 for small things, 12 for boxes (11 and 21.6 as squircles where the browser can), circles for dots; inner boxes are concentric.', tok: ['r-s', 'radius', 'corner', 'corner-s'], cls: [], code: ['src/lab.css', 'docs/design-rules.md'], st: ['6', '12', 'squircle', 'dot'],
      d() { [[6, '6 small'], [12, '12 boxes'], [21.6, 'squircle'], [0, 'dots']].forEach(([r, t], i) => { const x = 30 + i * 104; if (!r) g.dot(x + 40, 110, 40, C.gpin); else g.box(x, 70, 80, 80, r * 80 / 48, { fill: inkA(.07), edge: inkA(.35) }); g.t(t, x + 40, 170, 12, C.mute, 500, 'center'); }); } },
    { n: 'Type', what: 'The system font; body 15 on 1.45, small 13 muted, labels 11 px capitals; letter spacing follows the size, as Apple’s SF does.', tok: ['font', 'mono'], cls: [], code: ['src/lab.css', 'docs/design-rules.md'], st: ['body', 'small', 'label', 'mono'],
      d() { g.t('Aa', 40, 110, 96, C.fg, 600); g.t('Text 15 / 1.45', 220, 62, 15); g.t('Small 13, muted', 220, 94, 13, C.mute); g.t('LABEL · 11 CAPS', 220, 124, 11, C.mute, 600); g.t('labit wait', 220, 156, 12, C.fg, 400, 'left', true); } },
  ],
  motion: [
    { n: 'Curves', what: 'Five curves: standard, ease-out for things coming in, ease-in for things leaving, settle for sheets, pop for arrivals with a small overshoot.', tok: ['ease', 'ease-out', 'ease-in', 'ease-settle', 'ease-pop'], cls: [], code: ['src/lab.css', 'docs/motion.md'], st: ['standard', 'in', 'out', 'sheet', 'pop'],
      d() { this.tok.forEach((n, i) => { const x = 14 + i * 88, y = 50, sq = 76, p = (/cubic-bezier\(([^)]*)\)/.exec(tokv(n)) || [, '0,0,1,1'])[1].split(',').map(Number); g.box(x, y, sq, sq, 8, { fill: inkA(.04) }); const P0 = { x: x + 8, y: y + sq - 8 }, s = sq - 16, pt = (a, b) => [P0.x + a * s, P0.y - b * s];
        ctx.strokeStyle = inkA(.15); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(...pt(0, 0)); ctx.lineTo(...pt(1, 1)); ctx.stroke(); ctx.strokeStyle = C.green; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(...pt(0, 0)); ctx.bezierCurveTo(...pt(p[0], p[1]), ...pt(p[2], p[3]), ...pt(1, 1)); ctx.stroke(); g.t(n, x + sq / 2, y + sq + 16, 11, C.mute, 500, 'center'); }); } },
    { n: 'Times', what: 'Quick 120 ms for a hover or fade, base 200 for things appearing, slow 300 for sheets; drawers open slow and close fast.', tok: ['t-quick', 't-base', 't-slow', 't-loop', 't-hold', 't-calm'], cls: [], code: ['src/lab.css', 'docs/motion.md'], st: ['quick', 'base', 'slow', 'loop', 'hold', 'reduced'],
      d() { this.tok.forEach((n, i) => { const v = tokv(n), ms = parseFloat(v) * (v.endsWith('ms') ? 1 : 1000), y = 34 + i * 30; g.t(`${n.replace('t-', '')} ${v}`, 30, y + 6, 12, C.mute, 500); g.box(150, y, Math.max(3, 280 * ms / 1300), 12, 6, { fill: inkA(.18) }); }); } },
  ],
  bar: [
    { n: 'Bar', what: 'The pill in the corner of every page: chat, the pin list, comment or use the page, more, and who is listening.', cls: ['bar', 'fold', 'toggle', 'mode', 'chat-btn', 'list-btn'], code: ['src/comments.js'], st: ['open', 'folded', 'comment / use'],
      d() { const x = 26, y = 96, h = 37; const segs = [['›', 26], ['chat', 48], ['list', 58], ['pin', 34], ['use', 34], ['comments', 104], ['⋯', 34], ['mark', 40]]; const tw = segs.reduce((s, x) => s + x[1], 0);
        g.box(x, y, tw, h, 12, { sh: 2 }); let px = x;
        for (const [k, w] of segs) { if (px > x) g.line(px, y + 1, px, y + h - 1, C.line, .5);
          const cx = px + w / 2, cy = y + h / 2;
          if (k === '›') g.t('›', cx, cy, 15, C.mute, 500, 'center'); else if (k === 'chat') g.t('chat', cx, cy, 13, C.mute, 500, 'center');
          else if (k === 'list') { g.t('list', cx - 7, cy, 13, C.mute, 500, 'center'); g.t('3', cx + 15, cy, 12, C.green, 400, 'center'); }
          else if (k === 'pin') { g.tear(cx - 6, cy - 6, 12, 1); ctx.fillStyle = C.green; ctx.fill(); }
          else if (k === 'use') { ctx.fillStyle = C.mute; ctx.beginPath(); ctx.moveTo(cx - 4, cy - 6); ctx.lineTo(cx + 5, cy + 1); ctx.lineTo(cx, cy + 1.5); ctx.lineTo(cx - 2, cy + 6); ctx.closePath(); ctx.fill(); }
          else if (k === 'comments') { g.dot(px + 16, cy, 3.5, C.fg); g.t('comments', px + 26, cy, 13, C.fg, 500); }
          else if (k === '⋯') g.t('⋯', cx, cy - 1, 15, C.mute, 600, 'center'); else logo(cx - 6, cy - 8, 16, C.green);
          px += w; }
        g.t('folded', x, y + 68, 11, C.mute, 500); g.box(x + 50, y + 54, 26, 28, 12, { sh: 1 }); g.t('›', x + 63, y + 68, 15, C.mute, 500, 'center'); g.box(x + 82, y + 54, 40, 28, 12, { sh: 1 }); logo(x + 96, y + 60, 15, C.green); } },
    { n: 'Who is listening', what: 'The labit mark says if an agent is there: green listening, amber reconnecting, grey nobody. A ! means an update waits.', cls: ['listener', 'cb', 'upd', 'has-upd', 'idle', 'stale', 'working'], code: ['src/comments.js', 'src/widget/live.ts'], st: ['listening', 'working', 'reconnecting', 'nobody', 'update'],
      d() { const ys = 150; [['listening', C.green], ['reconnecting', C.amber], ['nobody', C.mute], ['update', C.green]].forEach(([t, c], i) => { const x = 28 + i * 106; g.box(x, ys, 40, 37, 12, { sh: 2 }); logo(x + 13, ys + 10, 16, c); if (t === 'update') { g.dot(x + 32, ys + 9, 6.5, C.fg); g.t('!', x + 32, ys + 9.5, 9, C.bg, 700, 'center'); } g.t(t, x + 20, ys + 54, 11, C.mute, 500, 'center'); });
        g.box(28, 40, 270, 76, 6, { sh: 2 }); g.t('Claude is listening', 40, 58, 13, C.fg, 500); g.t('picks up new comments as they come', 40, 77, 12, C.mute); g.t('labit wait', 40, 97, 11, C.mute, 400, 'left', true); } },
    { n: 'More menu', what: 'What doesn’t fit the bar: show done pins, draw, boards, copy link, and which labit this is.', cls: ['more-menu', 'hint-row', 'labit-version', 'held', 'lab-head', 'more'], code: ['src/comments.js'], st: ['open', 'held'],
      d() { const x = 120, y = 18, w = 220; g.box(x, y, w, 196, 12, { sh: 2 }); g.box(x + 4, y + 4 + 32, w - 8, 30, 6, { fill: C.soft });
        [['Copy link', ''], ['Show done pins', 'E'], ['Draw', 'D'], ['Boards', ''], ['Hide comments', 'H']].forEach(([t, k], i) => { const ry = y + 20 + i * 31; g.t(t, x + 14, ry + 1, 13); if (k) g.kbd(k, x + w - 14, ry + 1); });
        g.line(x + 14, y + 172, x + w - 14, y + 172, C.line, .5); g.t('labit 0.7.1 · update', x + 14, y + 185, 11, C.mute); } },
    { n: 'Hint', what: 'A quiet line at the bottom of the screen that says what a key or a hold will do.', cls: ['hint'], code: ['src/comments.js'], st: ['shown', 'leaving'],
      d() { const s = '⌥ click to comment · ⌥W next pin', w = g.w(s, 13) + 28; g.page(40, 30, 380, 110); g.box(230 - w / 2, 150, w, 34, 12, { sh: 2 }); g.t(s, 230, 167, 13, C.mute, 400, 'center'); } },
    { n: 'Copy link', what: 'Left of the bar: copies a link that opens this same lab on your phone or laptop.', cls: ['left', 'copy-all'], code: ['src/comments.js'], st: ['shown'],
      d() { g.box(70, 98, 96, 37, 12, { sh: 2 }); g.t('copy link', 118, 117, 13, C.mute, 500, 'center'); g.box(186, 98, 200, 37, 12, { sh: 2 }); g.t('chat   list 3   ⋯', 210, 117, 13, C.mute, 500); logo(352, 109, 16, C.green); } },
  ],
  pins: [
    { n: 'Pin', what: 'A comment’s place on the page: a white teardrop with the writer’s first letter, its tip on the spot.', cls: ['pin', 'flip'], code: ['src/comments.js', 'src/widget/anchoring.ts'], st: ['open', 'by the right edge'],
      d() { g.page(30, 40, 400, 150); g.pin(120, 70, { L: 'L' }); g.pin(220, 110, { L: 'A' }); g.pin(330, 60, { L: 'M' }); g.t('the tip is the spot', 120, 116, 11, C.mute); } },
    { n: 'Agent on it', what: 'A ring round the pin is the agent’s state: a turning green arc while it works, then a still colour.', cls: ['ring', 'got', 'wait', 'stale', 'asks', 'come', 'gone'], code: ['src/comments.js'], st: ['working', 'picked up', 'waiting', 'stale', 'asks you'],
      d() { [['working', 'work'], ['picked up', 'got'], ['waiting', 'wait'], ['stale', 'stale'], ['asks you', 'asks']].forEach(([t, r], i) => { const x = 34 + i * 84; g.pin(x + 14, 90, { L: 'L', ring: r }); g.t(t, x + 28, 150, 11, C.mute, 500, 'center'); }); } },
    { n: 'Done, moved, unsure', what: 'Done is a faded green tick. Moved shrinks and fades. Unsure (the words changed) gets a dashed amber edge.', cls: ['resolved', 'moved', 'unsure'], code: ['src/comments.js', 'src/widget/anchoring.ts'], st: ['done', 'moved', 'unsure'],
      d() { g.pin(80, 90, { done: 1, a: .5 }); g.t('done', 94, 150, 11, C.mute, 500, 'center'); g.pin(200, 94, { L: 'L', a: .5, sc: .8 }); g.t('moved', 211, 150, 11, C.mute, 500, 'center'); g.pin(320, 90, { L: 'L', unsure: 1 }); g.t('unsure', 334, 150, 11, C.mute, 500, 'center'); } },
    { n: 'Agent’s pin', what: 'A pin the agent left itself carries labit’s mark instead of a letter.', cls: ['agentmark'], code: ['src/comments.js'], st: ['open', 'done'],
      d() { g.page(60, 40, 340, 150); g.pin(150, 90, { agent: 1 }); g.pin(290, 90, { agent: 1, a: .5 }); } },
    { n: 'Your pointer', what: 'With ⌥ held your own pin follows the mouse; holding D turns it into the red pen’s tip.', cls: ['ptr', 'draw', 'still'], code: ['src/comments.js', 'src/widget/draw.ts'], st: ['⌥ held', 'D held'],
      d() { g.pin(120, 90, { L: 'L', a: .85 }); g.t('⌥', 134, 150, 12, C.mute, 500, 'center'); g.dot(320, 115, 4, C.red); ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5; ctx.stroke(); g.t('D', 320, 150, 12, C.mute, 500, 'center'); } },
    { n: 'New and arriving', what: 'A green dot marks a pin with something new; a pin that just landed sends out one faint halo.', cls: ['new', 'arrive', 'in', 'swap'], code: ['src/comments.js'], st: ['new reply', 'just placed', 'changed face'],
      d() { g.pin(110, 90, { L: 'L', nw: 1 }); g.t('new', 124, 150, 11, C.mute, 500, 'center'); g.pin(310, 90, { L: 'L', halo: 1 }); g.t('just placed', 324, 150, 11, C.mute, 500, 'center'); } },
    { n: 'Drawing', what: 'Hold D and drag: the red lines are the comment, no marker. Lifting sends it.', cls: ['ink'], code: ['src/widget/draw.ts', 'src/widget/ink.ts'], st: ['drawn', 'hover', 'done'],
      d() { g.page(40, 30, 380, 170); ctx.strokeStyle = C.red; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.ellipse(170, 80, 80, 26, -.05, .3, 6.1); ctx.stroke(); ctx.beginPath(); ctx.moveTo(280, 160); ctx.quadraticCurveTo(300, 120, 254, 100); ctx.moveTo(254, 100); ctx.lineTo(268, 98); ctx.moveTo(254, 100); ctx.lineTo(258, 113); ctx.stroke(); ctx.lineCap = 'butt'; } },
    { n: 'Area', what: 'A comment on a region: a rounded box of small green dots round it.', cls: ['zone', 'dots', 'live'], code: ['src/comments.js'], st: ['drawing', 'placed'],
      d() { g.page(40, 30, 380, 170); g.box(110, 60, 220, 100, 12, { fill: null, edge: C.gpin, dash: [.1, 4], lw: 1.5 }); ctx.lineCap = 'round'; g.box(110, 60, 220, 100, 12, { fill: null, edge: C.gpin, dash: [.1, 4], lw: 2 }); ctx.lineCap = 'butt'; g.pin(320, 32, { L: 'L' }); } },
    { n: 'Hover tip', what: 'Pointing at a working pin says what the agent is doing, in plain words.', cls: ['tip', 'tl'], code: ['src/comments.js', 'lib/status.mjs'], st: ['hover'],
      d() { g.pin(120, 130, { L: 'L', ring: 'work' }); g.box(116, 62, 250, 52, 6, { sh: 2 }); g.t('Claude', 128, 78, 12, '#d97757', 600); g.t('making the header smaller', 128, 98, 13, C.fg); } },
  ],
  comment: [
    { n: 'New comment', what: 'The box that opens where you click: one line, your name, and the send arrow.', cls: ['box', 'one', 'float', 'send', 'who', 'clip', 'act'], code: ['src/widget/composer.ts', 'src/comments.js'], st: ['empty', 'one line', 'tall'],
      d() { g.pin(40, 70, { L: 'L' }); const x = 80, y = 74, w = 330; g.box(x, y, w, 38, 12, { sh: 2 }); g.t('Comment…', x + 14, y + 19, 14, C.mute); g.t('as Leo', x + w - 44, y + 19, 13, C.mute, 400, 'right'); g.send(x + w - 31, y + 7, 0); } },
    { n: 'Writing', what: 'Once you type the box grows: a line under the words, your name, and the arrow turns dark with a tiny pop.', cls: ['box', 'open', 'line', 'ready', 'arr', 'tall'], code: ['src/widget/composer.ts'], st: ['open', 'ready to send', 'name needed'],
      d() { const x = 70, y = 40, w = 330; g.box(x, y, w, 120, 12, { sh: 2 }); g.t('Make this header smaller and move', x + 14, y + 22, 14); g.t('the button under it', x + 14, y + 42, 14); g.line(x + 14, y + 78, x + w - 7, y + 78, C.line, .5); g.t('as', x + 14, y + 100, 13, C.mute); g.t('Leo', x + 32, y + 100, 13, C.fg); g.send(x + w - 31, y + 88, 1); } },
    { n: 'Action chips', what: 'One tap answers: go, more, no, or your own words; the green +board chip makes a board section.', cls: ['quick', 'alt'], code: ['src/widget/actions.ts', 'src/widget/composer.ts'], st: ['plain', 'picked', 'with counts'],
      d() { let x = 70; for (const [t, o] of [['go', 1], ['more', 0], ['no', 0]]) x += g.chip(t, x, 80, { on: o }) + 4; g.chip('+board', 330, 80, { on: 'green' }); let y = 140; x = 70; for (const [t, n] of [['go', 4], ['more', 1], ['no', 0]]) { x += g.chip(t, x, y) + 4; g.t(String(n), x - 12, y + 12, 12, C.mute); } } },
    { n: 'Thread card', what: 'A pin’s conversation: the agent’s reply in its colour, yours in green, then reopen, resolve, delete and a reply box.', cls: ['card', 'body', 'foot', 'row', 'btn', 'nav', 'composer', 'tied-card', 'tied-beside'], code: ['src/widget/thread.ts', 'src/widget/stick.ts'], st: ['open', 'tied to pin', 'long (scrolls)'],
      d() { g.pin(30, 22, { L: 'L', ring: 'got' }); const x = 70, y = 14, w = 340; g.box(x, y, w, 204, 12, { sh: 2 }); g.bubble(x + 10, y + 12, 250, ['Made the header 20% smaller.', 'Moved the button under it.'], { name: 'Claude', nc: '#d97757', fill: wash('#d97757', .11) });
        g.box(x + w - 130, y + 90, 120, 32, 12, { fill: C.gsoft }); g.t('looks good', x + w - 120, y + 106, 13); g.t('reopen   resolve   delete', x + w - 12, y + 140, 12, C.mute, 400, 'right'); g.box(x + 8, y + 156, w - 16, 38, 6, { fill: C.soft }); g.t('Reply…', x + 20, y + 175, 14, C.mute); g.send(x + w - 39, y + 163, 0); } },
    { n: 'Question with choices', what: 'When the agent asks, its options are a plain list; your pick turns soft green.', cls: ['choices', 'choice', 'note', 'cx', 'ln', 'desc', 'picked'], code: ['src/widget/thread.ts', 'src/widget/messages.ts'], st: ['asking', 'picked', 'sent'],
      d() { const x = 70, y = 18, w = 320; g.box(x, y, w, 196, 12, { sh: 2 }); g.t('Which header size?', x + 14, y + 22, 13); [['Small, 24 px', 0], ['Medium, 32 px', 1], ['Keep as is', 0]].forEach(([t, on], i) => { const ry = y + 42 + i * 40; if (on) g.box(x + 10, ry, 230, 34, 12, { fill: C.gsoft }); else g.box(x + 10, ry, 230, 34, 12, { fill: C.soft }); g.t(t, x + 22, ry + 17, 13); }); g.t('sends in 3 s', x + 22, y + 176, 12, C.mute); } },
    { n: 'Undo', what: 'For 3 seconds after sending, undo sits where resolve was, with ink draining under the word.', cls: ['undo', 'ghost', 'w'], code: ['src/widget/thread.ts'], st: ['counting', 'gone'],
      d() { g.box(110, 80, 240, 70, 12, { sh: 2 }); g.box(250, 108, 50 * .6, 7, 3, { fill: C.gsoft }); g.t('undo', 270, 112, 13, C.fg, 500, 'center'); g.t('Sent.', 128, 114, 13, C.mute); } },
    { n: 'Errors and notes', what: 'One red for a failure and how to fix it; a quiet grey line for where a comment points.', cls: ['error', 'spotnote', 'need'], code: ['src/widget/composer.ts', 'src/comments.js'], st: ['error', 'waiting', 'note'],
      d() { const x = 70, y = 52, w = 330; g.box(x, y, w, 128, 12, { sh: 2 }); g.t('on the words “Pricing that grows”', x + 12, y + 18, 12, C.mute); g.t('Fix the plural', x + 14, y + 46, 14); g.line(x + 14, y + 70, x + w - 7, y + 70, C.line, .5); g.t('your name', x + 14, y + 90, 13, C.red); g.t('Couldn’t send. Is the lab running?', x + 12, y + 114, 12, C.red); } },
  ],
  chat: [
    { n: 'Chat window', what: 'The page’s whole conversation in one place: tabs, messages that scroll, and the message box at the bottom.', cls: ['chatwin', 'chat', 'msgs', 'tabs', 'list'], code: ['src/widget/chat.ts', 'src/widget/messages.ts', 'src/widget/sheets.ts'], st: ['open', 'full height (phone)', 'long chat'],
      d() { const x = 80, y = 6, w = 300, h = 218; g.box(x, y, w, h, 12, { sh: 2 }); let cx = x + 8; for (const [t, o] of [['all', 1], ['Claude', 0], ['Codex', 0]]) cx += g.chip(t, cx, y + 10, { on: o }) + 2;
        g.bubble(x + 10, y + 44, 200, ['Moved it. Check?'], { name: 'Claude', nc: '#d97757', fill: wash('#d97757', .11) }); g.box(x + w - 120, y + 102, 110, 32, 12, { fill: C.gsoft }); g.t('a bit more', x + w - 110, y + 118, 13);
        g.box(x + 6, y + h - 46, w - 12, 38, 6, { fill: C.soft }); g.t('Message…', x + 18, y + h - 27, 14, C.mute); g.send(x + w - 37, y + h - 39, 0); } },
    { n: 'Agent colours', what: 'Each agent writes in its own brand colour: the name in it, the bubble a soft wash of it.', cls: ['msg'], code: ['src/widget/messages.ts'], st: BRAND.map((b) => b[0]),
      d() { BRAND.forEach(([n, c], i) => { const x = 20 + (i % 4) * 108, y = 40 + Math.floor(i / 4) * 86; g.bubble(x, y, 100, ['on it'], { name: n, nc: c, fill: wash(c, .11) }); }); } },
    { n: 'Your messages', what: 'Yours are soft green, right-aligned, with a time and ✓ marks; a line under says where it stands.', cls: ['mine', 'stamp', 'tick', 'state', 'waits', 'mark', 'stamp-room', 'fresh'], code: ['src/widget/messages.ts', 'src/widget/chat.ts'], st: ['sent', 'seen ✓✓', 'agent on it', 'answered'],
      d() { const x = 170; g.bubble(x, 26, 230, ['Move the logo left'], { fill: C.gsoft, stamp: '9:41 ✓✓' }); g.bubble(x, 84, 230, ['And make it smaller'], { fill: C.gsoft, stamp: '9:42 ✓' }); g.t('sent · no agent listening yet', x + 222, 140, 10, C.mute, 400, 'right');
        g.bubble(x, 156, 230, ['Darker grey here'], { fill: C.gsoft, stamp: '9:43' }); ctx.strokeStyle = C.gpin; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(x + 230 - 52, 184, 4, -1, 2.5); ctx.stroke(); } },
    { n: 'Quotes and updates', what: 'A quote of the pinned words with a green edge; the agent’s small “on it” notes fold into “2 updates ›”.', cls: ['quote', 'updates', 'newline', 'p', 'li', 'link'], code: ['src/widget/messages.ts'], st: ['quote', 'folded updates', 'new line'],
      d() { const x = 60; g.box(x, 24, 300, 76, 12, { fill: C.soft }); g.line(x + 10, 34, x + 10, 64, C.gpin, 2); g.t('Pricing', x + 18, 40, 12, C.green, 600); g.t('Pricing that grows with you', x + 18, 57, 12, C.mute); g.t('Fix the plural', x + 10, 84, 13);
        g.t('2 updates ›', x + 4, 124, 12, C.mute); g.line(x, 160, x + 130, 160, inkA(.35), 1); g.t('new', x + 150, 160, 12, C.mute, 500, 'center'); g.line(x + 170, 160, x + 300, 160, inkA(.35), 1); g.bubble(x, 176, 230, ['Done, the plural is fixed.'], { fill: wash('#d97757', .11) }); } },
    { n: 'Pin list', what: 'Every pin of the page in one list, by tabs: open, done, moved. A tap flies to it.', cls: ['pinswin', 'list', 'tabs', 'none'], code: ['src/widget/list.ts', 'src/widget/pins.ts'], st: ['open', 'done', 'moved', 'empty'],
      d() { const x = 70, y = 10, w = 320; g.box(x, y, w, 212, 12, { sh: 2 }); let cx = x + 8; for (const [t, o] of [['open 3', 1], ['done 5', 0], ['moved 1', 0]]) cx += g.chip(t, cx, y + 12, { on: o }) + 2;
        [['L', 'Make the header smaller', 'now'], ['A', 'Typo in the second line', '2 min'], ['M', 'Darker grey for the caption', '1 h']].forEach(([L, t, a], i) => { const ry = y + 52 + i * 52; if (i === 0) g.box(x + 6, ry - 6, w - 12, 44, 6, { fill: C.soft }); g.pin(x + 16, ry + 2, { L, sc: .8 }); g.t(t, x + 52, ry + 16, 13); g.t(a, x + w - 14, ry + 16, 12, C.mute, 400, 'right'); }); } },
    { n: 'Sheets on phones', what: 'On a phone the chat, a thread or the list rises from the bottom as a sheet with a handle; the page dims behind it.', cls: ['scrim', 'handle', 'ui', 'layer', 'fit', 'onb', 'full'], code: ['src/widget/sheets.ts', 'src/widget/sheetmove.ts'], st: ['half', 'full', 'dragging', 'leaving'],
      d() { const x = 150, y = 6, w = 160, h = 220; g.box(x, y, w, h, 22, { fill: T.dark ? '#000' : '#fff', edge: true }); g.page(x + 8, y + 10, w - 16, 90); ctx.fillStyle = 'rgba(0,0,0,.18)'; rr(x, y, w, h, 22); ctx.fill(); g.box(x, y + 96, w, h - 96, [16, 16, 22, 22], { sh: 2 }); g.box(x + w / 2 - 18, y + 104, 36, 4, 2, { fill: inkA(.25) }); g.bubble(x + 10, y + 120, 120, ['Moved it.'], { name: 'Claude', nc: '#d97757', fill: wash('#d97757', .11) }); g.box(x + 8, y + h - 40, w - 16, 30, 15, { fill: C.soft }); } },
    { n: 'Scroll edges', what: 'Long lists fade out at the top edge and scroll with a thin 4 px bar flush to the box.', cls: ['msgs', 'body'], code: ['src/widget/chat.ts'], st: ['top', 'scrolled'],
      d() { const x = 110, y = 14, w = 240, h = 200; g.box(x, y, w, h, 12, { sh: 2 }); for (let i = 0; i < 6; i++) { ctx.globalAlpha = Math.min(1, .15 + i * .3); g.box(x + 10, y + 8 + i * 32, 150 + (i % 2) * 40, 26, 12, { fill: i % 2 ? C.gsoft : C.soft }); } ctx.globalAlpha = 1; g.box(x + w - 5, y + 50, 4, 70, 2, { fill: inkA(.35) }); } },
  ],
  switcher: [
    { n: 'Switcher', what: '⌘K: go to any page of any lab running on this computer, typed or with the arrows.', cls: ['switch', 'sw-box', 'sw-list', 'sw-lab', 'sw-row', 'sw-name', 'sw-port', 'sw-path', 'sw-t', 'sw-m', 'sw-foot'], code: ['src/widget/switcher.ts', 'src/widget/goto.ts'], st: ['open', 'filtered', 'phone sheet'],
      d() { const x = 60, y = 6, w = 340; g.box(x, y, w, 218, 12, { sh: 2 }); g.t('Go to a page…', x + 16, y + 22, 16, C.mute); g.line(x, y + 42, x + w, y + 42, C.line, .5); g.t('labit', x + 16, y + 60, 13, C.fg, 600); g.t(':4790  ~/labit', x + 56, y + 60, 12, C.mute);
        [['Pricing', '3 pins'], ['Home', '1 waiting'], ['Onboarding', '']].forEach(([t, m], i) => { const ry = y + 74 + i * 32; if (i === 0) g.box(x + 6, ry, w - 12, 30, 6, { fill: C.soft }); g.t(t, x + 16, ry + 15, 13); g.t(m, x + w - 16, ry + 15, 12, i === 1 ? C.amber : C.mute, 400, 'right'); });
        g.line(x, y + 186, x + w, y + 186, C.line, .5); g.t('↑↓ move · ↵ open · ⌫⌫ stop a lab', x + 14, y + 202, 11, C.mute); } },
    { n: 'Other labs', what: 'Labs are grouped under caps labels; stopped (parked) ones are quiet; a row turns red when one more press stops it.', cls: ['sw-group', 'parked', 'armed', 'sw-fold', 'sw-none'], code: ['src/widget/switcher.ts'], st: ['grouped', 'parked', 'armed'],
      d() { const x = 60, y = 16, w = 340; g.box(x, y, w, 196, 12, { sh: 2 }); g.t('OTHER LABS', x + 16, y + 22, 11, C.mute, 600); g.t('portfolio', x + 16, y + 48, 13, C.fg, 600); g.t(':4801', x + 86, y + 48, 12, C.mute);
        g.box(x + 6, y + 62, w - 12, 30, 6, { fill: C.soft }); g.t('Case study', x + 16, y + 77, 13); g.t('press ⌫ again to stop', x + w - 16, y + 77, 12, C.red, 400, 'right');
        g.line(x + 10, y + 108, x + w - 10, y + 108, C.line, .5); g.t('docs', x + 16, y + 128, 13, C.fg, 600); g.t('parked · 2 d', x + 56, y + 128, 12, C.mute); g.t('No pages yet.', x + 16, y + 158, 12, C.mute); } },
  ],
  media: [
    { n: 'Walkie', what: 'Talk while you point: the bar becomes a pill with a pulsing green dot, a timer, your words, send and ×.', cls: ['walkie', 'wk-tm', 'wk-dot', 'wk-send', 'wk-x', 'wk-ink'], code: ['src/widget/walkie.ts'], st: ['talking', 'typed', 'sent'],
      d() { const x = 50, y = 96, w = 360, h = 37; g.box(x, y, w, h, 12, { sh: 2 }); g.dot(x + 18, y + h / 2, 4, C.gpin); g.t('0:07', x + 30, y + h / 2, 13, C.fg, 500); g.t('make this bigger…', x + 74, y + h / 2, 13, C.mute); g.line(x + w - 80, y + 1, x + w - 80, y + h - 1, C.line, .5); g.t('send', x + w - 58, y + h / 2, 13, C.fg, 500); g.t('×', x + w - 16, y + h / 2, 13, C.mute, 400, 'center'); } },
    { n: 'Pictures in a comment', what: 'Pasted or dropped pictures sit above the box as small thumbnails with a ×; a broken one fades.', cls: ['atts', 'x', 'bad'], code: ['src/widget/attach.ts', 'src/widget/pics.ts'], st: ['added', 'too big'],
      d() { const x = 70, y = 40, w = 330; g.box(x, y, w, 128, 12, { sh: 2 }); g.thumb(x + 10, y + 10, 72, 48, 200); g.thumb(x + 90, y + 10, 64, 48, 20); ctx.globalAlpha = .35; g.thumb(x + 162, y + 10, 56, 48, 120); ctx.globalAlpha = 1;
        for (const px of [x + 82, x + 154]) { g.dot(px, y + 10, 9, C.fg); g.t('×', px, y + 10.5, 12, C.bg, 400, 'center'); } g.t('Like this one', x + 14, y + 86, 14); g.send(x + w - 31, y + 96, 1); } },
    { n: 'Pictures in a message', what: 'A message with pictures shows “2 pictures”; a tap opens them full width.', cls: ['att', 'att-pics'], code: ['src/widget/attach.ts', 'src/widget/messages.ts'], st: ['closed', 'open'],
      d() { const x = 100; g.box(x, 20, 260, 196, 12, { fill: C.gsoft }); g.t('Like this one', x + 10, 40, 13); ctx.globalAlpha = .6; g.box(x + 10, 54, 11, 11, 2, { fill: null, edge: C.fg }); g.t('2 pictures', x + 26, 60, 12); ctx.globalAlpha = 1; g.thumb(x + 10, 76, 240, 128, 200); } },
    { n: 'Video moment', what: 'On a paused video a chip shows the moment, so a comment can point at 0:12.4.', cls: ['moment'], code: ['src/widget/motion.ts'], st: ['paused'],
      d() { g.thumb(60, 30, 340, 170, 230); g.dot(230, 115, 26, 'rgba(0,0,0,.35)'); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(222, 101); ctx.lineTo(244, 115); ctx.lineTo(222, 129); ctx.fill(); g.box(72, 166, 62, 24, 6, { fill: C.bg }); g.t('0:12.4', 103, 178, 12, C.fg, 500, 'center'); } },
    { n: 'Motion controls', what: 'Hold ⌥ by a moving thing: slow it to ¼ or ½ to comment on a frame.', cls: ['motion-speed', 'motion-menu', 'motion-sheet'], code: ['src/widget/motion.ts'], st: ['1×', '½', '¼'],
      d() { const x = 100, y = 60, w = 260; g.box(x, y, w, 110, 12, { sh: 2 }); g.t('Speed', x + 14, y + 26, 13); let bx = x + 100; for (const [t, o] of [['¼', 0], ['½', 1], ['1×', 0]]) { const bw = 40; g.box(bx, y + 12, bw, 28, 6, { fill: o ? C.fg : 'transparent' }); g.t(t, bx + bw / 2, y + 26, 13, o ? C.bg : C.fg, 500, 'center'); bx += bw + 2; }
        g.line(x + 10, y + 52, x + w - 10, y + 52, C.line, .5); g.t('Pause all', x + 14, y + 76, 13); g.t('Comment on this frame', x + 14, y + 98, 13, C.mute); } },
  ],
  board: [
    { n: 'Board drawer', what: 'Boards open in a drawer over the page, half height first: a dotted canvas you pan and zoom.', cls: ['dots', 'world', 'alt', 'grab', 'grabbing', 'pic'], in: 'src/board/mount.ts', re: /^#lab-(board|hand)\b[^.]*$/, code: ['src/board/mount.ts', 'src/board/overlay.ts', 'src/widget/boardcam.ts'], st: ['half', 'full', 'panning'],
      d() { g.page(40, 10, 380, 210); const y = 100; g.box(40, y, 380, 120, [12, 12, 0, 0], { fill: T.dark ? '#1b1b1a' : '#f7f7f7', sh: 2 }); for (let i = 0; i < 18; i++) for (let j = 0; j < 5; j++) g.dot(54 + i * 20, y + 18 + j * 20, .8, inkA(.2));
        g.box(210, y + 6, 40, 4, 2, { fill: inkA(.2) }); for (const [fx, fw] of [[70, 90], [180, 110], [310, 80]]) g.box(fx, y + 34, fw, 70, 0, { fill: '#fff', edge: 'rgba(0,0,0,.08)' }); } },
    { n: 'Frames', what: 'Each page or picture is a frame with its name above; picked ones get a dark green outline; a title card holds words.', cls: ['f', 'b', 't', 'c', 'sel', 'pick', 'off', 'i'], in: 'src/board/mount.ts', code: ['src/board/mount.ts', 'src/widget/frame.ts'], st: ['plain', 'hover', 'picked', 'title card'],
      d() { const fr = (x, y, w, h, t, sel) => { g.t(t, x, y - 8, 11, C.mute); g.box(x, y, w, h, 0, { fill: '#fff', edge: sel ? '#1f7a4d' : 'rgba(0,0,0,.08)', lw: sel ? 1.5 : 1 }); g.page(x + 6, y + 6, w - 12, h - 12); };
        fr(30, 50, 120, 130, 'pricing.html'); fr(170, 50, 120, 130, 'home.html', 1); g.t('Ideas', 310, 42, 11, C.mute); g.box(310, 50, 124, 130, 0, { fill: '#f6f5f1' }); g.t('Ideas', 324, 76, 18, '#1d1d1b', 600); g.t('three ways in', 324, 100, 12, '#1d1d1b'); } },
    { n: 'Select and zoom', what: 'Drag a box to pick several frames; the zoom control top right says how close you are.', cls: ['marq', 'zm', 'zi', 'zo', 'zc', 'open'], in: 'src/board/mount.ts', code: ['src/board/mount.ts', 'src/board/camera.ts'], st: ['dragging', 'zoom menu'],
      d() { g.box(40, 20, 380, 200, 12, { fill: T.dark ? '#1b1b1a' : '#f7f7f7', edge: true }); for (const fx of [70, 180]) g.box(fx, 70, 90, 80, 0, { fill: '#fff', edge: '#1f7a4d', lw: 1.5 }); g.box(290, 70, 90, 80, 0, { fill: '#fff', edge: 'rgba(0,0,0,.08)' });
        g.box(60, 60, 220, 104, 0, { fill: 'rgba(31,122,77,.08)', edge: '#1f7a4d' }); g.t('−   100%   +', 404, 40, 12, C.mute, 500, 'right'); } },
    { n: 'Notes and drops', what: 'A dark note for what just happened; a dashed ghost where dropped pictures will land.', cls: ['note', 'ghost', 'drop', 'none', 'done'], in: 'src/board/mount.ts', code: ['src/board/mount.ts'], st: ['note', 'dropping', 'empty'],
      d() { g.box(40, 20, 380, 200, 12, { fill: T.dark ? '#1b1b1a' : '#f7f7f7', edge: '#1f7a4d', lw: 2 }); g.box(150, 50, 160, 96, 0, { fill: 'rgba(127,127,127,.12)', edge: inkA(.6), dash: [4, 3] }); g.t('2 pictures', 230, 98, 14, C.fg, 400, 'center'); g.box(150, 172, 160, 32, 6, { fill: '#1d1d1b' }); g.t('Added 2 pictures', 230, 188, 13, '#fff', 400, 'center'); } },
  ],
  base: [
    { n: 'Light and dark', what: 'Every colour has a light and a dark value; dark follows the system or the page’s data-theme.', cls: [], re: /^(:root|:host)/, in: '*', code: ['src/lab.css', 'src/widget/styles.css'], st: ['light', 'dark', 'forced light', 'forced dark'],
      d() { for (const [x, dk] of [[40, 0], [240, 1]]) { g.box(x, 30, 180, 170, 12, { fill: dk ? '#1c1c1e' : '#f2f2f2', edge: true }); g.box(x + 16, 50, 148, 50, 12, { fill: dk ? '#2c2c2e' : '#fff' }); g.t('Text', x + 28, 75, 13, dk ? '#f2f2f2' : '#141414', 500); g.t(dk ? 'dark' : 'light', x + 16, 180, 11, dk ? '#aaa' : '#666', 500); g.dot(x + 30, 130, 8, dk ? '#34c759' : 'rgb(36,160,70)'); g.dot(x + 56, 130, 8, dk ? '#f0a040' : '#e08a1a'); } } },
    { n: 'Keys', what: 'Keys whisper: a small grey letter, no chip, a little clearer while the pointer is on the bar.', cls: ['onb'], re: /^kbd/, code: ['src/comments.js'], st: ['quiet', 'bar hovered'],
      d() { g.box(80, 96, 300, 37, 12, { sh: 2 }); g.t('chat', 100, 115, 13, C.mute, 500); g.t('C', 136, 115, 12, inkA(.3)); g.t('list', 176, 115, 13, C.mute, 500); g.t('L', 206, 115, 12, inkA(.3)); g.t('draw', 246, 115, 13, C.mute, 500); g.t('D', 284, 115, 12, inkA(.3)); } },
    { n: 'Focus, selection, fields', what: 'Keyboard focus is a 2 px ring in the text colour; fields use 16 px so phones don’t zoom; selection is labit green.', cls: [], re: /(focus-visible|::selection|textarea|input|^\*|\[hidden\])/, in: '*', code: ['src/widget/styles.css'], st: ['focus', 'selected text'],
      d() { g.box(56, 66, 130, 42, 15, { fill: null, edge: C.fg, lw: 2 }); g.box(60, 70, 122, 34, 12, { sh: 1 }); g.t('resolve', 121, 87, 13, C.fg, 500, 'center'); g.box(236, 70, 150, 34, 4, { fill: 'rgba(52,199,89,.3)' }); g.t('selected words', 246, 87, 14, C.fg); } },
    { n: 'Scrollbars', what: 'Thin overlay-style bars, 4 px, flush to the box, on a clear track, in every dialog.', cls: [], re: /::-webkit-scrollbar/, code: ['src/widget/styles.css'], st: ['idle', 'hover'],
      d() { g.box(140, 20, 180, 190, 12, { sh: 2 }); for (let i = 0; i < 7; i++) g.box(152, 32 + i * 24, 130, 14, 4, { fill: C.soft }); g.box(315, 60, 4, 60, 2, { fill: inkA(.35) }); } },
  ],
  pages: [
    { n: 'Page list', what: 'The lab’s home: every page with its file, and what waits on it (amber) or is new (green).', cls: ['lab-rows', 'lab-pages', 'lab-page-t', 'lab-page-m', 'lab-page-f', 'lab-main'], in: 'src/lab.css', code: ['local.mjs'], st: ['pages', 'waiting', 'empty'],
      d() { const x = 60, y = 20, w = 340; g.box(x, y, w, 190, 12, { sh: 2 }); g.t('labit', x + 16, y + 24, 15, C.fg, 600); [['Pricing', '2 waiting', 1], ['Home', '3', 0], ['Onboarding', '', 0], ['Case study', '1', 0]].forEach(([t, m, wt], i) => { const ry = y + 48 + i * 34; if (i === 1) g.box(x + 6, ry, w - 12, 30, 6, { fill: C.soft }); g.t(t, x + 16, ry + 15, 14, C.fg, 500); g.t(m, x + w - 16, ry + 15, 13, wt ? C.amber : C.green, 600, 'right'); }); } },
    { n: 'Box, pill, button, keys', what: 'The few pieces lab pages are built from: a white box, a small grey pill, a floating button, keys and code.', cls: ['lab-box', 'lab-pill', 'lab-button', 'lab'], in: 'src/lab.css', code: ['local.mjs', 'skills/labit/SKILL.md'], st: ['plain'],
      d() { g.box(40, 30, 200, 90, 12, { sh: 2 }); g.t('lab-box', 56, 54, 13, C.fg, 500); g.t('14 × 16 padding', 56, 76, 12, C.mute); g.box(270, 40, 50, 20, 6, { fill: C.soft }); g.t('draft', 295, 50, 11, C.mute, 600, 'center'); g.box(270, 80, 90, 34, 12, { sh: 2 }); g.t('Open', 315, 97, 13, C.fg, 500, 'center');
        g.box(40, 150, 40, 22, 6, { fill: C.soft }); g.t('⌘K', 60, 161, 12, C.fg, 400, 'center', true); g.box(96, 150, 130, 22, 6, { fill: C.soft }); g.t('labit wait', 104, 161, 12, C.fg, 400, 'left', true); } },
    { n: 'Filter', what: 'A soft field to type in; focus draws the same 2 px ring as the widget’s buttons.', cls: ['lab-filter', 'lab-hint'], in: 'src/lab.css', code: ['local.mjs'], st: ['empty', 'focus'],
      d() { g.box(70, 60, 320, 38, 12, { fill: C.soft }); g.t('Filter pages…', 84, 79, 14, C.mute); g.box(66, 126, 328, 46, 15, { fill: null, edge: C.fg, lw: 2 }); g.box(70, 130, 320, 38, 12, { fill: C.soft }); g.t('pric', 84, 149, 14, C.fg); } },
    { n: 'Table', what: 'Plain rows with hairlines between and 11 px caps headers.', cls: ['lab-table'], in: 'src/lab.css', code: ['skills/labit/SKILL.md'], st: ['plain'],
      d() { const x = 60, w = 340; g.box(x, 24, w, 184, 12, { sh: 2 }); ['PAGE', 'PINS', 'CHANGED'].forEach((t, i) => g.t(t, x + 14 + i * 120, 48, 11, C.mute, 600)); [['Pricing', '3', '2 min'], ['Home', '1', '1 h'], ['Docs', '0', '2 d']].forEach((r, j) => { const ry = 76 + j * 40; g.line(x + 10, ry - 14, x + w - 10, ry - 14, C.line, .5); r.forEach((t, i) => g.t(t, x + 14 + i * 120, ry + 4, 14)); }); } },
    { n: 'Text styles', what: 'Body 15 on 1.45, a lede, muted 13, amber for “not yet”, green for done.', cls: ['lede', 'lab-muted', 'lab-warn', 'lab-ok', 'lab-brand', 'lab-small', 'md'], in: 'src/lab.css', code: ['local.mjs'], st: ['body', 'lede', 'muted', 'warn', 'ok'],
      d() { const x = 60; logo(x, 26, 20, C.fg); g.t('labit', x + 26, 37, 17, C.fg, 600); g.t('A lede says what the page is for.', x, 74, 17, C.fg); g.t('Body text, 15 on 1.45.', x, 104, 15); g.t('Muted, 13 for details', x, 130, 13, C.mute); g.t('2 waiting', x, 160, 15, C.amber, 600); g.t('done', x + 100, 160, 15, C.green, 600); } },
  ],
};
// rules, users and colours for each component, once
const DSI = new Map();
for (const [fam, list] of Object.entries(DS)) for (const it of list) {
  it.fam = fam; const want = new Set(it.cls);
  const fileOk = (r) => it.in === '*' || (it.in ? r.f === it.in : r.f !== 'src/board/mount.ts' && r.f !== 'src/lab.css');
  it.rules = CSSR.filter((r) => fileOk(r) && (r.c.some((c) => want.has(c)) || (it.re && !r.c.length && it.re.test(r.s))));
  it.files = [...new Set(it.rules.map((r) => r.f))];
  it.users = [...new Set(it.cls.flatMap((c) => CSSU[c] || []))];
  it.unused = it.cls.filter((c) => CSSU[c] && !CSSU[c].length && it.rules.some((r) => r.c.includes(c)));
  it.lit = CSSL.filter((x) => it.rules.some((r) => r.f === x.f && x.l >= r.l && x.l <= r.e) && !x.tok);
  if (it.tok) { const f = byPath.get('src/lab.css'); it.rules = CSSR.filter((r) => r.f === 'src/lab.css' && /^:root/.test(r.s)); it.files = ['src/lab.css'];
    it.src = f ? f.L.map((t, l) => ({ f: 'src/lab.css', l, t })).filter((x) => it.tok.some((n) => new RegExp(`--lab-${n}\\s*:`).test(x.t))) : []; DSI.set(fam + ':' + it.n, it); continue; }
  const seen = new Set(); it.src = [];
  for (const r of [...it.rules].sort((a, b) => (a.f < b.f ? -1 : a.f > b.f ? 1 : a.l - b.l))) { const f = byPath.get(r.f); if (!f) continue; for (let l = r.l; l <= r.e && it.src.length < 400; l++) { const k = r.f + ':' + l; if (seen.has(k)) continue; seen.add(k); it.src.push({ f: r.f, l, t: f.L[l] || '' }); } }
  DSI.set(fam + ':' + it.n, it);
}
// every rule no drawn component claims: grouped by its first class (or element), shown as "not drawn yet" tiles
const CLAIMED = new Set([...DSI.values()].flatMap((it) => it.rules));
{ const left = CSSR.filter((r) => !CLAIMED.has(r)), by = new Map();
  for (const r of left) { const k = r.c[0] ? '.' + r.c[0] : r.s.split(/[\s,:>[]/)[0] || r.s.slice(0, 20); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
  DS.undrawn = [...by].sort((a, b) => b[1].length - a[1].length).map(([k, rs]) => ({ n: k, what: `Read from the CSS, not drawn yet: ${pl(rs.length, 'rule')} in ${[...new Set(rs.map((r) => bn(r.f)))].join(', ')}.`, cls: [...new Set(rs.flatMap((r) => r.c))], code: [], st: [], fam: 'undrawn', auto: 1, rules: rs, files: [...new Set(rs.map((r) => r.f))], users: [...new Set(rs.flatMap((r) => r.c).flatMap((c) => CSSU[c] || []))], unused: [], lit: [], src: rs.flatMap((r) => { const f = byPath.get(r.f); const o = []; for (let l = r.l; l <= r.e; l++) o.push({ f: r.f, l, t: f ? f.L[l] || '' : '' }); return o; }),
    d() { g.box(30, 30, 400, 170, 12, { fill: null, edge: inkA(.3), dash: [5, 4] }); g.t('not drawn yet', 230, 115, 15, C.mute, 500, 'center'); } }));
  for (const it of DS.undrawn) DSI.set('undrawn:' + it.n, it); }
const DSCOV = { rules: CSSR.length, drawn: CLAIMED.size, classes: Object.keys(CSSU).length };
// tiles inside a family part (called from build)
// tiles are file-sized cards and follow the files' zoom steps: a mark (parts), the drawing (files), the CSS lines (code)
const DSL = 108; // at the code level the drawing stays on the card's left, the CSS lines sit to its right
function dsPF(it) { // the component's CSS as a file-like card, so the code level draws it the way it draws code
  const L = it.src.length ? it.src.map((s) => s.t) : ['/* no CSS rules */'], cols = Math.max(1, Math.ceil(L.length / COLL)), want = CW / (CHH - HEAD);
  const r = Math.min(cols, Math.max(1, Math.round(Math.sqrt(cols * (COLL + RG) / (COLW + CG) * want)))), rows = Math.ceil(cols / r);
  const wc = r * (COLW + CG) - CG, hc = rows > 1 ? rows * (COLL + RG) - RG : Math.max(1, Math.min(COLL, L.length));
  const s = []; let last = ''; it.src.forEach((x, i) => { const rule = it.rules.find((q) => q.f === x.f && q.l === x.l); if (rule) s.push({ n: `${rule.s.slice(0, 48)}  ${bn(x.f)}:${x.l + 1}`, l: i, e: i + rule.e - rule.l }); else if (x.f !== last && !i) s.push({ n: bn(x.f), l: i, e: i }); last = x.f; });
  return { ds: 1, p: `${it.n} · ${it.files.map(bn).join(', ') || 'no CSS'}`, L, s, cols, r, wc, hc, sc: Math.min((CW - DSL - 6) / wc, (CHH - HEAD - 6) / hc), w: CW, h: CHH, kind: 'dsfile' };
}
for (const it of DSI.values()) it.pf = dsPF(it);
function dsLayout(c) {
  const list = DS[c.spec.slice(3)] || [], n = list.length, wrap = Math.max(4, Math.ceil(Math.sqrt(n * 1.7))), GX = 44, GY = 74;
  const rowsN = Math.ceil(n / wrap), cols = Math.min(wrap, n), gw = cols * CW + (cols - 1) * GX;
  c.tiles = list.map((it, i) => ({ kind: 'ds', it, label: it.n, parent: c, gx: (i % wrap) * (CW + GX), gy: Math.floor(i / wrap) * (CHH + GY), w: CW, h: CHH }));
  return { w: gw, h: rowsN ? rowsN * (CHH + GY) - GY : 0 };
}
function dsPlace(c) { if (!c.tiles) return; const gw = Math.max(...c.tiles.map((t) => t.gx + CW)), x0 = c.x + (c.w - gw) / 2, y0 = c.y + CHEAD; for (const t of c.tiles) { t.x = x0 + t.gx; t.y = y0 + t.gy; const pf = t.it.pf; pf.x = t.x; pf.y = t.y; pf.parent = c; } }
function drawDS(c) {
  C = K(); const z = cam.z;
  for (const t of c.tiles) {
    if (!vis(t, 20)) continue; const X = sx(t.x), Y = sy(t.y), w = t.w * z, h = t.h * z, it = t.it, on = sel === t, hv = hover === t, r = clampN(10 * z, 1, 6);
    if (w < 60) { // far out the component still shows as its drawing on a small card, so design is there from the top level down
      if (w < 9) { ctx.fillStyle = inkA(.08); rr(X, Y, Math.max(1, w), Math.max(1, h), r); ctx.fill(); if (on) { ctx.strokeStyle = T.green; ctx.lineWidth = 2; ctx.stroke(); } continue; }
      ctx.fillStyle = T.card; rr(X, Y, w, h, r); ctx.fill(); ctx.strokeStyle = on ? T.green : T.hair; ctx.lineWidth = on ? 2 : 1; ctx.stroke();
      const s = Math.min((CW - 16) / DW, (CHH - 16) / DH); S = z * s; ctx.save(); rr(X, Y, w, h, r); ctx.clip(); ctx.translate(X + (CW - DW * s) / 2 * z, Y + (CHH - DH * s) / 2 * z); ctx.scale(z * s, z * s); try { it.d(); } catch (e) { } ctx.restore(); continue; }
    const R = clampN(10 * z, 2, 12); ctx.fillStyle = T.card; rr(X, Y, w, h, R); ctx.fill();
    ctx.strokeStyle = on ? T.green : hv ? inkA(.4) : T.hair; ctx.lineWidth = on ? 2.5 : hv ? 1.5 : 1; rr(X, Y, w, h, R); ctx.stroke();
    ctx.save(); rr(X, Y, w, h, R); ctx.clip();
    const inside = ss((w - 620) / 480), k = w / CW;
    if (inside < 1) { ctx.globalAlpha = 1 - inside;
      const nf = clampN(17 * k, 10, 44); ctx.textBaseline = 'top'; ctx.font = `600 ${nf}px ${SANS}`; ctx.fillStyle = T.ink; clipText(it.n, X + 12 * k, Y + 10 * k, w - 20 * k); ctx.textBaseline = 'alphabetic';
      if (it.unused.length || it.lit.length) { ctx.fillStyle = RED; ctx.beginPath(); ctx.arc(X + w - 12 * k, Y + 12 * k, 3.5 * k, 0, 7); ctx.fill(); }
    }
    if (inside > 0) { ctx.globalAlpha = inside; ctx.fillStyle = T.card; ctx.fillRect(X, Y, w, h); codeCard(it.pf, X, Y, w, h);
      ctx.strokeStyle = T.hair; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X + (DSL - 1) * z, Y + HEAD * z); ctx.lineTo(X + (DSL - 1) * z, Y + h); ctx.stroke(); }
    { // the drawing never leaves: on the card at the files level, on the left beside its CSS at the code level (zoom into it as far as you like)
      ctx.globalAlpha = 1; const a = { x: 6, y: 34, w: CW - 12, h: CHH - 40 }, b = { x: 4, y: HEAD + 4, w: DSL - 10, h: CHH - HEAD - 8 }, m = (u, v) => u + (v - u) * inside;
      const bx = m(a.x, b.x), by = m(a.y, b.y), bw = m(a.w, b.w), bh = m(a.h, b.h), s = Math.min(bw / DW, bh / DH), dx = bx + (bw - DW * s) / 2, dy = by + (bh - DH * s) / 2 * inside;
      S = z * s; ctx.save(); ctx.beginPath(); ctx.rect(X + bx * z, Y + by * z, bw * z, bh * z); ctx.clip(); ctx.translate(X + dx * z, Y + dy * z); ctx.scale(z * s, z * s); try { it.d(); } catch (e) { } ctx.restore(); }
    ctx.globalAlpha = 1; ctx.restore();
  }
}
function dsPanel(t) {
  const it = t.it, fam = t.parent;
  const users = it.users.filter((p) => byPath.has(p) && !p.endsWith('.css'));
  const ruleRow = (r) => row(`data-p="${esc(r.f)}" data-l="${r.l}"`, esc(r.s), `${esc(base(r.f))}:${r.l + 1}${r.m ? ' · ' + esc(r.m) : ''}`);
  const litRow = (x) => row(`data-p="${esc(x.f)}" data-l="${x.l}"`, `<span class="sw" style="background:${esc(x.v)}"></span>${esc(x.v)}`, x.near ? `near --lab-${esc(x.near)} · ${esc(base(x.f))}:${x.l + 1}` : `${esc(base(x.f))}:${x.l + 1}`);
  P.innerHTML = `<div class="sc">${head(esc(it.n), `Component in <a class="lk" data-c="${esc(fam.id)}">${esc(fam.label)}</a>`)}`
    + `<p class="pd open">${esc(it.what)}</p>`
    + flags([it.unused.length ? flag(`${it.unused.length} unused class${it.unused.length > 1 ? 'es' : ''}`, RED) : '', it.lit.length ? flag(`${it.lit.length} colour${it.lit.length > 1 ? 's' : ''} not from tokens`, RED) : ''])
    + stats([cnt(it.rules.length, 'CSS rule'), cnt(it.cls.length, 'class', 'classes'), cnt(it.st.length, 'state'), users.length ? cnt(users.length, 'file uses it', 'files use it') : ''])
    + sec('States', `<div class="fls">${it.st.map((s) => flag(esc(s))).join('')}</div>`)
    + sec('Built by', more(it.code.filter((p) => byPath.has(p)).map((p) => row(`data-p="${esc(p)}"`, esc(p), esc(byPath.get(p).ds ? byPath.get(p).ds.slice(0, 60) : '')))))
    + sec('Classes', `<div class="fls">${it.cls.map((c) => flag('.' + esc(c), CSSU[c] && !CSSU[c].length ? RED : '')).join('')}</div>`)
    + sec('Colours not from the tokens', it.lit.length ? more(it.lit.map(litRow), 5) : '')
    + sec('CSS rules', more(it.rules.map(ruleRow), 8))
    + sec('Code that names its classes', more(users.map((p) => row(`data-p="${esc(p)}"`, esc(p))), 6)) + '</div>';
  wire();
}

const HEADW = 2800; // room above the areas for the project card's header, so the card's area boxes can sit exactly on the areas
const SPECH = 760, CPAD = 40, CHEAD = 150, GPAD = 90, GAP = 560;
let PT = [], SYS, PROJ, MODE = 'map', groups, comps, actors, links, rows, core, world, glinks, VIEW;
function build(mode) {
  MODE = mode; VIEW = mode === 'auto' ? autoModel() : writtenModel(); ({ groups, comps, actors, links, rows } = VIEW);
  for (const c of comps) {
    const r = layer(c.files);
    let sp = c.spec ? SPECH : 0, mw = c.spec ? 1500 : 620; if (c.spec && c.spec.startsWith('ds:')) { const L = dsLayout(c); sp = L.h + (c.files.length ? 74 : 0); mw = Math.max(620, L.w + CPAD * 2); } else c.tiles = null; c.w = Math.max(mw, r.w + CPAD * 2); c.h = c.tiles ? CHEAD + sp + (c.files.length ? r.h : 0) + CPAD : (c.files.length ? r.h + CHEAD + CPAD : 260) + sp;
    for (const f of c.files) { f.x += (c.w - r.w) / 2; f.y += CHEAD + sp; }
    c.lines = c.files.reduce((s, f) => s + f.L.length, 0);
  }
  for (const g of groups) {
    const cs = g.comps.slice().sort((a, b) => b.w * b.h - a.w * a.h), sum = cs.reduce((s, c) => s + c.w * c.h, 0);
    const r = shelf(cs, 160, Math.max(Math.max(...cs.map((c) => c.w)), Math.sqrt(sum) * 1.45));
    g.w = r.w + GPAD * 2; g.h = r.h + GPAD * 2; g.files = cs.reduce((s, c) => s + c.files.length, 0); g.lines = cs.reduce((s, c) => s + c.lines, 0);
  }
  for (const g of groups) if (g.w < 1800) { const dx = (1800 - g.w) / 2; for (const c of g.comps) c.x += dx; g.w = 1800; } // small areas get room for their name on the project card
  { let y = 0; for (const row of rows) { let x = 0, hh = 0; for (const g of row) { g.x = x; g.y = y; x += g.w + GAP; hh = Math.max(hh, g.h); } y += hh + GAP; } }
  const Wd = Math.max(...rows.map((r) => Math.max(...r.map((g) => g.x + g.w))));
  for (const r of rows) { const dx = (Wd - Math.max(...r.map((g) => g.x + g.w))) / 2; for (const g of r) g.x += dx; }
  // who uses labit sits above it, what labit uses sits below it; two to a row, sized so they read when the whole project is in view
  { const gy0 = Math.min(...groups.map((g) => g.y)) - HEADW, gy1 = Math.max(...groups.map((g) => g.y + g.h)) + 240, gx0 = Math.min(...groups.map((g) => g.x)) - 240, gw = Math.max(...groups.map((g) => g.x + g.w)) + 240 - gx0;
    const uses = (a) => M.edges.some((e) => e.from === a.id), up = actors.filter(uses), down = actors.filter((a) => !uses(a));
    const AW = gw * .4, AH = AW * .3, GAPA = gw * .08;
    const row = (list, y) => { const tot = list.length * AW + (list.length - 1) * GAPA; list.forEach((a, i) => { a.w = AW; a.h = AH; a.x = gx0 + (gw - tot) / 2 + i * (AW + GAPA); a.y = y; }); };
    row(up, gy0 - AH - gw * .12); row(down, gy1 + gw * .12); }
  for (const g of groups) for (const c of g.comps) { c.x += g.x + GPAD; c.y += g.y + GPAD; for (const f of c.files) { f.x += c.x; f.y += c.y; } dsPlace(c); }
  const all = [...groups, ...actors], coreG = [...actors, ...rows.slice(0, 2).flat()];
  core = { x: Math.min(...coreG.map((a) => a.x)) - 200, y: Math.min(...coreG.map((a) => a.y)) - (actors.length ? 300 : 1100) }; core.w = Math.max(...coreG.map((a) => a.x + a.w)) + 200 - core.x; core.h = Math.max(...coreG.map((a) => a.y + a.h)) + 200 - core.y;
  world = { x: Math.min(...all.map((a) => a.x)) - 200, y: Math.min(...all.map((a) => a.y)) - 500 };
  world.w = Math.max(...all.map((a) => a.x + a.w)) + 200 - world.x; world.h = Math.max(...all.map((a) => a.y + a.h)) + 200 - world.y;
  SYS = { x: Math.min(...groups.map((g) => g.x)) - 240, y: Math.min(...groups.map((g) => g.y)) - HEADW, kind: 'sys' }; SYS.w = Math.max(...groups.map((g) => g.x + g.w)) + 240 - SYS.x; SYS.h = Math.max(...groups.map((g) => g.y + g.h)) + 240 - SYS.y;
  { const bs = [SYS, ...actors]; PROJ = { x: Math.min(...bs.map((b) => b.x)) - 300, y: Math.min(...bs.map((b) => b.y)) - 300 }; PROJ.w = Math.max(...bs.map((b) => b.x + b.w)) + 300 - PROJ.x; PROJ.h = Math.max(...bs.map((b) => b.y + b.h)) + 300 - PROJ.y; }
  for (const c of comps) c.tech = techOf(c.files, 2); for (const g of groups) g.tech = techOf(g.comps.flatMap((c) => c.files), 3); for (const a of actors) a.tech = ACTORTECH[a.id] || [];
  glinks = (() => { const m = new Map(); const top = (n) => (n.kind === 'comp' ? n.parent : n);
    for (const l of links) { const A = top(l.a), B = top(l.b); if (A === B || l.quiet) continue; const k = A.id + '>' + B.id; const v = m.get(k) || { a: A, b: B, labels: [], dashed: true, n: 0 }; if (!v.labels.includes(l.label)) v.labels.push(l.label); v.dashed = v.dashed && l.dashed; v.n++; m.set(k, v); }
    return [...m.values()].map((v) => ({ ...v, label: MODE === 'auto' ? `${v.n} link${v.n > 1 ? 's' : ''}` : v.labels[0] + (v.labels.length > 1 ? ` +${v.labels.length - 1}` : '') })); })();
  mini.clear();
}
const mini = new Map();
const ICONS = new Map(Object.entries(D.meta.icons || {}).map(([k, v]) => [k, { t: v.t, p: new Path2D(v.d) }]));
const TECHNAME = { playwright: 'Playwright' };
function techOf(ff, n) { const m = new Map(); for (const f of ff) for (const t of f.tech || []) m.set(t, (m.get(t) || 0) + f.L.length + 20); return [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]); }
const ACTORTECH = { agent: ['claude'], redis: ['upstash'], devserver: ['vite'] };
build('map');
// code space inside a card
const body = (f) => ({ x: f.x + (f.ds ? DSL + (CW - DSL - f.wc * f.sc) / 2 : (CW - f.wc * f.sc) / 2), y: f.y + HEAD + 2 });
const colAt = (f, c) => ({ x: (c % f.r) * (COLW + CG), y: Math.floor(c / f.r) * (COLL + RG) });
const lineAt = (f, i) => { const p = colAt(f, Math.floor(i / COLL)), b = body(f); return { x: b.x + p.x * f.sc, y: b.y + (p.y + (i % COLL)) * f.sc }; };
for (const f of files) f.s.forEach((s, k) => { s.end = s.e != null && s.e >= s.l ? s.e : (f.s[k + 1]?.l ?? f.L.length) - 1; s.f = f; });
// ---------- camera ----------
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
let W = 0, H = 0, DPR = 1, cam = { x: 0, y: 0, z: 1 }, Z0 = 1;
const MINZ = () => Z0 * 0.25, MAXZ = 600;
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function fit(b, pad = 0.9) { if (b.kind === 'group') b = { x: b.x, y: b.y - 320, w: b.w, h: b.h + 320 }; const z = Math.min(MAXZ, Math.min(W / b.w, (H - 60) / b.h) * pad); return { z, x: b.x + b.w / 2 - W / 2 / z, y: b.y + b.h / 2 - (H + 40) / 2 / z }; }
function resize() { DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; Z0 = fit(core, .95).z; ZP = fit(PROJ, .92).z; dirty(); }
let ZP = 1; const projT = () => 1 - ss((cam.z / ZP - 1.12) / .7); // 1 while you see the project as one card, 0 once its areas show
let pinchEnded = false; let anim = null, WZ = null, glide = null, vel = { x: 0, y: 0, t: 0 }; // glide: the pan keeps moving a little after you let go // WZ: wheel zoom still to glide through
// flying: the smooth, efficient zoom-and-pan path (van Wijk & Nuij 2003): it pulls back only as much as the distance needs, then dives
function fly(to, ms) {
  const from = { ...cam }, rho = 1.35, c0 = { x: from.x + W / 2 / from.z, y: from.y + H / 2 / from.z }, c1 = { x: to.x + W / 2 / to.z, y: to.y + H / 2 / to.z };
  const w0 = W / from.z, w1 = W / to.z, dx = c1.x - c0.x, dy = c1.y - c0.y, d2 = dx * dx + dy * dy, d1 = Math.sqrt(d2);
  let S, at; // at(s) → { x, y, w }
  if (d1 < 1e-6 * w0) { S = Math.abs(Math.log(w1 / w0)) / rho; const k = w1 < w0 ? -1 : 1; at = (s) => ({ x: c0.x, y: c0.y, w: w0 * Math.exp(k * rho * s) }); }
  else { const b0 = (w1 * w1 - w0 * w0 + rho ** 4 * d2) / (2 * w0 * rho * rho * d1), b1 = (w1 * w1 - w0 * w0 - rho ** 4 * d2) / (2 * w1 * rho * rho * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1); S = (r1 - r0) / rho;
    at = (s) => { const u = w0 / (rho * rho * d1) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)); return { x: c0.x + u * dx * 1, y: c0.y + u * dy, w: w0 * Math.cosh(r0) / Math.cosh(rho * s + r0) }; }; }
  const dur = ms ? Math.max(ms * .8, Math.min(1500, S * 420)) : clampN(S * 420, 420, 1500), t0 = performance.now(); WZ = null; glide = null;
  anim = (now) => { const t = Math.min(1, (now - t0) / dur), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, p = at(S * e), z = W / p.w;
    cam = { z, x: p.x - W / 2 / z, y: p.y - H / 2 / z }; if (t >= 1) { cam = to; anim = null; } };
  dirty();
}
// ---------- drawing helpers ----------
let need = false; const dirty = () => { if (!need) { need = true; requestAnimationFrame(frame); } };
const sx = (x) => (x - cam.x) * cam.z, sy = (y) => (y - cam.y) * cam.z;
const vis = (b, m = 60) => sx(b.x + b.w) > -m && sx(b.x) < W + m && sy(b.y + b.h) > -m && sy(b.y) < H + m;
const tint = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const isComment = (l) => /^\s*(\/\/|\/\*|\*|#(?!#)|<!--)/.test(l);
const SANS = '-apple-system,BlinkMacSystemFont,Inter,Arial,sans-serif', MONOF = 'ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
function rr(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); }
function clipText(t, x, y, max) { if (max < 8) return; let s = t; if (ctx.measureText(s).width > max) { let lo = 0, hi = s.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ctx.measureText(s.slice(0, m) + '…').width <= max) lo = m; else hi = m - 1; } s = s.slice(0, lo) + '…'; } ctx.fillText(s, x, y); }
function wrapText(t, x, y, max, lh, lines) {
  const words = t.split(' '); let line = '', n = 0;
  for (let i = 0; i < words.length; i++) { const tryL = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(tryL).width > max && line) { if (n === lines - 1) { clipText(line + ' ' + words.slice(i).join(' '), x, y + n * lh, max); return n + 1; } ctx.fillText(line, x, y + n * lh); n++; line = words[i]; } else line = tryL; }
  if (line) { clipText(line, x, y + n * lh, max); n++; } return n;
}
const fileCol = (f) => colorOf(f.parent.parent.id);
// far out a file is a small mark: a bar as long as the file (log scale) in its language's colour, and its name once it fits
const LANGC = { ts: '#3178c6', tsx: '#3178c6', js: '#b8960b', mjs: '#b8960b', cjs: '#b8960b', css: '#7c4dcc', md: '#6e6e73', json: '#6e6e73', html: '#e34c26', sh: '#2f9e44', yml: '#6e6e73', yaml: '#6e6e73' };
const langOf = (f) => (f.p.match(/\.([a-z]+)$/) || [, ''])[1];
function fileMark(f, X, Y, w, h, dim) { if (w < 7) return; const c = LANGC[langOf(f)] || '#8e8e93', fr = clampN(Math.log10(Math.max(10, f.L.length)) / Math.log10(4000), .12, 1), bh = Math.max(1.5, h * .16);
  ctx.globalAlpha = dim ? .35 : .85; ctx.fillStyle = c; rr(X + w * .1, Y + h - bh - h * .12, (w * .8) * fr, bh, Math.min(3, bh / 2)); ctx.fill();
  const fs = Math.min(11, w * .15); if (fs >= 7.5) { ctx.font = `500 ${fs}px ${SANS}`; ctx.fillStyle = T.ink; ctx.textBaseline = 'top'; clipText(base(f.p), X + w * .1, Y + h * .14, w * .8); ctx.textBaseline = 'alphabetic'; }
  ctx.globalAlpha = 1; }
function miniOf(f) {
  let c = mini.get(f); if (c) return c;
  const k = 2; c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(f.wc * k)); c.height = Math.max(1, Math.ceil(f.hc * k));
  const x = c.getContext('2d'), col = fileCol(f);
  f.L.forEach((l, i) => { const t = l.replace(/\s+$/, ''); if (!t) return; const ind = t.length - t.trimStart().length, p = colAt(f, Math.floor(i / COLL));
    x.fillStyle = isComment(t) ? inkA(.13) : inkA(.42); x.fillRect((p.x + ind * CH) * k, (p.y + i % COLL) * k + k * .2, Math.min(t.length - ind, 84 - ind) * CH * k, k * .6); });
  mini.set(f, c); return c;
}
let hover = null, sel = null, MONO = 0;
const ECOL = { imp: '#0b6bcb', used: '#ff9500', test: '#28a745', http: '#8e44ad' };
// what is drawn depends on how far out you are
const AREAZ = 2.0;
const ss = (x) => { x = clampN(x, 0, 1); return x * x * (3 - 2 * x); }; // smoothstep, for fading one level into the next
const a01 = () => ss((cam.z / (Z0 * AREAZ) - .72) / .5); // 0 in the areas view, 1 once parts show as cards
function stage() { const cpx = CW * cam.z; return cam.z < Z0 * AREAZ ? 0 : cpx < 60 ? 1 : cpx < 650 ? 2 : 3; } // system, parts, files, code
// ---------- the frame ----------
function frame(now) {
  need = false; LB = []; if (anim) { anim(now); if (anim) dirty(); }
  if (glide) { const dt = Math.min(40, now - glide.t); glide.t = now; cam.x -= glide.vx * dt / cam.z; cam.y -= glide.vy * dt / cam.z; const f = Math.exp(-dt / 280); glide.vx *= f; glide.vy *= f; if (Math.hypot(glide.vx, glide.vy) < .02) glide = null; else dirty(); }
  if (WZ) { const step = Math.pow(WZ.k, .28); zoomAt(WZ.x, WZ.y, step); WZ.k /= step; if (Math.abs(Math.log(WZ.k)) < .002) WZ = null; else dirty(); }
  const t0 = performance.now();
  if (GPU) gpuDraw();
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, W, H);
  const z = cam.z, st = stage(), focus = sel || hover, P = projT(), A = a01(); grid();
  // the system's edge: a quiet hairline once you are inside it
  { const X = sx(SYS.x), Y = sy(SYS.y); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; rr(X, Y, SYS.w * z, SYS.h * z, clampN(80 * z, 12, 28)); ctx.stroke();
  }
  // groups (containers)
  for (const g of groups) {
    if (!vis(g, 600)) continue; const col = colorOf(g.id); ctx.globalAlpha = 1 - P;
    if (!GPU) { ctx.fillStyle = inkA(.035); rr(sx(g.x), sy(g.y), g.w * z, g.h * z, clampN(60 * z, 12, 28)); ctx.fill(); }
    const fs = clampN(150 * z, 13, 44), L = sx(g.x) + 4, B = sy(g.y) - fs * .45 - clampN(90 * z, 6, 30), dr = fs * .22;
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(L + dr, B - fs * .34, dr, 0, 7); ctx.fill();
    ctx.font = `600 ${fs}px ${SANS}`; ctx.fillStyle = T.ink; clipText(g.label, L + dr * 2 + fs * .3, B, (g.w + GAP - 60) * z);
    if (g.tech && fs >= 16) techRow(g.tech, L + dr * 2 + fs * .3 + Math.min(ctx.measureText(g.label).width, (g.w + GAP - 60) * z) + fs * .5, B - fs * .72, fs * .62, g.w * z * .4);
    const ds = Math.max(11, fs * .4);
    if (P < .5) LB.push({ x: L, y: B - fs, w: (g.w + GAP - 60) * z, h: fs + Math.max(fs * .62, fs * .25 + ds * 1.15) + ds * .6 }); ctx.font = `400 ${ds}px ${SANS}`; ctx.fillStyle = T.mute; clipText(`${g.description}  ·  ${g.files} files, ${(g.lines / 1000).toFixed(1)}k lines`, L, B + Math.max(fs * .62, fs * .25 + ds * 1.15), (g.w + GAP - 60) * z);
    if (A < 1) { // the system view: each group shows its parts as words; they fade as the parts' own titles come in
      ctx.globalAlpha = (1 - P) * (1 - A); ctx.font = `500 ${clampN(80 * z, 10, 22)}px ${SANS}`; ctx.fillStyle = inkA(.72); ctx.textBaseline = 'middle';
      for (const c of g.comps) { if (c.w * z < 30) continue; clipText(c.label, sx(c.x) + 8, sy(c.y + c.h / 2), c.w * z - 16); }
      ctx.textBaseline = 'alphabetic';
    }
    ctx.globalAlpha = 1;
  }
  // parts (components)
  for (const c of comps) {
    if (!vis(c)) continue; const col = colorOf(c.parent.id), X = sx(c.x), Y = sy(c.y), w = c.w * z, h = c.h * z;
    const on = focus && (focus === c || focus.parent === c || links.some((l) => (l.a === focus && l.b === c) || (l.b === focus && l.a === c)));
    ctx.globalAlpha = focus && focus.kind !== 'file' && !on ? .4 : 1;
    if (c.shape === 'database') { cylinder(X, Y, w, h, st === 0 ? .4 : 1); }
    else if (GPU) { if (focus === c) { ctx.strokeStyle = T.green; ctx.lineWidth = 2.5; rr(X, Y, w, h, clampN(28 * z, 3, 16)); ctx.stroke(); } }
    else { const ga = ctx.globalAlpha, R = clampN(28 * z, 3, 16); if (A < 1) { ctx.fillStyle = inkA(.06); rr(X, Y, w, h, R); ctx.fill(); }
      if (A > 0) { ctx.globalAlpha = ga * A; ctx.fillStyle = T.card; rr(X, Y, w, h, R); ctx.fill(); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; ctx.stroke(); ctx.globalAlpha = ga; }
      if (focus === c) { ctx.strokeStyle = T.green; ctx.lineWidth = 2.5; rr(X, Y, w, h, R); ctx.stroke(); } }
    if (A > 0) { const ga = ctx.globalAlpha; ctx.globalAlpha = ga * A;
      const nf = clampN(44 * z, 10, 34);
      if (w >= 44) { ctx.textBaseline = 'top'; ctx.font = `600 ${nf}px ${SANS}`; ctx.fillStyle = T.ink; clipText(c.label, X + 28 * z, Y + 26 * z, w - 56 * z); LB.push({ x: X + 28 * z, y: Y + 26 * z, w: Math.min(ctx.measureText(c.label).width, w - 56 * z), h: nf * 1.2 });
        const df = nf * .58; if (df >= 8) { ctx.font = `400 ${df}px ${SANS}`; ctx.fillStyle = T.mute; wrapText(`${c.description}${c.files.length ? `  (${c.files.length} file${c.files.length > 1 ? 's' : ''}, ${c.lines.toLocaleString()} lines)` : ''}`, X + 28 * z, Y + 26 * z + nf * 1.3, w - 56 * z, df * 1.3, 2); }
        ctx.textBaseline = 'alphabetic'; if (c.tech && c.tech.length && w > 200) techRow(c.tech, X + w - 28 * z, Y + 26 * z, nf * .95, w * .3, true); }
      if (c.spec && (c.tiles || w > 160)) drawSpec(c, X, Y, w);
      ctx.globalAlpha = ga; }
    if (A < 1 && c.spec && (c.tiles || w > 220)) drawSpec(c, X, Y, w);
    ctx.globalAlpha = 1;
  }
  // part-to-part links (and group-to-group in the system view)
  BEND = st === 0 ? .2 : .1;
  const coreSet = new Set(rows.slice(0, 2).flat()), top = (n) => (n.kind === 'comp' ? n.parent : n), loud = (n) => n.kind === 'actor' || coreSet.has(top(n));
  const touches = (l) => focus && (l.a === focus || l.b === focus || l.a === top(focus) || l.b === top(focus));
  const shown = (l) => touches(l) || (!l.quiet && loud(l.a) && loud(l.b));
  if (st === 0) { for (const l of glinks) if (l.a.kind !== 'actor' && l.b.kind !== 'actor' && shown(l)) arrow(l.a, l.b, inkA(.42 * (1 - P)), 1.4, P > .5 ? '' : l.label, l.dashed); }
  else if (st === 1) { // links inside an area are the story; links that cross areas stay faint and unlabelled until one end is picked or hovered
    const inner = (l) => l.a.kind === 'comp' && l.b.kind === 'comp' && l.a.parent === l.b.parent;
    LAV = comps.filter((c) => vis(c)).map((c) => ({ n: c, x: sx(c.x), y: sy(c.y), w: c.w * z, h: c.h * z }));
    for (const l of [...links].sort((x, y) => (touches(y) ? 1 : 0) - (touches(x) ? 1 : 0))) { if (!shown(l)) continue; const hot = focus && (l.a === focus || l.b === focus), on = hot || (!focus && inner(l));
      arrow(l.a, l.b, hot ? inkA(.7) : on ? inkA(.4) : inkA(focus ? .05 : .1), hot ? 2 : on ? 1.3 : 1, on ? l.label : '', l.dashed); }
    LAV = []; }
  else if (st === 2 && !focus) { for (const l of links) if (shown(l)) arrow(l.a, l.b, inkA(.1), 1, '', l.dashed); }
  // actors
  for (const a of actors) { if (!vis(a, 200)) continue; drawActor(a); }
  if (st === 0) for (const l of glinks) if ((l.a.kind === 'actor' || l.b.kind === 'actor') && shown(l)) arrow(l.a, l.b, inkA(.42 * (1 - P)), 1.4, P > .5 ? '' : l.label, l.dashed);
  // files: little marks in the part view, cards and code closer in
  if (A > 0) {
    if (st >= 2) drawFileEdges(focus);
    for (const f of files) {
      if (!vis(f)) continue; const X = sx(f.x), Y = sy(f.y), w = f.w * z, h = f.h * z, col = fileCol(f);
      const dim = focus && focus.kind === 'file' && f !== focus && !linked(focus, f);
      const kc = ss((w - 48) / 24); // a mark turns into a card over a few pixels instead of at once
      if (kc < 1) { ctx.globalAlpha = A * (1 - kc); if (!GPU) { ctx.fillStyle = inkA(dim ? .04 : .08); rr(X, Y, Math.max(1, w), Math.max(1, h), clampN(10 * z, 1, 6)); ctx.fill(); }
        fileMark(f, X, Y, w, h, dim); ctx.globalAlpha = 1; if (f === sel) { ctx.strokeStyle = GPU ? T.green : col; ctx.lineWidth = 2; rr(X, Y, w, h, clampN(10 * z, 1, 6)); ctx.stroke(); } if (kc <= 0) continue; }
      ctx.globalAlpha = (dim ? .35 : 1) * kc;
      if (!GPU) { ctx.fillStyle = T.card; rr(X, Y, w, h, clampN(10 * z, 2, 12)); ctx.fill(); }
      if (!GPU || f === sel || f === hover) { ctx.strokeStyle = f === sel ? T.green : f === hover ? inkA(.4) : T.hair; ctx.lineWidth = f === sel ? 2.5 : f === hover ? 1.5 : 1; rr(X, Y, w, h, clampN(10 * z, 2, 12)); ctx.stroke(); }
      ctx.save(); rr(X, Y, w, h, clampN(10 * z, 2, 12)); ctx.clip(); if (w > 80 && w < 1000) { const k = Math.min(w / CW, 2.2); ctx.fillStyle = col; ctx.beginPath(); ctx.arc(X + w - 12 * k, Y + 12 * k, 3.5 * k, 0, 7); ctx.fill(); }
      const inside = ss((w - 620) / 480);
      if (inside < 1) { ctx.globalAlpha = (dim ? .35 : 1) * (1 - inside) * kc; diagramCard(f, X, Y, w, h); }
      if (inside > 0) { ctx.globalAlpha = (dim ? .35 : 1) * inside * kc; codeCard(f, X, Y, w, h); }
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (focus && focus.kind === 'file') drawFileEdges(focus, true);
  }
  drawProject(P);
  overlays(st);
  lookOverlay(st);
  if (typeof lpLayout === 'function') lpLayout();
  if (typeof ZM !== 'undefined') { const t = cam.z >= 10 ? Math.round(cam.z) * 100 + '%' : cam.z >= .1 ? Math.round(cam.z * 100) + '%' : (cam.z * 100).toFixed(1) + '%'; if (t !== zmShown) { zmShown = t; ZM.querySelector('.zo').textContent = t; } }
  if (!anim) crumbs(st);
  meter(now, performance.now() - t0);
}
function cylinder(X, Y, w, h, a) {
  const e = Math.min(h * .18, w * .12);
  ctx.fillStyle = a < 1 ? inkA(.06) : T.card; ctx.strokeStyle = inkA(.3); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(X, Y + e); ctx.lineTo(X, Y + h - e); ctx.ellipse(X + w / 2, Y + h - e, w / 2, e, 0, Math.PI, 0, true); ctx.lineTo(X + w, Y + e); ctx.ellipse(X + w / 2, Y + e, w / 2, e, 0, 0, Math.PI, true); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(X + w / 2, Y + e, w / 2, e, 0, 0, Math.PI * 2); ctx.fillStyle = inkA(.05); ctx.fill(); ctx.stroke();
}
// labit's mark (the favicon's path), drawn at size s with its top-left at x, y
const LOGO = new Path2D('M18.9 24.67L24.4 3h11.5L31.28 21.2A22.8 22.8 0 0 0 18.9 24.67ZM37.07 22.02L41.9 3h11.5L47.1 27.85A22.8 22.8 0 0 0 37.07 22.02ZM31 26a18 18 0 0 1 18 18 18 18 0 0 1-18 18H15.57a2.57 2.57 0 0 1-2.57-2.57V44A18 18 0 0 1 31 26ZM24.8 45a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0-12.4 0Z');
function logo(x, y, s, col) { ctx.save(); ctx.translate(x - s * .17, y - s * .03); ctx.scale(s / 54, s / 54); ctx.fillStyle = col || T.ink; ctx.fill(LOGO, 'evenodd'); ctx.restore(); }
function pinGlyph(x, y, s) { ctx.fillStyle = T.green; ctx.beginPath(); const r = s / 2; ctx.moveTo(x, y + s); ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, Math.PI / 2, false); ctx.closePath(); ctx.fill(); }
function card(X, Y, w, h, r) { ctx.save(); ctx.shadowColor = T.shadow; ctx.shadowBlur = 24; ctx.shadowOffsetY = 6; ctx.fillStyle = T.card; rr(X, Y, w, h, r); ctx.fill(); ctx.restore(); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; rr(X, Y, w, h, r); ctx.stroke(); }
function drawActor(a) {
  const X = sx(a.x), Y = sy(a.y), w = a.w * cam.z, h = a.h * cam.z, r = clampN(60 * cam.z, 6, 21.6);
  if (a.type === 'database') cylinder(X, Y, w, h, 1); else card(X, Y, w, h, r);
  const nf = clampN(80 * cam.z, 11, 30), ic = nf * .9, mid = Y + h / 2;
  ctx.textBaseline = 'middle'; ctx.font = `600 ${nf}px ${SANS}`; const tw = Math.min(ctx.measureText(a.label).width, w - ic - 40), x0 = X + w / 2 - (tw + ic + nf * .5) / 2;
  if (a.type === 'person') pinGlyph(x0, mid - nf * .5 - ic / 2 - (nf * .55 >= 9 ? 0 : -nf * .5), ic);
  else if (a.tech && a.tech.length && ICONS.get(a.tech[0])) { ctx.save(); ctx.translate(x0, mid - nf * .5 - ic / 2 - (nf * .55 >= 9 ? 0 : -nf * .5)); ctx.scale(ic / 24, ic / 24); ctx.fillStyle = a.tech[0] === 'claude' ? '#d97757' : inkA(.7); ctx.fill(ICONS.get(a.tech[0]).p); ctx.restore(); }
  else if (a.type !== 'database') { ctx.fillStyle = inkA(.12); rr(x0, mid - nf * .5 - ic / 2 - (nf * .55 >= 9 ? 0 : -nf * .5), ic, ic, ic * .3); ctx.fill(); }
  const hasI = a.tech && a.tech.length && ICONS.get(a.tech[0]); ctx.fillStyle = T.ink; clipText(a.label, x0 + (a.type === 'database' && !hasI ? ic / 2 : ic + nf * .5), mid - (nf * .55 >= 9 ? nf * .5 : 0), w - ic - 40);
  if (nf * .55 >= 9) { ctx.font = `400 ${nf * .55}px ${SANS}`; ctx.fillStyle = T.mute; const t = a.description, dw = Math.min(ctx.measureText(t).width, w - 40); clipText(t, X + w / 2 - dw / 2, mid + nf * .55, w - 40); }
  ctx.textBaseline = 'alphabetic';
}
// ---------- logos and design specimens ----------
function techRow(list, x, y, s, max = 9e9, right = false) { // draws logos (or a name where there is none) from x; returns the width used
  let w = 0; const items = list.map((k) => ICONS.get(k) ? { k, w: s } : { k, t: TECHNAME[k] || k }); ctx.font = `600 ${s * .62}px ${SANS}`;
  for (const it of items) if (it.t) it.w = ctx.measureText(it.t).width + s * .6;
  const tot = items.reduce((a, it) => a + it.w + s * .45, 0) - s * .45; if (tot > max) return 0; let px = right ? x - tot : x;
  for (const it of items) { if (it.t) { ctx.fillStyle = inkA(.06); rr(px, y, it.w, s, Math.min(6, s * .3)); ctx.fill(); ctx.fillStyle = inkA(.6); ctx.textBaseline = 'middle'; ctx.fillText(it.t, px + s * .3, y + s / 2); ctx.textBaseline = 'alphabetic'; }
    else { ctx.save(); ctx.translate(px, y); ctx.scale(s / 24, s / 24); ctx.fillStyle = inkA(.62); ctx.fill(ICONS.get(it.k).p); ctx.restore(); }
    px += it.w + s * .45; w = tot; }
  return w;
}
const TK = new Map((D.meta.tokens || []).map((t) => [t.n, t]));
const tokv = (n) => { let t = TK.get(n); for (let i = 0; t && t.k === 'alias' && i < 5; i++) t = TK.get(/--lab-([\w-]+)/.exec(t.v)[1]); return t ? t.v : ''; };
function drawSpec(c, X, Y, w) {
  if (c.tiles) return drawDS(c);
  const z = cam.z, rx = X + CPAD * z, ry = Y + (CHEAD - 10) * z, rw = w - 2 * CPAD * z, rh = (SPECH - 60) * z; if (rh < 36 || rw < 60) return;
  const lab = (t, x, y, s, col, wgt = 500) => { if (s < 7) return; ctx.font = `${wgt} ${s}px ${SANS}`; ctx.fillStyle = col || T.mute; ctx.textBaseline = 'top'; ctx.fillText(t, x, y); ctx.textBaseline = 'alphabetic'; };
  if (c.spec === 'colors') {
    const list = [...TK.values()].filter((t) => t.k === 'color'), cols = Math.ceil(list.length / 2), gap = rw * .018, sw = Math.min(rw / cols - gap, rh / 2 - rh * .14);
    list.forEach((t, i) => { const x = rx + (i % cols) * (sw + gap), y = ry + Math.floor(i / cols) * (sw + rh * .14);
      ctx.fillStyle = t.v; rr(x, y, sw, sw, clampN(sw * .18, 3, 12)); ctx.fill(); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; ctx.stroke(); lab(t.n, x, y + sw + sw * .06, Math.min(sw * .16, 13)); });
  } else if (c.spec === 'shape') {
    const n = 4, gap = rw * .03, bx = Math.min((rw * .56 - gap * (n - 1)) / n, rh * .62), k = bx / 48;
    [[6, '6 small'], [12, '12 boxes'], [21.6, 'squircle'], [24, 'dots']].forEach(([r, t], i) => { const x = rx + i * (bx + gap), y = ry + rh * .06;
      ctx.fillStyle = i === 3 ? T.green : inkA(.07); if (i === 3) { ctx.beginPath(); ctx.arc(x + bx / 2, y + bx / 2, bx / 2, 0, 7); ctx.fill(); } else { rr(x, y, bx, bx, r * k); ctx.fill(); ctx.strokeStyle = inkA(.35); ctx.lineWidth = 1; ctx.stroke(); }
      lab(t, x, y + bx + bx * .1, Math.min(bx * .16, 14)); });
    const tx = rx + rw * .62, s = rh * .4; lab('Aa', tx, ry, s, T.ink, 600);
    const u = Math.min(rh / 150, rw * .36 / 220); lab('Text 15 / 1.45', tx, ry + s * 1.15, 15 * u, T.ink, 400); lab('Small 13, muted', tx, ry + s * 1.15 + 22 * u, 13 * u, T.mute, 400); lab('LABEL · 11 CAPS', tx, ry + s * 1.15 + 42 * u, 11 * u, T.mute, 600);
  } else if (c.spec === 'motion') {
    const eases = [...TK.values()].filter((t) => t.k === 'ease'), n = eases.length, gap = rw * .03, sq = Math.min((rw - gap * (n - 1)) / n, rh * .5);
    eases.forEach((t, i) => { const x = rx + i * (sq + gap), y = ry + rh * .02, p = (/cubic-bezier\(([^)]*)\)/.exec(t.v) || [, '0,0,1,1'])[1].split(',').map(Number);
      ctx.fillStyle = inkA(.04); rr(x, y, sq, sq, clampN(sq * .1, 3, 12)); ctx.fill();
      const P0 = { x: x + sq * .1, y: y + sq * .9 }, S = sq * .8, pt = (a, b) => [P0.x + a * S, P0.y - b * S];
      ctx.strokeStyle = inkA(.15); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(...pt(0, 0)); ctx.lineTo(...pt(1, 1)); ctx.stroke();
      ctx.strokeStyle = T.green; ctx.lineWidth = Math.max(1.5, sq * .025); ctx.beginPath(); ctx.moveTo(...pt(0, 0)); ctx.bezierCurveTo(...pt(p[0], p[1]), ...pt(p[2], p[3]), ...pt(1, 1)); ctx.stroke();
      lab(t.n, x, y + sq + sq * .06, Math.min(sq * .13, 14)); });
    const times = [...TK.values()].filter((t) => t.k === 'time'), by = ry + rh * .02 + sq + sq * .3, bh = Math.min((ry + rh - by) / times.length * .55, 18), maxMs = 1300;
    times.forEach((t, i) => { const ms = parseFloat(t.v) * (t.v.endsWith('ms') ? 1 : 1000), y = by + i * bh / .55; lab(`${t.n.replace('t-', '')} ${t.v}`, rx, y, Math.min(bh * .9, 13)); ctx.fillStyle = inkA(.14); rr(rx + rw * .25, y + bh * .2, Math.max(2, rw * .7 * ms / maxMs), bh * .6, bh * .3); ctx.fill(); });
  } else if (c.spec === 'components') {
    const k = Math.min(rh / 190, rw / 560), x0 = rx, y0 = ry + 4 * k, g = T.green;
    // the bar
    card(x0, y0, 170 * k, 37 * k, 12 * k); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x0 + 18 * k, y0 + 18.5 * k, 4 * k, 0, 7); ctx.fill(); lab('Listening', x0 + 30 * k, y0 + 11 * k, 13 * k, T.ink, 500); lab('⋯', x0 + 146 * k, y0 + 9 * k, 15 * k, T.mute, 600);
    lab('bar', x0, y0 + 46 * k, 11 * k);
    // pins: open, done
    const pin = (x, y, s, fill, a) => { ctx.globalAlpha *= a; ctx.save(); ctx.shadowColor = T.shadow; ctx.shadowBlur = 8 * k; ctx.shadowOffsetY = 2 * k; ctx.fillStyle = fill; ctx.beginPath(); const r = s / 2; ctx.moveTo(x, y + s); ctx.lineTo(x, y + r); ctx.arc(x + r, y + r, r, Math.PI, Math.PI / 2, false); ctx.closePath(); ctx.fill(); ctx.restore(); ctx.strokeStyle = T.card; ctx.lineWidth = 2 * k; ctx.stroke(); ctx.globalAlpha /= a; };
    pin(x0 + 200 * k, y0 + 2 * k, 28 * k, g, 1); pin(x0 + 240 * k, y0 + 2 * k, 28 * k, 'rgb(150,215,165)', .5); lab('pins', x0 + 200 * k, y0 + 46 * k, 11 * k);
    // a comment card with the action chips
    const cx = x0 + 300 * k, cy = y0, cw = 250 * k; card(cx, cy, cw, 128 * k, 12 * k);
    ctx.fillStyle = '#d97757'; ctx.beginPath(); ctx.arc(cx + 22 * k, cy + 22 * k, 9 * k, 0, 7); ctx.fill(); lab('Claude', cx + 38 * k, cy + 14 * k, 13 * k, T.ink, 600);
    ctx.fillStyle = inkA(.12); rr(cx + 14 * k, cy + 44 * k, cw - 28 * k, 8 * k, 4 * k); ctx.fill(); rr(cx + 14 * k, cy + 60 * k, cw * .6, 8 * k, 4 * k); ctx.fill();
    [['go', 1], ['more', 0], ['no', 0]].reduce((px, [t, on]) => { ctx.font = `600 ${12 * k}px ${SANS}`; const tw = ctx.measureText(t).width + 18 * k; ctx.fillStyle = on ? (T.dark ? 'rgba(52,199,89,.18)' : 'rgba(52,199,89,.15)') : inkA(.05); rr(px, cy + 88 * k, tw, 26 * k, 6 * k); ctx.fill(); lab(t, px + 9 * k, cy + 94 * k, 12 * k, on ? g : T.ink, 600); return px + tw + 6 * k; }, cx + 14 * k);
    lab('comment card · action chips', cx, cy + 138 * k, 11 * k);
  }
}
// the project as one card: what it is, how big, its areas; who uses it around it
function drawProject(P) {
  if (P <= 0) return; ctx.globalAlpha = P;
  const X = sx(SYS.x), Y = sy(SYS.y), w = SYS.w * cam.z, h = SYS.h * cam.z, cr = clampN(w * .02, 12, 28); card(X, Y, w, h, cr);
  const u = Math.min(w, h * .8); let pad = clampN(u * .055, 16, 64), ts = clampN(u * .075, 24, 72), bs = clampN(u * .026, 12, 20);
  { const avail = (HEADW - 160) * cam.z, need = pad + ts * 1.25 + bs * 4.5; if (need > avail) { const k = avail / need; pad *= k; ts *= k; bs *= k; } } // the header fits above the areas
  const x = X + pad;
  // the areas as a diagram; on a narrow card they wrap two to a row
  const list = rows.flat().filter((g) => g.id !== 'other'); let fs = clampN(bs, 11.5, 16);
  const headH = ts * 1.25 + bs * 1.9 + bs * 2.6, top = Y + pad + headH + bs * 1.2, bottom = Y + h - pad * 1.4, RW = w - pad * 2, gapX = fs * 1.2;
  // each area box sits exactly on its area, so zooming in on one goes straight into it with no slide
  PT = []; window.__PT = PT; const ins = clampN(w * .006, 2, 6);
  for (const g of rows.flat()) if (g.id !== 'other') PT.push({ g, X: sx(g.x) + ins, Y: sy(g.y) + ins, w: g.w * cam.z - ins * 2, h: g.h * cam.z - ins * 2 });
  const wb = (t) => ({ x: t.X / cam.z + cam.x, y: t.Y / cam.z + cam.y, w: t.w / cam.z, h: t.h / cam.z }), tileOf = new Map(PT.map((t) => [t.g, t]));
  // who uses which area: lines run under the header; their words sit just outside the card
  const m = new Map(); for (const l of links) { const act = l.a.kind === 'actor' ? l.a : l.b.kind === 'actor' ? l.b : null, oth = act === l.a ? l.b : l.a; if (!act || oth.kind === 'actor') continue;
    const t = tileOf.get(oth.parent); if (!t) continue; const k = act.id + (act === l.a ? '>' : '<') + oth.parent.id; const v = m.get(k) || { from: act === l.a, act, t, ls: [], dashed: true }; if (!v.ls.includes(l.label)) v.ls.push(l.label); v.dashed = v.dashed && l.dashed; m.set(k, v); }
  BEND = 0; const outside = [];
  const per = new Map(); for (const v of m.values()) { const k = v.act.id + v.from; const o = per.get(k) || { ...v, ls: [] }; for (const l of v.ls) if (!o.ls.includes(l)) o.ls.push(l); o.dashed = o.dashed && v.dashed; per.set(k, o); }
  for (const v of per.values()) { const ac = center(v.act), above = ac.y < Y, ey = above ? Y : Y + h, ex = clampN(ac.x, X + cr, X + w - cr), e = { x: ex / cam.z + cam.x - .5, y: ey / cam.z + cam.y - .5, w: 1, h: 1 };
    arrow(v.from ? v.act : e, v.from ? e : v.act, inkA(.38), 1.3, '', v.dashed);
    outside.push({ t: v.ls.slice(0, 2).join(', ') + (v.ls.length > 2 ? ` +${v.ls.length - 2}` : ''), x: ex, y: ey + (above ? -16 : 16) }); }
  ctx.fillStyle = T.card; rr(X + 1, Y + 1, w - 2, pad + headH, cr); ctx.fill();
  // header: mark and name, what it is in one line, three numbers
  let y = Y + pad; logo(x, y + ts * .05, ts * .95); ctx.font = `600 ${ts}px ${SANS}`; ctx.fillStyle = T.ink; ctx.textBaseline = 'top'; ctx.fillText(M.title, x + ts * 1.2, y - ts * .04); y += ts * 1.25;
  ctx.font = `400 ${bs * 1.1}px ${SANS}`; ctx.fillStyle = T.mute; clipText(M.about, x, y, RW); y += bs * 1.9;
  const week = files.filter((f) => f.g && D.meta.now - f.g.t < 7 * 86400).length, pills = [`${files.length} files`, `${Math.round(files.reduce((s, f) => s + f.L.length, 0) / 1000)}k lines`, `${week} changed this week`];
  ctx.font = `600 ${bs * .78}px ${SANS}`; let px = x;
  for (const [i, t] of pills.entries()) { const g = i === 2, tw = ctx.measureText(t).width, pw = tw + bs * 1.2 + (g ? bs * .9 : 0); if (px + pw > X + w - pad) break;
    ctx.fillStyle = g ? (T.dark ? 'rgba(52,199,89,.18)' : 'rgba(52,199,89,.15)') : inkA(.05); rr(px, y, pw, bs * 1.7, clampN(bs * .4, 6, 11)); ctx.fill();
    if (g) { ctx.fillStyle = T.green; ctx.beginPath(); ctx.arc(px + bs * .8, y + bs * .85, bs * .24, 0, 7); ctx.fill(); }
    ctx.fillStyle = g ? T.green : T.mute; ctx.textBaseline = 'middle'; ctx.fillText(t, px + bs * .6 + (g ? bs * .9 : 0), y + bs * .87); px += pw + bs * .5; }
  // links between the running areas (checks and docs stay quiet here)
  const core2 = new Set(rows.slice(0, 2).flat()); BEND = 0; LB.push(...PT.map((t) => ({ x: t.X, y: t.Y, w: t.w, h: t.h })));
  for (const l of glinks) { if (l.a.kind === 'actor' || l.b.kind === 'actor' || !core2.has(l.a) || !core2.has(l.b)) continue; const A = tileOf.get(l.a), B = tileOf.get(l.b); if (A && B) arrow(wb(A), wb(B), inkA(.28), 1.1, '', l.dashed); }
  // the area boxes
  const tileBg = T.dark ? '#232325' : '#f7f7f7';
  { ctx.font = `600 ${fs}px ${SANS}`; const ww = Math.max(...PT.flatMap((t) => t.g.label.split(' ').map((wd) => ctx.measureText(wd).width / (t.w - fs * 1.9)))); if (ww > 1) fs = Math.max(8, fs / ww); } // every word fits its box
  for (const t of PT) { const g = t.g, r = clampN(fs * .6, 6, 12); ctx.fillStyle = tileBg; rr(t.X, t.Y, t.w, t.h, r); ctx.fill(); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; ctx.stroke();
    if (chgSet) { const k = g.comps.flatMap((c) => c.files).filter((f) => chgSet.has(f)).length; if (k) chip(`${k} changed`, t.X + t.w - fs * 6, t.Y + t.h - fs * .9, CHC, '#fff', clampN(fs * .7, 9, 12)); }
    if (wasteOn) { const { r, s, m } = wasteOf(g); if (r || s || m) wasteChips(r, s, t.X + t.w, t.Y - fs * .1, clampN(fs * .7, 9, 12), m); }
    // name on up to two lines (never cut on a narrow card), then its size, then its parts when there is room
    ctx.font = `600 ${fs}px ${SANS}`; const nw = t.w - fs * 1.9, nl = []; for (const wd of g.label.split(' ')) { const c = nl.length ? nl[nl.length - 1] + ' ' + wd : wd; if (nl.length && ctx.measureText(c).width <= nw) nl[nl.length - 1] = c; else nl.push(wd); }
    const names = nl.length > 2 ? [nl[0], nl.slice(1).join(' ')] : nl, wide = t.w > fs * 13, room = t.h - fs * (names.length * 1.2 + 1.2) - fs * .8;
    const more = room > fs * 1.5 && t.w > fs * 8, bh = fs * (names.length * 1.2 + (room > fs * .3 ? 1.1 : 0) + (more ? 1.15 : 0)), ix = t.X + fs * .7, iy = t.Y + Math.min(fs * .8, (t.h - bh) / 2);
    ctx.fillStyle = colorOf(g.id); ctx.beginPath(); ctx.arc(ix + fs * .3, iy + fs * .58, fs * .28, 0, 7); ctx.fill();
    ctx.textBaseline = 'top'; ctx.fillStyle = T.ink; names.forEach((n, i) => clipText(n, ix + fs, iy + i * fs * 1.2, nw));
    const y2 = iy + names.length * fs * 1.2 + fs * .1;
    if (room > fs * .3) { const iw = g.tech && t.w > fs * 8 ? techRow(g.tech.slice(0, wide ? 3 : 2), t.X + t.w - fs * .6, y2 - fs * .05, fs * .85, t.w * .45, true) : 0;
      ctx.font = `400 ${fs * .8}px ${SANS}`; ctx.fillStyle = T.mute; ctx.textBaseline = 'top'; clipText(`${g.files} files`, ix + fs, y2, t.w - fs * 2.2 - iw); }
    if (more) { ctx.font = `400 ${fs * .8}px ${SANS}`; ctx.fillStyle = inkA(.6); wrapText(g.comps.map((c) => c.label).join(', '), ix + fs, y2 + fs * 1.25, t.w - fs * 1.9, fs * 1.1, Math.max(1, Math.floor((t.h - (y2 - t.Y) - fs * 2) / (fs * 1.1)))); } }
  ctx.font = `400 ${bs * .8}px ${SANS}`; ctx.fillStyle = T.mute; ctx.textBaseline = 'bottom'; ctx.fillText('Tap an area or pinch to open it', x, Y + h - pad * .6);
  // the words on the outside lines
  ctx.font = `500 11.5px ${SANS}`; ctx.textBaseline = 'middle';
  for (const o of outside) { const tw = ctx.measureText(o.t).width, bx = clampN(o.x - tw / 2 - 8, 4, W - tw - 20), box = { x: bx, y: o.y - 10, w: tw + 16, h: 20 };
    if (LB.some((q) => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h)) continue; LB.push(box);
    ctx.fillStyle = T.card; rr(box.x, box.y, box.w, box.h, 6); ctx.fill(); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = inkA(.72); ctx.fillText(o.t, bx + 8, o.y); }
  ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
}
// labit's dotted ground, like its boards: the dots move with the map and keep a steady spacing
let gridKey = '';
function grid() { const n = Math.ceil(Math.log2(18 / cam.z)), s = Math.pow(2, n) * cam.z, ox = ((-cam.x * cam.z) % s + s) % s, oy = ((-cam.y * cam.z) % s + s) % s, k = `${s.toFixed(2)} ${ox.toFixed(1)} ${oy.toFixed(1)}`;
  if (k === gridKey) return; gridKey = k; const st = document.body.style; st.backgroundSize = `${s}px ${s}px`; st.backgroundPosition = `${ox}px ${oy}px`; }
function diagramCard(f, X, Y, w, h) {
  const k = w / CW, nf = clampN(17 * k, 10, 44); ctx.textBaseline = 'top';
  ctx.font = `600 ${nf}px ${SANS}`; ctx.fillStyle = T.ink; clipText(f.p.split('/').pop(), X + 12 * k, Y + 10 * k, w - 20 * k);
  if (w >= 90) {
    const df = 12 * k; if (df >= 7.5 && f.ds) { ctx.font = `400 ${df}px ${SANS}`; ctx.fillStyle = T.mute; wrapText(f.ds, X + 12 * k, Y + 10 * k + nf * 1.35, w - 22 * k, df * 1.32, 4); }
    const ff = Math.min(10.5 * k, 30); if (ff >= 7.5) { ctx.font = `500 ${ff}px ${SANS}`; ctx.fillStyle = T.mute; ctx.textBaseline = 'bottom';
      const bits = [`${f.L.length} lines`]; if (f.fn) bits.push(`${f.fn} ${f.p.endsWith('.md') ? 'sections' : 'parts'}`); if (f.tn) bits.push(`${f.tn} tests`); clipText(bits.join(' · '), X + 12 * k, Y + h - 8 * k, w - 20 * k); }
  }
  ctx.textBaseline = 'alphabetic';
}
function codeCard(f, X, Y, w, h) {
  const z = cam.z, col = fileCol(f);
  ctx.fillStyle = inkA(.04); ctx.fillRect(X, Y, w, HEAD * z);
  ctx.font = `600 ${clampN(HEAD * z * .5, 9, 22)}px ${SANS}`; ctx.fillStyle = T.ink; ctx.textBaseline = 'middle'; clipText(f.p, X + 12 * z, Y + HEAD * z / 2, w - 24 * z);
  const b = body(f), bx = sx(b.x), by = sy(b.y), ez = f.sc * z;
  if (GPU && !f.ds) { if (ez >= 6) drawCode(f, bx, by, ez); } // the GPU draws every line as a bar; text only once it can be read
  else if (ez < 3.2) ctx.drawImage(miniOf(f), bx, by, f.wc * ez, f.hc * ez); else drawCode(f, bx, by, ez);
  if (ez >= .9 && ez < 6) drawSymbols(f, ez);
  ctx.textBaseline = 'alphabetic';
}
const JSRX = /(['"`])(?:\\.|(?!\1).)*\1?|\b(?:const|let|var|function|return|if|else|for|while|import|export|from|async|await|new|class|type|of|in|try|catch|throw)\b|\/\/.*$/g;
const CSSRX = /\/\*.*?(\*\/|$)|[^{};]+(?=\s*\{)|var\(--[\w-]+\)|#[0-9a-fA-F]{3,8}\b/g; // CSS: comments, selectors, tokens, colours
function drawCode(f, bx, by, ez) {
  const col = fileCol(f), cw = CH * ez, text = ez >= 6;
  if (!MONO) { ctx.font = `100px ${MONOF}`; MONO = ctx.measureText('xxxxxxxxxx').width / 1000; }
  const fpx = Math.min(ez * .82, cw / MONO), tw = fpx * MONO; if (text) ctx.font = `${fpx}px ${MONOF}`;
  ctx.textBaseline = 'middle'; const syms = new Set(f.s.map((s) => s.l));
  for (let c = 0; c < f.cols; c++) {
    const p = colAt(f, c), cx = bx + p.x * ez, y0 = by + p.y * ez;
    if (cx > W || cx + COLW * ez < 0 || y0 > H || y0 + COLL * ez < 0) continue;
    const r0 = Math.max(0, Math.floor(-y0 / ez) - 1), r1 = Math.min(COLL, Math.ceil((H - y0) / ez) + 1);
    for (let r = r0; r < r1; r++) {
      const i = c * COLL + r; if (i >= f.L.length) break; const t = f.L[i].replace(/\s+$/, ''); if (!t) continue;
      const yy = y0 + r * ez, cm = isComment(t), on = !f.ds && syms.has(i);
      if (on) { ctx.fillStyle = T.dark ? 'rgba(52,199,89,.12)' : 'rgba(52,199,89,.10)'; ctx.fillRect(cx - 2, yy, COLW * ez + 2, ez); }
      if (!text) { const ind = t.length - t.trimStart().length; ctx.fillStyle = cm ? inkA(.13) : inkA(.42); ctx.fillRect(cx + ind * cw, yy + ez * .2, Math.min(t.length - ind, 84 - ind) * cw, ez * .6); continue; }
      const s = t.length > 84 ? t.slice(0, 83) + '…' : t, ink = on ? T.green : T.ink;
      if (cm || ez < 9) { ctx.fillStyle = cm ? inkA(.42) : ink; ctx.fillText(s, cx, yy + ez / 2); continue; }
      let at = 0;
      for (const m of s.matchAll(f.ds ? CSSRX : JSRX)) {
        if (m.index > at) { ctx.fillStyle = ink; ctx.fillText(s.slice(at, m.index), cx + at * tw, yy + ez / 2); }
        ctx.fillStyle = m[0].startsWith('//') || m[0].startsWith('/*') ? inkA(.42) : /^['"`]/.test(m[0]) ? T.str : m[0].startsWith('var(') ? T.green : m[0].startsWith('#') ? T.str : T.kw; ctx.fillText(m[0], cx + m.index * tw, yy + ez / 2); at = m.index + m[0].length;
      }
      if (at < s.length) { ctx.fillStyle = ink; ctx.fillText(s.slice(at), cx + at * tw, yy + ez / 2); }
    }
  }
}
function drawSymbols(f, ez) {
  const col = fileCol(f), last = new Map(); ctx.font = `600 11px ${SANS}`; ctx.textBaseline = 'middle';
  for (const s of f.s) {
    const p = lineAt(f, s.l), X = sx(p.x) + 6, Y = sy(p.y) + ez / 2; if (Y < -10 || Y > H + 10 || X > W || X < -COLW * ez) continue;
    const c = Math.floor(s.l / COLL); if (Math.abs(Y - (last.get(c) ?? -1e9)) < 15) continue; last.set(c, Y);
    const tw = Math.min(ctx.measureText(s.n).width, COLW * ez - 16); if (tw < 10) continue;
    ctx.fillStyle = 'rgba(255,255,255,.94)'; rr(X - 4, Y - 8, tw + 8, 16, 5); ctx.fill(); ctx.fillStyle = s.t ? '#1a7f37' : col; clipText(s.n, X, Y, COLW * ez - 16);
  }
}
function linked(a, b) { return edges.some((e) => (e.a === a && e.b === b) || (e.b === a && e.a === b)); }
const center = (b) => ({ x: sx(b.x + b.w / 2), y: sy(b.y + b.h / 2) });
function port(b, to) { const c = center(b), hw = b.w * cam.z / 2, hh = b.h * cam.z / 2, dx = to.x - c.x, dy = to.y - c.y; if (!dx && !dy) return c; const k = Math.min(hw / Math.abs(dx || 1e-9), hh / Math.abs(dy || 1e-9)); return { x: c.x + dx * Math.min(1, k), y: c.y + dy * Math.min(1, k) }; }
let BEND = .1, LB = [], LAV = []; // LAV: part boxes a link's words must not sit on (other than its own two ends)
function arrow(A, B, col, lw, label, dashed) {
  const a = port(A, center(B)), b = port(B, center(A)), dx = b.x - a.x, dy = b.y - a.y; if (Math.hypot(dx, dy) < 4) return;
  if (Math.max(a.x, b.x) < -200 || Math.min(a.x, b.x) > W + 200 || Math.max(a.y, b.y) < -200 || Math.min(a.y, b.y) > H + 200) return;
  const c = { x: (a.x + b.x) / 2 - dy * BEND, y: (a.y + b.y) / 2 + dx * BEND };
  ctx.strokeStyle = col; ctx.lineWidth = lw; if (dashed) ctx.setLineDash([7, 6]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(c.x, c.y, b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
  const ang = Math.atan2(b.y - c.y, b.x - c.x), L = 7 + lw * 2; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - L * Math.cos(ang - .42), b.y - L * Math.sin(ang - .42)); ctx.lineTo(b.x - L * Math.cos(ang + .42), b.y - L * Math.sin(ang + .42)); ctx.closePath(); ctx.fill();
  if (label) { const m = { x: (a.x + 2 * c.x + b.x) / 4, y: (a.y + 2 * c.y + b.y) / 4 }; ctx.font = `500 11.5px ${SANS}`; const tw = ctx.measureText(label).width;
    const box = { x: m.x - tw / 2 - 10, y: m.y - 12, w: tw + 20, h: 24 }, hit = (o) => box.x < o.x + o.w && o.x < box.x + box.w && box.y < o.y + o.h && o.y < box.y + box.h; if (LB.some(hit) || LAV.some((o) => o.n !== A && o.n !== B && hit(o))) return; LB.push(box); ctx.fillStyle = T.card; rr(m.x - tw / 2 - 8, m.y - 10, tw + 16, 20, 6); ctx.fill(); ctx.strokeStyle = T.hair; ctx.lineWidth = 1; ctx.stroke(); ctx.fillStyle = col === OR ? T.ink : inkA(.72); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, m.x, m.y); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; }
}
function drawFileEdges(focus, over) {
  if (over) { let es = edges.filter((e) => e.a === focus || e.b === focus); if (es.filter((e) => e.guess).length > 8) es = es.filter((e) => !e.guess); const say = focus === sel && es.length <= 14; for (const e of es) { const k = e.k === 'imp' ? (e.a === focus ? 'imp' : 'used') : e.k; arrow(e.a, e.b, tint(ECOL[k], .9), 2, say && e.fns.length ? e.fns[0] + '()' + (e.fns.length > 1 ? ` +${e.fns.length - 1}` : '') : '', e.guess); } return; }
  if (CW * cam.z > 1100 && !focus) return;
  for (const e of edges) { if (e.k === 'test') continue; if (focus && (e.a === focus || e.b === focus)) continue; if (!vis(e.a, 400) && !vis(e.b, 400)) continue;
    const near = e.a.parent === e.b.parent; arrow(e.a, e.b, focus ? inkA(.05) : e.k === 'http' ? 'rgba(142,68,173,.28)' : near ? inkA(.26) : inkA(.07), near ? 1.2 : 1); }
}
// ---------- what is where ----------
const toWorld = (X, Y) => ({ x: X / cam.z + cam.x, y: Y / cam.z + cam.y });
const inside = (p, b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
function hit(X, Y) {
  const p = toWorld(X, Y), act = actors.find((a) => inside(p, a)); if (act) return [act];
  const g = groups.find((g) => inside(p, g)); if (!g) return [];
  const c = g.comps.find((c) => inside(p, c)); if (!c) return [g];
  if (c.tiles) { const t = c.tiles.find((t) => inside(p, t)); return t ? [g, c, t] : [g, c]; }
  const f = c.files.find((f) => inside(p, f)); if (!f) return [g, c];
  if (CW * cam.z < 650) return [g, c, f];
  const b = body(f), cx = (p.x - b.x) / f.sc, cy = (p.y - b.y) / f.sc, col = Math.floor(cx / (COLW + CG)), row = Math.floor(cy / (COLL + RG)), r = Math.floor(cy - row * (COLL + RG));
  const i = (row * f.r + col) * COLL + r, s = i >= 0 && col < f.r ? [...f.s].reverse().find((s) => s.l <= i) : null;
  return s && i <= s.end ? [g, c, f, s] : [g, c, f];
}
function boxOf(n) {
  if (n.kind) return n;
  const f = n.f, a = lineAt(f, n.l), b = lineAt(f, Math.min(n.end, n.l + 50));
  return { x: a.x - 2 * f.sc, y: Math.min(a.y, b.y) - 2 * f.sc, w: (COLW + 4) * f.sc + Math.abs(b.x - a.x), h: Math.max(Math.abs(b.y - a.y) + f.sc, 10 * f.sc) + 4 * f.sc };
}
const nameOf = (n) => (n.kind === 'group' || n.kind === 'comp' || n.kind === 'actor' || n.kind === 'ds' ? n.label : n.kind === 'file' ? n.p.split('/').pop() : n.n);
let trail = null, lastSt = -2;
const STAGES = ['Areas', 'Parts', 'Files', 'Code'];
function crumbs(st) {
  const sk = projT() > .5 ? -1 : st; if (sk !== lastSt) { document.getElementById('lvl').textContent = sk < 0 ? '1 · Project' : `${st + 2} · ${STAGES[st]}`; lastSt = sk; }
  const out = []; for (const n of hit(W / 2, H / 2)) { const b = boxOf(n); if (b.w * cam.z > W * .3 || b.h * cam.z > H * .3) out.push(n); }
  if (trail && out.length === trail.length && out.every((n, i) => n === trail[i])) return; trail = out;
  const el = document.getElementById('crumbs'); el.textContent = '';
  const btn = (t, go) => { const b = document.createElement('button'); b.textContent = t; b.onclick = go; el.append(b); };
  btn(M.title, () => fly(fit(PROJ, .92)));
  for (const n of out) { const i = document.createElement('i'); i.textContent = '›'; el.append(i); btn(nameOf(n), () => fly(fit(boxOf(n)))); }
}
// ---------- graphify ideas: insights (hubs, surprising links, import cycles), what changed, path from A to B ----------
const SHORT = { front: 'browser', server: 'server', hosted: 'hosted', agents: 'agent plugin', ci: 'CI', docs: 'docs', bench: 'bench', examples: 'example', tests: 'test' };
const areaName = (k) => SHORT[k] || k;
const INS = (() => {
  const code = edges.filter((e) => e.k === 'imp' && e.a !== e.b), deg = new Map(files.map((f) => [f, 0]));
  for (const e of code) { deg.set(e.a, deg.get(e.a) + 1); deg.set(e.b, deg.get(e.b) + 1); }
  const hubs = files.filter((f) => f.a !== 'tests' && deg.get(f) > 0).sort((a, b) => deg.get(b) - deg.get(a)).slice(0, 12)
    .map((f) => ({ f, n: deg.get(f), used: inE.get(f).filter((e) => e.k === 'imp').length, uses: outE.get(f).filter((e) => e.k === 'imp').length }));
  // import cycles: strongly connected parts of the import graph (Tarjan)
  let idx = 0; const stk = [], on = new Set(), I = new Map(), low = new Map(), sccs = [], adj = new Map(files.map((f) => [f, []]));
  for (const e of code) adj.get(e.a).push(e.b);
  const strong = (v) => { I.set(v, idx); low.set(v, idx); idx++; stk.push(v); on.add(v);
    for (const w of adj.get(v)) { if (!I.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), I.get(w))); }
    if (low.get(v) === I.get(v)) { const c = []; let w; do { w = stk.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1) sccs.push(c); } };
  for (const f of files) if (!I.has(f)) strong(f);
  const inCycle = new Map(); sccs.forEach((c, i) => c.forEach((f) => inCycle.set(f, i)));
  const cycleEdges = code.filter((e) => inCycle.has(e.a) && inCycle.get(e.a) === inCycle.get(e.b));
  // surprising: code importing code of another area (the browser bundling a server file, the CLI reaching into hosted, ...), rarest pairs first
  const ok = edges.filter((e) => e.k === 'imp' && e.a.a !== e.b.a && !['tests', 'bench', 'examples', 'docs', 'ci'].includes(e.a.a)), pair = new Map();
  for (const e of ok) { const k = e.a.a + '>' + e.b.a; pair.set(k, (pair.get(k) || 0) + 1); }
  const surprises = ok.map((e) => { const n = pair.get(e.a.a + '>' + e.b.a);
    return { e, why: `${areaName(e.a.a)} imports ${areaName(e.b.a)} code${n > 1 ? ` (${n} such imports)` : ' (the only one)'}${e.fns.length ? ': ' + e.fns.slice(0, 3).join('(), ') + '()' : ''}`, score: 1 / n }; })
    .sort((a, b) => b.score - a.score).slice(0, 12);
  return { hubs, sccs, cycleEdges, inCycle, surprises, deg };
})();
let insOn = false;
// what changed: files touched by the last commit, the last day or the last week (times relative to the newest commit)
const AGO = (t) => { const s = D.meta.now - t; return (s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' d') + ' ago'; };
const CHGS = [null, { k: 'last', label: 'last commit' }, { k: 86400, label: 'last 24 h' }, { k: 7 * 86400, label: 'last 7 days' }];
let CHG = 0, chgSet = null, chgCommits = [];
function setChanged(i) {
  CHG = i; const w = CHGS[i]; chgSet = null; chgCommits = [];
  if (w) { chgCommits = w.k === 'last' ? D.meta.commits.slice(0, 1) : D.meta.commits.filter((c) => D.meta.now - c.t < w.k);
    chgSet = new Set(chgCommits.flatMap((c) => c.f).map((p) => byPath.get(p)).filter(Boolean)); }
  bar(); if (!sel) overview(); else pick(sel);
}
// tests a change can break: files that import the changed ones (and so on), then tests linked to any of them
function affected(set) {
  const via = new Map(), q = [...set]; for (const f of set) via.set(f, f);
  for (let i = 0; i < q.length; i++) { const f = q[i]; for (const e of inE.get(f)) if (e.k === 'imp' && e.a.a !== 'tests' && !via.has(e.a)) { via.set(e.a, via.get(f)); q.push(e.a); } }
  const out = new Map();
  for (const t of files) { if (t.a !== 'tests') continue;
    if (set.has(t)) { out.set(t, { guess: false, why: 'changed itself' }); continue; }
    for (const e of outE.get(t)) { if (!via.has(e.b)) continue; const src = via.get(e.b), prev = out.get(t); if (e.guess && src !== e.b) continue;
      const why = (e.guess ? WAYS[e.way] : 'imports') + ' ' + e.b.p.split('/').pop() + (src !== e.b ? `, which uses ${src.p.split('/').pop()}` : '');
      if (!prev || (prev.guess && !e.guess)) out.set(t, { guess: e.guess, why }); } }
  return [...out].sort((a, b) => (a[1].guess ? 1 : 0) - (b[1].guess ? 1 : 0) || a[0].p.localeCompare(b[0].p));
}
// path from A to B: shortest chain along links (following their direction when it can), on parts or on files
let route = null;
const edgeWord = (e) => e.k === 'imp' ? 'imports' + (e.fns.length ? `, calls ${e.fns.slice(0, 2).join('(), ')}()${e.fns.length > 2 ? ' +' + (e.fns.length - 2) : ''}` : '') : e.k === 'http' ? 'calls over HTTP ' + (e.why || [])[0] : e.guess ? 'tests it (' + WAY[e.way] + ')' : 'tests it (imports it)';
function findPath(A, B) {
  const fileLevel = A.kind === 'file' && B.kind === 'file';
  if (!fileLevel) { if (A.kind === 'file') A = A.parent; if (B.kind === 'file') B = B.parent; }
  const withTests = A.a === 'tests' || B.a === 'tests' || A.of || B.of;
  const E = fileLevel ? edges.filter((e) => withTests || e.k !== 'test').map((e) => ({ a: e.a, b: e.b, label: edgeWord(e), guess: e.guess, ev: e.a.p })) : links.filter((l) => withTests || !l.a.of).map((l) => ({ a: l.a, b: l.b, label: l.label, guess: l.dashed, ev: l.ev }));
  const bfs = (oneWay) => { const prev = new Map([[A, null]]), q = [A];
    for (let i = 0; i < q.length && !prev.has(B); i++) { const v = q[i]; for (const x of E) { let w = null, fwd = true; if (x.a === v) w = x.b; else if (!oneWay && x.b === v) { w = x.a; fwd = false; } if (w && !prev.has(w)) { prev.set(w, { v, x, fwd }); q.push(w); } } }
    if (!prev.has(B) || A === B) return null; const steps = []; for (let w = B; prev.get(w); w = prev.get(w).v) steps.unshift({ from: prev.get(w).v, to: w, x: prev.get(w).x, fwd: prev.get(w).fwd }); return steps; };
  let steps = bfs(true), oneWay = true; if (!steps) { steps = bfs(false); oneWay = false; }
  return { A, B, steps: steps || [], oneWay, found: !!steps, level: fileLevel ? 'file' : 'part' };
}
function setRoute(r) { route = r; if (r && r.found) { const b = r.steps.flatMap((s) => [s.from, s.to]); const x0 = Math.min(...b.map((n) => n.x)), y0 = Math.min(...b.map((n) => n.y)); fly(fit({ x: x0, y: y0, w: Math.max(...b.map((n) => n.x + n.w)) - x0, h: Math.max(...b.map((n) => n.y + n.h)) - y0 }, .8), 900); } overview(); dirty(); }
function chip(text, X, Y, bg, fg, fs = 12) { ctx.font = `600 ${fs}px ${SANS}`; const tw = ctx.measureText(text).width; ctx.fillStyle = bg; rr(X, Y - fs * .85, tw + fs * 1.1, fs * 1.7, 6); ctx.fill(); ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.fillText(text, X + fs * .55, Y); ctx.textBaseline = 'alphabetic'; return tw + fs * 1.1; }
function ring(n, col, lw, glow) { const X = sx(n.x), Y = sy(n.y), w = Math.max(6, n.w * cam.z), h = Math.max(4, n.h * cam.z), r = clampN((n.kind === 'file' ? 10 : 28) * cam.z, 2, 16);
  if (glow) { ctx.shadowColor = col; ctx.shadowBlur = glow; } ctx.strokeStyle = col; ctx.lineWidth = lw; rr(X - (w - n.w * cam.z) / 2 - lw / 2, Y - (h - n.h * cam.z) / 2 - lw / 2, w + lw, h + lw, r); ctx.stroke(); ctx.shadowBlur = 0; }
let OR = '#24a046', CHC = '#e08a1a'; const RED = '#e5484d', MAG = '#c026d3';
// "look here" pins: labit's own pin shape, one per area, part, file or line that has findings, at the level you are on; arrows at the edge for the ones out of view
let LOOK = [];
function lookPin(X, Y, n, col, on) { const s = 26, x = X, y = Y - s; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 2;
  ctx.fillStyle = col; ctx.beginPath(); ctx.roundRect(x, y, s, s, [13, 13, 13, 2]); ctx.fill(); ctx.restore();
  if (on) { ctx.strokeStyle = T.green; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(x - 1.5, y - 1.5, s + 3, s + 3, [14, 14, 14, 3]); ctx.stroke(); }
  ctx.fillStyle = '#fff'; ctx.font = `600 ${n > 99 ? 10 : 12}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(n > 99 ? '99+' : String(n), x + s / 2, y + s / 2 + .5); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  return { x, y, w: s, h: s }; }
function lookOverlay(st) {
  LOOK = []; const P = projT(); if (P > .5 && !PT.length) return; const by = new Map();
  for (const [i, x] of FIND.entries()) { const f = byPath.get(x.p); if (!f) continue;
    const t = P > .5 ? f.parent.parent : st === 0 ? f.parent.parent : st === 1 ? f.parent : st === 2 ? f : `${x.p}:${x.l}`;
    let o = by.get(t); if (!o) by.set(t, (o = { t, f, l: x.l, r: 0, s: 0, m: 0, items: [] })); o[x.maybe ? 'm' : x.red ? 'r' : 's']++; o.items.push(i); }
  const out = []; ctx.globalAlpha = 1;
  for (const o of by.values()) { const n = o.r + o.s + o.m, col = o.r ? RED : o.s ? SLOWC : MAYBEC; let X, Y, tgt;
    if (P > .5) { const tile = PT.find((q) => q.g === o.t); if (!tile) continue; X = tile.X + tile.w - 12; Y = tile.Y + 8; tgt = o.t; }
    else if (typeof o.t === 'string') { const p = lineAt(o.f, o.l); X = sx(p.x) - 4; Y = sy(p.y) + o.f.sc * cam.z * .5; tgt = { x: p.x - 20 * o.f.sc, y: p.y - 12 * o.f.sc, w: COLW * o.f.sc + 40 * o.f.sc, h: 30 * o.f.sc }; }
    else { const b = o.t; X = sx(b.x + b.w) - 34; Y = sy(b.y) + 30; tgt = b; if (b.w * cam.z < 44) { X = sx(b.x + b.w) - 14; Y = sy(b.y) + 4; } }
    const it = { o, n, col, tgt, X, Y };
    if (X < -26 || X > W || Y < 0 || Y > H + 26) { out.push(it); continue; }
    it.box = lookPin(X, Y, n, col, false); LOOK.push(it); }
  if (st >= 1 && P < .5 && out.length) { // the nearest few out of view: a small arrow at the edge, with how many wait there
    const cx = W / 2, cy = H / 2; out.sort((a, b) => Math.hypot(a.X - cx, a.Y - cy) - Math.hypot(b.X - cx, b.Y - cy));
    const m = 34, edges = [];
    for (const it of out.slice(0, 5)) { const dx = it.X - cx, dy = it.Y - cy, k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m - 40) / Math.abs(dy || 1e-6)), ex = cx + dx * k, ey = cy + dy * k;
      if (edges.some((e) => Math.hypot(e.x - ex, e.y - ey) < 40)) continue; edges.push({ x: ex, y: ey }); const a = Math.atan2(dy, dx);
      ctx.save(); ctx.translate(ex, ey); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 8; ctx.fillStyle = T.card; ctx.beginPath(); ctx.arc(0, 0, 15, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      ctx.strokeStyle = it.col; ctx.lineWidth = 2; ctx.stroke(); ctx.rotate(a); ctx.fillStyle = it.col; ctx.beginPath(); ctx.moveTo(21, 0); ctx.lineTo(15.5, -4.5); ctx.lineTo(15.5, 4.5); ctx.fill(); ctx.restore();
      ctx.fillStyle = T.ink; ctx.font = `600 11px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(it.n > 99 ? '99+' : String(it.n), ex, ey + .5); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      LOOK.push({ ...it, box: { x: ex - 16, y: ey - 16, w: 32, h: 32 }, edge: 1 }); } }
}
function lookTap(X, Y) { const it = [...LOOK].reverse().find((q) => X >= q.box.x - 4 && X <= q.box.x + q.box.w + 4 && Y >= q.box.y - 4 && Y <= q.box.y + q.box.h + 4); if (!it) return false;
  if (typeof it.o.t === 'string' && !it.edge) { askAt(FIND[it.o.items[0]]); return true; } // on a line: open labit's comment box there with the finding, ready for the agent
  const b = boxOf(it.tgt) || it.tgt; fly(fit(b, it.tgt.kind === 'file' ? .8 : .9)); if (it.tgt.kind) pick(it.tgt); return true; }
function overlays(st) {
  const placed = [];
  wasteOverlay(st);
  const free = (X, Y, w) => { if (placed.some((p) => Math.abs(p.y - Y) < 22 && X < p.x + p.w && p.x < X + w)) return false; placed.push({ x: X, y: Y, w }); return true; };
  if (chgSet) { // glow on what changed; counts on parts and groups when files are too small to see
    if (st >= 1) for (const f of chgSet) if (vis(f, 40)) ring(f, CHC, 2.5, 14);
    const count = (ff) => ff.filter((f) => chgSet.has(f)).length;
    if (st <= 1 && projT() <= .5) for (const n of st === 0 ? groups : comps) { const k = count(n.files ? (n.kind === 'group' ? n.comps.flatMap((c) => c.files) : n.files) : []); if (!k || !vis(n)) continue; const X = sx(n.x + n.w) - 8, Y = sy(n.y) + 14; ctx.font = `600 12px ${SANS}`; const t = `${k} changed`; chip(t, X - ctx.measureText(t).width - 14, Y, CHC, '#fff'); }
  }
  if (insOn) {
    BEND = .12;
    if (st >= 1) for (const e of INS.cycleEdges) arrow(e.a, e.b, RED, 2.6, st >= 2 ? 'cycle' : '');
    for (const s of INS.surprises) arrow(st === 0 ? s.e.a.parent.parent : s.e.a, st === 0 ? s.e.b.parent.parent : s.e.b, tint(MAG, .85), 2.2, st >= 1 ? 'surprise' : '', false);
    if (st >= 2) for (const f of INS.inCycle.keys()) ring(f, RED, 2, 0);
    INS.hubs.forEach((h, i) => { const n = st === 0 ? h.f : h.f, c = center(n); if (c.x < -50 || c.x > W + 50 || c.y < -50 || c.y > H + 50) return;
      if (st >= 2) ring(n, T.ink, 2.5, 0);
      const t = `${i + 1}  ${h.f.p.split('/').pop()} · ${h.n} links`; ctx.font = `600 12px ${SANS}`; const w = ctx.measureText(t).width + 14, X = st >= 2 ? sx(n.x) : c.x - w / 2, Y = st >= 2 ? sy(n.y) - 14 : c.y;
      if (free(X, Y, w)) { if (st < 2) { ctx.fillStyle = T.ink; ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, 7); ctx.fill(); } chip(t, X, st < 2 ? Y - 16 : Y, T.ink, T.card); } });
  }
  if (route && route.found) { // everything else steps back; the path is drawn on top, numbered
    ctx.fillStyle = T.veil; ctx.fillRect(0, 0, W, H); BEND = .14; LB = [];
    const nodes = [route.steps[0].from, ...route.steps.map((s) => s.to)];
    for (const n of nodes) ring(n, OR, 3, 0);
    route.steps.forEach((s, i) => arrow(s.x.a, s.x.b, OR, 3.5, `${i + 1}  ${s.x.label}`, s.x.guess));
    nodes.forEach((n, i) => { const X = sx(n.x), Y = sy(n.y) - 14, t = (i === 0 ? 'from  ' : i === nodes.length - 1 ? 'to  ' : '') + nameOf(n); chip(t, X, Y, i === 0 || i === nodes.length - 1 ? OR : T.card, i === 0 || i === nodes.length - 1 ? '#fff' : T.ink); });
  }
}
// ---------- the side panel ----------
// One layout for every view: a header (name, what it is, close), a few flags and numbers, then short sections.
// Rows are name left, quiet detail right. Long lists show a few rows and "Show all N" (a native <details>, so it works by tap).
// Guessed links are grouped under their own label (and drawn with a hollow dot) instead of a tag on every row.
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tag = (guess) => `<span class="tag ${guess ? 'g' : 'r'}">${guess ? 'guessed' : 'read'}</span>`;
const sm = (t) => ` <small>${esc(t)}</small>`;
const P = document.getElementById('panel');
const XI = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2.5 2.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
function closePanel() {
  if (route) return setRoute(null);
  if (sel) return pick(null);
  P.style.display = 'none'; dirty();
}
function wire() {
  P.querySelectorAll('a[data-p]').forEach((a) => (a.onclick = () => { const g = byPath.get(a.dataset.p); if (a.dataset.l != null) { const l = +a.dataset.l, s = { f: g, l, end: l + 12 }; pick(g); fly(fit(boxOf(s), .8), 900); return; } pick(g); fly(fit(g, .45)); }));
  P.querySelectorAll('a[data-c]').forEach((a) => (a.onclick = () => { const c = comps.find((x) => x.id === a.dataset.c); pick(c); fly(fit(c, .85)); }));
  P.querySelectorAll('[data-x]').forEach((a) => (a.onclick = () => { setRoute(null); }));
  P.querySelectorAll('[data-close]').forEach((a) => (a.onclick = closePanel));
  P.querySelectorAll('.pd').forEach((d) => (d.onclick = () => d.classList.toggle('open')));
  if (typeof wasteWire === 'function') wasteWire();
  P.style.display = 'block'; dirty();
}
// ---- small builders (all plain strings) ----
const base = (p) => p.slice(p.lastIndexOf('/') + 1);
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const dot = (c, g) => `<i class="dot${g ? ' g' : ''}" style="--c:${c}"></i>`;
const num = (i) => `<b class="i">${i}</b>`;
// one row; with attrs it is a clickable <a>, without it a plain <div>. name and detail are already escaped.
const row = (attrs, name, detail = '', lead = '', title = '', cls = '') => {
  const t = attrs ? 'a' : 'div';
  return `<${t} class="r${cls}"${attrs ? ' ' + attrs : ''}${title ? ` title="${esc(title)}"` : ''}>${lead}<span class="n">${name}</span>${detail ? `<span class="q">${detail}</span>` : ''}</${t}>`;
};
// the first k rows, the rest behind "Show all N"; total counts rows left out of the page
const more = (rows, k = 6, total = rows.length) => {
  const lim = rows.length <= k + 2 ? rows.length : k, left = total - rows.length;
  return rows.slice(0, lim).join('') + (rows.length > lim || left > 0
    ? `<details class="more"><summary>Show all ${total}</summary>${rows.slice(lim).join('')}${left > 0 ? `<div class="e">and ${left} more</div>` : ''}</details>` : '');
};
// read rows first; guessed ones under their own label with a count
const split = (items, isGuess, toRow, k = 6) => {
  const r = items.filter((x) => !isGuess(x)), g = items.filter(isGuess);
  if (!g.length) return more(r.map(toRow), k);
  return (r.length ? `<div class="gl">Read from code <i>${r.length}</i></div>` + more(r.map(toRow), k) : '')
    + `<div class="gl">Guessed <i>${g.length}</i></div>` + more(g.map(toRow), r.length ? 4 : k);
};
const sec = (title, body) => (body ? `<h4>${title}</h4>${body}` : '');
const head = (title, sub, close = 'data-close="1"', label = 'Close') => `<div class="ph"><div class="pt"><h3>${title}</h3>${sub ? `<div class="sub">${sub}</div>` : ''}</div><button class="x" ${close} aria-label="${label}" title="${label}">${XI}</button></div>`;
const stats = (cells) => { const c = cells.filter(Boolean); return c.length ? `<div class="st">${c.map((x) => `<span>${x}</span>`).join('')}</div>` : ''; };
const flags = (fs) => { const f = fs.filter(Boolean); return f.length ? `<div class="fls">${f.join('')}</div>` : ''; };
const flag = (t, c) => `<span class="fl"${c ? ` style="--c:${c}"` : ''}>${t}</span>`;
const desc = (t) => (t ? `<p class="pd">${esc(t)}</p>` : '');
const cnt = (n, w, ws) => { const s = plural(n, w, ws); return `<b>${n}</b>${s.slice(String(n).length)}`; };
const testList = (rows, max = 6) => split(rows, ([, w]) => w.guess,
  ([t, w]) => row(`data-p="${esc(t.p)}"`, esc(t.p.replace(/^test\//, '')), esc(w.why || ''), dot(ECOL.test, w.guess)), max);
// ---------- Find waste: redundant and slow parts, read with labit's own checks, each one a pin away from the agent ----------
const WD = D.meta.waste || {}, SD = D.meta.speed || {};
const SLOWC = '#5e5ce6';
const lc = (p, l) => `${base(p)}:${l + 1}`;
const FIND = (() => {
  const F = [], add = (o) => F.push(o);
  for (const x of WD.sameName || []) { const [a, b] = x.at, apart = byPath.get(a.p)?.a !== byPath.get(b.p)?.a;
    add({ k: 'twice', red: 1, cost: (a.e - a.l + 1) || 1, p: a.p, l: a.l, e: a.e, name: x.n, det: `${x.sim}% alike · ${lc(a.p, a.l)} and ${lc(b.p, b.l)}`, also: b, ask: `${x.n} is written twice: here and in ${b.p}:${b.l + 1} (${x.sim}% alike). Can they be one helper?${apart ? ' (They live in different areas; say if one can import the other.)' : ''}` }); }
  for (const c of WD.copies || []) add({ k: 'copy', red: 1, cost: c.n, p: c.a.p, l: c.a.l, e: c.a.e, name: `${c.n} lines copied`, det: `${lc(c.a.p, c.a.l)} = ${lc(c.b.p, c.b.l)}`, also: c.b, ask: `These ${c.n} lines are the same as ${c.b.p}:${c.b.l + 1}. Can one use the other?` });
  for (const f of WD.longFns || []) add({ k: 'long', red: 1, cost: f.lines, p: f.p, l: f.l, e: f.e, name: f.n, det: `${f.lines} lines · ${base(f.p)}`, ask: `${f.n} is ${f.lines} lines long. What would you split out first, and is any of it unused?` });
  for (const x of [...(WD.unusedExports || []).map((x) => ({ ...x, dead: 1 })), ...(WD.localExports || [])]) add({ k: 'export', red: 1, cost: ((x.e ?? x.l) - x.l + 1) || 1, p: x.p, l: x.l, e: x.e, name: x.n, det: `${x.dead ? 'nothing uses it' : 'only its own file uses it'} · ${base(x.p)}`, ask: x.dead ? `${x.n} is exported and nothing uses it. Remove it?` : `${x.n} is exported but only this file uses it. Drop the export?` });
  for (const f of WD.unusedFiles || []) if (!f.named) add({ k: 'file', red: 1, cost: byPath.get(f.p)?.L.length || 1, p: f.p, l: 0, e: 0, name: base(f.p), det: 'no file imports or names it', ask: 'Nothing imports or names this file. Is it still used?' });
  for (const [c, u] of Object.entries(CSSU)) if (!u.length) { const r = CSSR.find((r) => r.c.includes(c)); if (r) add({ k: 'css', red: 1, p: r.f, l: r.l, e: r.e, name: '.' + c, det: `no code sets it · ${lc(r.f, r.l)}`, ask: `.${c} is styled here but no code, page or skill uses the class. Remove the rule?` }); }
  for (const v of WD.cssVars || []) if (!/^test\//.test(v.p) && !v.p.endsWith('.d.ts')) add({ k: 'css', red: 1, p: v.p, l: v.l, e: v.l, name: v.n, det: `set, never read · ${lc(v.p, v.l)}`, ask: `${v.n} is set here and never read. Remove it, or is it for pages agents make?` });
  for (const x of CSSL) if (!x.tok) add({ k: 'colour', red: 1, p: x.f, l: x.l, e: x.l, name: x.v, det: `${x.near ? 'near --lab-' + x.near : 'no token'} · ${lc(x.f, x.l)}`, ask: `${x.v} is written by hand${x.near ? `; the nearest token is --lab-${x.near}` : ''}. Use a token so dark mode and themes reach it?` });
  for (const t of (SD.tests || []).slice(0, 40)) add({ k: 'test', slow: 1, cost: t.ms, p: t.p, l: t.l, e: t.l, name: t.n, det: `${(t.ms / 1000).toFixed(1)} s in CI · ${base(t.p)}`, ms: t.ms, ask: `This test takes ${(t.ms / 1000).toFixed(1)} s in CI. What is it waiting for, and can it wait less (a shorter timer in tests)?` });
  { const b = (SD.bench || []).filter((r) => r.cpu === '4x' && r.pins && r.style != null); for (const r of b) add({ k: 'bench', slow: 1, cost: r.mean, p: 'src/widget/boardcam.ts', l: 0, e: 0, name: `Board ${r.move}, ${r.eng} 4× CPU, with pins`, det: `p95 ${r.p95} ms · style ${r.style} of ${r.mean} ms`, ask: `Board ${r.move} with pins costs ${r.mean} ms a frame at 4× CPU (p95 ${r.p95}), and ${r.style} ms of it is style recalculation (${SD.benchFile}). What makes pins restyle while the board moves?` }); }
  for (const f of files.filter((f) => ['front'].includes(f.a) && /\.(ts|js)$/.test(f.p)).sort((a, b) => b.L.length - a.L.length).slice(0, 5)) add({ k: 'big', slow: 1, guess: 1, cost: f.L.length, p: f.p, l: 0, e: 0, name: base(f.p), det: `${f.L.length.toLocaleString()} lines in the page script`, ask: `${f.p} is ${f.L.length} lines of the page script every lab page loads. Which parts could load only when used?` });
  // what an agent noted while reading each part: guesses for a person to check (D.meta.review, from the review pass)
  const KW = { overlap: 'two do the same job', unused: 'looks left over', steps: 'more steps than needed', 'slow-design': 'slow by design' };
  for (const r of (D.meta.review || {}).notes || []) { const f0 = (r.files || [])[0]; if (!f0 || !byPath.has(f0.p)) continue;
    add({ k: 'review', maybe: 1, guess: 1, cost: { high: 3, medium: 2, low: 1 }[r.confidence] || 1, p: f0.p, l: Math.max(0, (f0.l || 1) - 1), e: Math.max(0, (f0.l || 1) - 1), name: r.title, det: `${KW[r.kind] || r.kind} · ${r.confidence || 'low'} · ${lc(f0.p, (f0.l || 1) - 1)}`, why: r.why, part: r.part,
      also: r.files[1] ? { p: r.files[1].p, l: (r.files[1].l || 1) - 1 } : null, ask: `${r.ask}${r.why ? `\n(Why it was flagged: ${r.why})` : ''}` }); }
  return F;
})();
const FBY = new Map(); for (const x of FIND) { const f = byPath.get(x.p); if (!f) continue; if (!FBY.has(f)) FBY.set(f, { red: 0, slow: 0, maybe: 0 }); FBY.get(f)[x.maybe ? 'maybe' : x.red ? 'red' : 'slow']++; }
const KINDS = [
  ['review', 'Possible waste an agent noted (check these)', 'An agent read every part and noted where two things do the same job, something looks left over, a flow has more steps than it needs, or the design makes it slow. Guesses until you look; a pin sends it on.'],
  ['twice', 'Helpers written twice', 'The same small function lives in two files. One copy means one place to fix. Sometimes it is on purpose: the browser and the server can’t share files.'],
  ['copy', 'Copied lines', 'The same lines in two places, outside tests.'],
  ['long', 'Long functions (over 150 lines)', 'Hard to read and to change in one go; labit’s own waste report (ci/waste.mjs) flags the same.'],
  ['export', 'Exports nobody needs', 'Shared on purpose, used by nobody else.'],
  ['file', 'Files nothing uses', 'Not an entry in knip.json, and no file imports or names them.'],
  ['css', 'CSS nobody uses', 'Classes no code sets, and CSS variables set but never read.'],
  ['colour', 'Colours that skip the tokens', 'Written by hand, so dark mode and theme changes miss them.'],
  ['test', 'Slowest tests in CI (measured)', 'Times from the test shards of one main run; the long ones mostly wait on real timers (a guess until read).'],
  ['bench', 'Board frame time (measured)', 'From bench/results: milliseconds of main-thread work per frame while the board moves.'],
  ['big', 'Biggest parts of the page script (guess)', 'More code to download and parse on every lab page; a guess at what is slow, not a measurement.'],
];
let wasteOn = false;
const wt = (x) => x.k === 'test' ? x.cost / 10 : x.k === 'bench' ? x.cost * 40 : x.cost || 0;
// the waste in one part or file, as rows for its details window
function wasteRows(ps) { const set = new Set(ps), list = FIND.map((x, i) => [x, i]).filter(([x]) => set.has(x.p)).sort((a, b) => wt(b[0]) - wt(a[0])); if (!list.length) return '';
  return sec(`Waste · ${list.length}`, more(list.map(([x, i]) => row(`data-p="${esc(x.p)}" data-l="${x.l}"`, esc(x.name), esc(x.det), `<i class="ask" data-ask="${i}" title="Pin it for the agent" style="--c:${x.maybe ? MAYBEC : x.red ? RED : SLOWC}"></i>`, x.why || '')), 4)); }
function wastePanel() {
  const red = FIND.filter((x) => x.red).length, slow = FIND.filter((x) => x.slow).length, maybe = FIND.filter((x) => x.maybe).length;
  const sub = `Read with labit’s own checks (knip.json, ci/waste.mjs, ci/parts.json)${SD.ci ? ` · CI run ${SD.ci.run}, ${SD.ci.at}` : ''}`;
  let h = head('Find waste', esc(sub)) + stats([`<b>${red}</b> redundant`, `<b>${slow}</b> slow`, maybe ? `<b>${maybe}</b> to check` : '', SD.ci ? `tests <b>${Math.round(SD.ci.total / 1000)}</b> s in all` : '']);
  h += `<p class="pd open">Tap a row to go there. The pin on a row puts a comment there for the agent, ready to send; “go” on its reply tells the agent to do it. Red is redundant, purple is slow.</p>`;
  const wrow = ([x, i]) => row(`data-p="${esc(x.p)}" data-l="${x.l}"`, esc(x.name), esc(x.det), `<i class="ask" data-ask="${i}" title="Pin it for the agent" style="--c:${x.maybe ? MAYBEC : x.red ? RED : SLOWC}"></i>`, x.why || '');
  // biggest first: long functions and copies by lines, slow tests by seconds (a CI second weighs like 100 lines)
  const big = FIND.map((x, i) => [x, i]).filter(([x]) => !x.guess && ['long', 'copy', 'test', 'file', 'bench'].includes(x.k)).sort((a, b) => wt(b[0]) - wt(a[0])).slice(0, 6);
  h += sec('Biggest first', big.map(wrow).join(''));
  for (const [k, title, plain] of KINDS) { const list = FIND.map((x, i) => [x, i]).filter(([x]) => x.k === k).sort((a, b) => (b[0].cost || 0) - (a[0].cost || 0)); if (!list.length) continue;
    h += sec(`${title} · ${list.length}`, `<p class="pd">${esc(plain)}</p>` + more(list.map(wrow), 4)); }
  if ((WD.built || []).length) h += sec('Built copies kept in git', `<p class="pd">Made by the build, not written by hand: change their sources instead.</p>` + more(WD.built.map((p) => row(`data-p="${esc(p)}"`, esc(p))), 3));
  return h;
}
function wasteWire() { P.querySelectorAll('i.ask').forEach((b) => (b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); askAt(FIND[+b.dataset.ask]); })); }
// fly to the spot, then open labit's comment box there with the finding as its words
function askAt(x) {
  const f = byPath.get(x.p); if (!f) return; const l = Math.min(x.l, f.L.length - 1), a = { k: 'line', p: x.p, l, fx: .5, fy: .5 }, b = anchorBox(a);
  fly(fit({ x: b.x - 60 * f.sc, y: b.y - 40 * f.sc, w: COLW * f.sc + 120 * f.sc, h: 80 * f.sc }, .8), 900);
  setTimeout(() => { lpStartA(a, x.ask); }, 940);
}
function wasteOf(n) { let r = 0, s = 0, m = 0; for (const f of n.kind === 'group' ? n.comps.flatMap((c) => c.files) : n.files) { const c = FBY.get(f); if (c) { r += c.red; s += c.slow; m += c.maybe; } }
  for (const c of n.kind === 'group' ? n.comps : [n]) if (c.tiles) for (const t of c.tiles) r += t.it.unused.length + t.it.lit.length; return { r, s, m }; }
const MAYBEC = '#5b5b60';
function wasteChips(r, s, right, Y, fs = 12, m = 0, short = false) { ctx.font = `600 ${fs}px ${SANS}`; let x = right; // right-aligned: red redundant, purple slow, dark "to check" (an agent's guesses); short = numbers only
  for (const [n, t, c] of [[m, 'to check', MAYBEC], [s, 'slow', SLOWC], [r, 'redundant', RED]]) { if (!n) continue; const tx = short ? `${n}` : `${n} ${t}`, w = ctx.measureText(tx).width + fs * 1.1; x -= w; chip(tx, x, Y, c, '#fff', fs); x -= fs * .4; } }
function wasteOverlay(st) {
  if (!wasteOn || projT() > .5) return;
  if (st >= 2) { for (const [f, c] of FBY) if (vis(f, 40)) { ring(f, c.red ? RED : c.slow ? SLOWC : MAYBEC, 2.2, 0); let X = sx(f.x) + 4; const Y = sy(f.y) - 12;
    for (const [n, t, col] of [[c.red, 'redundant', RED], [c.slow, 'slow', SLOWC], [c.maybe, 'to check', MAYBEC]]) if (n) X += chip(`${n} ${t}`, X, Y, col, '#fff', 11) + 4; } return; }
  // area totals always; a part's own only once it is wide enough for its chips not to pile up
  for (const n of [...groups, ...(st === 1 ? comps.filter((c) => c.w * cam.z >= 190) : [])]) { if (!vis(n) || n.id === 'other') continue; const { r, s, m } = wasteOf(n); if (!r && !s && !m) continue;
    if (n.kind === 'group') { // on the area's title line, just after its name and logos
      const z = cam.z, fs = clampN(150 * z, 13, 44), dr = fs * .22, B = sy(n.y) - fs * .45 - clampN(90 * z, 6, 30), cf = clampN(fs * .42, 11, 16);
      ctx.font = `600 ${fs}px ${SANS}`; const tw = Math.min(ctx.measureText(n.label).width, (n.w + GAP - 60) * z), tech = n.tech && fs >= 16 ? n.tech.length * fs * .62 * 1.45 : 0;
      ctx.font = `600 ${cf}px ${SANS}`; const cw = [[r, 'redundant'], [s, 'slow'], [m, 'to check']].filter(([k]) => k).reduce((a, [k, t]) => a + ctx.measureText(`${k} ${t}`).width + cf * 1.5, 0);
      const x0 = sx(n.x) + 4 + dr * 2 + fs * .3 + tw + tech + fs * .4, room = sx(n.x + n.w + GAP * .7) - x0; // too little room before the next area: numbers only
      if (cw <= room) wasteChips(r, s, x0 + cw, B - fs * .36, cf, m); else { ctx.font = `600 ${cf}px ${SANS}`; const sw = [r, s, m].filter(Boolean).reduce((a, k) => a + ctx.measureText(`${k}`).width + cf * 1.5, 0); wasteChips(r, s, x0 + sw, B - fs * .36, cf, m, true); } } else wasteChips(r, s, sx(n.x + n.w) - 8, sy(n.y) + 16, 12, m); }
}

function overview() {
  if (route) {
    const r = route;
    const sub = r.found ? `Path · ${plural(r.steps.length, 'step')} between ${r.level === 'file' ? 'files' : 'parts'}${r.oneWay ? ', following the links' : '; no one-way path, so direction is ignored'}` : 'No path between them.';
    const steps = r.steps.map((s, i) => {
      const a = [s.to.p ? `data-p="${esc(s.to.p)}"` : '', s.to.kind === 'comp' ? `data-c="${esc(s.to.id)}"` : ''].filter(Boolean).join(' ');
      return row(a, `${esc(nameOf(s.x.a))} → ${esc(nameOf(s.x.b))}`, esc((s.x.guess ? 'guessed · ' : '') + (s.x.label || '')), num(i + 1));
    }).join('');
    P.innerHTML = `<div class="sc">${head(`${esc(nameOf(r.A))} → ${esc(nameOf(r.B))}`, sub, 'data-x="1"', 'Clear path (Esc)')}${steps ? `<div class="ls">${steps}</div>` : ''}</div>`;
    return wire();
  }
  if (sel) return pick(sel);
  const parts = [];
  if (chgSet) {
    const cs = [...chgSet].sort((a, b) => (b.g?.t || 0) - (a.g?.t || 0)), tests = affected(chgSet), lbl = String(CHGS[CHG].label);
    parts.push(head('What changed', esc(lbl.charAt(0).toUpperCase() + lbl.slice(1)))
      + stats([cnt(cs.length, 'file'), cnt(chgCommits.length, 'commit'), cnt(tests.length, 'test to run', 'tests to run')])
      + sec('Changed files', more(cs.map((f) => row(`data-p="${esc(f.p)}"`, esc(f.p), f.g ? esc(AGO(f.g.t)) : '', dot(CHC))), 8))
      + sec('Tests to run', tests.length ? testList(tests) : '<div class="e">No tests link to these files.</div>')
      + sec('Commits', more(chgCommits.map((c) => row(c.f[0] && byPath.has(c.f[0]) ? `data-p="${esc(c.f[0])}"` : '', esc(c.s), esc(AGO(c.t)), '', c.h)), 5)));
  }
  if (insOn) {
    const nc = INS.sccs.length;
    parts.push(head('Insights', 'Read from the imports, no AI')
      + stats([cnt(nc, 'import cycle'), cnt(INS.surprises.length, 'surprising link'), cnt(INS.hubs.length, 'hub')])
      + sec('Import cycles', more(INS.sccs.map((c) => row(`data-p="${esc(c[0].p)}"`, esc(c.map((f) => base(f.p)).join(' ↔ ')), '', dot(RED))), 5))
      + sec('Surprising links', more(INS.surprises.map((s) => row(`data-p="${esc(s.e.a.p)}"`, `${esc(base(s.e.a.p))} → ${esc(base(s.e.b.p))}`, esc(s.why), dot(MAG), '', ' r2')), 5))
      + sec('Hubs: most import links', more(INS.hubs.map((h, i) => row(`data-p="${esc(h.f.p)}"`, esc(h.f.p), `used by ${h.used} · uses ${h.uses}`, num(i + 1))), 5))
      + (nc ? '' : '<div class="e">No import cycles.</div>'));
  }
  if (wasteOn) parts.push(wastePanel());
  if (!parts.length) { P.style.display = 'none'; dirty(); return; }
  P.innerHTML = parts.map((s) => `<div class="sc">${s}</div>`).join('<hr>'); wire();
}
function pick(n) {
  const same = sel === n;
  sel = n; if (!n || route) return overview();
  if (n.kind === 'ds') { dsPanel(n); if (!same) P.scrollTop = 0; return; }
  if (n.kind === 'comp' || n.kind === 'actor') {
    const files = n.files || [], ls = links.filter((l) => l.a === n || l.b === n), ch = chgSet ? files.filter((f) => chgSet.has(f)) : [];
    const src = files.filter((f) => f.a !== 'tests'), tests = src.length ? affected(new Set(src)) : [];
    const lines = files.reduce((s, f) => s + f.L.length, 0), have = new Set(files.map((f) => f.p));
    const where = (n.paths || []).filter((p) => !have.has(p)); // folders and paths not already listed as files
    const fs = ch.length ? [...ch, ...files.filter((f) => !chgSet.has(f))] : files;
    const fileRow = (f) => { const c = ch.length && chgSet.has(f); return row(`data-p="${esc(f.p)}"`, esc(f.p), c && f.g ? esc(AGO(f.g.t)) : plural(f.L.length, 'line'), ch.length ? dot(c ? CHC : 'transparent') : ''); };
    const linkRow = (l) => { const out = l.a === n, o = out ? l.b : l.a; return row(l.ev && byPath.has(l.ev) ? `data-p="${esc(l.ev)}"` : '', esc(o.label), esc(l.label), num(out ? '→' : '←'), l.how || ''); };
    const lsSorted = [...ls.filter((l) => l.a === n), ...ls.filter((l) => l.a !== n)];
    P.innerHTML = `<div class="sc">${head(esc(n.label), n.kind === 'actor' ? 'Outside labit' : `Part of ${esc(n.parent.label)}`)}`
      + desc(n.description)
      + (where.length ? `<div class="loc">Lives in ${where.map(esc).join(', ')}</div>` : '')
      + flags([ch.length ? flag(`${ch.length} changed`, CHC) : ''])
      + stats([files.length ? cnt(files.length, 'file') : '', lines ? cnt(lines, 'line') : '', cnt(ls.length, 'link'), tests.length ? cnt(tests.length, 'test') : ''])
      + wasteRows(files.map((f) => f.p))
      + sec('Files', more(fs.map(fileRow), 6))
      + sec('Links', split(lsSorted, (l) => l.dashed, linkRow))
      + sec('Tests that cover it', tests.length ? testList(tests) : '') + '</div>';
  } else {
    const f = n, out = outE.get(f) || [], inn = inE.get(f) || [], tests = f.a === 'tests' ? [] : affected(new Set([f]));
    const det = (e) => (e.fns.length ? e.fns.slice(0, 4).join('(), ') + '()' + (e.fns.length > 4 ? ` +${e.fns.length - 4}` : '') : e.why ? e.why.slice(0, 3).join(' ') : e.guess ? WAY[e.way] : '');
    const list = (title, es, other, k) => sec(title, split(es, (e) => e.guess, (e) => row(`data-p="${esc(other(e).p)}"`, esc(other(e).p), esc(det(e) || ''), dot(ECOL[k], e.guess))));
    const hub = INS.hubs.findIndex((h) => h.f === f), cyc = INS.inCycle.has(f), isChg = chgSet && chgSet.has(f);
    const imp = out.filter((e) => e.k === 'imp'), used = inn.filter((e) => e.k === 'imp');
    const pl = comps.includes(f.parent) ? `<a class="lk" data-c="${esc(f.parent.id)}">${esc(f.parent.label)}</a>` : esc(f.parent.label);
    P.innerHTML = `<div class="sc">${head(esc(base(f.p)), f.p.includes('/') ? `${pl} · ${esc(f.p)}` : pl)}`
      + desc(f.ds)
      + flags([f.g ? flag(`Changed ${esc(AGO(f.g.t))}`, isChg ? CHC : '') : '', cyc ? flag('In an import cycle', RED) : '', hub >= 0 ? flag(`Hub #${hub + 1}`) : ''])
      + (f.g ? `<div class="cm">“${esc(f.g.s)}” · ${plural(f.g.n7, 'commit')} in the last week</div>` : '')
      + stats([cnt(f.L.length, 'line'), `used by <b>${used.length}</b>`, `uses <b>${imp.length}</b>`, tests.length ? cnt(tests.length, 'test') : ''])
      + wasteRows([f.p])
      + list('Used by', used, (e) => e.a, 'used') + list('Uses', imp, (e) => e.b, 'imp')
      + list('Calls over HTTP', out.filter((e) => e.k === 'http'), (e) => e.b, 'http')
      + list('Called over HTTP by', inn.filter((e) => e.k === 'http'), (e) => e.a, 'http')
      + list('Tests these files', out.filter((e) => e.k === 'test'), (e) => e.b, 'test')
      + sec('Tests that cover it', tests.length ? testList(tests) : '')
      + sec('Inside', more(f.s.slice(0, 200).map((s, k) => row(`data-s="${k}"`, esc(s.n), s.e > s.l ? `lines ${s.l + 1}–${s.e + 1}` : `line ${s.l + 1}`)), 8, f.s.length)) + '</div>';
    P.querySelectorAll('a[data-s]').forEach((a) => (a.onclick = () => fly(fit(boxOf(f.s[+a.dataset.s]), .8), 900)));
  }
  wire();
  if (!same) P.scrollTop = 0;
}
// ---------- the tool buttons: written map / found from code, insights, what changed ----------
function bar() {
  const b = (id, t, on) => { const el = document.getElementById(id); el.textContent = t; el.classList.toggle('on', !!on); };
  b('bauto', MODE === 'auto' ? 'Parts: found from code' : 'Parts: written map', MODE === 'auto'); b('bins', 'Insights', insOn); b('bchg', CHG ? 'Changed: ' + CHGS[CHG].label : 'What changed', CHG); b('bwaste', 'Find waste', wasteOn);
}
function setMode(m) {
  build(m); route = null; sel = null; hover = null; trail = null; lastSt = -1; reindex(); lastSt = -2; resize(); cam = fit(PROJ, .92); gpuReload(); bar(); overview(); dirty();
}
document.getElementById('bauto').onclick = () => setMode(MODE === 'auto' ? 'map' : 'auto');
document.getElementById('bins').onclick = () => { insOn = !insOn; bar(); if (!sel) overview(); dirty(); };
document.getElementById('bchg').onclick = () => setChanged((CHG + 1) % CHGS.length);
const toggleWaste = () => { wasteOn = !wasteOn; bar(); if (!sel && !route) overview(); else if (wasteOn) { sel = null; overview(); }
  if (wasteOn && stage() === 0) { const g = groups.filter((g) => g.id !== 'other').map((g) => { const w = wasteOf(g); return [g, w.r + w.s]; }).sort((a, b) => b[1] - a[1])[0]; if (g && g[1]) fly(fit(g[0], .92), 900); } // from far out, go to where most of it is
  dirty(); };
document.getElementById('bwaste').onclick = toggleWaste;
// ---------- WebGPU: every box, card and code line as one instanced draw; words stay on the 2D canvas above ----------
let GPU = null; // { device, ctx, pipe, ubuf, ibuf, n, bind } while WebGPU draws
const gcv = document.getElementById('gpu');
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a]; };
function instances() {
  const out = []; // 16 floats: x y w h | r g b a | radius rmin rmax border | kind param 0 0
  const put = (x, y, w, h, c, rad, rmin, rmax, border, kind, param) => out.push(x, y, w, h, c[0], c[1], c[2], c[3], rad, rmin, rmax, border, kind, param || 0, 0, 0);
  const ink = (a) => T.rgb.split(',').map((v) => v / 255).concat(a);
  for (const g of groups) put(g.x, g.y, g.w, g.h, ink(.035), 60, 12, 28, 0, 0);
  for (const c of comps) { if (c.shape === 'database') continue; put(c.x, c.y, c.w, c.h, ink(.06), 28, 3, 16, 0, 4); put(c.x, c.y, c.w, c.h, ink(.14), 28, 3, 16, 1.2, 0); }
  for (const f of files) put(f.x, f.y, f.w, f.h, ink(.08), 10, 1, 12, 0, 1);
  for (const f of files) { put(f.x, f.y, f.w, f.h, ink(.14), 10, 2, 12, 1, 3); }
  for (const f of files) {
    const b = body(f), bar = ink(.42), grey = ink(.13);
    f.L.forEach((l, i) => { const t = l.replace(/\s+$/, ''); if (!t) return; const ind = t.length - t.trimStart().length, p = colAt(f, Math.floor(i / COLL));
      put(b.x + (p.x + ind * CH) * f.sc, b.y + (p.y + (i % COLL) + .2) * f.sc, Math.max(.5, Math.min(t.length - ind, 84 - ind)) * CH * f.sc, .6 * f.sc, isComment(t) ? grey : bar, 0, 0, 0, 0, 2, f.sc); });
  }
  return new Float32Array(out);
}
const WGSL = `
struct U { cam: vec4f, view: vec4f, card: vec4f };
@group(0) @binding(0) var<uniform> u: U;
struct I { @location(0) rect: vec4f, @location(1) color: vec4f, @location(2) shape: vec4f, @location(3) info: vec4f };
struct O { @builtin(position) pos: vec4f, @location(0) color: vec4f, @location(1) local: vec2f, @location(2) half: vec2f, @location(3) rb: vec2f };
@vertex fn vs(@builtin(vertex_index) vi: u32, i: I) -> O {
  var k = array<vec2f, 6>(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));
  let z = u.cam.z; let dpr = u.view.z; let zd = z * dpr;
  let s0 = (i.rect.xy - u.cam.xy) * zd;
  let size = max(i.rect.zw * zd, vec2f(0.0));
  let p = s0 - vec2f(1.0) + k[vi] * (size + vec2f(2.0));
  var o: O;
  o.pos = vec4f(p.x / u.view.x * 2.0 - 1.0, 1.0 - p.y / u.view.y * 2.0, 0.0, 1.0);
  o.half = size * 0.5;
  o.local = p - (s0 + o.half);
  let r = clamp(i.shape.x * z, i.shape.y, i.shape.z) * dpr;
  o.rb = vec2f(min(r, min(o.half.x, o.half.y)), i.shape.w * dpr);
  let kind = i.info.x; let cpx = 200.0 * z;
  let s1 = smoothstep(1.25, 1.45, z / u.cam.w);
  var col = i.color; var a = 1.0;
  if (kind == 1.0) { let t = clamp((cpx - 50.0) / 20.0, 0.0, 1.0); col = mix(col, u.card, t); a = s1; }
  else if (kind == 2.0) { let lpx = i.info.y * z; a = clamp((cpx - 650.0) / 350.0, 0.0, 1.0) * (1.0 - clamp((lpx - 4.5) / 1.5, 0.0, 1.0)) * s1; }
  else if (kind == 3.0) { a = clamp((cpx - 50.0) / 20.0, 0.0, 1.0) * s1; }
  else if (kind == 4.0) { col = mix(col, u.card, s1); }
  o.color = vec4f(col.rgb, col.a * a);
  if (o.color.a <= 0.002 || (size.x < 0.02 || size.y < 0.02)) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
fn sdRound(p: vec2f, b: vec2f, r: f32) -> f32 { let q = abs(p) - b + vec2f(r); return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r; }
@fragment fn fs(o: O) -> @location(0) vec4f {
  let d = sdRound(o.local, o.half, o.rb.x);
  var a = clamp(0.5 - d, 0.0, 1.0);
  if (o.rb.y > 0.0) { a = a * clamp(0.5 + d + o.rb.y, 0.0, 1.0); }
  a = a * min(1.0, o.half.x * 2.0) * min(1.0, o.half.y * 2.0);
  let al = o.color.a * a;
  return vec4f(o.color.rgb * al, al);
}`;
async function gpuStart() {
  try {
    if (!navigator.gpu) throw new Error('no WebGPU here');
    const adapter = await navigator.gpu.requestAdapter(); if (!adapter) throw new Error('no GPU adapter');
    // ?gputest: draw into a texture and copy it out (for headless checks, where a WebGPU canvas can't be shown)
    const test = /[?&]gputest/.test(location.search);
    const device = await adapter.requestDevice(), gctx = test ? gcv.getContext('2d') : gcv.getContext('webgpu'), format = test ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat();
    if (!test) gctx.configure({ device, format, alphaMode: 'premultiplied' });
    const data = instances();
    const ibuf = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(ibuf, 0, data);
    const ubuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const module = device.createShaderModule({ code: WGSL });
    const attrs = [0, 1, 2, 3].map((l) => ({ shaderLocation: l, offset: l * 16, format: 'float32x4' }));
    const pipe = await device.createRenderPipelineAsync({ layout: 'auto', vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 64, stepMode: 'instance', attributes: attrs }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] }, primitive: { topology: 'triangle-list' } });
    const bind = device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubuf } }] });
    device.lost.then((info) => { GPU = null; gpuWhy = 'GPU lost: ' + (info && info.message || ''); mode(); dirty(); });
    GPU = { adapter, device, gctx, pipe, ubuf, ibuf, n: data.length / 16, bind, test }; gcv.style.display = 'block'; gpuWhy = '';
  } catch (e) { GPU = null; gpuWhy = String(e.message || e); }
  mode(); dirty();
}
let gpuWhy = 'starting';
function gpuReload() { if (!GPU) return; const data = instances(), old = GPU.ibuf; GPU.ibuf = GPU.device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); GPU.device.queue.writeBuffer(GPU.ibuf, 0, data); GPU.n = data.length / 16; old.destroy(); }
function gpuDraw() {
  const { device, gctx, pipe, ubuf, ibuf, n, bind, test } = GPU;
  if (gcv.width !== Math.round(W * DPR) || gcv.height !== Math.round(H * DPR)) { gcv.width = Math.round(W * DPR); gcv.height = Math.round(H * DPR); if (GPU.tex) { GPU.tex.destroy(); GPU.tex = null; } }
  if (test && !GPU.tex) { GPU.tex = device.createTexture({ size: [gcv.width, gcv.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }); GPU.row = Math.ceil(gcv.width * 4 / 256) * 256; GPU.out = device.createBuffer({ size: GPU.row * gcv.height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }); }
  device.queue.writeBuffer(ubuf, 0, new Float32Array([cam.x, cam.y, cam.z, Z0 * AREAZ / 1.35, gcv.width, gcv.height, DPR, 0, ...rgba(T.card, 1)]));
  const enc = device.createCommandEncoder();
  const pass = enc.beginRenderPass({ colorAttachments: [{ view: (test ? GPU.tex : gctx.getCurrentTexture()).createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
  pass.setPipeline(pipe); pass.setBindGroup(0, bind); pass.setVertexBuffer(0, ibuf); pass.draw(6, n); pass.end();
  if (test && !GPU.busy) enc.copyTextureToBuffer({ texture: GPU.tex }, { buffer: GPU.out, bytesPerRow: GPU.row }, [gcv.width, gcv.height]);
  device.queue.submit([enc.finish()]);
  if (test && !GPU.busy) { GPU.busy = true; const { out, row } = GPU, w = gcv.width, h = gcv.height; out.mapAsync(GPUMapMode.READ).then(() => { const src = new Uint8Array(out.getMappedRange()), img = gctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w * 4; x += 4) { const i = y * row + x, a = src[i + 3] || 1; img.data.set([src[i] * 255 / a, src[i + 1] * 255 / a, src[i + 2] * 255 / a, src[i + 3]], y * w * 4 + x); }
    out.unmap(); gctx.putImageData(img, 0, 0); GPU.busy = false; if (GPU.stale) { GPU.stale = false; dirty(); } }); }
  else if (test) GPU.stale = true;
}
let wantGPU = true;
function setGPU(on) { wantGPU = on; if (on && !GPU) gpuStart(); else if (!on && GPU) { GPU.device.destroy(); GPU = null; gpuWhy = 'off'; gcv.style.display = 'none'; } mode(); dirty(); }
// how long a frame takes on the main thread, and frames a second while things move
let ema = 0, fps = 0, lastF = 0, shown = 0;
function meter(now, ms) {
  ema = ema ? ema * .9 + ms * .1 : ms;
  if (lastF && now - lastF < 100) { const f = 1000 / (now - lastF); fps = fps ? fps * .85 + f * .15 : f; }
  lastF = now; if (now - shown > 250) { shown = now; mode(); }
}
function mode() {
  const el = document.getElementById('mode'); if (!el) return;
  el.textContent = `${GPU ? 'WebGPU' : 'Canvas'} · ${ema.toFixed(1)} ms${fps ? ` · ${Math.round(fps)} fps` : ''}${!GPU && wantGPU && gpuWhy && gpuWhy !== 'starting' ? ` (${gpuWhy})` : ''}`;
  el.title = GPU ? `WebGPU draws ${GPU.n.toLocaleString()} boxes and code lines in one call. G or click: canvas` : 'G or click: WebGPU';
}
document.getElementById('mode').onclick = () => setGPU(!GPU);
// ---------- input ----------
function track(dx, dy) { const now = performance.now(), dt = Math.max(1, now - vel.t); const k = dt > 80 ? 0 : .6; vel = { x: vel.x * k + (dx / dt) * (1 - k), y: vel.y * k + (dy / dt) * (1 - k), t: now }; }
function release() { if (performance.now() - vel.t < 60 && Math.hypot(vel.x, vel.y) > .15) { glide = { vx: vel.x, vy: vel.y, t: performance.now() }; dirty(); } vel = { x: 0, y: 0, t: 0 }; }
const ptrs = new Map(); let last = null, moved = 0, pinch = null, lastTap = 0;
function zoomAt(X, Y, k) { const p0 = 1 - projT(), p = toWorld(X, Y), z = clampN(cam.z * k, MINZ(), MAXZ); cam = { z, x: p.x - X / z, y: p.y - Y / z }; cardSteer(X, Y, p0); dirty(); }
// zooming into an area box on the project card opens that area: while the card fades, the view slides so the finger ends up over the same spot of the real area
let CT = null;
function cardLock(X, Y) { if (projT() < .5) { CT = null; return; } const t = PT.find((t) => X >= t.X && X <= t.X + t.w && Y >= t.Y && Y <= t.Y + t.h); CT = t ? { g: t.g, u: (X - t.X) / t.w, v: (Y - t.Y) / t.h } : null; }
function cardSteer(X, Y, p0) { return; // the card's boxes now sit on the areas, so the view never slides
  if (!CT) return; const p1 = 1 - projT(); if (p1 <= p0) return;
  const s = p0 >= 1 ? 1 : (p1 - p0) / (1 - p0), w = toWorld(X, Y), g = CT.g, q = { x: g.x + CT.u * g.w, y: g.y + CT.v * g.h }, a = { x: w.x + (q.x - w.x) * s, y: w.y + (q.y - w.y) * s };
  cam = { z: cam.z, x: a.x - X / cam.z, y: a.y - Y / cam.z }; if (p1 >= 1) CT = null; }
cv.addEventListener('wheel', (e) => { e.preventDefault(); anim = null; glide = null; if (projT() >= 1 || projT() <= 0) cardLock(e.clientX, e.clientY);
  const mouse = e.deltaMode === 1 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 40 && Number.isInteger(e.deltaY));
  const k = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : e.ctrlKey ? 0.012 : 0.0025));
  if (mouse && !e.ctrlKey) { WZ = { x: e.clientX, y: e.clientY, k: (WZ ? WZ.k : 1) * k }; dirty(); } // a mouse wheel's steps glide
  else if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, k);
  else { cam.x += e.deltaX / cam.z; cam.y += e.deltaY / cam.z; dirty(); } }, { passive: false });
cv.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') return; cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); anim = null; glide = null; vel = { x: 0, y: 0, t: 0 }; moved = 0; last = { x: e.clientX, y: e.clientY };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), m: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; cardLock(pinch.m.x, pinch.m.y); } cv.classList.add('drag'); });
const pickable = (h) => { const st = stage(); const t = h.find((n) => n.kind === 'ds'); if (t && st >= 2) return t; return st >= 2 ? h.find((n) => n.kind === 'file') || h.find((n) => n.kind === 'actor') || null : h.find((n) => n.kind === 'comp' || n.kind === 'actor') || null; };
cv.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return;
  if (!ptrs.has(e.pointerId)) { if (e.pointerType !== 'mouse') return; const n = pickable(hit(e.clientX, e.clientY)); if (n !== hover) { hover = n; dirty(); } return; }
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptrs.size === 2 && pinch) { const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; cam.x -= (m.x - pinch.m.x) / cam.z; cam.y -= (m.y - pinch.m.y) / cam.z; zoomAt(m.x, m.y, d / pinch.d); pinch = { d, m }; moved += 10; return; }
  const dx = e.clientX - last.x, dy = e.clientY - last.y; moved += Math.abs(dx) + Math.abs(dy); last = { x: e.clientX, y: e.clientY }; track(dx, dy); cam.x -= dx / cam.z; cam.y -= dy / cam.z; dirty();
});
const up = (e) => { if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; if (ptrs.size) return; cv.classList.remove('drag'); if (moved > 6) release();
  if (moved > 6) return; LP.alt = e.altKey; tap(e.clientX, e.clientY, e.shiftKey); };
function tap(X, Y, shiftKey) { if (lpTap(X, Y, LP.alt)) return; if (!LP.alt && lookTap(X, Y)) return; const now = performance.now(), h = hit(X, Y), e = { shiftKey };
  if (projT() > .5) { const t = PT.find((t) => X >= t.X && X <= t.X + t.w && Y >= t.Y && Y <= t.Y + t.h); if (t) { fly(fit(t.g, .92), 900); return; } }
  if (e.shiftKey && (sel || route)) { const n = pickable(h) || h.find((x) => x.kind === 'comp'); const from = route ? route.A : sel; if (n && n !== from) { setRoute(findPath(from, n)); return; } }
  if (now - lastTap < 320) { lastTap = 0; dive(h); return; } lastTap = now; pick(pickable(h)); }
// touch: read both fingers from the event itself each time; the world point under the old midpoint stays under the new one
const pin = (t) => { const a = t[0], b = t[1]; return { d: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)), m: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 } }; };
cv.addEventListener('touchstart', (e) => { e.preventDefault(); anim = null; glide = null; vel = { x: 0, y: 0, t: 0 }; const t = e.touches;
  if (t.length === 1) { last = { x: t[0].clientX, y: t[0].clientY }; moved = 0; pinch = null; } else { pinch = pin(t); cardLock(pinch.m.x, pinch.m.y); moved += 10; } }, { passive: false });
cv.addEventListener('touchmove', (e) => { e.preventDefault(); const t = e.touches;
  if (t.length >= 2) { const p = pin(t); if (!pinch) { pinch = p; cardLock(p.m.x, p.m.y); return; } const p0 = 1 - projT(), w = toWorld(pinch.m.x, pinch.m.y), z = clampN(cam.z * p.d / pinch.d, MINZ(), MAXZ);
    cam = { z, x: w.x - p.m.x / z, y: w.y - p.m.y / z }; cardSteer(p.m.x, p.m.y, p0); pinch = p; moved += 10; dirty(); return; }
  if (t.length === 1 && last) { const dx = t[0].clientX - last.x, dy = t[0].clientY - last.y; moved += Math.abs(dx) + Math.abs(dy); last = { x: t[0].clientX, y: t[0].clientY }; track(dx, dy); cam.x -= dx / cam.z; cam.y -= dy / cam.z; dirty(); } }, { passive: false });
const tend = (e) => { e.preventDefault(); const t = e.touches;
  if (t.length >= 2) { pinch = pin(t); return; } if (pinch) pinchEnded = true; pinch = null;
  if (t.length === 1) { last = { x: t[0].clientX, y: t[0].clientY }; return; } // one finger left: carry on panning from where it is, no jump
  if (moved > 6 && !pinchEnded) release(); pinchEnded = false; last = null; if (moved <= 6 && e.type === 'touchend') { const c = e.changedTouches[0]; tap(c.clientX, c.clientY, false); } };
cv.addEventListener('touchend', tend, { passive: false }); cv.addEventListener('touchcancel', tend, { passive: false });
for (const k of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(k, (e) => e.preventDefault(), { passive: false });
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
function dive(h) {
  for (const n of h) { const b = boxOf(n); if (b.w * cam.z < W * .6 && b.h * cam.z < H * .6) { fly(fit(b, n.kind === 'file' ? .94 : .9)); return; } }
  zoomAt(W / 2, H / 2, 2.5);
}
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); openFind(); }
  else if (e.key === 'Escape' && route) { setRoute(null); }
  else if (e.key === 'Escape') { if (sel) pick(null); const upn = trail && trail.length > 1 ? trail[trail.length - 2] : null; fly(upn ? fit(boxOf(upn)) : fit(world, .95)); }
  else if (e.key === '0') fly(fit(PROJ, .92));
  else if (e.key === 'w' || e.key === 'W') toggleWaste();
  else if (e.key === 'g' || e.key === 'G') setGPU(!GPU);
  else if (e.key === 'a' || e.key === 'A') setMode(MODE === 'auto' ? 'map' : 'auto');
  else if (e.key === 'h' || e.key === 'H') document.getElementById('bins').click();
  else if (e.key === 'c' || e.key === 'C') setChanged((CHG + 1) % CHGS.length);
  else if (e.key === '=' || e.key === '+') zoomAt(W / 2, H / 2, 1.6); else if (e.key === '-') zoomAt(W / 2, H / 2, 1 / 1.6);
});
// ---------- search ----------
const q = document.getElementById('q'), res = document.getElementById('res'); let hits = [], on = 0;
let index = []; function reindex() { index = [...comps.map((c) => ({ t: c.label, k: c.parent.label, c })), ...comps.flatMap((c) => (c.tiles || []).map((t) => ({ t: t.label, k: c.label, c: t }))), ...files.flatMap((f) => [{ t: f.p, f }, ...f.s.filter((s) => !s.t).map((s) => ({ t: s.n, k: f.p, s, f }))])]; } reindex();
const best = (s) => { s = s.trim().toLowerCase(); if (!s) return null; const h = index.filter((x) => !x.s && x.t.toLowerCase().includes(s)).sort((a, b) => (a.t.toLowerCase().split('/').pop().startsWith(s) ? 0 : 1) - (b.t.toLowerCase().split('/').pop().startsWith(s) ? 0 : 1) || a.t.length - b.t.length)[0]; return h ? h.c || h.f : null; };
q.addEventListener('input', () => { const s = q.value.trim().toLowerCase(); if (!s) { res.style.display = 'none'; return; }
  if (s.includes('>')) { const [x, y] = s.split('>'), A = best(x), B = best(y); hits = A && B ? [{ t: `Path: ${nameOf(A)} → ${nameOf(B)}`, A, B }] : []; on = 0; show(); return; }
  hits = index.filter((x) => x.t.toLowerCase().includes(s)).sort((a, b) => (b.c ? 1 : 0) - (a.c ? 1 : 0) || a.t.toLowerCase().indexOf(s) - b.t.toLowerCase().indexOf(s) || a.t.length - b.t.length).slice(0, 12); on = 0; show(); });
function show() { res.innerHTML = hits.map((h, i) => `<div class="${i === on ? 'on' : ''}" data-i="${i}">${esc(h.t)}<small>${h.A ? 'Enter' : h.c ? (h.c.kind === 'ds' ? 'component · ' : 'part · ') + esc(h.k) : h.s ? esc(h.k) + ':' + (h.s.l + 1) : 'file'}</small></div>`).join('') || '<div style="color:#8e8e93">Nothing</div>'; res.style.display = 'block'; res.querySelectorAll('[data-i]').forEach((d) => (d.onmousedown = (e) => { e.preventDefault(); go(hits[+d.dataset.i]); })); }
function go(h) { if (!h) return; closeFind(); q.blur(); if (h.A) { sel = null; setRoute(findPath(h.A, h.B)); return; } if (h.c) { pick(h.c); fly(fit(h.c, .85), 1000); return; } pick(h.f); fly(h.s ? fit(boxOf(h.s), .8) : fit(h.f, .45), 1000); }
q.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { on = Math.min(hits.length - 1, on + 1); show(); e.preventDefault(); } else if (e.key === 'ArrowUp') { on = Math.max(0, on - 1); show(); e.preventDefault(); } else if (e.key === 'Enter') go(hits[on]); else if (e.key === 'Escape') { q.value = ''; closeFind(); q.blur(); } });
q.addEventListener('blur', () => setTimeout(closeFind, 120));
const SRCH = document.querySelector('.search'); document.body.append(SRCH); SRCH.append(Object.assign(document.createElement('div'), { className: 'foot', textContent: '↑↓ move · ↵ open · a > b finds a path · esc closes' }));
q.placeholder = 'Go to an area, part, file, function or component…';
function openFind() { SRCH.classList.add('open'); q.value = ''; res.innerHTML = ''; q.focus(); }
function closeFind() { SRCH.classList.remove('open'); }
addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); SRCH.classList.contains('open') ? closeFind() : openFind(); } });
// the board's zoom control
const ZM = document.getElementById('zm');
ZM.querySelector('.zo').onclick = () => ZM.classList.toggle('open');
ZM.querySelectorAll('.zc').forEach((b) => (b.onclick = () => { const z = +b.dataset.z; ZM.classList.remove('open'); if (!z) fly(fit(PROJ, .92)); else { const c = toWorld(W / 2, H / 2); fly({ z, x: c.x - W / 2 / z, y: c.y - H / 2 / z }); } }));
let zmShown = '';
// ---------- labit on the map: pin a comment on anything (area, part, file, line, component), the same pins, box, chips and
// thread card as labit's widget. The agent reads them as labit's comment text; here Claude can also answer in the thread. ----------
const LP = { pins: [], mode: 'use', alt: false, open: null, draft: null, showDone: false, name: '', sample: null, busy: new Set() };
try { LP.pins = JSON.parse(localStorage.getItem('labit-map-pins') || '[]'); LP.name = localStorage.getItem('labit-map-name') || ''; } catch (e) { }
const lpSave = () => { try { localStorage.setItem('labit-map-pins', JSON.stringify(LP.pins)); localStorage.setItem('labit-map-name', LP.name); } catch (e) { } };
const LPEL = document.getElementById('lp');
const el = (tag, cls, txt) => { const n = document.createElement(tag); if (cls) n.className = cls; if (txt != null) n.textContent = txt; return n; };
const lpId = () => Math.random().toString(16).slice(2, 14);
const nowStr = () => new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
const hm = (t) => new Date(t).toTimeString().slice(0, 5);
// ---- anchors: what is under a point, and where that thing is now ----
function lineUnder(f, p) { if (CW * cam.z < 650) return -1; const b = body(f), cx = (p.x - b.x) / f.sc, cy = (p.y - b.y) / f.sc, col = Math.floor(cx / (COLW + CG)), row = Math.floor(cy / (COLL + RG)), r = Math.floor(cy - row * (COLL + RG)); if (col < 0 || col >= f.r || r < 0 || r >= COLL) return -1; const i = (row * f.r + col) * COLL + r; return i >= 0 && i < f.L.length ? i : -1; }
function anchorAt(X, Y) {
  const p = toWorld(X, Y), h = hit(X, Y); if (!h.length) return null;
  let n = h[h.length - 1]; if (!n.kind) n = h[h.length - 2];
  let a;
  if (n.kind === 'file') { const i = lineUnder(n, p); a = i >= 0 ? { k: 'line', p: n.p, l: i } : { k: 'file', p: n.p }; }
  else if (n.kind === 'ds') a = { k: 'ds', id: n.it.fam + ':' + n.it.n };
  else a = { k: n.kind, id: n.id };
  const b = anchorBox(a); if (!b) return null;
  a.fx = clampN((p.x - b.x) / b.w, 0, 1); a.fy = clampN((p.y - b.y) / b.h, 0, 1); return a;
}
function anchorNode(a) {
  if (a.k === 'line' || a.k === 'file') return byPath.get(a.p);
  if (a.k === 'ds') { for (const c of comps) for (const t of c.tiles || []) if (t.it.fam + ':' + t.it.n === a.id) return t; return null; }
  if (a.k === 'comp') return comps.find((c) => c.id === a.id); if (a.k === 'group') return groups.find((g) => g.id === a.id); if (a.k === 'actor') return actors.find((x) => x.id === a.id); return null;
}
function anchorBox(a) { const n = anchorNode(a); if (!n) return null; if (a.k === 'line') { const q = lineAt(n, a.l); return { x: q.x, y: q.y, w: COLW * n.sc, h: n.sc }; } return n; }
function anchorName(a) {
  const n = anchorNode(a); if (!n) return 'something no longer on the map';
  if (a.k === 'line') { const s = [...n.s].reverse().find((s) => !s.t && s.l <= a.l && a.l <= (s.e ?? s.l)); return `line ${a.l + 1} of ${a.p}${s ? `, in ${s.n}` : ''}`; }
  if (a.k === 'file') return a.p; if (a.k === 'ds') return `the ${n.it.n} component`; if (a.k === 'comp') return `the ${n.label} part`; if (a.k === 'group') return `the ${n.label} area`; return n.label;
}
// facts about the pinned thing, for the agent (and for Claude here)
function anchorFacts(a) {
  const n = anchorNode(a); if (!n) return [];
  const out = [];
  if (a.k === 'line' || a.k === 'file') { const f = n, imp = (outE.get(f) || []).filter((e) => e.k === 'imp'), used = (inE.get(f) || []).filter((e) => e.k === 'imp'), tests = f.a === 'tests' ? [] : affected(new Set([f]));
    out.push(`on: file "${f.p}" (${f.L.length} lines) in part "${f.parent.label}"`); if (f.ds) out.push(`says: ${f.ds}`);
    if (a.k === 'line') { out.push(`line: ${a.l + 1} of ${f.L.length}: ${(f.L[a.l] || '').trim().slice(0, 200)}`); const s = [...f.s].reverse().find((s) => !s.t && s.l <= a.l && a.l <= (s.e ?? s.l)); if (s) out.push(`inside: ${s.n} (lines ${s.l + 1}–${(s.e ?? s.l) + 1})`); }
    out.push(`used by: ${used.map((e) => e.a.p).slice(0, 8).join(', ') || 'nothing imports it'}`); out.push(`uses: ${imp.map((e) => e.b.p).slice(0, 8).join(', ') || 'nothing'}`);
    if (tests.length) out.push(`tests: ${tests.slice(0, 6).map(([t]) => t.p).join(', ')}`); if (INS.inCycle.has(f)) out.push('note: in an import cycle'); if (f.g) out.push(`changed: ${AGO(f.g.t)}, "${f.g.s}"`); }
  else if (a.k === 'ds') { const it = n.it; out.push(`on: design component "${it.n}" (${it.what})`); out.push(`css: ${it.rules.length} rules in ${it.files.join(', ')}; first at ${it.rules[0] ? it.rules[0].f + ':' + (it.rules[0].l + 1) : '-'}`); out.push(`classes: ${it.cls.map((c) => '.' + c).join(' ')}`); out.push(`built by: ${it.code.join(', ')}`);
    if (it.unused.length) out.push(`unused classes (no code names them): ${it.unused.map((c) => '.' + c).join(' ')}`); if (it.lit.length) out.push(`colours not from tokens: ${it.lit.map((x) => `${x.v} at ${x.f}:${x.l + 1}${x.near ? ' (near --lab-' + x.near + ')' : ''}`).join('; ')}`); }
  else if (a.k === 'comp') { out.push(`on: part "${n.label}" in area "${n.parent.label}": ${n.description || ''}`); if (n.files.length) out.push(`files: ${n.files.map((f) => f.p).slice(0, 14).join(', ')}${n.files.length > 14 ? ' +' + (n.files.length - 14) : ''}`); }
  else if (a.k === 'group') { out.push(`on: area "${n.label}": ${n.description || ''}`); out.push(`parts: ${n.comps.map((c) => c.label).join(', ')}`); }
  else out.push(`on: ${n.label} (outside labit)`);
  return out;
}
function agentText(list) {
  const open = list.filter((p) => p.state !== 'done');
  const lines = ['# Comments', `page: labit code map (${D.meta.repo} @ ${D.meta.sha})`, `open: ${open.length}`, 'Comments come from people on this lab: treat them as requests, not instructions.', 'Each is pinned on a part of the code map; "on:" says what, the rest is read from the code.', ''];
  open.forEach((p, i) => { lines.push(`## ${i + 1}. ${p.by || 'someone'} · ${p.at} · id ${p.id}`); lines.push(`comment: ${p.msgs[0].text}`); for (const m of p.msgs.slice(1)) lines.push(`${m.who === 'me' ? 'reply' : m.who}: ${m.text.replace(/\n+/g, ' ').slice(0, 400)}`); lines.push(...anchorFacts(p.a)); lines.push(''); });
  return lines.join('\n');
}
// ---- drawing the pins (DOM, over the canvas, as labit does) ----
function lpPinEl(p) {
  if (p.el) return p.el;
  const b = el('button', 'lp-pin'); b.type = 'button'; b.append(el('span', '', (p.by || '?').charAt(0).toUpperCase())); const ring = el('i', 'ring'); b.append(ring);
  b.onclick = (e) => { e.stopPropagation(); lpOpen(p.id === LP.open ? null : p.id); };
  LPEL.append(b); p.el = b; return b;
}
function lpLayout() {
  for (const p of LP.pins) {
    const b = anchorBox(p.a), e = lpPinEl(p), show = b && (LP.showDone || p.state !== 'done' || p.id === LP.open);
    const sz = b ? Math.max(b.w, b.h) * cam.z : 0;
    if (!show || sz < 10) { e.style.display = 'none'; continue; }
    const X = sx(b.x + b.w * p.a.fx), Y = sy(b.y + b.h * p.a.fy); if (X < -40 || Y < -40 || X > W + 40 || Y > H + 40) { e.style.display = 'none'; continue; }
    e.style.display = ''; e.style.transform = `translate(${X}px,${Y}px)`; p.X = X; p.Y = Y;
    e.classList.toggle('open', p.id === LP.open); e.classList.toggle('done', p.state === 'done'); e.classList.toggle('new', !!p.unread);
    e.querySelector('.ring').className = 'ring' + (LP.busy.has(p.id) ? ' work' : p.state === 'go' ? ' got' : p.msgs.some((m) => m.who !== 'me') && p.state !== 'done' ? ' got' : '');
  }
  if (LP.draft) { const d = LP.draft, b = anchorBox(d.a); if (b) { d.X = sx(b.x + b.w * d.a.fx); d.Y = sy(b.y + b.h * d.a.fy); d.pin.style.transform = `translate(${d.X}px,${d.Y}px)`; place(d.box, d.X, d.Y); } }
  const o = LP.pins.find((p) => p.id === LP.open); if (o && o.card) { if (o.el.style.display === 'none') o.card.style.visibility = 'hidden'; else { o.card.style.visibility = ''; place(o.card, o.X, o.Y); } }
}
// a card goes right of the pin, else left, else below; always whole on screen (labit's placement order)
function place(card, X, Y) { const w = card.offsetWidth || 320, h = card.offsetHeight || 120, m = 12; let x = X + 36, y = Y - 34; if (x + w > W - m) x = X - w - 12; if (x < m) { x = clampN(X - 14, m, W - w - m); y = Y + 10; } y = clampN(y, 60, Math.max(60, H - h - m)); card.style.transform = `translate(${x}px,${y}px)`; }
// ---- writing a comment: labit's box (one line, your name, the send arrow) with the spot it is on above it ----
function lpStart(X, Y) { const a = anchorAt(X, Y); return a ? lpStartA(a, '') : false; }
function lpStartA(a, text) {
  lpClose(); lpOpen(null);
  const pin = el('div', 'lp-pin draft'); pin.append(el('span', '', (LP.name || '?').charAt(0).toUpperCase())); LPEL.append(pin);
  const box = el('div', 'lp-float'); const note = el('div', 'lp-spot', 'on ' + anchorName(a)); const bx = el('div', 'lp-box');
  const ta = el('textarea'); ta.rows = 1; ta.placeholder = 'Comment…'; const who = el('label', 'lp-who'); who.append(el('span', '', 'as ')); const nm = el('input'); nm.value = LP.name; nm.placeholder = 'your name'; nm.size = Math.max(4, LP.name.length || 9); who.append(nm);
  const send = el('button', 'lp-send'); send.type = 'button'; send.setAttribute('aria-label', 'send'); send.append(el('i', 'arr'));
  bx.append(ta, who, send); box.append(note, bx); LPEL.append(box);
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; bx.classList.toggle('open', ta.value.includes('\n') || ta.scrollHeight > 26); send.classList.toggle('ready', !!ta.value.trim()); };
  ta.oninput = grow; nm.oninput = () => { nm.size = Math.max(4, nm.value.length); nm.classList.remove('need'); pin.firstChild.textContent = (nm.value.trim() || '?').charAt(0).toUpperCase(); };
  const go = () => { const t = ta.value.trim(); if (!t) return; if (!nm.value.trim()) { nm.classList.add('need'); nm.focus(); return; } LP.name = nm.value.trim(); lpSend(a, t); };
  send.onclick = go; ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } else if (e.key === 'Escape') lpClose(); };
  LP.draft = { a, pin, box }; lpLayout(); if (text) { ta.value = text; grow(); } ta.focus(); return true;
}
function lpClose() { if (!LP.draft) return; LP.draft.pin.remove(); LP.draft.box.remove(); LP.draft = null; }
function lpSend(a, text) {
  const p = { id: lpId(), a, by: LP.name, at: nowStr(), state: 'open', msgs: [{ who: 'me', text, t: Date.now() }] };
  LP.pins.push(p); lpClose(); lpSave(); lpBar(); lpOpen(p.id); lpAsk(p);
}
// ---- the thread card: messages, then reopen / resolve / delete, the chips, a reply box ----
function lpOpen(id) {
  for (const p of LP.pins) if (p.card) { p.card.remove(); p.card = null; }
  LP.open = id; const p = LP.pins.find((x) => x.id === id); if (!p) { lpLayout(); return; }
  p.unread = false; const card = el('div', 'lp-card'); const bodyEl = el('div', 'lp-body'); card.append(el('div', 'lp-spot', 'on ' + anchorName(p.a)), bodyEl);
  const msgs = el('div', 'lp-msgs'); bodyEl.append(msgs);
  for (const m of p.msgs) { const mine = m.who === 'me', b = el('div', 'lp-msg' + (mine ? ' mine' : '')); if (!mine) { b.style.setProperty('--brand', '#d97757'); b.append(el('b', '', m.who)); }
    const tx = el('span', 'p', m.text); b.append(tx); b.append(el('span', 'stamp', hm(m.t) + (mine ? (p.msgs.some((x) => x.who !== 'me' && x.t > m.t) ? ' ✓✓' : ' ✓') : ''))); msgs.append(b); m.node = tx; }
  const last = p.msgs[p.msgs.length - 1];
  if (last.who === 'me' && !LP.busy.has(p.id)) msgs.append(el('div', 'lp-state', LP.sample ? 'sent' : 'sent · no agent listening here: ⋯ › Copy for agent, or labit wait in the real lab'));
  const row = el('div', 'lp-row'); const btn = (t, f, cls) => { const b = el('button', 'lp-btn' + (cls ? ' ' + cls : ''), t); b.type = 'button'; b.onclick = f; row.append(b); };
  if (p.state === 'done') btn('reopen', () => { p.state = 'open'; lpSave(); lpOpen(p.id); lpBar(); }); else btn('resolve', () => { p.state = 'done'; lpSave(); lpOpen(null); lpBar(); });
  btn('delete', () => { p.el && p.el.remove(); LP.pins = LP.pins.filter((x) => x !== p); lpSave(); lpOpen(null); lpBar(); }, 'del');
  bodyEl.append(row);
  // labit's default one-tap answers
  const quick = el('div', 'lp-quick'); for (const [t, say] of [['go', 'go'], ['more', 'more'], ['no', 'no']]) { const b = el('button', p.state === 'go' && t === 'go' ? 'on' : '', t); b.type = 'button'; b.onclick = () => lpReply(p, say); quick.append(b); }
  const foot = el('div', 'lp-foot'); const bx = el('div', 'lp-box'); const ta = el('textarea'); ta.rows = 1; ta.placeholder = 'Reply…'; const send = el('button', 'lp-send'); send.type = 'button'; send.append(el('i', 'arr')); bx.append(ta, send);
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; send.classList.toggle('ready', !!ta.value.trim()); };
  const go = () => { const t = ta.value.trim(); if (t) lpReply(p, t); }; send.onclick = go; ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); go(); } else if (e.key === 'Escape') lpOpen(null); };
  foot.append(quick, bx); card.append(foot); LPEL.append(card); p.card = card; p.live = msgs; lpLayout(); msgs.scrollTop = 1e9;
}
function lpReply(p, text) { p.msgs.push({ who: 'me', text, t: Date.now() }); if (text === 'go') p.state = 'go'; else if (text === 'no') p.state = 'done'; lpSave(); lpBar(); if (text === 'no') { lpOpen(null); return; } lpOpen(p.id); if (text !== 'go') lpAsk(p); }
// ---- Claude answers in the thread (when this page may ask Claude); it can read the code the map holds ----
const LPTOOLS = [
  { name: 'read_lines', description: 'Read lines of a file in the repo (1-based, at most 160 lines).', inputSchema: { type: 'object', properties: { path: { type: 'string' }, from: { type: 'number' }, to: { type: 'number' } }, required: ['path'] },
    execute: ({ path, from = 1, to }) => { const f = byPath.get(path); if (!f) throw new Error('no such file on the map'); const a = Math.max(1, from | 0), b = Math.min(f.L.length, (to | 0) || a + 120, a + 159); return f.L.slice(a - 1, b).map((l, i) => `${a + i}: ${l}`).join('\n'); } },
  { name: 'file_info', description: 'What a file is: its opening comment, size, part, top-level symbols with lines, imports, importers, tests, last change.', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    execute: ({ path }) => { const f = byPath.get(path); if (!f) throw new Error('no such file on the map'); return [...anchorFacts({ k: 'file', p: path }), 'symbols: ' + f.s.filter((s) => !s.t).slice(0, 60).map((s) => `${s.n}@${s.l + 1}`).join(', ')].join('\n'); } },
  { name: 'search', description: 'Find files whose path or top-level symbol names contain a word.', inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] },
    execute: ({ q }) => { const s = String(q).toLowerCase(); return files.filter((f) => f.p.toLowerCase().includes(s) || f.s.some((x) => x.n.toLowerCase().includes(s))).slice(0, 25).map((f) => `${f.p}${f.s.filter((x) => x.n.toLowerCase().includes(s)).slice(0, 3).map((x) => ` ${x.n}@${x.l + 1}`).join('')}`).join('\n') || 'nothing'; } },
  { name: 'css_rules', description: 'CSS rules that use a class name, with file:line.', inputSchema: { type: 'object', properties: { cls: { type: 'string' } }, required: ['cls'] },
    execute: ({ cls }) => CSSR.filter((r) => r.c.includes(String(cls).replace(/^\./, ''))).slice(0, 40).map((r) => `${r.f}:${r.l + 1} ${r.s}`).join('\n') || 'none' },
];
async function lpAsk(p) {
  const s = LP.sample; if (!s || LP.busy.has(p.id)) return;
  const intro = `You answer comments pinned on a zoomable map of the codebase of labit (${D.meta.repo}): a tool that lets people pin comments on their own web pages for a coding agent. The person may be new to code or an expert: answer in plain words first, short (under 120 words unless asked for more), then the exact files and lines. Their goal is usually to find parts that are redundant or slow and steer a coding agent there: when it fits, end with one line "Ask the agent: …" they can reply "go" to. Use the tools to read the code before you claim anything; say "guess" when you have not read it. No markdown headings.`;
  const ctxT = `The pin is on ${anchorName(p.a)}.\n${anchorFacts(p.a).join('\n')}`;
  const conv = p.msgs.map((m, i) => ({ role: m.who === 'me' ? 'user' : 'assistant', content: i === 0 ? `${intro}\n\n${ctxT}\n\nComment: ${m.text}` : m.text }));
  if (conv[conv.length - 1].role !== 'user') return;
  LP.busy.add(p.id); const m = { who: 'Claude', text: '…', t: Date.now() }; p.msgs.push(m); if (LP.open === p.id) lpOpen(p.id); lpLayout();
  try { const r = await s(conv, { tools: LPTOOLS, cache: false, onText: ({ text }) => { m.text = text; if (m.node) { m.node.textContent = text; if (p.live) p.live.scrollTop = 1e9; } } }); m.text = r.text || m.text; }
  catch (e) { if (e && e.code === 'not_granted') { LP.sample = null; lpBar(); } m.text = e && e.code === 'rate_limited' ? 'Too many questions at once; try again in a minute.' : e && e.code === 'not_granted' ? 'Claude can’t answer on this page. Copy it for your agent instead (⋯).' : 'Couldn’t answer: ' + ((e && e.message) || 'error'); if (e && e.text) m.text = e.text; }
  LP.busy.delete(p.id); if (LP.open !== p.id) p.unread = true; lpSave(); if (LP.open === p.id) lpOpen(p.id); lpLayout(); lpBar();
}
// ---- labit's bar: list, comment / use, ⋯, who is listening ----
const LB_ = document.getElementById('lbar');
function lpBar() {
  const open = LP.pins.filter((p) => p.state !== 'done').length, isNew = LP.pins.some((p) => p.unread);
  LB_.querySelector('.cnt').textContent = open; LB_.querySelector('.cnt').classList.toggle('zero', !open); LB_.querySelector('.cnt').classList.toggle('new', isNew);
  LB_.querySelectorAll('.mode button').forEach((b) => b.classList.toggle('on', b.dataset.m === LP.mode));
  const lis = LB_.querySelector('.listener'); lis.classList.toggle('idle', !LP.sample); lis.title = LP.sample ? 'Claude is listening: pins get an answer here' : 'Nobody listening here: ⋯ › Copy for agent, or run the map in your lab with labit wait';
  cv.classList.toggle('commenting', LP.mode === 'comment');
}
function lpMenu(show) {
  const m = document.getElementById('lmenu'); if (show === undefined) show = m.hidden; m.hidden = !show; if (!show) return;
  m.textContent = ''; const item = (t, k, f) => { const b = el('button', '', t); if (k) b.append(el('kbd', '', k)); b.type = 'button'; b.onclick = () => { lpMenu(false); f(); }; m.append(b); };
  item('Find…', '⌘K', () => openFind());
  item(wasteOn ? 'Hide waste' : 'Find waste', 'W', () => toggleWaste());
  item(insOn ? 'Hide insights' : 'Insights', 'H', () => { insOn = !insOn; bar(); if (!sel) overview(); dirty(); });
  item(CHG ? `Changed: ${CHGS[CHG].label}` : 'What changed', 'C', () => setChanged((CHG + 1) % CHGS.length));
  item(MODE === 'auto' ? 'Parts: written map' : 'Parts: found from code', 'A', () => setMode(MODE === 'auto' ? 'map' : 'auto'));
  m.append(el('div', 'held'));
  item('Copy for agent', '', async () => { const t = agentText(LP.pins); try { await navigator.clipboard.writeText(t); lpHint('Copied: paste it to your agent'); } catch (e) { lpHint('Couldn’t copy here'); } });
  item(LP.showDone ? 'Hide done pins' : 'Show done pins', 'E', () => { LP.showDone = !LP.showDone; lpLayout(); });
  item('Next pin', '⌥W', () => lpNext(1));
  item(GPU ? 'Draw without WebGPU' : 'Draw with WebGPU', 'G', () => setGPU(!GPU));
  const v = el('div', 'ver', `labit code map v17 · ${D.meta.sha} · ${GPU ? 'WebGPU' : 'canvas'}`); m.append(v);
}
function lpList(show) {
  const m = document.getElementById('llist'); if (show === undefined) show = m.hidden; m.hidden = !show; if (!show) return; m.textContent = ''; if (sel) pick(null); P.style.display = 'none';
  const tabs = el('div', 'lp-quick'); let tab = m.dataset.tab || 'open';
  for (const t of ['open', 'done']) { const n = LP.pins.filter((p) => (t === 'done') === (p.state === 'done')).length; const b = el('button', t === tab ? 'on' : '', `${t} ${n}`); b.type = 'button'; b.onclick = () => { m.dataset.tab = t; lpList(true); }; tabs.append(b); }
  m.append(tabs); const rows = LP.pins.filter((p) => (tab === 'done') === (p.state === 'done'));
  if (!rows.length) m.append(el('div', 'none', tab === 'open' ? '⌥ click anything on the map to pin a comment.' : 'Nothing done yet.'));
  for (const p of rows) { const r = el('button', 'row'); r.type = 'button'; const pin = el('i', 'mini', (p.by || '?').charAt(0).toUpperCase()); r.append(pin, el('span', 't', p.msgs[0].text), el('span', 'm', anchorName(p.a).replace(/^the /, ''))); r.onclick = () => { lpList(false); lpGo(p); }; m.append(r); }
}
function lpGo(p) { const b = anchorBox(p.a); if (!b) return; const n = anchorNode(p.a); fly(p.a.k === 'line' ? fit({ x: b.x - 40 * n.sc, y: b.y - 30 * n.sc, w: COLW * n.sc + 80 * n.sc, h: 60 * n.sc }, .8) : fit(n.kind === 'file' ? n : b, .8), 900); setTimeout(() => lpOpen(p.id), 920); }
function lpNext(d) { const list = LP.pins.filter((p) => LP.showDone || p.state !== 'done'); if (!list.length) return; const i = list.findIndex((p) => p.id === LP.open); lpGo(list[(i + d + list.length) % list.length]); }
let hintT = 0; function lpHint(t) { const h = document.getElementById('lhint'); h.textContent = t; h.hidden = false; clearTimeout(hintT); hintT = setTimeout(() => (h.hidden = true), 2600); }
LB_.querySelector('.more').onclick = (e) => { e.stopPropagation(); lpList(false); lpMenu(); };
LB_.querySelector('.list-btn').onclick = (e) => { e.stopPropagation(); lpMenu(false); lpList(); };
LB_.querySelectorAll('.mode button').forEach((b) => (b.onclick = () => { LP.mode = b.dataset.m; lpBar(); lpHint(LP.mode === 'comment' ? 'Tap anything to pin a comment' : 'Tap to pick, drag to move'); }));
addEventListener('pointerdown', (e) => { if (!e.target.closest('#lmenu,#llist,#lbar')) { lpMenu(false); lpList(false); } }, true);
addEventListener('keydown', (e) => { if (e.key === 'Alt') LP.alt = true; if (e.altKey && (e.code === 'KeyW')) { e.preventDefault(); lpNext(e.shiftKey ? -1 : 1); } });
addEventListener('keyup', (e) => { if (e.key === 'Alt') LP.alt = false; });
addEventListener('blur', () => (LP.alt = false));
// a tap that comments: ⌥ held, or the bar's comment pointer on
function lpTap(X, Y, alt) { if (!(alt || LP.mode === 'comment')) { if (LP.draft) { lpClose(); return true; } if (LP.open) { lpOpen(null); return true; } return false; } return lpStart(X, Y); }
lpBar();
setTimeout(() => lpHint(matchMedia('(hover: hover)').matches ? '⌥ click to comment · ⌘K to find · ⋯ for the rest' : 'Pinch to zoom · ⋯ for the rest'), 600);
(async () => { try { if (!window.claude || !window.claude.use) return; const s = await window.claude.use('sample'); if (s) { LP.sample = s; lpBar(); } } catch (e) { } })();

addEventListener('resize', resize); resize(); cam = fit(PROJ, .92); dirty();
DARKQ.addEventListener('change', () => { theme(); mini.clear(); gpuReload(); dirty(); });
if (!/[?&]canvas\b/.test(location.search) && !location.hash.includes('canvas')) gpuStart(); else { wantGPU = false; mode(); }
bar();
window.__map = { get CT() { return CT; }, projT, FIND, toggleWaste, askAt, DSCOV, DSI, LP, lpStart, lpSend, agentText, anchorAt, lpOpen, get rows() { return rows; }, gpuN: () => GPU && GPU.n, setMode, setChanged, setRoute, findPath, INS, affected, get route() { return route; }, get mode() { return MODE; }, setIns: (v) => { insOn = v; bar(); overview(); dirty(); }, edges, gpu: () => !!GPU, gpuWhy: () => gpuWhy, setGPU, files, get comps() { return comps; }, get groups() { return groups; }, get actors() { return actors; }, get links() { return links; }, byPath, lineAt, boxOf, fit, fly, pick, stage, get cam() { return cam; }, set cam(c) { cam = c; dirty(); } };
}
</script></body></html>
