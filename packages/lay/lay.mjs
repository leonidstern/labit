// lay: a short layout language for mockups (Leo, 11 Dec: "try short layout language"). One line a thing, children indented
// two spaces; it is laid out like flex and written out twice: as shapes (one SVG of rect / circle / text, which the board
// draws itself on the GPU) and as HTML + CSS (flex, the same tokens).
//   node lay.mjs <file.lay> [out dir]      → <name>.html (shapes) and <name>.web.html (HTML + CSS)
// See README.md for the words.
import fs from 'node:fs';
import path from 'node:path';

// ── colours: a theme is a file of var lines (theme=cooking), as any file's own var lines: one way to name a colour, a CSS
// custom property, dark and light. Themes are the project's, not lay's (Leo 12 Dec: "no theme no font files, it must be
// independent from projects"): its themes/ folder, the nearest one up from the .lay file. A screen with no theme= takes
// that folder's default.lay when there is one, else nothing (the system's font, the file's own colours).
// A theme's font measures (measure.mjs) are beside it: themes/<name>.fonts.json.
const THEMEDIRS = new Map();
export const themesDir = (from = BASE || process.cwd()) => {
  if (!THEMEDIRS.has(from)) {
    let d = path.resolve(from), found = null;
    for (;;) { if (fs.existsSync(path.join(d, 'themes'))) { found = path.join(d, 'themes'); break; } const up = path.dirname(d); if (up === d) break; d = up; }
    THEMEDIRS.set(from, found);
  }
  return THEMEDIRS.get(from);
};
// the project: the folder that holds themes/, else the .lay file's own (its art/ is the art a page read copied)
export const projectDir = () => { const t = themesDir(); return t ? path.dirname(t) : path.resolve(BASE || process.cwd()); };
const NONE = { name: '', icons: null, type: [], space: undefined, vars: {}, font: 'system-ui, -apple-system, sans-serif' };
// style name 14 dim / .name = h=28 r=full …: a text style, a bundle of any options; a theme's, then a file's own over them
const namedOf = (nodes, kind) => Object.fromEntries(nodes.filter((q) => q.kind === kind).map((q) => [q.name, q]));
const varsOf = (nodes) => Object.fromEntries(nodes.filter((q) => q.kind === 'var').map((v) => { const [k, a, b, ...more] = v.args.map((x) => String(x?.s ?? x)); if (more.length) throw new Error(`var ${k}: a dark and a light value, no more (${more.join(' ')} left over): another look is another theme file`); return [k, [a, b ?? a]]; }));
const THEMES = {};
const themeOf = (name) => {
  const dir = themesDir();
  if (name == null) { if (!dir || !fs.existsSync(path.join(dir, 'default.lay'))) return NONE; name = 'default'; }
  const f = dir && path.join(dir, `${name}.lay`);
  if (!f || !fs.existsSync(f)) throw new Error(`no theme "${name}": ${dir ? `the project's themes (${dir}) are ${fs.readdirSync(dir).filter((q) => q.endsWith('.lay')).map((q) => q.replace('.lay', '')).join(', ')}` : 'no themes/ folder in or above this file\'s'}`);
  const key = f;
  if (THEMES[key]) return THEMES[key];
  const all = parse(fs.readFileSync(f, 'utf8'));
  const nn = (k) => nums(all.find((q) => q.kind === k) || { args: [] });
  const ic = strs(all.find((q) => q.kind === 'icons') || { args: [] })[0];
  return (THEMES[key] = { name, dir, icons: ic ? JSON.parse(fs.readFileSync(path.join(dir, ic), 'utf8')) : null, type: nn('type'), space: nn('space')[0], vars: varsOf(all), styles: namedOf(all, 'style'), bundles: namedOf(all, 'bundle'), font: strs(all.find((q) => q.kind === 'font') || { args: [] })[0] || 'system-ui, -apple-system, sans-serif' });
};
let T = {};
let VARS = { dark: {}, light: {} }; // (the colours a screen used, by name, in each mode: written as :root custom properties)
let OWN = {}; // (var lines: a file's own names, [dark, light])
let FONT = '';
let S = {};
let ICONS_OWN = null; // (a file's `icons <theme>` line: that theme's pack, whatever theme its screens use)
let OWN_STYLES = {}, OWN_BUNDLES = {};
const useTheme = (name) => { S = { ...themeOf(name) }; S.styles = { ...S.styles, ...OWN_STYLES }; S.bundles = { ...S.bundles, ...OWN_BUNDLES }; const all = { ...S.vars, ...OWN }; T = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v[0]])); S.L = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v[1]])); FONT = S.font; S.icons = ICONS_OWN || S.icons; };
// a colour by name: var(--name), its two values kept for the page's :root (the board reads them from data-vars)
const col = (v) => {
  const a = typeof v === 'string' && /^(.+)\/(\d{1,3})$/.exec(v);
  if (a) return seeThrough(a[1], +a[2]);
  if (v == null || T[v] == null) return v;
  VARS.dark[v] = T[v];
  VARS.light[v] = S.L?.[v] ?? T[v];
  return `var(--${v})`;
};
// bg=mint/15: mint at 15%. A hex gets its alpha (#3ddc84/15 is #3ddc8426, as written by hand); a name a colour of its own,
// mint-a15, in each mode (so it still follows dark and light, and the board reads it as any other)
const withAlpha = (c, pct) => {
  let m;
  if ((m = /^#([0-9a-f]{3})$/i.exec(c))) c = '#' + [...m[1]].map((x) => x + x).join('');
  if ((m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c))) return `#${m[1]}${Math.round(((m[2] ? parseInt(m[2], 16) : 255) * pct) / 100).toString(16).padStart(2, '0')}`;
  if ((m = /^rgba?\(([^,]+),([^,]+),([^,)]+)(?:,([^)]+))?\)$/.exec(c.replace(/\s/g, '')))) return `rgba(${m[1]},${m[2]},${m[3]},${+((m[4] == null ? 1 : +m[4]) * pct / 100).toFixed(4)})`;
  throw new Error(`"${c}/${pct}": see-through is for #hex, rgb() and named colours`);
};
const seeThrough = (c, pct) => {
  if (pct > 100) throw new Error(`"${c}/${pct}": a percent, 0 to 100`);
  if (T[c] == null) return withAlpha(c, pct);
  const k = `${c}-a${pct}`;
  VARS.dark[k] = withAlpha(T[c], pct);
  VARS.light[k] = withAlpha(S.L?.[c] ?? T[c], pct);
  return `var(--${k})`;
};
const isColour = (w) => typeof w === 'string' && (T[w] != null || /^#|^rgb/.test(w) || (/^(.+)\/(\d{1,3})$/.test(w) && (T[w.split('/')[0]] != null || /^#/.test(w))));
// ── tokens from formulas (Leo, 12 Dec: "what else can be driven by math"): sizes from a type scale, gaps from a space
// scale, colour ramps in OKLCH, corners from their parent, shadows from a height, sizes that grow with the screen
// type: text "…" t2 = base × ratio² (a theme's "type 14 1.2"); t0 the body, t-1 smaller
const typeOf = (step) => { const [base = 14, ratio = 1.2] = S.type || []; return Math.round(base * ratio ** step); };
// space: gap=s3 = 3 × the step (a theme's "space 4"): every gap and padding on one scale
const SPACE_KEYS = ['gap', 'gapy', 'p', 'px', 'py', 'pt', 'pb', 'pl', 'pr'];
// fluid: 16..24 = 16 on a phone (375 wide), 24 on a desktop (1280), in between on a line: the page's clamp()
let SW = 480;
const FLUID = [375, 1280];
const fluid = (a, b, w = SW) => +(a + (b - a) * Math.min(1, Math.max(0, (w - FLUID[0]) / (FLUID[1] - FLUID[0])))).toFixed(2);
const clampCss = ([a, b]) => `clamp(${Math.min(a, b)}px, calc(${a}px + ${b - a} * (100vw - ${FLUID[0]}px) / ${FLUID[1] - FLUID[0]}), ${Math.max(a, b)}px)`;
const tune = (n) => {
  const o = n.opt;
  if (!o) return;
  for (const k of SPACE_KEYS) {
    const v = String(o[k] ?? '');
    let m;
    if ((m = /^s(\d+(?:\.5)?)$/.exec(v))) o[k] = (S.space || 4) * +m[1];
    else if ((m = /^(-?[\d.]+)\.\.(-?[\d.]+)$/.exec(v))) { (n.fl ??= {})[k] = [+m[1], +m[2]]; o[k] = fluid(+m[1], +m[2]); }
  }
  // lift=1…5: a shadow from a height, as light from above casts it: further, softer, a little darker each step
  if (o.lift) { const h = Math.max(0, Math.min(5, +o.lift)); o.shadow = `0,${[0, 1, 2, 4, 8, 12][Math.round(h)]},${[0, 3, 6, 12, 20, 28][Math.round(h)]},#000000${Math.round((0.1 + 0.04 * h) * 255).toString(16).padStart(2, '0')}`; delete o.lift; }
};
// corners: r=auto inside a box = its radius less its padding (concentric: the gap between them the same all round)
const concentric = (n, parent) => {
  if (n.opt?.r === 'auto') {
    const pr = parent ? +String(parent.opt?.r ?? 0).split(',')[0] || 0 : 0, pp = parent ? pad(parent.opt || {}) : { l: 0, r: 0, t: 0, b: 0 };
    n.opt.r = Math.max(0, Math.round(pr - Math.min(pp.l, pp.r, pp.t, pp.b)));
  }
  for (const k of n.kids || []) concentric(k, n);
};
// colour: ramp name #hex → name-1…name-9 (light to dark, the other way round in dark mode), name, name-hover, name-press,
// name-tint and on-name (white or near black, whichever reads better on it): each at an even lightness in OKLCH
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const toOklch = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * q, A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * q, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * q;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
};
const fromOklch = (L, C, H) => {
  for (let c = C; ; c *= 0.95) { // (out of sRGB: less chroma, the same lightness and hue)
    const A = c * Math.cos(H), B = c * Math.sin(H);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, q = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * q, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * q, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * q];
    if (rgb.every((v) => v >= -0.001 && v <= 1.001) || c < 0.001) return '#' + rgb.map((v) => Math.round(gam(Math.min(1, Math.max(0, v))) * 255).toString(16).padStart(2, '0')).join('');
  }
};
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const rampOf = (name, hex) => {
  const [L, C, H] = toOklch(hex);
  const out = {};
  const LS = [0.97, 0.93, 0.86, 0.77, 0.67, 0.57, 0.47, 0.37, 0.27];
  const bell = (l) => C * Math.min(1, 0.25 + 2.2 * Math.min(l - 0.2, 1 - l)); // (less colour near white and black)
  LS.forEach((l, i) => { out[`${name}-${i + 1}`] = [fromOklch(LS[8 - i], bell(LS[8 - i]), H), fromOklch(l, bell(l), H)]; });
  const lightL = Math.min(L, 0.58); // (light mode: no lighter than reads on white)
  out[name] = [hex, fromOklch(lightL, C, H)];
  out[`${name}-hover`] = [fromOklch(L + 0.05, C, H), fromOklch(lightL - 0.05, C, H)];
  out[`${name}-press`] = [fromOklch(L - 0.06, C, H), fromOklch(lightL - 0.1, C, H)];
  out[`${name}-tint`] = [fromOklch(0.27, C * 0.35, H), fromOklch(0.95, C * 0.25, H)];
  const on = (bg) => (contrast(bg, '#ffffff') >= contrast(bg, '#111111') ? '#ffffff' : '#111111');
  out[`on-${name}`] = [on(out[name][0]), on(out[name][1])];
  return out;
};
// greys as opacity: alpha name [#dark #light] → name-1…name-9, white over a dark page and black over a light one, in
// even steps of how light they look (opacity squared, as the eye sees it), so one grey works over any background
const ALPHA = [0.03, 0.06, 0.1, 0.15, 0.22, 0.32, 0.46, 0.64, 0.86];
const alphaOf = (name, dark = '#ffffff', light = '#000000') => {
  const rgba = (hex, a) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',')},${a})`;
  return Object.fromEntries(ALPHA.map((a, i) => [`${name}-${i + 1}`, [rgba(dark, a), rgba(light, Math.min(1, a * 0.9))]]));
};
const cssVars = () => `:root{${[...Object.entries(VARS.dark).map(([k, v]) => `--${k}:${v}`)].join(';')}}@media (prefers-color-scheme: light){:root{${Object.entries(VARS.light).map(([k, v]) => `--${k}:${v}`).join(';')}}}`;

// ── parse: "kind arg arg key=value", children by indent
// "box … > icon search 20": what follows " > " is the line's one child (and so on, a > b > c), outside quotes and braces
const chain = (raw) => {
  const t = raw.trim();
  if (!t || t.startsWith('//') || t.startsWith('- ')) return [raw];
  const ind = raw.length - raw.trimStart().length, parts = [];
  let q = false, br = 0, from = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '"') q = !q;
    else if (!q && c === '{') br++;
    else if (!q && c === '}') br = Math.max(0, br - 1);
    else if (!q && !br && c === '>' && t[i - 1] === ' ' && t[i + 1] === ' ') { parts.push(t.slice(from, i).trim()); from = i + 1; }
  }
  parts.push(t.slice(from).trim());
  return parts.map((p, i) => ' '.repeat(ind + 2 * i) + p);
};
// a token onto a node: "quoted" an argument, k=v an option, WxH its size (a screen's two numbers), else a word
const SIZE = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/;
const addTok = (n, t) => {
  let m;
  if (typeof t === 'object') n.args.push(t);
  else if (/^[\w-]+=/.test(t)) {
    const [k, ...vv] = t.split('='), v = vv.join('=');
    n.opt[k] = isNaN(+v) || v === "" ? v : +v;
  } else if ((m = SIZE.exec(t)) && n.kind !== 'text') {
    if (n.kind === 'screen') n.args.push(+m[1], +m[2]);
    else { n.opt.w ??= +m[1]; n.opt.h ??= +m[2]; }
  } else n.args.push(isNaN(+t) || t === "" ? t : +t);
};
const toksOf = (line) => [...line.matchAll(/([\w-]+="[^"]*")|"([^"]*)"|(\S+)/g)].map((m) => (m[1] !== undefined ? m[1].replace('="', '=').slice(0, -1) : m[2] !== undefined ? { s: m[2] } : m[3])); // (k="a b": a value with spaces)
const parse = (src, from) => { // (from: an included part's path, kept on its nodes with their line: a box says where it was written)
  const root = { kind: 'root', kids: [], args: [], opt: {} };
  const stack = [{ n: root, ind: -1 }];
  for (let [raw, line] of src.split('\n').flatMap((l, i) => chain(l).map((r) => [r, i + 1]))) {
    if (/^\s*"/.test(raw)) raw = raw.replace(/^(\s*)/, '$1text '); // ("Tokens" title: a text line)
    const bm = /^(\s*)\.([\w-]+)\s*=\s*(.*)$/.exec(raw); // (.chip = h=28 …: a bundle of options)
    if (bm) { root.kids.push({ kind: 'bundle', name: bm[2], toks: toksOf(bm[3]), args: [], opt: {}, kids: [], line, from }); continue; }
    if (!raw.trim() || raw.trim().startsWith('//')) continue;
    const ind = raw.length - raw.trimStart().length;
    const text = raw.trim();
    // "- a | b | c": a row of data (a list's item), its cells by |
    if (text.startsWith('- ')) {
      while (stack.at(-1).ind >= ind) stack.pop();
      const n = { kind: '-', cells: text.slice(2).split('|').map((c) => c.trim()), args: [], opt: {}, kids: [], line, from };
      stack.at(-1).n.kids.push(n);
      stack.push({ n, ind });
      continue;
    }
    const toks = toksOf(text);
    const n = { kind: toks.shift(), args: [], opt: {}, kids: [], rest: text.replace(/^\S+\s*/, ''), line, from };
    if (n.kind === 'style') { n.name = String(toks.shift() ?? ''); n.toks = toks; } // (style label 14 dim: a text's look by name)
    for (const t of toks) addTok(n, t);
    while (stack.at(-1).ind >= ind) stack.pop();
    stack.at(-1).n.kids.push(n);
    stack.push({ n, ind });
  }
  return root.kids;
};
const strs = (n) => n.args.filter((a) => typeof a === 'object').map((a) => a.s);
const nums = (n) => n.args.filter((a) => typeof a === 'number');
const words = (n) => n.args.filter((a) => typeof a === 'string');
const has = (n, w) => words(n).includes(w);
const colourOf = (n, d) => col(words(n).find(isColour) ?? n.opt.c ?? d);

// ── parts: a word that stands for a few nodes
const N = (kind, opt = {}, kids = [], extra = {}) => ({ kind, args: [], opt, kids, made: true, ...extra }); // (made: already a part's own, not a line to read)
const text = (s, size = 15, weight = 400, c = 'fg', align) => N('text', {}, [], { s, size, weight, c: col(c), align });
// ── components (Leo 11 Dec: "do those"): def name prop=default…, its look by its props ($prop), variants by "set prop=value
// what=…" lines; then a line of its name, props as options: "card title="BTC" state=hover". As a web component with props.
// On the board a component's shapes are kept once and drawn at each place it is put (an SVG <symbol> and <use>s).
let DEFS = {};
const subst = (v, props) => {
  if (typeof v !== 'string') return v;
  const whole = /^\$([\w-]+)$/.exec(v);
  if (whole && props[whole[1]] !== undefined) return props[whole[1]];
  return v.replace(/\$([\w-]+)/g, (m, k) => (props[k] !== undefined ? String(props[k]) : m));
};
// each "file.json" [limit=N]: its lines once per item of the list in that file (beside the .lay), each item's keys as
// $key in them (and $i, from 1), as a map over data in JSX
let BASE = '.';
const copyWith = (q, props) => ({ ...q, args: q.args.map((a) => (typeof a === 'object' ? { s: String(subst(a.s, props)) } : subst(a, props))), opt: Object.fromEntries(Object.entries(q.opt).map(([k, v]) => [k, subst(v, props)]).filter(([, v]) => v !== '' && v !== 'none')), kids: q.kids.map((k) => copyWith(k, props)) });
const eachOf = (n) => {
  const file = strs(n)[0] || words(n)[0];
  let list = listOf(file);
  if (n.opt.limit) list = list.slice(0, +n.opt.limit);
  return list.flatMap((item, i) => n.kids.map((k) => copyWith(k, { i: i + 1, ...(typeof item === 'object' && item ? item : { value: item }) })));
};
// for t in tokens [limit=N]: each over tokens.json, $t.name in it is the item's name ($t alone: the item)
const forOf = (n) => {
  const [v, , file] = words(n).length >= 3 ? words(n) : [words(n)[0], 'in', strs(n)[0]];
  if (!v || !file) throw new Error('for: "for t in tokens" (tokens.json beside the .lay)');
  const ren = (x) => (typeof x === 'string' ? x.replace(new RegExp(`\\$${v}\\.`, 'g'), '$').replace(new RegExp(`\\$${v}\\b`, 'g'), '$value') : x);
  const deep = (q) => ({ ...q, args: q.args.map((a) => (typeof a === 'object' ? { s: ren(a.s) } : ren(a))), opt: Object.fromEntries(Object.entries(q.opt).map(([k, x]) => [k, ren(x)])), kids: (q.kids || []).map(deep) });
  return eachOf({ ...n, args: [{ s: /\.json$/.test(file) ? file : `${file}.json` }], kids: n.kids.map(deep) });
};
const spread = (kids) => kids.flatMap((k) => (k.kind === 'each' ? spread(eachOf(k)) : k.kind === 'for' ? spread(forOf(k)) : [k]));
// cases <component> [prop prop…] [cols=N] ["file.json"]: the component in every state, a grid of them, each under its props
// (CAD's configuration table: one part, a row of values each). By props: every mix of the values its set lines name;
// none: one for each set line; a JSON file: one for each item, its keys as props
const listOf = (file) => {
  let list;
  DEPS.add(path.resolve(BASE, file));
  try { list = JSON.parse(fs.readFileSync(path.resolve(BASE, file), 'utf8')); } catch (e) { throw new Error(`"${file}": ${e.code === 'ENOENT' ? 'no such file beside the .lay' : 'not JSON'}`); }
  return Array.isArray(list) ? list : Object.values(list).find(Array.isArray) || [];
};
const casesOf = (n) => {
  n.made = true; // (its own options are the cases', not the grid's)
  const name = words(n)[0], def = DEFS[name];
  if (!def) throw new Error(`cases ${name ?? ''}: no component "${name ?? ''}" (def ${name ?? 'name'} … above)`);
  const sets = def.kids.filter((k) => k.kind === 'set').map((k) => Object.entries(k.opt)[0]);
  const axes = words(n).slice(1);
  for (const a of axes) if (!(a in def.opt)) throw new Error(`cases ${name}: no prop "${a}" (it has ${Object.keys(def.opt).join(', ')})`);
  const valuesOf = (a) => [...new Set([String(def.opt[a]), ...sets.filter(([k]) => k === a).map(([, v]) => String(v))])];
  let rows = strs(n)[0] ? listOf(strs(n)[0])
    : axes.length ? axes.reduce((acc, a) => acc.flatMap((r) => valuesOf(a).map((v) => ({ ...r, [a]: v }))), [{}])
    : [{}, ...sets.map(([k, v]) => ({ [k]: v }))];
  const fixed = Object.fromEntries(Object.entries(n.opt).filter(([k]) => k in def.opt)); // (props every case has: label="Buy")
  const cols = +n.opt.cols || (axes.length > 1 ? valuesOf(axes.at(-1)).length : Math.min(4, rows.length));
  const tag = (r) => r.case ?? (Object.entries(r).map(([k, v]) => `${k}=${v}`).join(' ') || 'default'); // (a file's item: its case= as its name)
  return { kind: 'grid', args: [], opt: { cols, gap: n.opt.gap ?? 16, gapy: n.opt.gapy ?? 20 }, kids: rows.map((r) => ({
    kind: 'col', args: [], opt: { gap: 6, align: 'start' }, kids: [
      { kind: 'text', args: [{ s: tag(r) }, 11], opt: { c: 'dim' }, kids: [] },
      { kind: name, args: [], opt: Object.fromEntries(Object.entries({ ...fixed, ...r, case: undefined }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, isNaN(+v) || v === '' ? v : +v])), kids: [] },
    ] })) };
};
// (inside a component, if and match read its props: if on (set and not 0, false, no, off), if !on, if size=lg; match size
// with an arm a value, _ any other. The same words as a screen's states, which read its state)
const truthy = (v) => v !== undefined && v !== null && !['', '0', 'false', 'no', 'off'].includes(String(v));
const byProps = (nodes, props, name) => {
  const out = [];
  let last = null;
  const test = (q) => {
    const [ek, ev] = Object.entries(q.opt || {})[0] ?? [];
    if (ek !== undefined) { if (!(ek in props)) throw new Error(`if ${ek}=${ev} in ${name}: no prop ${ek} (its props: ${Object.keys(props).join(', ')})`); return String(props[ek]) === String(ev); }
    const w = String(words(q)[0] ?? ''), k = w.replace(/^!/, '');
    if (!k) throw new Error(`if in ${name}: a prop to test (if on, if !on, if size=lg)`);
    if (!(k in props)) throw new Error(`if ${w} in ${name}: no prop ${k} (its props: ${Object.keys(props).join(', ')})`);
    return w.startsWith('!') ? !truthy(props[k]) : truthy(props[k]);
  };
  for (const q of nodes) {
    if (q.kind === 'if') { last = test(q); if (last) out.push(...byProps(q.kids, props, name)); continue; }
    if (q.kind === 'else') { if (last === null) throw new Error(`else in ${name}: after an if`); if (!last) out.push(...byProps(q.kids, props, name)); last = null; continue; }
    last = null;
    if (q.kind === 'match') {
      const k = String(words(q)[0] ?? '');
      if (!(k in props)) throw new Error(`match ${k} in ${name}: no prop ${k} (its props: ${Object.keys(props).join(', ')})`);
      const arm = q.kids.find((a) => a.kind === String(props[k])) || q.kids.find((a) => a.kind === '_');
      if (arm) out.push(...byProps(arm.kids, props, name));
      continue;
    }
    out.push({ ...q, kids: byProps(q.kids || [], props, name) });
  }
  return out;
};
const instance = (n, def) => {
  const props = { ...def.opt };
  for (const [k, v] of Object.entries(n.opt)) if (k in def.opt) props[k] = v;
  for (const st of def.kids.filter((k) => k.kind === 'set')) { // (set state=hover bg=raise: when state is hover, bg is raise)
    const [[ck, cv], ...rest] = Object.entries(st.opt);
    if (String(props[ck]) === String(cv)) for (const [k, v] of rest) if (!(k in n.opt) || !(k in def.opt)) props[k] = v;
  }
  for (const [k, v] of Object.entries(n.opt)) if (k in def.opt) props[k] = v; // (what the line says wins over a variant's)
  const copy = (q) => copyWith(q, props);
  const body = byProps(def.kids.filter((k) => k.kind !== 'set'), props, def.name).map(copy);
  let filled = false;
  const fill = (q) => ({ ...q, kids: (q.kids || []).flatMap((k) => (k.kind === 'slot' ? ((filled = true), n.kids) : [fill(k)])) });
  const body1 = n.kids?.length ? fill({ kids: body }).kids : body.map((q) => fill(q)).map((q) => ({ ...q, kids: q.kids.filter((k) => k.kind !== 'slot') }));
  if (n.kids?.length && !filled) throw new Error(`${def.name}: the lines under it have nowhere to go (its def has no slot line: put "slot" where they go)`);
  const root = body1.length === 1 ? body1[0] : { kind: 'col', args: [], opt: {}, kids: body1 };
  for (const k of Object.keys(n.opt)) if (k in def.opt) delete n.opt[k]; // (the rest: as on any box, grow= w=…)
  for (const k of Object.keys(n.opt)) if (TEXT_ONLY.includes(k) && BOXES.includes(root.kind)) throw new Error(`${def.name} ${k}=: not one of its props (${Object.keys(def.opt).join(', ') || 'none'}), and its root is a ${root.kind}, where ${k}= does nothing`);
  n.kids = [];
  root.comp = def.name;
  return root;
};
// parts from lay/parts/*.mjs: each file exports default { <word>: (n, ctx) => node }, ctx = the helpers below
const PARTS = {};
const ctx = () => ({ N, text, col, T, S, has, strs, nums, words, colourOf, expand, CW, FONT, widthOf, icons: S.icons, dir: projectDir() });
const partsDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'parts');
if (fs.existsSync(partsDir)) for (const f of fs.readdirSync(partsDir).filter((f) => f.endsWith('.mjs')).sort()) Object.assign(PARTS, (await import(path.join(partsDir, f) + `?t=${fs.statSync(path.join(partsDir, f)).mtimeMs}`)).default);
const expand = (n) => {
  if (n.made) return n;
  // (Sketch's own, trimmed: pages hardly use them, so they only slow an agent down. Leo, 12 Dec: "trim those")
  for (const [k, why] of TRIMMED) if (n.opt?.[k] !== undefined) throw new Error(`no ${k}= in lay: ${why}`);
  if (n.opt?.grad && !/^linear,/.test(String(n.opt.grad))) throw new Error('only grad=linear,<deg>,<colour>,<colour>… in lay: no radial or conic');
  if (n.kind === 'cases') return casesOf(n);
  if (DEFS[n.kind]) return instance(n, DEFS[n.kind]);
  if (PARTS[n.kind]) return PARTS[n.kind](n, ctx());
  // line: a 1 px divider across its parent (bg= its colour, line by default); circle: a round dot of w= (as dot)
  if (n.kind === 'line') return build({ ...n, kind: 'box', opt: { h: 1, w: 'fill', bg: 'line', ...n.opt } });
  if (n.kind === 'circle') return build({ ...n, kind: 'dot', opt: { h: n.opt?.w, ...n.opt } });
  const s = strs(n);
  const k = n.kind;
  // (no built-in pieces: a screen is read from a page, then edited; row, col, box, text and the parts in parts/ are all)
  if (!['row', 'col', 'box', 'screen', 'spacer', 'text', 'line', 'circle', 'dot', 'draw', 'path', 'root', 'grid'].includes(k)) throw new Error(`no "${k}" in lay: use row, col, grid, box, text, spacer, or a part (${Object.keys(PARTS).join(', ')})`);
  // path "M… C…" w= h= stroke= sw= fill=: a free shape (a curve, an arrow) in a w × h area, in its own px
  if (k === 'path') { // (as an icon is: its own viewBox, so the board draws it whole and sharp)
    const [w, h] = [+n.opt.w || 100, +n.opt.h || 40], stroke = n.opt.stroke ?? (n.opt.fill ? undefined : 'fg');
    return N('draw', { w, h }, [], { shapes: [{ t: 'svg', x: 0, y: 0, w, h, vb: [0, 0, w, h], color: col(stroke || n.opt.fill), paths: [{ d: s[0] || '', fill: n.opt.fill ? col(n.opt.fill) : 'none', stroke: stroke && col(stroke), sw: +n.opt.sw || 1.5, cap: 'round', join: 'round', op: n.opt.op, rule: n.opt.rule }] }] });
  }
  if (k === 'text') {
    const tw = words(n).find((w) => /^t-?\d+$/.test(w)), fw = /^(-?[\d.]+)\.\.(-?[\d.]+)$/.exec(words(n).find((w) => /\.\./.test(w)) || '');
    const size = tw ? typeOf(+tw.slice(1)) : fw ? fluid(+fw[1], +fw[2]) : nums(n)[0] ?? 15; // (t2: a step of the type scale; 14..20: fluid)
    const t = text(s[0], size, (tw || fw ? nums(n)[0] : nums(n)[1]) ?? 400, n.opt.c || words(n).find(isColour) || 'fg', has(n, 'end') ? 'end' : has(n, 'center') ? 'center' : undefined);
    if (fw) t.fl = [+fw[1], +fw[2]];
    if (n.opt.w) t.w = +n.opt.w; // (a measured width, from a real page: no guess)
    if (has(n, 'wrap')) { t.wrap = +n.opt.w || 280; t.lh = +n.opt.lh || Math.round(t.size * 1.4); } // (wrap: lines of that width; **bold**, {colour|words})
    if (t.wrap && n.opt.lines) t.lines = +n.opt.lines; // (lines=N: no more, the last cut with "…": CSS line-clamp)
    if (has(n, 'ellipsis') && n.opt.w) t.ell = true; // (ellipsis: one line no wider than w=, cut with "…": CSS text-overflow)
    return t;
  }
  return n;
};
// a node's words that stand for more, before it is built: .chip (a bundle: its options, the line's own win), a text's style
// name (style label 14 dim), center (a box or row: in the middle both ways; a column: across), between (a row: its children
// pushed apart, a spacer between each, as flex's space-between)
const unbundle = (n, table, pick) => {
  for (let depth = 0; depth < 8; depth++) {
    const i = n.args.findIndex((a) => typeof a === 'string' && pick(a) && table[pick(a)]);
    if (i < 0) return;
    const b = table[pick(n.args[i])], m = { kind: n.kind, args: [], opt: {}, kids: [] };
    for (const t of b.toks) addTok(m, t);
    n.args.splice(i, 1, ...m.args);
    n.opt = { ...m.opt, ...n.opt };
  }
  throw new Error(`${n.kind}: a bundle or style that names itself`);
};
const sugar = (n) => {
  if (n.made || !n.args) return n;
  n = { ...n, args: [...n.args], opt: { ...n.opt } }; // (its own copy: a screen drawn in each state builds the same lines again)
  if (S.bundles && Object.keys(S.bundles).length) unbundle(n, S.bundles, (a) => (a.startsWith('.') ? a.slice(1) : null));
  if (n.kind === 'text' && S.styles && Object.keys(S.styles).length) unbundle(n, S.styles, (a) => a);
  if (['box', 'row', 'col'].includes(n.kind)) {
    if (has(n, 'center')) { if (n.kind === 'col') n.opt.align ??= 'center'; else n.opt.justify ??= 'center'; }
    if (n.kind !== 'col' && has(n, 'between')) {
      const ks = spread(n.kids || []);
      n.kids = ks.flatMap((k, i) => (i && !k.opt?.at && ks.slice(0, i).some((q) => !q.opt?.at) ? [{ kind: 'spacer', args: [], opt: {}, kids: [] }, k] : [k]));
    }
  }
  return n;
};
// ── the schema: every option lay knows, and what its value is (lay's own, the same in any project; a component's props are
// its def line's). An option lay doesn't know is an error that says the nearest one, as is a number that isn't one.
const NUM = 'number', SZ = 'size', COLOUR = 'colour', WORD = 'word', ANY = 'any';
// as=: what a box is, for screen readers and keys (Base UI's roles): the HTML twin says it, the layout is the same
export const ROLES = { button: 'role="button" tabindex="0"', link: 'role="link" tabindex="0"', input: 'role="textbox" tabindex="0"', checkbox: 'role="checkbox" tabindex="0"', switch: 'role="switch" tabindex="0"', tab: 'role="tab" tabindex="0"', tabs: 'role="tablist"', dialog: 'role="dialog" aria-modal="true"', menu: 'role="menu"', item: 'role="menuitem" tabindex="0"', list: 'role="list"', row: 'role="listitem"' };
// is=: the state a box is shown in, by Base UI's names (its data-* attributes): is=checked, is=pressed,disabled. The HTML
// twin writes data-checked …; how it looks is still the box's own options
export const STATES = ['open', 'closed', 'pressed', 'checked', 'unchecked', 'indeterminate', 'disabled', 'readonly', 'required', 'highlighted', 'selected', 'active', 'valid', 'invalid', 'filled', 'focused', 'placeholder', 'popup-open'];
export const SCHEMA = {
  kinds: ['screen', 'row', 'col', 'grid', 'box', 'text', 'spacer', 'line', 'circle', 'dot', 'path'],
  options: {
    as: WORD, is: ANY,
    w: SZ, h: SZ, grow: NUM, hug: NUM, fill: ANY, ratio: ANY, at: ANY, z: NUM,
    gap: NUM, gapy: NUM, p: NUM, px: NUM, py: NUM, pt: NUM, pb: NUM, pl: NUM, pr: NUM,
    align: WORD, justify: WORD, cols: ANY, wrap: ANY, // (cols=3, or its widths: cols=2:1)
    bg: COLOUR, grad: ANY, c: COLOUR, line: COLOUR, lw: NUM, dash: ANY, r: ANY, shadow: ANY, lift: ANY, backdrop: ANY, clip: ANY, op: NUM,
    lh: NUM, lines: NUM, limit: NUM, src: ANY, scroll: WORD, safe: ANY, keyboard: NUM,
    stroke: COLOUR, sw: NUM, rule: WORD,
    n: NUM, seed: NUM, up: ANY, down: ANY,
    name: WORD, id: ANY, theme: WORD, states: ANY, on: ANY, widths: ANY, replay: ANY, depth: ANY, state: ANY, case: ANY,
  },
};
const TEXT_ONLY = ['c', 'lh', 'lines'], BOXES = ['row', 'col', 'box', 'grid', 'screen'];
const isNum = (v) => typeof v === "number" || (typeof v === "string" && /^(-?[\d.]+|s-?\d+)$/.test(v)); // (one number, no list: p=6,10 is read as CSS padding before this. s3: a step of the theme's space scale)
const dist = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
// (CSS's names, and other tools', for the nearest: an agent that writes padding= is told p=)
const ALIAS = { padding: 'p', background: 'bg', color: 'c', radius: 'r', 'border-radius': 'r', width: 'w', height: 'h', border: 'line', opacity: 'op', 'z-index': 'z', 'line-height': 'lh', 'flex-grow': 'grow', 'justify-content': 'justify', 'align-items': 'align', 'box-shadow': 'shadow', margin: 'gap (on the parent) or at', mt: 'gap (on the parent) or at', mb: 'gap (on the parent) or at', ml: 'gap (on the parent) or at', mr: 'gap (on the parent) or at', 'font-size': 'a text\'s number (text "Hi" 14)' };
const nearest = (k, names) => names.map((q) => [q, dist(k, q)]).sort((x, y) => x[1] - y[1]).find(([, d]) => d <= 2)?.[0];
const checkOpts = (n) => {
  if (n.made || !n.opt) return;
  const def = DEFS[n.kind], own = def ? Object.keys(def.opt) : [];
  if (!def && !SCHEMA.kinds.includes(n.kind) && !PARTS[n.kind] && n.kind !== 'cases') return; // (an include, a slot, a hoisted line: their own)
  if (n.kind === 'text' && strs(n)[0] === undefined) throw new Error(`text: its words in quotes (text "Hi" 14${n.args.some((x) => typeof x === 'string' && x.startsWith('$')) ? `, text "${n.args.find((x) => typeof x === 'string' && x.startsWith('$'))}"` : ''})`);
  for (const [k, v] of Object.entries(n.opt)) {
    if (own.includes(k) || TRIMMED.some(([t]) => t === k)) continue;
    const type = SCHEMA.options[k];
    if (!type) { if (PARTS[n.kind]) continue; const al = nearest(k, Object.keys(ALIAS)), near = ALIAS[k] ?? (al && ALIAS[al]) ?? nearest(k, [...Object.keys(SCHEMA.options), ...own]); throw new Error(`no ${k}= ${def ? `on ${n.kind} (its props: ${own.join(', ') || 'none'}; or any box's)` : 'in lay'}${near ? `: did you mean ${/ /.test(near) ? near : near + '='}?` : ''}`); }
    if (typeof v === 'string' && /^\$\w/.test(v)) throw new Error(`${k}=${v}: no prop ${v.slice(1)} (a component's props are its def line's: def name ${v.slice(1)}=…)`);
    if (k === 'is') for (const x of String(v).split(',')) if (!STATES.includes(x)) throw new Error(`is=${x}: one of ${STATES.join(', ')} (Base UI's state names)`);
    if (TEXT_ONLY.includes(k) && BOXES.includes(n.kind)) throw new Error(`${k}= is a text's, on a ${n.kind} it does nothing: put it on the text inside`);
    if (k === 'scroll' && !['x', 'y'].includes(String(v))) throw new Error(`scroll=${v}: x (a row that scrolls sideways) or y (a column that scrolls down)`);
    if ((k === 'safe' || k === 'keyboard') && n.kind !== 'screen') throw new Error(`${k}= is a screen's (screen "Phone" 390x844 safe=59,34 keyboard=336)`);
    if (k === 'as' && !ROLES[v]) throw new Error(`as=${v}: one of ${Object.keys(ROLES).join(', ')}`);
    if (type === NUM && !isNum(v)) throw new Error(`${k}=${v}: a number${String(v) === 'NaN' ? ' (it came out NaN: a prop with no value?)' : ''}`);
    if (type === SZ && !isNum(v) && !/^(fill|hug|\d+%|.*@.*)$/.test(String(v))) throw new Error(`${k}=${v}: a number, fill or hug`);
  }
};
// p=6,10 (or 1 to 4 values): as CSS's padding shorthand reads them, top right bottom left; pt= px=… on the line still win
const padShort = (n) => {
  const v = n.opt?.p;
  if (typeof v !== 'string' || !v.includes(',')) return n;
  const q = v.split(',');
  if (q.length > 4 || q.some((x) => !isNum(x))) throw new Error(`p=${v}: 1 to 4 numbers, as CSS padding (p=6,10 is 6 top and bottom, 10 left and right)`);
  const [t, r = t, b = t, l = r] = q;
  const opt = { ...n.opt };
  delete opt.p;
  opt.pt ??= opt.py ?? t; opt.pb ??= opt.py ?? b; opt.pl ??= opt.px ?? l; opt.pr ??= opt.px ?? r;
  return { ...n, opt };
};
// a phone's screen: safe=59,34 (status bar and home bar, top and bottom) is room the content keeps clear; keyboard=336 is
// the keyboard up at the bottom, edge to edge (its own box), the content above it. The screen's padding goes inside these
const phone = (e) => {
  const { safe, keyboard, ...o0 } = e.opt, o = { gap: 12, p: 24, ...o0 };
  const [st = 0, sb = st] = String(safe ?? 0).split(',').map(Number), kb = +keyboard || 0, p = pad(o);
  const H = o.h ?? nums(e)[1];
  if (kb && H == null) throw new Error('keyboard=: the screen needs its height (screen "Phone" 390x844 keyboard=336)');
  const inner = { kind: 'col', args: [], opt: { gap: o.gap, ...(o.align ? { align: o.align } : {}), pt: p.t + st, pb: p.b + (kb ? 0 : sb), pl: p.l, pr: p.r }, kids: e.kids, line: e.line };
  const keep = Object.fromEntries(Object.entries(o).filter(([k]) => !['gap', 'align', ...SPACE_KEYS].includes(k)));
  e.opt = { ...keep, gap: 0, p: 0, ...(H != null ? { h: H } : {}) };
  e.kids = [inner, ...(kb ? [{ kind: 'spacer', args: [], opt: {}, kids: [] }, { kind: 'box', args: [], opt: { h: kb, bg: 'raise', name: 'keyboard' }, kids: [] }] : [])];
};
const build = (n) => {
  n = padShort(sugar(n));
  checkOpts(n);
  let e = expand(n);
  while (e !== n && DEFS[e.kind] && !e.made) e = expand(e); // (a component made of a component)
  if (e.comp) { const kids = e.kids; e = expand({ ...e }); e.comp ??= n.comp; e.kids = e.kids || kids; }
  if (e !== n) {
    // (what the line says wins over the part's own: grow=, w=, gap=, bg=…)
    e.opt = n.made || ['card', 'panel', 'list'].includes(n.kind) ? { ...e.opt } : { ...e.opt, ...Object.fromEntries(Object.entries(n.opt || {}).filter(([k]) => !['on', 'theme', 'widths', 'replay', 'depth'].includes(k))) };
  }
  // (w=fill / w=hug, h=fill / h=hug: as Figma's and flex's: take the room there is, or just its own)
  if (e.opt?.w === 'fill') { delete e.opt.w; e.opt.grow ??= 1; }
  if (e.opt?.w === 'hug') { delete e.opt.w; e.opt.hug = 1; }
  if (e.opt?.h === 'fill') { delete e.opt.h; e.opt.fill = 1; }
  if (e.opt?.h === 'hug') delete e.opt.h;
  tune(e);
  if (e.kind === 'screen' && (e.opt.safe != null || e.opt.keyboard != null)) phone(e);
  e.kids = spread(e.kids || []).map(build);
  if (e.kind === 'screen') e.opt = { gap: 12, p: 24, bg: 'bg', ...e.opt };
  return e;
};

// ── layout: sizes, then places (flex: col stacks, row lines up; spacer / grow take what is left)
const CW = 0.56; // a character's width, in ems, where the font was not measured
// (each theme's font, measured once in Chromium by measure.mjs: each character's advance in ems at 10–48 px and 400–700)
const METRICS = {};
const metricsOf = (name) => {
  if (!(name in METRICS)) { const f = name && `${name}.fonts.json`; // (name: the theme's own path, less .lay)
    METRICS[name] = f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).w : null;
    // (a size's pairs written "=": the same as the size before's)
    const m = METRICS[name], szs = m ? Object.keys(m).sort((a, b) => a - b) : [];
    for (let i = 1; i < szs.length; i++) for (const wt in m[szs[i]]) {
      const t = m[szs[i]][wt], was = m[szs[i - 1]][wt].kern;
      if (t.kern === '=') t.kern = was;
      else if (t.kern?.startsWith('~\n')) { // (only the pairs that changed: the rest as the size before)
        const k = new Map(was.split('\n').filter(Boolean).map((ln) => [ln.slice(0, 2), ln]));
        for (const ln of t.kern.slice(2).split('\n')) if (ln) k.set(ln.slice(0, 2), ln);
        t.kern = [...k.values()].filter((ln) => +ln.slice(2) !== 0).join('\n');
      }
    }
  }
  return METRICS[name];
};
// (the nearest measured size and weight's table, found once a size; and each string's width kept: a screen says the
// same words many times, and natural asks each many times)
const TABLES = new Map(), WIDTHS = new Map();
// (a size or weight between two measured ones: each advance on the line between theirs, as the font's own shapes change
// gradually; the nearest one was 2–3 px off on a word at 17 px. Outside the measured range: the nearest)
const lerpTables = (a, b, f) => {
  if (f <= 0 || a === b) return a;
  if (f >= 1) return b;
  const t = {};
  for (const c in a) if (c !== 'kern') t[c] = a[c] + ((b[c] ?? a[c]) - a[c]) * f;
  const k = {}, ka = a.kern || {}, kb = b.kern || {};
  for (const p of new Set([...Object.keys(ka), ...Object.keys(kb)])) k[p] = (ka[p] ?? 0) + ((kb[p] ?? 0) - (ka[p] ?? 0)) * f;
  t.kern = k;
  return t;
};
const bracket = (vs, v) => { let lo = vs[0], hi = vs[vs.length - 1]; for (const x of vs) { if (x <= v) lo = x; if (x >= v && x < hi) hi = x; } if (v < vs[0]) hi = lo = vs[0]; if (v > vs[vs.length - 1]) lo = hi = vs[vs.length - 1]; return [lo, hi, hi === lo ? 0 : (v - lo) / (hi - lo)]; };
// (kern as measure.mjs writes it: a pair and its 1/10000 em a line; an object from before is read as it is)
const kernOf = (t) => { if (typeof t.kern !== 'string') return t; const k = {}; for (const ln of t.kern.split('\n')) if (ln) k[ln.slice(0, 2)] = +ln.slice(2) / 10000; return { ...t, kern: k }; };
const tableAt = (m, size, weight) => {
  const sizes = Object.keys(m).map(Number).sort((a, b) => a - b), wts = [400, 500, 600, 700];
  const [s0, s1, fs] = bracket(sizes, size), [w0, w1, fw] = bracket(wts, +weight || 400);
  const at = (sz) => lerpTables(kernOf(m[sz][w0]), kernOf(m[sz][w1]), fw);
  return lerpTables(at(s0), at(s1), fs);
};
const widthOf = (s, size, weight = 400) => {
  const font = S.name ? path.join(S.dir, S.name) : ''; // (none: no measures, the guess below)
  const m = metricsOf(font);
  if (!m) return s.length * size * CW;
  const key = `${font}|${size}|${weight}|${s}`;
  let w = WIDTHS.get(key);
  if (w != null) return w;
  const tk = `${font}|${size}|${weight}`;
  let t = TABLES.get(tk);
  if (!t) { t = tableAt(m, size, weight); TABLES.set(tk, t); }
  let e = 0, prev = '';
  for (const c of s) { e += (t[c] ?? CW) + (t.kern?.[prev + c] ?? 0); prev = c; }
  w = e * size;
  if (WIDTHS.size > 50000) WIDTHS.clear();
  WIDTHS.set(key, w);
  return w;
};
// lines a wrapped text takes at width w: word by word, as the browser breaks them (**bold** at 700, {colour|words} as words)
const linesOf = (n) => {
  const segs = [];
  n.s.replace(/\*\*(.+?)\*\*|\{[^|}]+\|([^}]*)\}|([^*{]+|[*{])/g, (m, b, c, p) => { segs.push([b ?? c ?? p, b ? 700 : n.weight]); return m; });
  let lines = 1, x = 0;
  const sp = widthOf(' ', n.size, n.weight);
  for (const [t, wt] of segs) for (const [i, word] of t.split(' ').entries()) {
    if (i) x += sp;
    if (!word) continue;
    const ww = widthOf(word, n.size, wt);
    if (x + ww > n.wrap + 0.5 && x > 0) { lines++; x = ww; } else x += ww;
  }
  return lines;
};
const pad = (o) => ({ l: +(o.pl ?? o.px ?? o.p ?? 0), r: +(o.pr ?? o.px ?? o.p ?? 0), t: +(o.pt ?? o.py ?? o.p ?? 0), b: +(o.pb ?? o.py ?? o.p ?? 0) });
// cols=4: four equal columns; cols=2:1 or cols=golden: columns in that ratio (golden: 1.618 : 1)
const ratioOf = (v) => { const [a, b = 1] = String(v).split(/[:/]/).map(Number); return a / b || 1; };
const gridOf = (o) => {
  const c = String(o.cols ?? 2);
  const fr = c === 'golden' ? [1.618, 1] : c.includes(':') ? c.split(':').map(Number) : Array(Math.max(1, +c || 2)).fill(1);
  const sum = fr.reduce((a, b) => a + b, 0);
  return [fr.length, +(o.gap ?? 0), +(o.gapy ?? o.gap ?? 0), fr.map((f) => f / sum)];
};
// (natural is asked of the same box at the same width many times a pass: each parent asks its children, then each child
// its own, and a row asks a growing child twice. Kept per box and width for one pass: linear in boxes, not in depth)
let GEN = 1;
const natural = (n, aw) => {
  if (n._g !== GEN) { n._g = GEN; n._m = new Map(); }
  let r = n._m.get(aw);
  if (!r) { r = natural0(n, aw); n._m.set(aw, r); }
  return r;
};
const natural0 = (n, aw) => {
  // width it wants (0: fills / grows), height it needs at width w
  if (n.kind === 'text' && n.wrap) return { w: n.wrap, h: Math.min(n.lines || 1e9, linesOf(n)) * n.lh };
  if (n.kind === 'text') return { w: n.w ?? widthOf(n.s, n.size, n.weight), h: Math.round(n.size * 1.25) };
  if (n.kind === 'spacer') return { w: 0, h: 0 };
  const o = n.opt;
  // ratio=16:9 (a picture's shape): as tall as its width makes it, as CSS aspect-ratio
  if (o.ratio && o.h == null && isFinite(o.w ?? aw ?? Infinity)) { const w = o.w ?? aw; return { w: o.w ?? 0, h: w / ratioOf(o.ratio) }; }
  const p = pad(o);
  const inner = (o.w ?? aw ?? Infinity) - p.l - p.r;
  const ks = n.kids.filter((k) => !k.opt?.at).map((k) => natural(k, inner)); // (at=x,y: laid over the others, takes no room)
  if (n.kind === 'grid') { // (grid cols=N: N equal columns, as CSS grid's repeat(N, 1fr); each row as tall as its tallest)
    const [cols, gap, gy, fr] = gridOf(o);
    const cw = isFinite(inner) ? (inner - gap * (cols - 1)) / cols : Math.max(0, ...n.kids.map((k) => natural(k).w));
    const cwOf = (j) => (isFinite(inner) ? (inner - gap * (cols - 1)) * fr[j] : cw);
    const hs = n.kids.filter((k) => !k.opt?.at).map((k, i) => natural(k, cwOf(i % cols)).h);
    let hh = 0;
    for (let i = 0; i < hs.length; i += cols) hh += Math.max(...hs.slice(i, i + cols)) + (i ? gy : 0);
    return { w: o.w ?? cw * cols + gap * (cols - 1) + p.l + p.r, h: o.h ?? hh + p.t + p.b };
  }
  if (n.kind === 'row' && o.wrap && isFinite(inner)) { // (wrap=1: onto more lines when the row is full, as flex-wrap)
    const gap = o.gap ?? 0;
    let lx = 0, lh = 0, hh = 0, ww = 0;
    for (const k of ks) { if (lx && lx + k.w > inner) { hh += lh + gap; lx = 0; lh = 0; } lx += k.w + gap; lh = Math.max(lh, k.h); ww = Math.max(ww, lx - gap); }
    return { w: o.w ?? ww + p.l + p.r, h: o.h ?? hh + lh + p.t + p.b };
  }
  if (n.kind === 'row' || (n.kind === 'box' && n.kids.length)) {
    const gap = o.gap ?? 0;
    // (a growing child is as tall as it is at its share of the room, as place gives it: a picture of ratio= in it)
    const kk = n.kids.filter((k) => !k.opt?.at), grows = (k) => k.kind === 'spacer' || k.opt?.grow;
    const wsum = kk.reduce((a, k) => a + (grows(k) ? (k.opt?.grow > 0 ? +k.opt.grow : 1) : 0), 0);
    const room = inner - kk.reduce((a, k, i) => a + (grows(k) ? 0 : ks[i].w), 0) - gap * Math.max(0, kk.length - 1);
    const hs = kk.map((k, i) => (grows(k) && isFinite(room) && wsum ? natural(k, Math.max(0, (room * (k.opt?.grow > 0 ? +k.opt.grow : 1)) / wsum)).h : ks[i].h));
    return { w: o.w ?? ks.reduce((a, k) => a + k.w, 0) + gap * Math.max(0, ks.length - 1) + p.l + p.r, h: o.h ?? Math.max(0, ...hs) + p.t + p.b };
  }
  if (n.kind === 'col' || n.kind === 'screen') {
    const gap = o.gap ?? 0;
    return { w: o.w ?? Math.max(0, ...ks.map((k) => k.w)) + p.l + p.r, h: o.h ?? ks.reduce((a, k) => a + k.h, 0) + gap * Math.max(0, ks.length - 1) + p.t + p.b };
  }
  return { w: o.w ?? 0, h: o.h ?? 0 };
};
// ── a too-full row: its boxes give up room, each as its width shares the overflow (flex-shrink 1), none under the least
// its insides need (CSS's min-content: words never wrap in lay, so a text gives up nothing; clip= or src= can go to 0)
const SHRINKS = ['box', 'row', 'col'];
const shrinks = (k) => SHRINKS.includes(k.kind) && !k.opt?.ratio && !k.opt?.grow && !k.opt?.fill;
const minW = (k) => {
  if (k.kind === 'text' || !SHRINKS.includes(k.kind) || k.opt?.ratio) return natural(k).w;
  const o = k.opt || {};
  if (o.clip || o.src || o.scroll) return 0;
  const p = pad(o), ks = k.kids.filter((q) => !q.opt?.at && q.kind !== 'spacer');
  const row = k.kind === 'row' || (k.kind === 'box' && k.kids.length);
  const m = ks.map((q) => (typeof q.opt?.w === 'number' ? q.opt.w : minW(q))); // (a box with its own w= holds that much inside another, as CSS's min-content does)
  return p.l + p.r + (row ? m.reduce((a, b) => a + b, 0) + (o.gap ?? 0) * Math.max(0, ks.length - 1) : Math.max(0, ...m));
};
// a row's widths as CSS flex resolves them: growers share the room left, the rest shrink when it's too full, each
// weighed by its width, and none under its least (a grower's least too: flex:1 1 0 still holds its insides)
const flexRow = (ks, iw, gap, scroll) => {
  const g = ks.map(({ k }) => (k.kind === 'spacer' || k.opt?.grow ? (k.opt?.grow > 0 ? +k.opt.grow : 1) : 0));
  const base = ks.map(({ s }, i) => (g[i] ? 0 : s.w));
  const lo = ks.map(({ k, s }, i) => (g[i] ? (SHRINKS.includes(k.kind) || k.kind === 'text' ? Math.min(minW(k), typeof k.opt?.w === 'number' ? k.opt.w : Infinity) : 0) : shrinks(k) ? Math.min(s.w, minW(k)) : s.w));
  const w = base.map((b, i) => Math.max(b, lo[i]));
  const room = iw - gap * Math.max(0, ks.length - 1), sum = w.reduce((a, b) => a + b, 0);
  const grow = sum <= room + 0.01;
  const live = ks.map((_, i) => (grow ? g[i] > 0 : !scroll && !g[i] && base[i] > lo[i])); // (scroll=x: too full, it scrolls instead)
  for (let pass = 0; pass <= ks.length && live.some(Boolean); pass++) {
    const free = room - w.reduce((a, x, i) => a + (live[i] ? base[i] : x), 0);
    const wt = (i) => (grow ? g[i] : base[i]), tot = ks.reduce((a, _, i) => a + (live[i] ? wt(i) : 0), 0);
    if (!tot) break;
    let bad = false;
    ks.forEach((_, i) => { if (!live[i]) return; const t = base[i] + (free * wt(i)) / tot; if (t < lo[i] - 0.001) { w[i] = lo[i]; live[i] = false; bad = true; } else w[i] = t; });
    if (!bad) break;
  }
  return w;
};
const place = (n, x, y, w, h, out) => {
  n.box = { x, y, w, h };
  const o = n.opt || {};
  const p = pad(o);
  const gap = o.gap ?? 0;
  const [ix, iy, iw, ih] = [x + p.l, y + p.t, w - p.l - p.r, h - p.t - p.b];
  for (const k of n.kids.filter((k) => k.opt?.at)) { // (at=x,y from the box's corner, under the others)
    const [ax, ay] = String(k.opt.at).split(',').map(Number);
    const s = natural(k);
    place(k, x + ax, y + ay, k.opt.w ?? s.w, k.opt.h ?? s.h, out);
  }
  if (n.kind === 'col' || n.kind === 'screen') {
    let cy = iy;
    // (a column of a set height: its spacers share the room left, as flex's spacer does down a column)
    const kk = n.kids.filter((k) => !k.opt?.at), sp = kk.filter((k) => k.kind === 'spacer').length;
    const left = o.h != null && sp ? Math.max(0, ih - kk.reduce((a, k) => a + (k.kind === 'spacer' ? 0 : natural(k, k.opt?.hug ? undefined : iw).h), 0) - gap * Math.max(0, kk.length - 1)) / sp : 0;
    for (const k of kk) {
      const s = k.kind === 'spacer' ? { w: 0, h: left } : natural(k, k.opt?.hug ? undefined : iw);
      const kw = k.kind === 'text' || k.opt?.hug ? s.w : k.opt?.w ?? iw; // (a column's children fill its width, as flex's stretch; w=hug: their own)
      const a = (k.kind === 'text' && k.align) || o.align;
      const kw2 = k.kind === 'text' || k.opt?.hug || !o.align || o.align === 'start' || k.opt?.w ? kw : Math.min(iw, s.w);
      const kx = a === 'end' ? ix + iw - kw2 : a === 'center' ? ix + (iw - kw2) / 2 : ix;
      place(k, kx, cy, kw2, s.h, out);
      cy += s.h + gap;
      continue;
      place(k, kx, cy, kw, s.h, out);
      cy += s.h + gap;
    }
  } else if (n.kind === 'grid') {
    const [cols, gx, gy, fr] = gridOf(o);
    const cws = fr.map((f) => (iw - gx * (cols - 1)) * f), cxs = cws.map((_, j) => cws.slice(0, j).reduce((a, b) => a + b + gx, 0));
    const ks = n.kids.filter((k) => !k.opt?.at);
    let cy = iy;
    for (let i = 0; i < ks.length; i += cols) {
      const line = ks.slice(i, i + cols);
      const rh = Math.max(...line.map((k, j) => natural(k, cws[j]).h));
      line.forEach((k, j) => { const s = natural(k, cws[j]), own = (v) => typeof v === 'number'; place(k, ix + cxs[j], cy, k.kind === 'text' || own(k.opt?.w) ? s.w : cws[j], k.kind === 'text' || own(k.opt?.h) ? s.h : rh, out); }); // (a cell stretches to its row and column, as CSS grid's, unless it has its own w= or h=)
      cy += rh + gy;
    }
  } else if (n.kind === 'row' && o.wrap) { // (wrap: each line left to right, the next under it)
    let cx = ix, cy = iy, lh = 0;
    for (const k of n.kids.filter((k) => !k.opt?.at)) {
      const s = natural(k, iw);
      if (cx > ix && cx + s.w > ix + iw) { cx = ix; cy += lh + gap; lh = 0; }
      place(k, cx, cy, s.w, s.h, out);
      cx += s.w + gap; lh = Math.max(lh, s.h);
    }
  } else if (n.kind === 'row' || (n.kind === 'box' && n.kids.length)) {
    const ks = n.kids.filter((k) => !k.opt?.at).map((k) => ({ k, s: natural(k, iw) }));
    const ws = flexRow(ks, iw, gap, o.scroll === 'x'), grows = ks.some(({ k }) => k.kind === 'spacer' || k.opt?.grow);
    const extra = Math.max(0, iw - ws.reduce((a, b) => a + b, 0) - gap * Math.max(0, ks.length - 1));
    let cx = grows ? ix : o.justify === 'center' ? ix + extra / 2 : o.justify === 'end' ? ix + extra : ix;
    for (const [i, { k, s }] of ks.entries()) {
      const kw = ws[i];
      const kh = k.opt?.ratio && k.opt.h == null ? kw / ratioOf(k.opt.ratio) : k.opt?.fill || k.kind === 'col' ? (k.opt?.h ?? (o.align === 'center' ? s.h : ih)) : s.h;
      const ky = o.align === 'start' ? iy : o.align === 'end' ? iy + ih - kh : iy + (ih - kh) / 2; // (rows centre by default; end: on one line at the bottom, as type on a baseline)
      place(k, cx, ky, kw, kh, out);
      cx += kw + gap;
    }
  }
  out.push(n);
};

// ── constraints, as a CAD sketch's: id=a names a box; w=@a, h=@a.h, at=@a.right+8,@a.top tie a box to another's size or
// edges (left right top bottom cx cy w h, then + - * / a number). Laid out, then again with what the last pass gave,
// until nothing moves (a few passes): what flex can't say, as "as wide as the chart" or "a badge on the button's corner"
const EDGE = { left: (b) => b.x, right: (b) => b.x + b.w, top: (b) => b.y, bottom: (b) => b.y + b.h, cx: (b) => b.x + b.w / 2, cy: (b) => b.y + b.h / 2, w: (b) => b.w, h: (b) => b.h };
const tie = (v, ids, dflt) => {
  const m = /^@([\w-]+)(?:\.(\w+))?(?:([-+*\/])(-?[\d.]+))?$/.exec(String(v).trim());
  if (!m) throw new Error(`"${v}": a tie is @id, @id.edge, or either with + - * / a number (edges: ${Object.keys(EDGE).join(' ')})`);
  const [, id, edge = dflt, op, num] = m;
  if (!EDGE[edge]) throw new Error(`"${v}": no edge "${edge}" (${Object.keys(EDGE).join(' ')})`);
  const b = ids[id];
  if (!b) throw new Error(`"${v}": no box with id=${id}${Object.keys(ids).length ? ` (there are ${Object.keys(ids).join(', ')})` : ''}`);
  const a = EDGE[edge](b), k = +num;
  return op === '+' ? a + k : op === '-' ? a - k : op === '*' ? a * k : op === '/' ? a / k : a;
};
// r=full: round ends, half the box's shorter side once it is placed (r=22 on a 44 × 44, r=27 on a 54 high bar)
const fullR = (n) => { if (n.opt?.r === 'full' && n.box) n.opt.r = n2(Math.min(n.box.w, n.box.h) / 2); for (const k of n.kids || []) fullR(k); };
const solve = (tree, W, H) => {
  concentric(tree, null);
  const ties = [], named = [];
  const walk = (n, parent) => {
    if (n.opt) for (const k of ['w', 'h', 'at']) if (String(n.opt[k] ?? '').includes('@')) (n.ties ??= {})[k] = String(n.opt[k]);
    if (n.ties) ties.push([n, parent]);
    if (n.opt?.id) named.push(n);
    for (const c of n.kids || []) walk(c, n);
  };
  walk(tree, null);
  const box0 = { x: 0, y: 0, w: 0, h: 0 }, ids = {};
  for (const n of named) ids[n.opt.id] = box0;
  let last = '';
  for (let pass = 0; pass < 6; pass++) {
    for (const [n, parent] of ties) {
      if (n.ties.w) n.opt.w = Math.max(0, tie(n.ties.w, ids, 'w'));
      if (n.ties.h) n.opt.h = Math.max(0, tie(n.ties.h, ids, 'h'));
      if (n.ties.at) { const [ax, ay = '0'] = n.ties.at.split(','); const pb = parent?.box || box0; n.opt.at = `${ax.includes('@') ? tie(ax, ids, 'left') - pb.x : +ax},${ay.includes('@') ? tie(ay, ids, 'top') - pb.y : +ay}`; }
    }
    GEN++;
    place(tree, 0, 0, W, H, []);
    for (const n of named) ids[n.opt.id] = n.box;
    const now = JSON.stringify(named.map((n) => n.box));
    if (!ties.length || now === last) return fullR(tree);
    last = now;
  }
};

// ── write: shapes (painter's order: a box before what is in it) and HTML
const n2 = (v) => +v.toFixed(2);
const byZ = (ks) => (ks.some((k) => k.opt?.z) ? [...ks].sort((a, b) => (+a.opt?.z || 0) - (+b.opt?.z || 0)) : ks); // (z=2: drawn after its siblings, as CSS z-index)
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

// ── draw: a fixed w × h area of free shapes (charts, icons): N('draw', { w, h }, [], { shapes: [...] }), each shape
// { t: 'rect', x, y, w, h, r?, fill?, stroke?, sw?, op? } | { t: 'circle', cx, cy, r, fill?, stroke?, sw? } | { t: 'line', x1, y1, x2, y2, stroke, sw }
// | { t: 'poly', points: [x, y, x, y…], stroke, sw } | { t: 'path', d, fill?, stroke?, sw? } (curves, arrows: drawn whole, sharp) (lines and polylines are drawn as thin rects on the GPU), in the area's own px.
// In the HTML it is an inline <svg> of the same shapes.
const shapeSvg = (q, ox, oy) => {
  const a = (k, v) => (v == null ? '' : ` ${k}="${typeof v === 'number' ? n2(v) : v}"`);
  const paint = a('fill', q.fill ? col(q.fill) : q.t === 'line' || q.t === 'poly' ? undefined : 'none') + a('stroke', q.stroke && col(q.stroke)) + a('stroke-width', q.stroke ? q.sw ?? 1 : undefined) + a('opacity', q.op);
  if (q.t === 'rect') return `<rect${a('x', q.x + ox)}${a('y', q.y + oy)}${a('width', q.w)}${a('height', q.h)}${a('rx', q.r)}${paint}/>`;
  if (q.t === 'circle') return `<circle${a('cx', q.cx + ox)}${a('cy', q.cy + oy)}${a('r', q.r)}${paint}/>`;
  if (q.t === 'line' && !q.dash) return `<line${a('x1', q.x1 + ox)}${a('y1', q.y1 + oy)}${a('x2', q.x2 + ox)}${a('y2', q.y2 + oy)}${paint} stroke-linecap="round"/>`;
  if (q.t === 'svg') { // an icon: its own viewBox of paths (the board draws it whole, as a word)
    const pa = (p) => `<path d="${p.d}"${a('fill', p.fill ?? 'currentColor')}${a('stroke', p.stroke)}${a('stroke-width', p.stroke ? p.sw ?? 1 : undefined)}${a('fill-rule', p.rule)}${a('stroke-linecap', p.cap)}${a('stroke-linejoin', p.join)}${a('opacity', p.op)}/>`;
    return `<svg${a('x', q.x + ox)}${a('y', q.y + oy)}${a('width', q.w)}${a('height', q.h)} viewBox="${q.vb.join(' ')}" color="${q.color}" overflow="visible">${q.paths.map(pa).join('')}</svg>`;
  }
  if (q.t === 'text') return `<text${a('x', q.x + ox)}${a('y', q.y + oy)} font-size="${q.size ?? 11}" font-weight="${q.weight ?? 400}" fill="${col(q.fill || 'dim')}"${q.anchor ? ` text-anchor="${q.anchor}"` : ''} font-family="${FONT}">${esc(q.s)}</text>`;
  if (q.t === 'line' && q.dash) { // (dashes as short lines: the GPU draws no dash)
    const [d, g] = Array.isArray(q.dash) ? q.dash : [q.dash, q.dash];
    const L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1), ux = (q.x2 - q.x1) / L, uy = (q.y2 - q.y1) / L;
    let out = '';
    for (let t = 0; t < L; t += d + g) out += shapeSvg({ ...q, dash: 0, x1: q.x1 + ux * t, y1: q.y1 + uy * t, x2: q.x1 + ux * Math.min(L, t + d), y2: q.y1 + uy * Math.min(L, t + d) }, ox, oy);
    return out;
  }
  if (q.t === 'path') return `<path d="${q.d}"${a('fill', q.fill ? col(q.fill) : 'none')}${a('stroke', q.stroke && col(q.stroke))}${a('stroke-width', q.stroke ? q.sw ?? 1 : undefined)}${a('opacity', q.op)} stroke-linecap="round" stroke-linejoin="round"/>`;
  if (q.t === 'poly' && q.fill && q.fade) { // (a fill fading top to bottom: opacity fade[0] to fade[1], a straight gradient the GPU board draws)
    const id = `g${ids++}`, c = col(q.fill);
    return `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity="${q.fade[0]}"/><stop offset="1" stop-color="${c}" stop-opacity="${q.fade[1]}"/></linearGradient><polygon points="${q.points.map((v, i) => n2(v + (i % 2 ? oy : ox))).join(' ')}" fill="url(#${id})"/>`;
  }
  if (q.t === 'poly' && q.fill) return `<polygon points="${q.points.map((v, i) => n2(v + (i % 2 ? oy : ox))).join(' ')}"${a('fill', col(q.fill))}${a('opacity', q.op)}/>`; // (a filled shape: a chart's area)
  if (q.t === 'poly') return `<polyline points="${q.points.map((v, i) => n2(v + (i % 2 ? oy : ox))).join(' ')}" fill="none"${paint} stroke-linecap="round" stroke-linejoin="round"/>`;
  return '';
};
const drawSvg = (n, x, y) => (n.shapes || []).map((q) => shapeSvg(q, x, y)).join('');
export const TRIMMED = [['enter', 'no motion in lay: a mockup is still (springs later, with states)'], ['smooth', 'corners are r= (one, or four)'], ['lpos', 'a line is inside its box, as a CSS border'], ['bg2', 'one fill: bg= or grad='], ['line2', 'one line: line= lw= dash='], ['lw2', 'one line: line= lw= dash='], ['blend', 'no blend modes'], ['mask', 'clip=1 cuts to the box\'s corners; a shape is a path'], ['rot', 'nothing turns: a shape at an angle is a path'], ['flip', 'nothing turns: a shape at an angle is a path'], ['inset', 'one shadow: shadow=, and a line'], ['depth', 'a bar behind a row is a box with at='], ['depthc', 'a bar behind a row is a box with at=']];
let ids = 0;
// (a component's shapes written once, as a <symbol> from its own corner; each place it is put a <use>, its words as they are)
let SHIFT = [0, 0];
let PART = 'all'; // ('shapes': no words; 'words': only them)
let SYMS = new Map();
let SYMDEFS = '';
const FANCY = ['clip', 'grad', 'src', 'backdrop', 'z'];
const plain = (n) => !FANCY.some((k) => n.opt?.[k]) && n.kind !== 'draw' && !(n.kind === 'text' && n.wrap) && (n.kids || []).every(plain);
const svgOf = (n) => {
  const o = n.opt || {};
  if (n.comp && PART === 'all' && plain(n)) {
    const [bx, by] = [n.box.x, n.box.y];
    SHIFT = [bx, by]; PART = 'shapes';
    const shapes = svgOf(n);
    SHIFT = [0, 0]; PART = 'words';
    const wordsOf = svgOf(n);
    PART = 'all';
    if (shapes && !/<(g|foreignObject|image|svg|text)\b/.test(shapes)) {
      const key = shapes.replace(/id="[^"]*"|url\(#[^)]*\)/g, ''); // (the same look, whatever its filters are named)
      let id = SYMS.get(key);
      if (!id) { id = `${n.comp}-${SYMS.size + 1}`; SYMS.set(key, id); SYMDEFS += `<symbol id="${id}" overflow="visible">${shapes}</symbol>`; }
      return `<use href="#${id}" x="${n2(bx)}" y="${n2(by)}"/>` + wordsOf;
    }
  }
  let { x, y, w, h } = n.box;
  x -= SHIFT[0]; y -= SHIFT[1];
  let s = '';
  if (n.kind === 'draw') return PART === 'words' ? '' : drawSvg(n, x, y);
  if (PART === 'words' && n.kind !== 'text') return byZ(n.kids).map((k) => svgOf(k)).join('');
  if (PART === 'shapes' && n.kind === 'text') return '';
  if (n.kind === 'text' && n.wrap) { // (lines the board works out itself: data-text; the page's own div wraps them)
    const rich = esc(n.s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\{([^|}]+)\|([^}]*)\}/g, (m, c, t) => `<span style="color:${col(c)}">${t}</span>`);
    return s + `<foreignObject x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" data-text="" data-size="${n.size}" data-weight="${n.weight}" data-color="${n.c}" data-lh="${n.lh}"${n.lines ? ` data-lines="${n.lines}"` : ''} data-family="${FONT.replace(/"/g, "'")}"><div xmlns="http://www.w3.org/1999/xhtml" style="font:${n.weight} ${n.size}px/${n.lh}px ${FONT.replace(/"/g, "'")};color:${n.c};white-space:normal">${rich}</div></foreignObject>`;
  }
  if (n.kind === 'text') {
    const ax = n.align === 'end' ? x + w : n.align === 'center' ? x + w / 2 : x;
    const ty = y + h / 2 + n.size * 0.35;
    s += `<text x="${n2(ax)}" y="${n2(ty)}" font-size="${n.size}" font-weight="${n.weight}" fill="${n.c}"${n.ell ? ` data-max="${n2(w)}"` : ''}${n.align ? ` text-anchor="${n.align === 'end' ? 'end' : 'middle'}"` : ''} font-family="${FONT}">${esc(n.s)}</text>`;
  } else if (n.kind === 'dot') {
    const at = { cx: n2(x + w / 2), cy: n2(y + h / 2), r: n2(w / 2) };
    s += `<circle cx="${at.cx}" cy="${at.cy}" r="${at.r}" fill="${col(o.bg)}"/>`;
  } else if (o.bg || o.line || o.shadow || o.grad || o.src) s += boxSvg(o, x, y, w, h);
  // (src=: a picture filling the box, cut to its corners; clip=1: its children cut to its rounded box)
  const cut = o.src || o.clip || o.scroll ? `c${ids++}` : '';
  if (cut) s += `<clipPath id="${cut}"><rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}"${o.r ? ` rx="${n2(radii(o, w, h)[0])}"` : ''}/></clipPath><g clip-path="url(#${cut})">`;
  if (o.src && cut) s += `<image href="${o.src}" x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}" preserveAspectRatio="xMidYMid slice"/>`;
  return s + byZ(n.kids).map((k) => svgOf(k)).join('') + (cut ? '</g>' : '');
};
// ── a box's own paint, as CSS has it: corners (r=a,b,c,d each), a fill (bg= or grad=), its line inside it (line=, lw=,
// dash=a,b), shadow=, backdrop=
const radii = (o, w, h) => { const v = String(o.r ?? 0).split(',').map(Number); const q = v.length === 4 ? v : [v[0], v[0], v[0], v[0]]; return q.map((r) => Math.max(0, Math.min(r || 0, h / 2, w / 2))); };
const cornerPath = (x, y, w, h, [a, b, c, d]) =>
  `M${n2(x + a)} ${n2(y)}H${n2(x + w - b)}A${b} ${b} 0 0 1 ${n2(x + w)} ${n2(y + b)}V${n2(y + h - c)}A${c} ${c} 0 0 1 ${n2(x + w - c)} ${n2(y + h)}H${n2(x + d)}A${d} ${d} 0 0 1 ${n2(x)} ${n2(y + h - d)}V${n2(y + a)}A${a} ${a} 0 0 1 ${n2(x + a)} ${n2(y)}Z`;
const shapeEl = (o, x, y, w, h, rs, attrs) => {
  const own = String(o.r ?? '').includes(',');
  if (!own) return `<rect x="${n2(x)}" y="${n2(y)}" width="${n2(w)}" height="${n2(h)}"${rs[0] ? ` rx="${n2(rs[0])}"` : ''}${attrs}/>`;
  return `<path d="${cornerPath(x, y, w, h, rs)}" data-box="${n2(x)} ${n2(y)} ${n2(w)} ${n2(h)}" data-r="${rs.map(n2).join(' ')}"${attrs}/>`;
};
const boxSvg = (o, x, y, w, h) => {
  let s = '';
  const rs = radii(o, w, h);
  // fill: a colour or a gradient
  let fill = o.bg ? col(o.bg) : o.shadow ? col('bg') : 'none';
  if (o.grad) { // (linear,<deg>,<colour>,<colour>…: CSS's linear-gradient)
    const [, deg, ...cs] = String(o.grad).split(','), id = `g${ids++}`;
    const stops = cs.map((c, i) => `<stop offset="${n2(i / Math.max(1, cs.length - 1))}" stop-color="${col(c)}"/>`).join('');
    const a = ((+deg || 0) * Math.PI) / 180, [sx, sy] = [Math.sin(a) / 2, -Math.cos(a) / 2]; s += `<linearGradient id="${id}" x1="${n2(0.5 - sx)}" y1="${n2(0.5 - sy)}" x2="${n2(0.5 + sx)}" y2="${n2(0.5 + sy)}">${stops}</linearGradient>`;
    fill = `url(#${id})`;
  }
  // effects on the fill: a shadow, a blur of what is behind
  let fx = '';
  if (o.shadow) { const [dx, dy, bl, ...cc] = String(o.shadow).split(','), c = cc.join(','); const id = `s${ids++}`; s += `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${+dx || 0}" dy="${+dy || 0}" stdDeviation="${n2((+bl || 0) / 2)}" flood-color="${col(c || '#00000066')}"/></filter>`; fx += ` filter="url(#${id})"`; }
  if (o.backdrop) fx += ` data-backdrop="${+o.backdrop}"`;
  const lw = o.line ? +o.lw || 1 : 0;
  const together = o.line && lw === 1 && !o.dash && !String(o.r ?? '').includes(',');
  if (together) s += shapeEl(o, x + 0.5, y + 0.5, w - 1, h - 1, rs.map((r) => Math.max(0, r - 0.5)), ` fill="${fill}" stroke="${col(o.line)}" stroke-width="1"${fx}`);
  else if (fill !== 'none' || fx) s += shapeEl(o, x, y, w, h, rs, ` fill="${fill}"${fx}`);
  // its line: inside the edge (a band lw wide), dashed or not
  if (o.line && !together) {
    const off = -lw / 2;
    s += shapeEl(o, x - off, y - off, w + 2 * off, h + 2 * off, rs.map((r) => Math.max(0, r + off)), ` fill="none" stroke="${col(o.line)}" stroke-width="${lw}"${o.dash ? ` stroke-dasharray="${String(o.dash).replace(',', ' ')}"` : ''}`);
  }
  return s;
};
// (check.mjs: each element marked with its index in MARK, which keeps the box lay gave it)
let MARK = null;
const htmlOf = (n, parent) => {
  const h = htmlOne(n, parent);
  if (!MARK || !n.box) return h;
  const k = MARK.push({ ...n.box, kind: n.kind, s: n.s, comp: n.comp }) - 1;
  return h.replace(/^<(\w+)/, `<$1 data-k="${k}"`);
};
const htmlOne = (n, parent) => {
  const o = n.opt || {};
  const st = [];
  const { w, h } = n.box;
  if (o.at) { const [ax, ay] = String(o.at).split(',').map(Number); st.push('position:absolute', `left:${ax}px`, `top:${ay}px`, `z-index:${+o.z || 0}`); }
  else if (o.z) st.push(`z-index:${+o.z}`);
  if (n.kids?.some((k) => k.opt?.z)) st.push('isolation:isolate');
  if (!o.at && (n.kids?.some((k) => k.opt?.at) || o.z)) st.push('position:relative'); // (what at= is from, and z= needs) // (its children's z among themselves only, as on the board)
  if (n.kind === 'text') {
    st.push(`font:${n.weight} ${n.fl ? clampCss(n.fl) : n.size + 'px'}/${n.wrap ? n.lh : Math.round(n.size * 1.25)}px var(--font)`, `color:${n.c}`);
    if (n.ell) st.push(`width:${n.w}px`, 'flex:none', 'overflow:hidden', 'text-overflow:ellipsis');
    else if (n.w && !n.wrap) st.push(`width:${n.w}px`, 'flex:none'); // (a width read from the page: the room it takes there, as in the shapes)
    if (n.wrap && n.lines) st.push('display:-webkit-box', `-webkit-line-clamp:${n.lines}`, '-webkit-box-orient:vertical', 'overflow:hidden');
    if (n.wrap) { st.push(`width:${n.wrap}px`, 'white-space:normal', 'flex:none'); return `<span style="${st.join(';')}">${esc(n.s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\{([^|}]+)\|([^}]*)\}/g, (m, c, t) => `<span style="color:${col(c)}">${t}</span>`)}</span>`; }
    if (parent === 'row' && n.align === 'end') st.push('text-align:right');
    if (parent === 'col' && n.align) st.push(`align-self:${n.align === 'end' ? 'flex-end' : 'center'}`);
    st.push('white-space:nowrap'); // (lay's words stay on one line unless wrap= says)
    return `<span style="${st.join(';')}">${esc(n.s) || '&#8203;'}</span>`; // (empty, it keeps its line, as in the shapes)
  }
  if (n.kind === 'spacer') return '<i style="flex:1"></i>';
  if (n.kind === 'draw') return `<svg width="${o.w}" height="${o.h}" style="flex:none;overflow:visible;${st.join(';')}">${drawSvg(n, 0, 0)}</svg>`;
  const p = pad(o);
  const dir = n.kind === 'col' || n.kind === 'screen' ? 'column' : 'row';
  if (n.kind === 'screen') st.push(`width:${w}px`, `min-height:${h}px`);
  const keep = parent !== 'row' || !shrinks(n) || n.inScroll; // (in a row a box gives up room as lay's do; the rest keep their size)
  if (o.w) st.push(`width:${o.w}px`);
  if (o.h) st.push(`height:${o.h}px`);
  if ((o.w || o.h) && keep) st.push('flex-shrink:0');
  if (!o.h && o.ratio) st.push(`aspect-ratio:${String(o.ratio).replace(':', '/')}`, 'flex-shrink:0');
  if (parent === 'row' && (o.grow || o.fill)) st.push(`flex:${o.grow > 0 ? o.grow : 1} 1 0`);
  if (parent === 'row' && n.kind === 'col' && !o.h) st.push('align-self:stretch'); // (a column in a row is as tall as the row, as in the shapes)
  if (n.kind === 'grid') { const [, gx, gy, fr] = gridOf(o); if (parent === 'row' && !o.w) st.push('flex:1 1 auto'); st.push('display:grid', `grid-template-columns:${fr.map((f) => `minmax(0,${+(f * 100).toFixed(4)}fr)`).join(' ')}`, `gap:${gy}px ${gx}px`); } // (cells stretch to their row, as the shapes do)
  else if (n.kind !== 'dot') st.push('display:flex', `flex-direction:${dir}`);
  if (o.gap > 0 && n.kind !== 'grid') st.push(`gap:${n.fl?.gap ? clampCss(n.fl.gap) : o.gap + 'px'}`);
  if (o.wrap && n.kind === 'row') st.push('flex-wrap:wrap');
  if (o.hug && parent === 'col') st.push('align-self:flex-start'); // (a gap under 0, kids that overlap: CSS has no such gap, so a margin on each after the first)
  if (p.t || p.l || p.r || p.b) st.push('box-sizing:border-box', `padding:${n.fl?.p && !['px', 'py', 'pt', 'pb', 'pl', 'pr'].some((k) => o[k] != null) ? clampCss(n.fl.p) : `${p.t}px ${p.r}px ${p.b}px ${p.l}px`}`);
  if (o.align) st.push(`align-items:${o.align === 'center' ? 'center' : dir !== 'row' && o.align === 'start' ? 'stretch' : 'flex-' + o.align}`); // (a column's children fill it, as in the shapes)
  else if (dir === 'row' && n.kind !== 'grid') st.push('align-items:center');
  if (o.justify) st.push(`justify-content:safe ${o.justify === 'center' ? 'center' : 'flex-' + o.justify}`); // (safe: too full, it starts at the left, as lay places it)
  if (o.bg) st.push(`background:${col(o.bg)}`);
  // (a line is drawn inside the box and takes no room, as in the shapes: an outline pulled in, not a border)
  if (o.line) { const lw = +o.lw || 1; st.push(`outline:${lw}px ${o.dash ? 'dashed' : 'solid'} ${col(o.line)}`, `outline-offset:-${lw}px`); }
  if (o.r) st.push(`border-radius:${String(o.r).split(',').map((v) => v + 'px').join(' ')}`);
  if (o.scroll) { st.push(`overflow-${o.scroll}:auto`, `overflow-${o.scroll === 'x' ? 'y' : 'x'}:hidden`); for (const k of n.kids) k.inScroll = o.scroll === 'x'; }
  else if (o.clip || o.src) st.push('overflow:hidden');
  if (o.src) st.push(`background:url(${o.src}) center/cover`);
  if (o.grad) { const [, deg, ...cs] = String(o.grad).split(','); st.push(`background:linear-gradient(${+deg || 0}deg,${cs.map(col).join(',')})`); }
  const shs = [];
  if (o.backdrop) st.push(`backdrop-filter:blur(${+o.backdrop}px);-webkit-backdrop-filter:blur(${+o.backdrop}px)`);
  if (o.shadow) { const [dx, dy, bl, ...cc] = String(o.shadow).split(','), c = cc.join(','); shs.push(`${+dx || 0}px ${+dy || 0}px ${+bl || 0}px ${col(c || '#00000066')}`); }
  if (shs.length) st.push(`box-shadow:${shs.join(',')}`);
  if (n.kind === 'dot') st.push(`width:${o.w}px`, `height:${o.h}px`, 'border-radius:50%', `background:${col(o.bg)}`);
  return `<div${o.as && ROLES[o.as] ? ' ' + ROLES[o.as] : ''}${o.is ? String(o.is).split(',').map((x) => ` data-${x}`).join('') : ''} style="${[...new Set(st)].join(';')}">${n.kids.map((k, i) => { const k1 = htmlOf(k, dir === 'row' ? 'row' : 'col'); return o.gap < 0 && i ? k1.replace('style="', `style="margin-${dir === 'row' ? 'left' : 'top'}:${o.gap}px;`) : k1; }).join('')}</div>`;
};


// ── include part.lay k=v…: another file's lines in its place. Its "props k=v" line gives defaults, each prop is $k in it;
// what is indented under the include fills its "slot" line (or ends it). Its var, style, def and .bundle lines are the
// file's too. A part's path is from the file that includes it.
const HOIST = ['def', 'var', 'ramp', 'alpha', 'icons', 'style', 'bundle'];
export let DEPS = new Set(); // (the files the last compile read: a save of one of them is a save of this one)
// every placed box of a screen, for agents: [kind, its words or part, x, y, w, h, where it was written ("12" or "parts/row.lay:3")]
const boxesOf = (n, out = [], up = null) => {
  const at = n.line == null ? up : n.from ? `${n.from}:${n.line}` : String(n.line); // (a box lay made, a row's words or a spacer: its line's)
  if (n.box) out.push([n.kind, n.s ?? n.comp ?? null, ...['x', 'y', 'w', 'h'].map((k) => Math.round(n.box[k] * 10) / 10), at]);
  for (const k of n.kids || []) boxesOf(k, out, at);
  return out;
};
const includeAll = (nodes, dir, hoisted, seen = []) => nodes.flatMap((n) => {
  if (n.kind !== 'include') return [{ ...n, kids: includeAll(n.kids || [], dir, hoisted, seen) }];
  const name = strs(n)[0] || words(n)[0];
  if (!name) throw new Error('include: include card.lay (a file beside this one)');
  const f = path.resolve(dir, /\.lay$/.test(name) ? name : `${name}.lay`);
  if (seen.includes(f)) throw new Error(`include ${name}: it includes itself (${[...seen, f].map((q) => path.basename(q)).join(' → ')})`);
  if (!fs.existsSync(f)) throw new Error(`include ${name}: no such file (${path.relative(BASE, f)})`);
  DEPS.add(f);
  const all = parse(fs.readFileSync(f, 'utf8'), path.relative(BASE, f));
  hoisted.push(...all.filter((q) => HOIST.includes(q.kind)));
  const pl = all.find((q) => q.kind === 'props');
  const props = { ...(pl?.opt || {}), ...(pl ? Object.fromEntries(Object.entries(n.opt).filter(([k]) => k in pl.opt)) : n.opt) };
  const own = pl ? Object.fromEntries(Object.entries(n.opt).filter(([k]) => !(k in pl.opt))) : {}; // (the rest: as on any box, grow= w=…)
  let body = all.filter((q) => !HOIST.includes(q.kind) && q.kind !== 'props').map((q) => copyWith(q, props));
  body = includeAll(body, path.dirname(f), hoisted, [...seen, f]);
  let filled = false;
  const fill = (q) => ({ ...q, kids: (q.kids || []).flatMap((k) => (k.kind === 'slot' ? ((filled = true), includeAll(n.kids, dir, hoisted, seen)) : [fill(k)])) });
  body = body.map(fill);
  const root = body.length === 1 ? body[0] : { kind: 'col', args: [], opt: {}, kids: body };
  if (!filled && n.kids.length) root.kids = [...root.kids, ...includeAll(n.kids, dir, hoisted, seen)];
  root.opt = { ...root.opt, ...own };
  return [root];
});
// ── states: "if loading" (else), "match state" with an arm a state ("_": any other): a screen with them is drawn once a
// state, each its own frame (and page): its states= (states=full,loading,empty), else "default" and each state named
const statesOf = (n) => {
  if (n.opt?.states) return String(n.opt.states).split(',');
  const got = new Set();
  const walk = (q) => {
    if (q.kind === 'if') got.add(String(words(q)[0] ?? '').replace(/^!/, ''));
    if (q.kind === 'match') for (const a of q.kids) if (a.kind !== '_') got.add(a.kind);
    (q.kids || []).forEach(walk);
  };
  walk(n);
  return got.size ? ['default', ...got] : null;
};
const inState = (nodes, st) => {
  const out = [];
  let last = null; // (the if before an else: whether it was shown)
  for (const q of nodes) {
    if (q.kind === 'if') { const w = String(words(q)[0] ?? ''), yes = w.startsWith('!') ? w.slice(1) !== st : w === st; last = yes; if (yes) out.push(...inState(q.kids, st)); continue; }
    if (q.kind === 'else') { if (last === null) throw new Error('else: after an if'); if (!last) out.push(...inState(q.kids, st)); last = null; continue; }
    last = null;
    if (q.kind === 'match') { const arm = q.kids.find((a) => a.kind === st) || q.kids.find((a) => a.kind === '_'); if (arm) out.push(...inState(arm.kids, st)); continue; }
    out.push({ ...q, args: [...(q.args || [])], opt: { ...q.opt }, kids: inState(q.kids || [], st) });
  }
  return out;
};
// ── compile: every screen in a file, its shapes and its HTML
// (the page on its own, opened as it is: SVG has no text-overflow, so its data-max texts are cut here as the board cuts them)
const CUT = `<script>for(const t of document.querySelectorAll('text[data-max]')){const m=+t.dataset.max;if(t.getComputedTextLength()<=m)continue;let s=t.textContent;while(s&&(t.textContent=s+'…',t.getComputedTextLength()>m))s=s.slice(0,-1);t.textContent=s.trimEnd()+'…'}</script>`;
export const compile = (src, base, { mark } = {}) => {
  if (base) BASE = base;
  DEPS = new Set();
  const hoisted = [];
  let all = includeAll(parse(src), BASE, hoisted);
  all = [...hoisted, ...all];
  // screens with states: one a state
  all = all.flatMap((q) => { const sts = !HOIST.includes(q.kind) && q.kind !== 'props' && statesOf(q); return sts ? sts.map((st) => ({ ...inState([q], st)[0], state: st })) : [q]; });
  DEFS = {}; OWN = {};
  OWN_STYLES = namedOf(all, 'style'); OWN_BUNDLES = namedOf(all, 'bundle');
  for (const d of all.filter((q) => q.kind === 'def')) DEFS[words(d)[0]] = { name: words(d)[0], opt: d.opt, kids: d.kids };
  // var name dark [light]: a colour by name of the file's own, its value in each mode
  OWN = varsOf(all);
  for (const q of all.filter((q) => q.kind === 'ramp')) { const [k, hex] = q.args.map((x) => String(x?.s ?? x)); if (!/^#[0-9a-f]{6}$/i.test(hex || '')) throw new Error(`ramp ${k}: a colour as #rrggbb`); Object.assign(OWN, rampOf(k, hex.toLowerCase())); }
  // icons <theme>: that theme's icon pack for this file's screens (a project's icons live with its theme, not in lay)
  const ip = all.find((q) => q.kind === 'icons');
  ICONS_OWN = ip ? themeOf(String(words(ip)[0] ?? strs(ip)[0])).icons : null;
  if (ip && !ICONS_OWN) throw new Error(`icons ${words(ip)[0] ?? strs(ip)[0]}: that theme has no icons line`);
  for (const q of all.filter((q) => q.kind === 'alpha')) { const [k, d, l] = q.args.map((x) => String(x?.s ?? x)); Object.assign(OWN, alphaOf(k, d, l)); }
  const pl = all.find((q) => q.kind === 'props'); // (a part opened on its own: its props line's values, as an include with none)
  return all.filter((q) => !HOIST.includes(q.kind) && q.kind !== 'props').map((raw, i) => {
    if (pl) raw = copyWith(raw, pl.opt);
    SW = raw.opt.w ?? nums(raw)[0] ?? 480;
    VARS = { dark: {}, light: {} }; SYMS = new Map(); SYMDEFS = '';
    useTheme(raw.opt.theme);
    const tree = build(raw);
    GEN++;
    const W = tree.opt.w ?? nums(tree)[0] ?? 480;
    const H = tree.opt.h ?? nums(tree)[1] ?? natural({ ...tree, opt: { ...tree.opt, w: W } }).h;
    solve(tree, W, H);
    if (mark) MARK = [];
    const body = htmlOf(tree, 'col');
    const marks = MARK; MARK = null;
    const boxes = boxesOf(tree);
    // (the page's own colour round it: a board shows a frame's live page over its picture; white there flashed on zoom)
    ids = 0;
    const shapes = svgOf(tree);
    const pageBg = (shapes.match(/^<rect x="0" y="0" [^>]*fill="([^"]+)"/) || [])[1];
    const pg = (pageBg ? `html{background:${pageBg}}` : '') + cssVars();
    const dv = JSON.stringify(VARS).replace(/'/g, '&#39;');
    return {
      name: (strs(raw)[0] || `Screen ${i + 1}`) + (raw.state && raw.state !== 'default' ? ` · ${raw.state}` : ''),
      marks,
      boxes,
      w: W,
      h: H,
      svg: `<!doctype html><meta charset="utf-8"><style>body{margin:0}${pg}</style><svg width="${W}" height="${H}" style="display:block" data-vars='${dv}'><defs>${SYMDEFS}</defs>${shapes}</svg>${/data-max=/.test(shapes) ? CUT : ''}`,
      html: `<!doctype html>\n<meta charset="utf-8">\n<style>\n:root{--font:${FONT}}\nbody{margin:0;-webkit-font-smoothing:antialiased}${pg}\n</style>\n${body}\n`,
    };
  });
};

// node lay.mjs --schema: lay's words as JSON Schema (kinds, options, each option's value), for an agent or an editor
export const jsonSchema = () => ({
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'lay', description: 'lay options: an option not here is an error; a component also takes its def line\'s props',
  kinds: [...SCHEMA.kinds, ...Object.keys(PARTS)].sort(),
  properties: Object.fromEntries(Object.entries(SCHEMA.options).map(([k, t]) => [k, k === 'as' ? { enum: Object.keys(ROLES) } : k === 'is' ? { type: 'string', pattern: `^(${STATES.join('|')})(,(${STATES.join('|')}))*$` } : t === 'number' ? { oneOf: [{ type: 'number' }, { type: 'string', pattern: '^(-?[\\d.]+|s-?\\d+)$' }] } : t === 'size' ? { oneOf: [{ type: 'number' }, { enum: ['fill', 'hug'] }, { type: 'string', pattern: '^\\d+%$' }] } : t === 'colour' ? { type: 'string', description: 'a theme colour name, #hex, rgba(), or name/NN for NN% alpha' } : t === 'word' ? { type: 'string', pattern: '^[\\w-]+$' } : {}])),
  additionalProperties: false,
});
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === '--schema') process.stdout.write(JSON.stringify(jsonSchema(), null, 1) + '\n');
else if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, outDir = path.dirname(file)] = process.argv.slice(2);
  const base = path.basename(file).replace(/\.lay$/, '');
  BASE = path.dirname(path.resolve(file));
  const screens = compile(fs.readFileSync(file, 'utf8'));
  screens.forEach((sc, i) => {
    const name = screens.length > 1 ? `${base}-${i + 1}` : base;
    fs.writeFileSync(path.join(outDir, `${name}.html`), sc.svg);
    fs.writeFileSync(path.join(outDir, `${name}.web.html`), sc.html);
    console.log(`${name}: ${sc.w}×${sc.h}`);
  });
}
