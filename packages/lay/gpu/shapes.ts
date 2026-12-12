// A page of shapes, read for the GPU drawer (draw.ts): an SVG's rects, circles, paths, lines and text as its shapes, words
// and their colour table; and its words drawn into one distance-field picture (textsOf). Independent of the board: lay's
// GPU drawing (Leo, 12 Dec: "gpu draw not gpu board").

// A page that is one SVG of shapes the board can draw itself on the GPU (draw.ts SHAPES), each its own layer:
// rect, circle, ellipse (a rect with round ends), line and polyline (each segment a turned rect with round ends: icons),
// with a fill that is a colour or a two-stop linearGradient, a stroke and its width, opacity, a turn about a point, and a
// blur (filter → feGaussianBlur: shadows); and text (drawn into a picture of its words, laid over the shapes: textsOf).
// Anything else in it (paths, images, styles, groups): null, and the page is a picture as before.
let colorCtx: OffscreenCanvasRenderingContext2D | null = null;
let VARS: string[] | null = null; // (while a page is read: its variables' names, a var(--x) colour the -(index + 1) of x)
const rgbaOf = (c: string): [number, number, number, number] => {
  const vm = VARS && /^\s*var\(--([\w-]+)\)\s*$/.exec(c);
  if (vm && VARS) {
    let i = VARS.indexOf(vm[1]);
    if (i < 0) i = VARS.push(vm[1]) - 1;
    return [-(i + 1), 0, 0, 1];
  }
  colorCtx ||= new OffscreenCanvas(1, 1).getContext('2d')!;
  colorCtx.fillStyle = '#000';
  colorCtx.fillStyle = c.trim();
  const v = colorCtx.fillStyle;
  const m = /^#([0-9a-f]{6})$/i.exec(v) || null;
  if (m) return [...[0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255), 1] as [number, number, number, number];
  const r = /rgba?\(([^)]+)\)/.exec(v);
  const n = r ? r[1].split(',').map(Number) : [0, 0, 0, 1];
  return [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
};
// A page's words in its variables' colours: each keeps what it says (var(--x)), and takes the mode's value of it now
export const setWordVars = (words: Words[], v: Vars, mode = varMode()) => {
  for (const w of words) {
    const raw = (w.vf ??= JSON.stringify([w.fill, w.icon?.color, w.icon?.paths.map((q) => [q.fill, q.stroke])]));
    if (!raw.includes('var(')) continue;
    const [f, ic, ps] = JSON.parse(raw) as [string, string | undefined, [string | null, string | null][] | undefined];
    w.fill = resolveVars(f, v, mode);
    if (w.icon && ic) w.icon.color = resolveVars(ic, v, mode);
    w.icon?.paths.forEach((q, i) => { q.fill = ps?.[i][0] != null ? resolveVars(ps[i][0]!, v, mode) : q.fill; q.stroke = ps?.[i][1] != null ? resolveVars(ps[i][1]!, v, mode) : q.stroke; });
  }
};
// (img: a picture, drawn into the words' picture at its box, cut to its clip's rounded box; cl: the clip of the group it is in,
// frame px x, y, w, h, r: the GPU cuts its run to that box)
export type Words = { x: number; y: number; size: number; weight: string; fill: string; anchor: string; str: string; op: number; family: string; icon?: Icon; img?: { b?: ImageBitmap; w: number; h: number; key?: string }; cl?: number[]; z?: number; vf?: string; so?: number[]; clm?: 1 };
// (so: the point a moving group scales about, frame px; clm: its clip is the group's own, so it moves with it)
// (z: a picture drawn by the browser in among the shapes, after the first z of them: the shapes after it go over it)
const ICON_PAD = 6; // (px each side: a stroke may reach past its viewBox)
// An icon: a nested <svg x y width height viewBox> of paths, drawn into the words' picture (Path2D) as a word is.
type Icon = { w: number; h: number; vb: number[]; color: string; paths: { d: string; fill: string | null; stroke: string | null; sw: number; rule: string; cap: string; join: string; op: number; grad?: Lin }[] };
// A free shape's straight gradient, any angle, any stops (each its colour with its own see-through), from x1,y1 to x2,y2 in
// the shape's own px: drawn into the words' picture with it (Leo, 12 Dec: a chart's fill fading to nothing).
type Lin = { x1: number; y1: number; x2: number; y2: number; stops: [number, string][] };
// A shape's animation (an SVG <animate> or <animateTransform> in it, Leo 11 Dec: "drawing mockups and animations with gpu"):
// which of its floats it moves, their values at each key time, the easing between them, its timing.
export type Track = { at: number[]; vals: number[][]; times: number[]; ease: (number[] | null)[]; dur: number; begin: number; rep: number; freeze: boolean };
export type Shapes = { d: Float32Array; words: Words[]; anim: Track[]; wd: Float32Array; wanim: Track[]; refs: Uint32Array; places: Float32Array; vars?: Vars };
// (refs: what is drawn, in order, two u32 each: a shape of d and the place it is moved to (places: dx, dy floats; 0 is none).
// A component's shapes (a <symbol>, put by <use>s) are in d once and drawn at each of its places: Leo 11 Dec "do those")
// (vars: a page's colours by name, as CSS custom properties, in its modes: shapes in a var(--x) colour read it from a table
// on the GPU, so a mode's switch recolours them without a redraw)
export type Vars = { names: string[]; modes: Record<string, Record<string, string>> };
// the mode a board draws its frames' variables in: the system's (light or dark), as a page's prefers-color-scheme
export const varMode = () => (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
export const paletteOf = (v: Vars, mode = varMode()) => new Float32Array(Math.max(1, v.names.length) * 4).map((_, i) => rgbaOf(valueOf(v, v.names[i >> 2], mode) || '#000')[i & 3]);
const valueOf = (v: Vars, name: string | undefined, mode: string): string | undefined => (name ? v.modes[mode]?.[name] ?? v.modes.dark?.[name] ?? Object.values(v.modes)[0]?.[name] : undefined);
// a colour string with var(--x) in it, as its mode has it
export const resolveVars = (c: string, v: Vars | undefined, mode = varMode()) => (v && c.includes('var(') ? c.replace(/var\(--([\w-]+)\)/g, (m, n) => valueOf(v, n, mode) || '#000') : c); // (wd: each word's move, opacity and scale, 4 floats: dx, dy, opacity, scale; wanim: their animations)
const secs = (v: string | null, d = 0) => (!v ? d : /ms$/.test(v) ? parseFloat(v) / 1000 : /min$/.test(v) ? parseFloat(v) * 60 : parseFloat(v) || d);
// a cubic-bezier easing (keySplines), x in 0..1 → y
const bezier = ([x1, y1, x2, y2]: number[], x: number) => {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let [lo, hi, t] = [0, 1, x];
  for (let i = 0; i < 24; i++) ((t = (lo + hi) / 2), at(x1, x2, t) < x ? (lo = t) : (hi = t));
  return at(y1, y2, t);
};
// The shapes at time `ms` (since the frame came): each track's floats put where its key times say.
export const shapesAt = (base: Float32Array, anim: Track[], ms: number) => {
  const d = base.slice();
  const s = ms / 1000;
  for (const a of anim) {
    let t = s - a.begin;
    if (t < 0) continue;
    const loops = t / a.dur;
    if (loops >= a.rep) {
      if (!a.freeze) continue;
      t = a.dur;
    } else t %= a.dur;
    const p = Math.min(1, t / a.dur);
    let k = 0;
    while (k < a.times.length - 2 && p > a.times[k + 1]) k++;
    const span = a.times[k + 1] - a.times[k] || 1;
    let u = Math.min(1, Math.max(0, (p - a.times[k]) / span));
    if (a.ease[k]) u = bezier(a.ease[k]!, u);
    const [v0, v1] = [a.vals[k], a.vals[k + 1] || a.vals[k]];
    a.at.forEach((i, j) => (d[i] = v0[j] + (v1[j] - v0[j]) * u));
  }
  return d;
};
const SHN = 32; // floats a shape: draw.ts SH
// a path's box (the browser's own: a scratch svg, out of sight)
let scratch: SVGSVGElement | null = null;
const boxOf = (d: string): DOMRect | null => {
  if (!scratch) { scratch = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); scratch.setAttribute('style', 'position:fixed;left:-9999px;top:0;width:1px;height:1px;visibility:hidden'); document.body.append(scratch); }
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', d); scratch.append(p);
  try { const b = p.getBBox(); return b.width || b.height ? b : null; } catch { return null; } finally { p.remove(); }
};
export const shapesOf = async (src: string, signal?: AbortSignal): Promise<Shapes | null> => {
  const res = await fetch(src, { signal });
  if (!res.ok) return null;
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  const els = [...(doc.body?.children || [])].filter((n) => !/^(script|style|link|noscript|template)$/.test(n.localName));
  const svg = els.length === 1 && els[0].localName === 'svg' ? els[0] : null;
  if (!svg) return null;
  let vars: Vars | undefined;
  try { const m = JSON.parse(svg.getAttribute('data-vars') || 'null'); if (m) vars = { names: [], modes: m }; } catch { /* (no variables) */ }
  VARS = vars ? vars.names : null; // (from here, a var(--x) colour is read as x's place in the table: see rgbaOf)
  const grads = new Map<string, number[]>();
  // (a gradient the shader has: two colours, corner to corner. Any other, a pattern: the shape drawn by the browser)
  const fancy = new Set<string>();
  for (const g of svg.querySelectorAll('radialGradient, pattern')) fancy.add(g.id);
  for (const g of svg.querySelectorAll('linearGradient')) {
    const st = [...g.querySelectorAll('stop')];
    if (st.length < 1) continue;
    if (st.length > 2 || g.getAttribute('gradientTransform') || ['x1', 'y1', 'x2', 'y2'].some((a) => g.hasAttribute(a))) { fancy.add(g.id); continue; }
    grads.set(g.id, [...rgbaOf(st[0].getAttribute('stop-color') || '#000').slice(0, 3), ...rgbaOf(st.at(-1)!.getAttribute('stop-color') || '#000').slice(0, 3)]);
  }
  // (any straight gradient in the shape's own box, without a turn: a free shape (path, polygon) draws it itself, below)
  const lins = new Map<string, { at: number[]; stops: [number, string][] }>();
  for (const g of svg.querySelectorAll('linearGradient')) {
    if (g.getAttribute('gradientTransform') || g.getAttribute('gradientUnits') === 'userSpaceOnUse' || g.hasAttribute('href') || g.hasAttribute('xlink:href')) continue;
    const fr = (a: string, d: number) => { const v = g.getAttribute(a); return v == null ? d : /%$/.test(v) ? parseFloat(v) / 100 : Number(v) || 0; };
    const stops = [...g.querySelectorAll('stop')].map((st): [number, string] => {
      const o = st.getAttribute('offset') || '0', c = rgbaOf(st.getAttribute('stop-color') || '#000'), so = Number(st.getAttribute('stop-opacity') ?? 1);
      return [Math.min(1, Math.max(0, /%$/.test(o) ? parseFloat(o) / 100 : Number(o) || 0)), `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3] * so})`];
    });
    if (stops.length) lins.set(g.id, { at: [fr('x1', 0), fr('y1', 0), fr('x2', 1), fr('y2', 0)], stops });
  }
  const blurs = new Map<string, number>();
  for (const f of svg.querySelectorAll('filter')) blurs.set(f.id, Number(f.querySelector('feGaussianBlur')?.getAttribute('stdDeviation')) || 0);
  // (a drop shadow: the shape again under it, moved, blurred, in the shadow's colour)
  const drops = new Map<string, { dx: number; dy: number; blur: number; color: string; op: number }>();
  for (const f of svg.querySelectorAll('filter')) {
    const d = f.querySelector('feDropShadow');
    if (d) drops.set(f.id, { dx: Number(d.getAttribute('dx') ?? 2), dy: Number(d.getAttribute('dy') ?? 2), blur: Number(d.getAttribute('stdDeviation') ?? 2), color: d.getAttribute('flood-color') || '#000', op: Number(d.getAttribute('flood-opacity') ?? 1) });
  }
  // (a clip: a group's clip-path, one rect or circle, as a rounded box x, y, w, h, r; its shapes cut to it on the GPU)
  const clips = new Map<string, number[]>();
  for (const c of svg.querySelectorAll('clipPath')) {
    const q = c.firstElementChild;
    const nn = (k: string) => Number(q?.getAttribute(k)) || 0;
    if (q?.localName === 'rect') clips.set(c.id, [nn('x'), nn('y'), nn('width'), nn('height'), nn('rx') || nn('ry')]);
    else if (q?.localName === 'circle') clips.set(c.id, [nn('cx') - nn('r'), nn('cy') - nn('r'), 2 * nn('r'), 2 * nn('r'), nn('r')]);
  }
  let CL: number[] | null = null; // (the clip the shapes now read are in)
  const refs: number[] = [];
  const places: number[] = [0, 0];
  let REC: number[] | null = null; // (a component's shapes being read: their indices kept, not drawn)
  const syms = new Map<string, number[]>();
  const emit = (...f: number[]) => { const si = out.length / SHN; out.push(...f); if (REC) REC.push(si); else refs.push(si, 0); };
  const loads: Promise<unknown>[] = [];
  const base = new URL(src, location.href);
  const out: number[] = [];
  const words: Words[] = [];
  // (each word's place among the shapes: how many were drawn before it, so one drawn later over it, a sheet or a dim layer,
  // covers it: Leo 12 Dec, a drawer's keypad words showed through the sheet)
  const wAt: number[] = [];
  const wPush = words.push.bind(words);
  words.push = (...a: Words[]) => { for (let i = 0; i < a.length; i++) wAt.push(refs.length / 2); return wPush(...a); };
  const anim: Track[] = [];
  const wd: number[] = [];
  const wanim: Track[] = [];
  const num = (n: Element, k: string) => Number(n.getAttribute(k)) || 0;
  // one shape: its box, corners, turn (degrees, about its middle), fill, stroke and the rest from the element
  const put = (n: Element, x: number, y: number, w: number, h: number, r: number, deg: number, fillAttr?: string | null) => { // eslint-disable-line prefer-const
    const fill = fillAttr ?? n.getAttribute('fill') ?? '#000';
    const g = /^url\(#([^)]+)\)$/.exec(fill);
    const fa = g ? 1 : fill === 'none' ? 0 : rgbaOf(fill)[3];
    const cs = g ? grads.get(g[1]) || [0, 0, 0, 0, 0, 0] : fill === 'none' ? [0, 0, 0, 0, 0, 0] : [...rgbaOf(fill).slice(0, 3), ...rgbaOf(fill).slice(0, 3)];
    const sk = n.getAttribute('stroke');
    const sw = sk && sk !== 'none' ? Number(n.getAttribute('stroke-width') ?? 1) : 0;
    const sc = sw ? rgbaOf(sk!) : [0, 0, 0, 1];
    const op = Number(n.getAttribute('opacity') ?? 1); // (the whole shape's; the fill's and the stroke's own alphas below)
    const fid = /^url\(#([^)]+)\)$/.exec(n.getAttribute('filter') || '');
    // (no fill, a stroke only: the shape's own colour is the stroke's, the fill see-through: drawn as a ring)
    const ring = fill === 'none' && sw > 0;
    const drop = fid && drops.get(fid[1]);
    // (its corners: data-r="top-left top-right bottom-right bottom-left"; its dashes)
    const rr = (n.getAttribute('data-r') || '').split(/[\s,]+/).filter(Boolean).map(Number);
    if (rr.length === 4) r = rr[0];
    const corners = rr.length === 4 ? rr.slice(1) : [-1, -1, -1];
    const kind = 0;
    const da = (n.getAttribute('stroke-dasharray') || '').split(/[\s,]+/).filter(Boolean).map(Number);
    const tail = (k: number, dash = [0, 0]) => [...(CL ?? [0, 0, -1, -1, 0]), 0, ...dash, ...corners, k];
    if (drop) { const dc = rgbaOf(drop.color); emit(x + drop.dx, y + drop.dy, w, h, r, (deg * Math.PI) / 180, ...dc.slice(0, 3), ...dc.slice(0, 3), 0, 0, 0, 0, drop.blur, op * dc[3] * drop.op, 0, 0, ...tail(kind)); }
    const o = out.length;
    emit(x, y, w, h, r, (deg * Math.PI) / 180, ...cs, ...sc.slice(0, 3), sw, fid && !drop ? blurs.get(fid[1]) || 0 : 0, op, ring ? 1 : 1 - fa * Number(n.getAttribute('fill-opacity') ?? 1), sc[3] * Number(n.getAttribute('stroke-opacity') ?? 1), ...tail(kind, da.length ? [da[0], da[1] ?? da[0]] : [0, 0]));
    // its animations: each attribute as the floats it moves (a circle's centre and radius as its box)
    const circ = n.localName === 'circle';
    for (const m of n.children) {
      if (m.localName !== 'animate' && m.localName !== 'animateTransform') continue;
      const name = m.localName === 'animateTransform' ? m.getAttribute('type') || 'translate' : m.getAttribute('attributeName') || '';
      const raw = (m.getAttribute('values') || `${m.getAttribute('from') ?? ''};${m.getAttribute('to') ?? ''}`).split(';').map((v) => v.trim()).filter(Boolean);
      const nums = (v: string) => (v.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
      const map: Record<string, [number[], (v: string) => number[]]> = circ
        ? { cx: [[0], (v) => [+v - w / 2]], cy: [[1], (v) => [+v - h / 2]], r: [[0, 1, 2, 3, 4], (v) => [x + w / 2 - +v, y + h / 2 - +v, 2 * +v, 2 * +v, +v]] }
        : { x: [[0], (v) => [+v]], y: [[1], (v) => [+v]], width: [[2], (v) => [+v]], height: [[3], (v) => [+v]], rx: [[4], (v) => [+v]] };
      Object.assign(map, {
        opacity: [[17], (v: string) => [+v]],
        fill: [[6, 7, 8, 9, 10, 11, 18], (v: string) => { const c = rgbaOf(v); return [c[0], c[1], c[2], c[0], c[1], c[2], 1 - c[3]]; }],
        stroke: [[12, 13, 14], (v: string) => rgbaOf(v).slice(0, 3)],
        'stroke-width': [[15], (v: string) => [+v]],
        rotate: [[5], (v: string) => [(nums(v)[0] * Math.PI) / 180]],
        scale: [[0, 1, 2, 3, 4], (v: string) => { const k = nums(v)[0]; return [x + (w * (1 - k)) / 2, y + (h * (1 - k)) / 2, w * k, h * k, r * k]; }],
      });
      const how = map[name];
      if (!how || raw.length < 2) continue;
      const kt = m.getAttribute('keyTimes')?.split(';').map(Number);
      const times = kt?.length === raw.length ? kt : raw.map((_, i) => i / (raw.length - 1));
      const sp = m.getAttribute('calcMode') === 'spline' ? (m.getAttribute('keySplines') || '').split(';').map((q) => q.trim().split(/[\s,]+/).map(Number)) : [];
      const rc = m.getAttribute('repeatCount');
      anim.push({ at: how[0].map((i) => o + i), vals: raw.map(how[1]), times, ease: times.slice(1).map((_, i) => (sp[i]?.length === 4 ? sp[i] : null)), dur: secs(m.getAttribute('dur'), 1), begin: secs(m.getAttribute('begin')), rep: rc === 'indefinite' ? Infinity : Number(rc) || 1, freeze: m.getAttribute('fill') === 'freeze' });
    }
  };
  // ---- what the shader does not draw (a turned group, a gradient of many colours, a blur of what is behind, any other
  // SVG it doesn't know): drawn by the browser into a picture of its box, in among the shapes where it is (z)
  const NS = 'http://www.w3.org/2000/svg';
  const pathOf = (n: Element) => { const p: number[] = []; for (let e: Element = n; e !== svg && e.parentElement; e = e.parentElement) p.unshift([...e.parentElement.children].indexOf(e)); return p; };
  const at = (root: Element, p: number[]) => p.reduce<Element | undefined>((e, i) => e?.children[i], root);
  let liveSvg: Element | null = null;
  const boxIn = (n: Element) => {
    if (!liveSvg) {
      const hold = document.createElement('div');
      hold.setAttribute('style', 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none');
      liveSvg = svg.cloneNode(true) as Element;
      hold.append(liveSvg);
      document.body.append(hold);
    }
    const e = at(liveSvg, pathOf(n));
    if (!e) return null;
    const [a, b] = [e.getBoundingClientRect(), liveSvg.getBoundingClientRect()];
    return a.width || a.height ? { x: a.left - b.left, y: a.top - b.top, w: a.width, h: a.height } : null;
  };
  const DEFS = 'linearGradient, radialGradient, pattern, filter, clipPath, mask, marker, symbol';
  const inline = async (root: Element) => { // (an SVG drawn as an image loads nothing: its pictures as data)
    for (const im of root.querySelectorAll('image')) {
      const h = im.getAttribute('href') || im.getAttribute('xlink:href');
      if (!h || h.startsWith('data:')) continue;
      const bl = await (await fetch(new URL(h, base), { signal })).blob();
      im.setAttribute('href', await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.readAsDataURL(bl); }));
    }
  };
  const K = 4;
  const drawn = async (n: Element, how: string, [bx, by, bw, bh]: number[]): Promise<ImageBitmap> => {
    const k = Math.min(K, 2048 / Math.max(bw, bh, 1));
    const cv = new OffscreenCanvas(Math.max(1, Math.ceil(bw * k)), Math.max(1, Math.ceil(bh * k)));
    const g = cv.getContext('2d')!;
    const root = document.createElementNS(NS, 'svg');
    root.setAttribute('xmlns', NS);
    root.setAttribute('width', String(cv.width)); root.setAttribute('height', String(cv.height));
    root.setAttribute('viewBox', `${bx} ${by} ${bw} ${bh}`);
    for (const d of svg.querySelectorAll(DEFS)) if (!d.parentElement?.closest(DEFS)) root.append(d.cloneNode(true));
    if (vars) { const st = document.createElementNS(NS, 'style'); const m = varMode(); st.textContent = `svg{${vars.names.concat(Object.keys(vars.modes.dark || {})).map((q) => `--${q}:${valueOf(vars!, q, m)}`).join(';')}}`; root.append(st); }
    if (how === 'self') root.append(n.cloneNode(true));
    else { // (what is under it in its box, blurred, then it: a frosted one)
      const before = svg.cloneNode(true) as Element;
      let e = at(before, pathOf(n))!;
      for (let q: Element = e; q !== before; q = q.parentElement!) while (q.nextElementSibling) q.nextElementSibling.remove();
      e.remove();
      const under = document.createElementNS(NS, 'g');
      under.append(...before.childNodes);
      {
        const f = document.createElementNS(NS, 'filter');
        f.id = '__behind'; f.setAttribute('x', '-50%'); f.setAttribute('y', '-50%'); f.setAttribute('width', '200%'); f.setAttribute('height', '200%');
        f.innerHTML = `<feGaussianBlur stdDeviation="${Number(n.getAttribute('data-backdrop')) / 2 || 5}"/>`;
        root.append(f);
        const cut = document.createElementNS(NS, 'clipPath'); cut.id = '__box';
        e = n.cloneNode(true) as Element;
        cut.innerHTML = `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${Number(n.getAttribute('rx')) || 0}"/>`;
        root.append(cut);
        const gg = document.createElementNS(NS, 'g'); gg.setAttribute('clip-path', 'url(#__box)');
        under.setAttribute('filter', 'url(#__behind)');
        gg.append(under); root.append(gg, e);
      }
    }
    for (const fo of root.querySelectorAll('foreignObject')) fo.remove(); // (HTML in an SVG image taints the picture: none)
    await inline(root);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' }));
    try {
      const im = new Image(); im.src = url; await im.decode();
      g.drawImage(im, 0, 0, cv.width, cv.height);
      return cv.transferToImageBitmap();
    } finally { URL.revokeObjectURL(url); }
  };
  const pieceOf = (n: Element): string | null => {
    const k = n.localName;
    const url = (a: string) => /^url\(#([^)]+)\)$/.exec(n.getAttribute(a) || '')?.[1];
    if (n.hasAttribute('data-backdrop')) return 'backdrop';
    if (k === 'g' && n.getAttribute('transform')) return 'self';
    if (n.hasAttribute('mask')) return 'self';
    const cp = url('clip-path');
    if (cp && !clips.has(cp)) return 'self';
    if ((k === 'path' || k === 'polygon') && !url('stroke') && lins.has(url('fill') || '')) return null; // (it draws its own: below)
    if ([url('fill'), url('stroke')].some((id) => id && fancy.has(id))) return 'self';
    if (k !== 'g' && n.getAttribute('transform') && !/^\s*rotate\([^)]*\)\s*$/.test(n.getAttribute('transform')!)) return 'self';
    return null;
  };
  const piece = (n: Element, how: string) => {
    const bb = boxIn(n);
    if (!bb) return;
    const pad = how === 'self' ? 16 : 0;
    const box = [bb.x - pad, bb.y - pad, bb.w + 2 * pad, bb.h + 2 * pad];
    const iw: Words = { x: box[0], y: box[1], size: 0, weight: '400', fill: '#000', anchor: 'start', str: '', op: 1, family: '', img: { w: box[2], h: box[3], key: how + n.outerHTML }, z: refs.length / 2, ...(CL ? { cl: CL } : {}) };
    words.push(iw);
    wd.push(0, 0, 1, 1);
    loads.push(drawn(n, how, box).then((b) => (iw.img!.b = b), (e) => console.warn('labit board: a piece the browser draws failed', how, e)));
  };
  // ---- a text that wraps (a foreignObject data-text, its div's words and spans): its lines worked out here, each run a word
  const mt = new OffscreenCanvas(1, 1).getContext('2d')!;
  const wrap = (n: Element) => {
    const [x, y, W] = [num(n, 'x'), num(n, 'y'), num(n, 'width') || 300];
    const size = Number(n.getAttribute('data-size')) || 14, lh = Number(n.getAttribute('data-lh')) || Math.round(size * 1.35);
    const base = { weight: n.getAttribute('data-weight') || '400', fill: n.getAttribute('data-color') || '#fff' };
    const family = n.getAttribute('data-family') || 'system-ui, -apple-system, sans-serif';
    const toks: { s: string; weight: string; fill: string }[] = [];
    const read = (e: Node, st: typeof base) => {
      for (const c of e.childNodes) {
        if (c.nodeType === 3) for (const w of (c.textContent || '').split(/(?<=\s)/)) { if (w) toks.push({ s: w, ...st }); }
        else if (c instanceof Element) { const cs = (c as HTMLElement).style; read(c, { weight: cs?.fontWeight || (c.localName === 'b' || c.localName === 'strong' ? '700' : st.weight), fill: cs?.color || st.fill }); }
      }
    };
    read(n, base);
    const lines: (typeof toks)[] = [[]];
    let used = 0;
    for (const t of toks) {
      mt.font = `${t.weight} ${size}px ${family}`;
      const tw = mt.measureText(t.s.trimEnd()).width;
      if (used + tw > W && lines.at(-1)!.length) { lines.push([]); used = 0; }
      lines.at(-1)!.push(t);
      used += mt.measureText(t.s).width;
    }
    // (data-lines N: no more lines than that, the last ending in "…" where it was cut: CSS line-clamp)
    const L = Number(n.getAttribute('data-lines')) || 0;
    if (L && lines.length > L) {
      lines.length = L;
      const ln = lines[L - 1];
      const wOf = () => ln.reduce((a, t) => { mt.font = `${t.weight} ${size}px ${family}`; return a + mt.measureText(t.s).width; }, 0);
      ln.push({ ...ln.at(-1)!, s: '…' });
      while (ln.length > 1 && wOf() > W) {
        const t = ln[ln.length - 2];
        t.s = t.s.trimEnd().slice(0, -1);
        if (!t.s) ln.splice(ln.length - 2, 1);
      }
      const t = ln[ln.length - 2];
      if (t) t.s = t.s.trimEnd();
    }
    lines.forEach((ln, i) => {
      let cx = x;
      const by = y + i * lh + lh / 2 + size * 0.35;
      for (let j = 0; j < ln.length; ) { // (one run: the words in a row of one style)
        let s2 = '';
        const st = ln[j];
        while (j < ln.length && ln[j].weight === st.weight && ln[j].fill === st.fill) s2 += ln[j++].s;
        const str = j === ln.length ? s2.trimEnd() : s2;
        words.push({ x: cx, y: by, size, weight: st.weight, fill: st.fill, anchor: 'start', str, op: 1, family, ...(CL ? { cl: CL } : {}) });
        wd.push(0, 0, 1, 1);
        mt.font = `${st.weight} ${size}px ${family}`;
        cx += mt.measureText(s2).width;
      }
    });
  };
  // A group that moves (a screen pushed, a sheet, a zoom: iOS's layers, Leo 12 Dec "show all ios transitions"): its own
  // <animateTransform type="translate|scale"> and <animate attributeName="opacity">, about data-origin="x y", moved onto
  // each shape and word in it (Core Animation moves a layer's sublayers with it). Its tracks share their key times
  // (flow.mjs writes them so); tracks with other times are read at the first's times, eased straight.
  type GroupMove = { times: number[]; ease: (number[] | null)[]; dur: number; begin: number; rep: number; freeze: boolean; t: number[][]; s: number[]; a: number[]; o: number[] };
  let moved = false;
  const groupMoves = (g: Element): GroupMove | null => {
    const tr: { name: string; times: number[]; vals: number[][]; ease: (number[] | null)[]; m: Element }[] = [];
    for (const m of g.children) {
      if (m.localName !== 'animate' && m.localName !== 'animateTransform') continue;
      const name = m.localName === 'animateTransform' ? m.getAttribute('type') || 'translate' : m.getAttribute('attributeName') || '';
      if (!['translate', 'scale', 'opacity'].includes(name)) continue;
      const raw = (m.getAttribute('values') || `${m.getAttribute('from') ?? ''};${m.getAttribute('to') ?? ''}`).split(';').map((v) => v.trim()).filter(Boolean);
      if (raw.length < 2) continue;
      const kt = m.getAttribute('keyTimes')?.split(';').map(Number);
      const times = kt?.length === raw.length ? kt : raw.map((_, i) => i / (raw.length - 1));
      const sp = m.getAttribute('calcMode') === 'spline' ? (m.getAttribute('keySplines') || '').split(';').map((q) => q.trim().split(/[\s,]+/).map(Number)) : [];
      tr.push({ name, times, vals: raw.map((v) => (v.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number)), ease: times.slice(1).map((_, i) => (sp[i]?.length === 4 ? sp[i] : null)), m });
    }
    if (!tr.length) return null;
    const [first] = tr;
    const at = (q: (typeof tr)[number], p: number) => { // (a track's value at progress p: its keys, eased)
      let k = 0;
      while (k < q.times.length - 2 && p > q.times[k + 1]) k++;
      let u = Math.min(1, Math.max(0, (p - q.times[k]) / (q.times[k + 1] - q.times[k] || 1)));
      if (q.ease[k]) u = bezier(q.ease[k]!, u);
      const [a, b] = [q.vals[k], q.vals[k + 1] || q.vals[k]];
      return a.map((v, j) => v + ((b[j] ?? v) - v) * u);
    };
    const same = (q: (typeof tr)[number]) => q.times.length === first.times.length && q.times.every((v, i) => v === first.times[i]);
    const val = (name: string, d: number[]) => { const q = tr.find((x) => x.name === name); return first.times.map((p, i) => (!q ? d : same(q) ? q.vals[i] : at(q, p))); };
    const m = first.m, rc = m.getAttribute('repeatCount');
    const sc = val('scale', [1]);
    const o = (g.getAttribute('data-origin') || '0 0').split(/[\s,]+/).map(Number);
    moved = true;
    return { times: first.times, ease: tr.every(same) && tr.every((q) => q.ease.every((e, i) => JSON.stringify(e) === JSON.stringify(first.ease[i]))) ? first.ease : first.ease.map(() => null), dur: secs(m.getAttribute('dur'), 1), begin: secs(m.getAttribute('begin')), rep: rc === 'indefinite' ? Infinity : Number(rc) || 1, freeze: m.getAttribute('fill') === 'freeze', t: val('translate', [0, 0]).map((v) => [v[0] || 0, v[1] || 0]), s: sc.map((v) => v[0] ?? 1), a: val('opacity', [1]).map((v) => v[0] ?? 1), o: [o[0] || 0, o[1] || 0] };
  };
  const moveGroup = (g: GroupMove, s0: number, s1: number, w0: number, w1: number, outer: number[] | null) => {
    const { times, ease, dur, begin, rep, freeze, t, s, a, o: [ox, oy] } = g;
    const track = (at: number[], vals: number[][]) => ({ at, vals, times, ease, dur, begin, rep, freeze });
    const scales = s.some((v) => v !== 1), fades = a.some((v) => v !== 1);
    const oc = outer ? outer.join() : '';
    for (let si = s0; si < s1; si++) {
      const o = si * SHN;
      const [x, y, w, h, r, op] = [out[o], out[o + 1], out[o + 2], out[o + 3], out[o + 4], out[o + 17]];
      const X = (v: number, i: number) => ox + (v - ox) * s[i] + t[i][0], Y = (v: number, i: number) => oy + (v - oy) * s[i] + t[i][1];
      anim.push(track([o, o + 1], times.map((_, i) => [X(x, i), Y(y, i)])));
      if (scales) anim.push(track([o + 2, o + 3, o + 4], times.map((_, i) => [w * s[i], h * s[i], r * s[i]])));
      if (fades) anim.push(track([o + 17], times.map((_, i) => [op * a[i]])));
      // (a clip set inside the group (its own edge, a list cut to its box) moves with it; one round the group stays: outer null
      // when the group has its own clip, so every clip in it is its)
      if (out[o + 22] >= 0 && out.slice(o + 20, o + 25).join() !== oc) {
        const [cx, cy, cw, ch, cr] = out.slice(o + 20, o + 25);
        anim.push(track([o + 20, o + 21, o + 22, o + 23, o + 24], times.map((_, i) => [X(cx, i), Y(cy, i), cw * s[i], ch * s[i], cr * s[i]])));
      }
    }
    for (let wi = w0; wi < w1; wi++) {
      const o = wi * 4;
      if (scales) words[wi].so = [ox, oy];
      if (words[wi].cl && (!outer || words[wi].cl!.join() !== outer.join())) words[wi].clm = 1;
      wanim.push(track([o, o + 1, o + 2, o + 3], times.map((_, i) => [t[i][0], t[i][1], a[i], s[i]])));
    }
  };
  const turn = (n: Element) => Number(/rotate\(\s*(-?[\d.]+)/.exec(n.getAttribute('transform') || '')?.[1] || 0);
  const walk = (kids: Iterable<Element>): boolean => {
  for (const n of kids) {
    const k = n.localName;
    if (k === 'defs' || k === 'title' || k === 'desc' || k === 'clipPath' || k === 'filter' || k === 'linearGradient' || k === 'radialGradient' || k === 'pattern' || k === 'mask' || k === 'style' || k === 'symbol' || k === 'animate' || k === 'animateTransform') continue; // (a group's own moves: read by groupMoves)
    if (k === 'use') { // a component: its shapes read once, drawn again at each place it is put
      const id = (n.getAttribute('href') || n.getAttribute('xlink:href') || '').replace(/^#/, '');
      // (the shader moves a shape's clip with its place, so a component's shapes keep their clip in the component's own
      // place: one per clip it is put in; Leo 12 Dec "bug?": the page's clip read where the page is cut logos and pills)
      const ux = num(n, 'x'), uy = num(n, 'y');
      const lc = CL ? [CL[0] - ux, CL[1] - uy, CL[2], CL[3], CL[4]] : null;
      const key = id + '|' + (lc ? lc.join(',') : '');
      let sym = syms.get(key);
      if (!sym) {
        const def = [...svg.querySelectorAll('symbol')].find((q) => q.id === id);
        if (!def || REC) return false;
        const nw = words.length;
        const was = CL;
        CL = lc;
        REC = [];
        const ok = walk(def.children);
        sym = REC;
        REC = null;
        CL = was;
        if (!ok || words.length !== nw) return false; // (a component's own shapes only: its words are the page's, outside it)
        syms.set(key, sym);
      }
      places.push(ux, uy);
      for (const si of sym) refs.push(si, places.length / 2 - 1);
      continue;
    }
    const how = pieceOf(n);
    if (how) { piece(n, how); continue; }
    if (k === 'foreignObject' && n.hasAttribute('data-text')) { wrap(n); continue; }
    if (k === 'g') { // a group: its shapes, cut to its clip (inside an outer clip: the inner one)
      const was = CL;
      const cid = /^url\(#([^)]+)\)$/.exec(n.getAttribute('clip-path') || '');
      if (cid && clips.get(cid[1])) CL = clips.get(cid[1])!;
      const moves = groupMoves(n);
      const [s0, w0] = [out.length / SHN, words.length];
      const ok = walk(n.children);
      if (moves) moveGroup(moves, s0, out.length / SHN, w0, words.length, cid && clips.get(cid[1]) ? null : was);
      CL = was;
      if (!ok) return false;
      continue;
    }
    if (k === 'image') { // a picture: loaded, then drawn into the words' picture
      const href = n.getAttribute('href') || n.getAttribute('xlink:href');
      if (!href) continue;
      const iw: Words = { x: num(n, 'x'), y: num(n, 'y'), size: 0, weight: '400', fill: '#000', anchor: 'start', str: '', op: Number(n.getAttribute('opacity') ?? 1), family: '', img: { w: num(n, 'width'), h: num(n, 'height'), key: new URL(href, base).href }, ...(CL ? { cl: CL } : {}) };
      words.push(iw);
      wd.push(0, 0, 1, 1);
      loads.push(fetch(new URL(href, base), { signal }).then((r) => r.blob()).then((bl) => createImageBitmap(bl)).then((b) => (iw.img!.b = b), () => {}));
      continue;
    }
    if (k === 'path' && n.hasAttribute('data-box')) { // a box with its own corners (each its radius, or smooth): the shader's
      const [bx, by, bw, bh] = n.getAttribute('data-box')!.split(/[\s,]+/).map(Number);
      put(n, bx, by, bw, bh, 0, 0);
      continue;
    }
    if (k === 'path' || k === 'polygon') { // a free shape: drawn as an icon is, its box its own
      const d = k === 'path' ? n.getAttribute('d') || '' : 'M' + (n.getAttribute('points') || '').trim() + 'Z';
      const sk = n.getAttribute('stroke');
      const sw = sk && sk !== 'none' ? Number(n.getAttribute('stroke-width') ?? 1) : 0;
      const bb = boxOf(d);
      if (!bb) continue;
      const [bx, by, bw, bh] = [bb.x - sw, bb.y - sw, bb.width + 2 * sw, bb.height + 2 * sw];
      const gl = lins.get(/^url\(#([^)]+)\)$/.exec(n.getAttribute('fill') || '')?.[1] || '');
      const grad: Lin | undefined = gl && { x1: bb.x + gl.at[0] * bb.width, y1: bb.y + gl.at[1] * bb.height, x2: bb.x + gl.at[2] * bb.width, y2: bb.y + gl.at[3] * bb.height, stops: gl.stops };
      words.push({ x: bx, y: by, size: bh, weight: '400', fill: '#000', anchor: 'start', str: '', op: Number(n.getAttribute('opacity') ?? 1), family: '', icon: { w: bw, h: bh, vb: [bx, by, bw, bh], color: n.getAttribute('fill') || '#000', paths: [{ d, fill: n.getAttribute('fill') ?? '#000', stroke: sk, sw, rule: n.getAttribute('fill-rule') || 'nonzero', cap: n.getAttribute('stroke-linecap') || 'butt', join: n.getAttribute('stroke-linejoin') || 'miter', op: 1, ...(grad ? { grad } : {}) }] }, ...(CL ? { cl: CL } : {}) });
      wd.push(0, 0, 1, 1);
      continue;
    }
    if (k === 'rect') put(n, num(n, 'x'), num(n, 'y'), num(n, 'width'), num(n, 'height'), num(n, 'rx') || num(n, 'ry'), turn(n));
    else if (k === 'circle') put(n, num(n, 'cx') - num(n, 'r'), num(n, 'cy') - num(n, 'r'), num(n, 'r') * 2, num(n, 'r') * 2, num(n, 'r'), 0);
    else if (k === 'ellipse') put(n, num(n, 'cx') - num(n, 'rx'), num(n, 'cy') - num(n, 'ry'), num(n, 'rx') * 2, num(n, 'ry') * 2, Math.min(num(n, 'rx'), num(n, 'ry')), 0);
    else if (k === 'line' || k === 'polyline') {
      const pts = k === 'line' ? [num(n, 'x1'), num(n, 'y1'), num(n, 'x2'), num(n, 'y2')] : (n.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number);
      const sw = Number(n.getAttribute('stroke-width') ?? 1);
      const col = n.getAttribute('stroke') || '#000';
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const [x1, y1, x2, y2] = pts.slice(i, i + 4);
        const len = Math.hypot(x2 - x1, y2 - y1) + sw; // (round caps: half the width past each end)
        const [cx, cy] = [(x1 + x2) / 2, (y1 + y2) / 2];
        const lineEl = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
        if (n.getAttribute('opacity')) lineEl.setAttribute('opacity', n.getAttribute('opacity')!);
        put(lineEl, cx - len / 2, cy - sw / 2, len, sw, sw / 2, (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI, col);
      }
    } else if (k === 'text') {
      const st = (a: string, d: string) => n.getAttribute(a) || (n as SVGElement).style?.getPropertyValue(a) || d;
      const [wx, wy] = [num(n, 'x'), num(n, 'y')];
      // its animations (fade, move): its 3 floats, each word's own; an animated opacity is the word's whole opacity
      const o = wd.length;
      let fades = false;
      for (const m of n.children) {
        if (m.localName !== 'animate' && m.localName !== 'animateTransform') continue;
        const name = m.localName === 'animateTransform' ? m.getAttribute('type') || 'translate' : m.getAttribute('attributeName') || '';
        const raw = (m.getAttribute('values') || `${m.getAttribute('from') ?? ''};${m.getAttribute('to') ?? ''}`).split(';').map((v) => v.trim()).filter(Boolean);
        const how: Record<string, [number[], (v: string) => number[]]> = { x: [[0], (v) => [+v - wx]], y: [[1], (v) => [+v - wy]], opacity: [[2], (v) => [+v]], translate: [[0, 1], (v) => { const q = (v.match(/-?[\d.]+/g) || []).map(Number); return [q[0] || 0, q[1] || 0]; }] };
        if (!how[name] || raw.length < 2) continue;
        fades ||= name === 'opacity';
        const kt = m.getAttribute('keyTimes')?.split(';').map(Number);
        const times = kt?.length === raw.length ? kt : raw.map((_, i) => i / (raw.length - 1));
        const sp = m.getAttribute('calcMode') === 'spline' ? (m.getAttribute('keySplines') || '').split(';').map((q) => q.trim().split(/[\s,]+/).map(Number)) : [];
        const rc = m.getAttribute('repeatCount');
        wanim.push({ at: how[name][0].map((i) => o + i), vals: raw.map(how[name][1]), times, ease: times.slice(1).map((_, i) => (sp[i]?.length === 4 ? sp[i] : null)), dur: secs(m.getAttribute('dur'), 1), begin: secs(m.getAttribute('begin')), rep: rc === 'indefinite' ? Infinity : Number(rc) || 1, freeze: m.getAttribute('fill') === 'freeze' });
      }
      wd.push(0, 0, 1, 1);
      // (data-max: no wider than that, cut with "…": CSS text-overflow: ellipsis)
      let str = n.textContent || '';
      const mx = Number(n.getAttribute('data-max')) || 0;
      if (mx) {
        mt.font = `${st('font-weight', '400')} ${st('font-size', '16').replace('px', '')}px ${st('font-family', 'system-ui')}`;
        if (mt.measureText(str).width > mx) { while (str && mt.measureText(str + '…').width > mx) str = str.slice(0, -1); str = str.trimEnd() + '…'; }
      }
      words.push({ x: wx, y: wy, size: Number(st('font-size', '16').replace('px', '')), weight: st('font-weight', '400'), fill: st('fill', '#000'), anchor: st('text-anchor', 'start'), str, op: fades ? 1 : Number(st('opacity', '1')), family: st('font-family', 'system-ui, -apple-system, sans-serif'), ...(CL ? { cl: CL } : {}) });
    } else if (k === 'svg') {
      const vb = (n.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
      const [w, h] = [num(n, 'width'), num(n, 'height')];
      if (vb.length !== 4 || !w || !h) return false;
      const paths = [...n.querySelectorAll('path')].map((q) => ({ d: q.getAttribute('d') || '', fill: q.getAttribute('fill'), stroke: q.getAttribute('stroke'), sw: Number(q.getAttribute('stroke-width') ?? 1), rule: q.getAttribute('fill-rule') || 'nonzero', cap: q.getAttribute('stroke-linecap') || 'butt', join: q.getAttribute('stroke-linejoin') || 'miter', op: Number(q.getAttribute('opacity') ?? 1) }));
      wd.push(0, 0, 1, 1);
      words.push({ x: num(n, 'x'), y: num(n, 'y'), size: h, weight: '400', fill: '#000', anchor: 'start', str: '', op: Number(n.getAttribute('opacity') ?? 1), family: '', icon: { w, h, vb, paths, color: n.getAttribute('color') || '#fff' }, ...(CL ? { cl: CL } : {}) });
    } else return false;
  }
  return true;
  };
  let ok = false;
  try { ok = walk(svg.children); } finally { VARS = null; }
  (liveSvg as Element | null)?.parentElement?.remove();
  if (!ok) return null;
  coverOf(words, wAt, out, refs, places, moved);
  if (vars) setWordVars(words, vars);
  await Promise.all(loads);
  return { d: new Float32Array(out), words, anim, wd: new Float32Array(wd), wanim, refs: new Uint32Array(refs), places: new Float32Array(places), vars };
};
// A frame's words, drawn once into a picture at `k` px a frame px (sharp until zoomed past it), each run its own place in it:
// where each sits in the frame (x, y, w, h, frame px) and in the picture (u0, v0, u1, v1).
// (demo) sdf: the words' letters as a distance field (alpha: how far a pixel is from a letter's edge, 0.5 on it), drawn by the
// GPU sharp at any zoom in their own colour (Item.sdf); the icons as they were, premultiplied. ?text=bitmap: the old way.
const SPREAD = 8; // (px of the atlas each side of an edge the distance reaches)
// The distance field, worked out in a worker (the main thread keeps painting: Leo 11 Dec, "atlas made off the main thread").
// One source as text, so the worker and the fallback run the same code: each cell's alpha → its distance to an edge.
const FIELD_JS = `function field(px, W, cells, S) {
  const p8 = new Uint8Array(px.buffer, px.byteOffset, px.length), p32 = new Uint32Array(px.buffer, px.byteOffset, px.length >> 2); // (plain bytes: a clamped array's every write is rounded and clamped)
  // (the arrays made once, as big as the biggest cell, not twice a cell; a distance past S + 2 is past the field's edge,
  // all the same there, so "far" is (S + 2)² not 1e20: Float32 is exact for it)
  let N = 0, L = 0;
  for (const c of cells) if (!c[4]) { N = Math.max(N, c[2] * c[3]); L = Math.max(L, c[2], c[3]); }
  const FAR = (S + 2) * (S + 2);
  const outer = new Float32Array(N), inner = new Float32Array(N), f = new Float32Array(L), d = new Float32Array(L), v = new Int32Array(L), z = new Float32Array(L + 1);
  // (each alpha's two squared distances, from a table of the 256 there are, not worked out a pixel)
  const OUT = new Float32Array(256), IN = new Float32Array(256);
  for (let b = 0; b < 256; b++) { const a = b / 255; OUT[b] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2; IN[b] = a <= 0 ? 0 : a >= 1 ? FAR : Math.max(0, a - 0.5) ** 2; }
  const one = (len) => {
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      const fq = f[q] + q * q;
      let s = (fq - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = (fq - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
    }
    for (let q = 0, j = 0; q < len; q++) { while (z[j + 1] < q) j++; const t = q - v[j]; d[q] = t * t + f[v[j]]; }
  };
  const edt = (g, w, h) => {
    // (a line all 0 or all far stays as it is: most of a word's cell is the clear round its letters, nothing to work out)
    for (let x = 0; x < w; x++) { let same = true; const f0 = g[x]; for (let y = 0, i = x; y < h; y++, i += w) { const q = g[i]; f[y] = q; if (q !== f0) same = false; } if (same && (f0 === 0 || f0 === FAR)) continue; one(h); for (let y = 0, i = x; y < h; y++, i += w) g[i] = d[y]; }
    for (let y = 0, r = 0; y < h; y++, r += w) { let same = true; const f0 = g[r]; for (let x = 0; x < w; x++) { const q = g[r + x]; f[x] = q; if (q !== f0) same = false; } if (same && (f0 === 0 || f0 === FAR)) continue; one(w); for (let x = 0; x < w; x++) g[r + x] = d[x]; }
  };
  for (const [x0, y0, w, h, keep] of cells) {
    if (keep) {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const o = (y * W + x) * 4, a = px[o + 3] / 255; px[o] *= a; px[o + 1] *= a; px[o + 2] *= a; }
      continue;
    }
    for (let y = 0, i = 0; y < h; y++) for (let x = 0, o = ((y0 + y) * W + x0) * 4 + 3; x < w; x++, i++, o += 4) { const b = p8[o]; outer[i] = OUT[b]; inner[i] = IN[b]; }
    edt(outer, w, h); edt(inner, w, h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0, o = (y0 + y) * W + x0; x < w; x++, i++, o++) {
      const oi = outer[i], ii = inner[i];
      const v = oi >= FAR ? 0 : ii >= FAR ? 255 : Math.max(0, Math.min(255, Math.round(255 * (0.5 - (Math.sqrt(oi) - Math.sqrt(ii)) / (2 * S)))));
      p32[o] = v * 0x01010101; // (all four bytes the same: one write)
    }
  }
  return px;
}`;
// (a few workers, each the cells of about the same area: a frame's first field in about a quarter of the time)
let fieldWorkers: Worker[] | null | undefined;
let fieldN = 0;
const fieldOne = (w: Worker, px: Uint8ClampedArray, W: number, cells: number[][]) => {
  const id = ++fieldN;
  return new Promise<Uint8ClampedArray>((ok) => {
    const on = (e: MessageEvent) => { if (e.data.id !== id) return; w.removeEventListener('message', on); ok(e.data.px); };
    w.addEventListener('message', on);
    w.postMessage({ id, px, W, cells, S: SPREAD }, [px.buffer]);
  });
};
const fieldOf = async (px: Uint8ClampedArray, W: number, cells: number[][]): Promise<Uint8ClampedArray> => {
  if (fieldWorkers === undefined) {
    try {
      const url = URL.createObjectURL(new Blob([`${FIELD_JS}\nonmessage = (e) => { const { id, px, W, cells, S } = e.data; field(px, W, cells, S); postMessage({ id, px }, [px.buffer]); };`], { type: 'text/javascript' }));
      const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
      fieldWorkers = Array.from({ length: n }, () => new Worker(url));
    } catch { fieldWorkers = null; }
  }
  if (!fieldWorkers) return new Function('px', 'W', 'cells', 'S', `${FIELD_JS}; return field(px, W, cells, S);`)(px, W, cells, SPREAD);
  const ws = fieldWorkers, area = cells.reduce((a, c) => a + c[2] * c[3], 0);
  if (ws.length === 1 || cells.length < 2 || area < 200_000) return fieldOne(ws[0], px, W, cells);
  // (biggest first, each to the worker with the least so far; each worker a copy of the picture, its own cells copied back)
  const parts: number[][][] = ws.map(() => []), load = ws.map(() => 0);
  for (const c of [...cells].sort((a, b) => b[2] * b[3] - a[2] * a[3])) { const j = load.indexOf(Math.min(...load)); parts[j].push(c); load[j] += c[2] * c[3]; }
  const outs = await Promise.all(parts.map((cs, j) => (cs.length ? fieldOne(ws[j], j ? px.slice() : px.slice(), W, cs) : null)));
  outs.forEach((o, j) => { if (o) for (const [x0, y0, w, h] of parts[j]) for (let y = y0; y < y0 + h; y++) px.set(o.subarray((y * W + x0) * 4, (y * W + x0 + w) * 4), (y * W + x0) * 4); });
  return px;
};
// (an icon whose paths are all one colour: a distance field in that colour, as letters; else a picture as before)
const oneColour = (ic: Icon): string | null => {
  if (ic.paths.some((q) => q.grad)) return null;
  const cs = new Set(ic.paths.flatMap((q) => [q.fill, q.stroke].filter((v) => v && v !== 'none').map((v) => (v === 'currentColor' ? ic.color : v!))));
  if (ic.paths.some((q) => q.fill == null && !q.stroke)) cs.add(ic.color);
  return cs.size === 1 ? [...cs][0] : null;
};
// (each run's cell of the distance field, by what was drawn in it; at most FIELD_CAP bytes, the longest unused dropped)
const FIELDS = new Map<string, Uint8ClampedArray>();
const FIELD_CAP = 64 << 20;
let fieldBytes = 0;
const SDF = !/[?&]text=bitmap\b/.test(typeof location === 'undefined' ? '' : location.search);
// A run's item: where its cell (at, in a picture width × height) is drawn on the frame, and in what colour.
type Run = { w: Words; pw: number; ph: number; asc: number; pad: number; ls?: number };
const itemOf = (r: Run, at: { x: number; y: number }, width: number, height: number, k: number, sdf: boolean): WordItem => {
  const { w } = r;
  const cl = { ...(w.cl ? { cl: w.cl } : {}), ...(w.z != null ? { z: w.z } : {}), ...(w.so ? { so: w.so } : {}), ...(w.clm ? { clm: w.clm } : {}) };
  const uv = [at.x / width, at.y / height, (at.x + r.pw) / width, (at.y + r.ph) / height] as const;
  if (w.img) return { x: w.x - r.pad / k, y: w.y - r.pad / k, w: r.pw / k, h: r.ph / k, uv, str: '', ...cl, ...(w.z != null ? { z: w.z } : {}) };
  if (w.icon) {
    const one = sdf && oneColour(w.icon);
    const col = one ? ((c) => [c[0], c[1], c[2], c[3] * w.op] as [number, number, number, number])(rgbaOf(one)) : undefined;
    return { x: w.x - r.pad / k, y: w.y - r.pad / k, w: r.pw / k, h: r.ph / k, uv, str: '', ...(col ? { sdf: col } : {}), ...cl };
  }
  const tw = (r.pw - 2 * r.pad) / k;
  const fx = w.anchor === 'middle' ? w.x - tw / 2 : w.anchor === 'end' ? w.x - tw : w.x;
  const col = sdf ? ((c) => [c[0], c[1], c[2], c[3] * w.op] as [number, number, number, number])(rgbaOf(w.fill)) : undefined;
  return { x: fx - r.pad / k, y: w.y - (r.asc + r.pad) / k, w: r.pw / k, h: r.ph / k, uv, str: w.str, ...(col ? { sdf: col } : {}), ...cl };
};
/** Where each run's cell is in the words' picture, kept for the next save (textsOf's prev): its size and where the next
 *  new cell goes, and each run's cells by what is drawn in it. */
export type WordsLayout = { k: number; width: number; height: number; x: number; y: number; row: number; slots: Map<string, Slot[]> };
/** A cell of the words' picture: x, y, w, h (as big as the run in it, or bigger: a word gone's, taken by a smaller one). */
type Slot = [number, number, number, number];
export type WordItem = { x: number; y: number; w: number; h: number; uv: readonly [number, number, number, number]; str: string; sdf?: [number, number, number, number]; cl?: number[]; z?: number; so?: number[]; clm?: 1 };
/** The words' picture, whole (bitmap), or, given the last one's layout (prev) and room in it, only the cells that changed
 *  (patch: their pixels in a small picture of their own, and where each goes: x, y in it, w, h, to x, to y), as a
 *  CALayer's setNeedsDisplayInRect redraws only the part that changed. */
export const textsOf = async (words: Words[], k = 4, sdf = SDF, prev?: WordsLayout): Promise<{ bitmap?: ImageBitmap | { data: Uint8Array; width: number; height: number }; patch?: { data: Uint8Array; width: number; height: number; cells: [number, number, number, number, number, number][] }; items: WordItem[]; layout?: WordsLayout } | null> => {
  words = words.filter((w) => !w.img || w.img.b); // (a picture that did not load: none)
  if (!words.length) return null;
  const m = new OffscreenCanvas(1, 1).getContext('2d')!;
  const runs = words.map((w) => {
    if (w.img) return { w, pw: Math.max(1, Math.ceil(w.img.w * k)) + 4, ph: Math.max(1, Math.ceil(w.img.h * k)) + 4, asc: 0, pad: 2 }; // (2 px clear round it: no neighbour bleeds in)
    if (w.icon) { const ip = sdf && oneColour(w.icon) ? Math.max(ICON_PAD, SPREAD + 2) : ICON_PAD; return { w, pw: Math.ceil(w.icon.w * k) + 2 * ip, ph: Math.ceil(w.icon.h * k) + 2 * ip, asc: 0, pad: ip }; }
    // (its width as the page has it, at its own size: drawn k times bigger, a system font turns to its display cut, narrower;
    // the letters spaced out to the page's width. A wrapped line's runs had gaps between them: Leo 11 Dec)
    m.font = `${w.weight} ${w.size}px ${w.family}`;
    const w1 = m.measureText(w.str).width * k;
    m.font = `${w.weight} ${w.size * k}px ${w.family}`;
    const t0 = m.measureText(w.str);
    const ls = w.str.length > 1 ? (w1 - t0.width) / w.str.length : 0;
    const t = { width: Math.max(w1, t0.width), fontBoundingBoxAscent: t0.fontBoundingBoxAscent, fontBoundingBoxDescent: t0.fontBoundingBoxDescent };
    const [asc, desc] = [t.fontBoundingBoxAscent ?? w.size * k * 0.8, t.fontBoundingBoxDescent ?? w.size * k * 0.2];
    const pad = sdf ? SPREAD + 2 : 2;
    return { w, pw: Math.ceil(t.width) + 2 * pad, ph: Math.ceil(asc + desc) + 2 * pad, asc, pad, ls };
  });
  // (what is drawn in a run's cell: the same key, the same pixels, wherever the cell is; a picture has none, drawn each time)
  // (a picture: by where it came from, its size, opacity and clip where it is; a picture with nothing to know it by, none)
  const keys = runs.map((r) => (!sdf ? '' : r.w.img ? (r.w.img.key ? JSON.stringify(['img', r.w.img.key, r.pw, r.ph, k, r.w.op, r.w.cl ? r.w.cl.map((v, j) => v - (j === 0 ? r.w.x : j === 1 ? r.w.y : 0)) : 0]) : '') : JSON.stringify([r.pw, r.ph, r.pad, r.ls ?? 0, k, r.w.str, r.w.size, r.w.weight, r.w.family, r.w.icon ?? 0, r.w.icon ? r.w.op : 0])));
  // The last picture's cells kept where they are; a new run's cell put after the last one, in its row or a new row under
  // it; no room left: the whole picture made again.
  if (prev && sdf && prev.k === k) {
    const free = new Map([...prev.slots].map(([key, s]) => [key, s.slice()]));
    let { x: nx, y: ny, row: nrow } = prev;
    const slots = new Map<string, Slot[]>();
    const fresh: number[] = [];
    // (cells left from words gone: a new word takes the smallest it fits in, the rest of it cleared)
    const taken = new Set<string>(keys.filter(Boolean));
    const spare = [...prev.slots].flatMap(([key, s]) => (taken.has(key) ? [] : s)).sort((a, b) => a[2] * a[3] - b[2] * b[3]);
    const pat = runs.map((r, i) => {
      const own = keys[i] && free.get(keys[i])?.pop();
      if (own) return own;
      const j = spare.findIndex((q) => q[2] >= r.pw && q[3] >= r.ph);
      fresh.push(i);
      if (j >= 0) return spare.splice(j, 1)[0];
      if (nx + r.pw > prev.width) [nx, ny, nrow] = [0, ny + nrow, 0];
      const p: Slot = [nx, ny, r.pw, r.ph];
      nx += r.pw;
      nrow = Math.max(nrow, r.ph);
      return p;
    });
    if (ny + nrow <= prev.height && runs.every((r) => r.pw <= prev.width)) {
      runs.forEach((_, i) => keys[i] && (slots.get(keys[i]) || slots.set(keys[i], []).get(keys[i])!).push(pat[i]));
      const layout = { ...prev, x: nx, y: ny, row: nrow, slots };
      const items = runs.map((r, i) => itemOf(r, { x: pat[i][0], y: pat[i][1] }, prev.width, prev.height, k, sdf));
      if (!fresh.length) return { items, layout };
      // the new cells drawn in a strip of their own, their fields worked out there, and each written to its place
      const part = await textsOf(fresh.map((i) => words[i]), k, sdf);
      if (!part?.bitmap || !('data' in part.bitmap) || !part.layout) return textsOf(words, k, sdf);
      const pw = part.layout.width, ph = part.layout.height;
      // (each new cell, and the rest of a bigger cell it took cleared: sx -1)
      const cells = fresh.flatMap((i, j) => {
        const u = part.items[j].uv, [x, y, w, h] = pat[i], r = runs[i];
        const c: [number, number, number, number, number, number][] = [[Math.round(u[0] * pw), Math.round(u[1] * ph), r.pw, r.ph, x, y]];
        if (w > r.pw) c.push([-1, 0, w - r.pw, h, x + r.pw, y]);
        if (h > r.ph) c.push([-1, 0, r.pw, h - r.ph, x, y + r.ph]);
        return c;
      });
      return { patch: { data: part.bitmap.data, width: part.bitmap.width, height: part.bitmap.height, cells }, items, layout };
    }
  }
  // As square as it packs (a page of many words in one narrow strip ran past 4096 and lost the rest: Leo, 11 Dec, a trade
  // page's order panel with no words on it)
  const area = runs.reduce((s, r) => s + r.pw * r.ph, 0);
  const width = Math.min(4096, Math.max(...runs.map((r) => r.pw), Math.ceil(Math.sqrt(area) * 1.15)));
  let [x, y, row] = [0, 0, 0];
  const at = runs.map((r) => {
    if (x + r.pw > width) [x, y, row] = [0, y + row, 0];
    const p = { x, y };
    x += r.pw;
    row = Math.max(row, r.ph);
    return p;
  });
  // Still more than a picture holds: drawn less sharp, never cut
  if (y + row > 4096 && k > 1) return textsOf(words, Math.max(1, k * Math.sqrt(4096 / (y + row)) * 0.95), sdf);
  const layoutOf = (): WordsLayout => {
    const slots = new Map<string, Slot[]>();
    runs.forEach((r, i) => keys[i] && (slots.get(keys[i]) || slots.set(keys[i], []).get(keys[i])!).push([at[i].x, at[i].y, r.pw, r.ph]));
    return { k, width, height, x, y, row, slots };
  };
  const height = Math.min(4096, y + row + Math.max(Math.ceil((y + row) / 4), 3 * Math.max(...runs.map((r) => r.ph)))); // (room under it for the next saves' new words: a quarter more, or three rows of its tallest)
  const cv = new OffscreenCanvas(width, height);
  const g = cv.getContext('2d')!;
  const items = runs.map((r, i) => {
    const { w } = r;
    const cl = w.cl ? { cl: w.cl } : {};
    if (w.img) { // a picture, cut to its clip's rounded box (an avatar's circle)
      g.save();
      g.beginPath();
      g.rect(at[i].x, at[i].y, r.pw, r.ph);
      g.clip();
      const [ix, iy, iw, ih] = [at[i].x + r.pad, at[i].y + r.pad, r.pw - 2 * r.pad, r.ph - 2 * r.pad];
      if (w.cl) { g.beginPath(); g.roundRect(ix + (w.cl[0] - w.x) * k, iy + (w.cl[1] - w.y) * k, w.cl[2] * k, w.cl[3] * k, w.cl[4] * k); g.clip(); }
      g.globalAlpha = w.op;
      // (as the page's own: covering its box, the middle of the picture kept)
      const b = w.img.b!, sc = Math.max(iw / b.width, ih / b.height), [sw, sh] = [iw / sc, ih / sc];
      g.drawImage(b, (b.width - sw) / 2, (b.height - sh) / 2, sw, sh, ix, iy, iw, ih);
      g.restore();
      return itemOf(r, at[i], width, height, k, sdf);
    }
    if (w.icon) {
      const ic = w.icon;
      g.save();
      g.beginPath();
      g.rect(at[i].x, at[i].y, r.pw, r.ph); // (stay in its own cell of the picture)
      g.clip();
      g.globalAlpha = w.op;
      g.translate(at[i].x + r.pad, at[i].y + r.pad);
      g.scale((k * ic.w) / ic.vb[2], (k * ic.h) / ic.vb[3]);
      g.translate(-ic.vb[0], -ic.vb[1]);
      const one = sdf && oneColour(ic);
      for (const q of ic.paths) {
        const p2 = new Path2D(q.d);
        const c = (v: string | null) => (one ? '#fff' : v === 'currentColor' ? ic.color : v);
        g.globalAlpha = one ? q.op : w.op * q.op;
        if (q.grad) { const lg = g.createLinearGradient(q.grad.x1, q.grad.y1, q.grad.x2, q.grad.y2); for (const [o, sc] of q.grad.stops) lg.addColorStop(o, sc); g.fillStyle = lg; g.fill(p2, q.rule as CanvasFillRule); }
        else if (q.fill !== 'none' && !(q.fill == null && q.stroke)) ((g.fillStyle = c(q.fill) || ic.color), g.fill(p2, q.rule as CanvasFillRule));
        if (q.stroke && q.stroke !== 'none') ((g.strokeStyle = c(q.stroke)!), (g.lineWidth = q.sw), (g.lineCap = q.cap as CanvasLineCap), (g.lineJoin = q.join as CanvasLineJoin), g.stroke(p2));
      }
      g.restore();
      return itemOf(r, at[i], width, height, k, sdf);
    }
    g.font = `${w.weight} ${w.size * k}px ${w.family}`;
    g.fillStyle = sdf ? '#fff' : w.fill;
    g.globalAlpha = sdf ? 1 : w.op;
    g.textBaseline = 'alphabetic';
    (g as unknown as { letterSpacing: string }).letterSpacing = `${r.ls || 0}px`;
    // (kept in its own cell: a letter that reaches past it no longer marks the next word's, so a word's cell is the same
    // wherever it lands, and its kept field is exact)
    g.save();
    g.beginPath();
    g.rect(at[i].x, at[i].y, r.pw, r.ph);
    g.clip();
    g.fillText(w.str, at[i].x + r.pad, at[i].y + r.pad + r.asc);
    g.restore();
    (g as unknown as { letterSpacing: string }).letterSpacing = '0px';
    return itemOf(r, at[i], width, height, k, sdf);
  });
  if (!sdf) return { bitmap: cv.transferToImageBitmap(), items, layout: layoutOf() };
  // the letters' cells become distances; the icons' pixels premultiplied (uploaded as they are, not by the browser)
  // (a run seen before, the same letters at the same size and spacing: its cell of the field kept from then, not worked out
  // again: a save that changes one word works out one word's field, not the page's; ~27 ms of a cooking frame's 29)
  const fk = keys.map((key, i) => (runs[i].w.img ? '' : key)); // (the fields kept: words and icons, not pictures)
  const cells = runs.flatMap((r, i) => (fk[i] && FIELDS.has(fk[i]) ? [] : [[at[i].x, at[i].y, r.pw, r.ph, r.w.img || (r.w.icon && !oneColour(r.w.icon)) ? 1 : 0]]));
  const id0 = g.getImageData(0, 0, width, height).data;
  const px = cells.length ? await fieldOf(id0, width, cells) : id0;
  runs.forEach((r, i) => {
    const key = fk[i];
    if (!key) return;
    const { x: cx, y: cy } = at[i], row = r.pw * 4, kept = FIELDS.get(key);
    if (kept) { for (let y = 0; y < r.ph; y++) px.set(kept.subarray(y * row, (y + 1) * row), ((cy + y) * width + cx) * 4); FIELDS.delete(key); FIELDS.set(key, kept); return; } // (used: last out)
    const cell = new Uint8ClampedArray(row * r.ph);
    for (let y = 0; y < r.ph; y++) cell.set(px.subarray(((cy + y) * width + cx) * 4, ((cy + y) * width + cx) * 4 + row), y * row);
    FIELDS.set(key, cell);
    fieldBytes += cell.length;
  });
  for (const [key, c] of FIELDS) { if (fieldBytes <= FIELD_CAP) break; FIELDS.delete(key); fieldBytes -= c.length; } // (the longest unused go first)
  return { bitmap: { data: new Uint8Array(px.buffer), width, height }, items, layout: layoutOf() };
};

// A word stays over all the shapes (one draw for them) unless a shape drawn after it, with a fill, overlaps it: then it is
// drawn in among them, after the shapes before it (paint.ts: the shapes, it, then the rest over it).
const coverOf = (words: Words[], at: number[], d: number[], refs: number[], places: number[], moved = false) => {
  const n = refs.length / 2;
  words.forEach((w, i) => {
    if (w.z != null || at[i] >= n) return;
    if (moved) return void (w.z = at[i]); // (shapes that move may cover it at some time: in its place among them, always)
    let bx: number, by: number, bw: number, bh: number;
    if (w.img) [bx, by, bw, bh] = [w.x, w.y, w.img.w, w.img.h];
    else if (w.icon) [bx, by, bw, bh] = [w.x, w.y, w.icon.w, w.icon.h];
    else {
      bw = w.str.length * w.size * 0.6; bh = w.size * 1.3; by = w.y - w.size;
      bx = w.anchor === 'middle' ? w.x - bw / 2 : w.anchor === 'end' ? w.x - bw : w.x;
    }
    for (let j = at[i]; j < n; j++) {
      const si = refs[j * 2], pl = refs[j * 2 + 1], o = si * SHN;
      if (d[o + 17] <= 0 || d[o + 18] >= 1) continue; // (no fill to cover with)
      const x = d[o] + places[pl * 2], y = d[o + 1] + places[pl * 2 + 1];
      if (x < bx + bw && x + d[o + 2] > bx && y < by + bh && y + d[o + 3] > by) { w.z = at[i]; break; }
    }
  });
};
