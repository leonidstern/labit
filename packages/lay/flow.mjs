// flow.mjs: a lay file's screens played as an iOS app moves between them (Leo, 12 Dec: "build cool gym training app and
// show all ios transitions"). A `flow` block in the .lay names the steps; lay's screens are compiled as always, then each
// screen is a layer that moves (push, sheet, zoom…) on one timeline, with SwiftUI's springs.
//   node flow.mjs gym.lay [outDir]  →  gym.flow.html   (one SVG: every layer's <animateTransform>, the GPU board plays it)
//                                      gym.flow.web.html (the HTML twin: lay's own HTML per screen, Web Animations, same keys)
//                                      gym.flow.json     (the timeline: each step's start, its spring, its settle time)
//
// flow "Gym" [wait=0.9] [loop=1]
//   push "Today" "Workout"            a navigation push: the new screen in from the right, the old one a third left, dimmed
//   pop                               back: the last push undone
//   sheet "Workout" "Rest timer"      a page sheet up from the bottom; the screen under it shrinks and darkens
//   dismiss                           the last sheet down
//   cover "Today" "Live set"          a full-screen cover up from the bottom
//   uncover                           the last cover down
//   zoom "Workout" "Exercise" "Bench press"   iOS 18's zoom: the new screen grows out of the card with those words
//   unzoom                            the last zoom back into its card
//   hero "Today" "Workout" "Push day" matched geometry: the card with those words flies to its place in the new screen,
//                                     what is in it cross-fades, the rest of the screens cross-fade
//   tab "Today" "Progress"            a tab switch: a cross-fade
//   bounce "Workout" "PR"             the card with those words pops in with a bouncy spring
// Each step takes spring=duration,bounce (SwiftUI's .spring(duration:bounce:)), wait= (seconds held before it).
import fs from 'node:fs';
import path from 'node:path';
import { compile } from './lay.mjs';

// ── SwiftUI's spring (duration, bounce), as WWDC23 "Animate with springs" gives it: mass 1, stiffness (2π/duration)²,
// damping 4π(1 − bounce)/duration. Its progress from 0 to 1 at t seconds, and when it has settled (within 0.1%).
export const spring = (duration = 0.5, bounce = 0) => {
  const w = (2 * Math.PI) / duration, z = 1 - bounce; // (z: damping ratio; bounce 0 is critically damped)
  const at = (t) => {
    if (t <= 0) return 0;
    if (z >= 1) return 1 - Math.exp(-w * t) * (1 + w * t);
    const wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  };
  let settle = 0;
  for (let t = 0; t < 3; t += 1 / 240) if (Math.abs(1 - at(t)) > 0.001) settle = t + 1 / 240;
  return { at, settle: Math.min(settle, 3), duration, bounce };
};
// the same spring as CSS linear() (an easing a stylesheet can use: what the HTML twin's export offers besides the keys)
export const cssLinear = (sp, n = 40) => `linear(${Array.from({ length: n + 1 }, (_, i) => +sp.at((i / n) * sp.settle).toFixed(4)).join(', ')})`;

const DEFAULTS = { push: [0.5, 0], pop: [0.5, 0], sheet: [0.5, 0], dismiss: [0.45, 0], cover: [0.5, 0], uncover: [0.45, 0], zoom: [0.5, 0.1], unzoom: [0.45, 0], hero: [0.55, 0.15], tab: [0.3, 0], bounce: [0.5, 0.45] };
const STEPS = Object.keys(DEFAULTS);
const FPS = 60; // (keys a second while something moves: the board eases straight between them)
const n2 = (v) => +v.toFixed(2);

// ── a .lay with a flow block: the block out (lay doesn't know it), the rest compiled
const splitFlow = (src) => {
  const lines = src.split('\n'), keep = [], flow = [];
  let inFlow = false;
  lines.forEach((ln, i) => {
    if (/^flow\b/.test(ln)) { inFlow = true; flow.push([ln, i + 1]); keep.push(''); return; }
    if (inFlow && (/^\s+\S/.test(ln) || !ln.trim())) { flow.push([ln, i + 1]); keep.push(''); return; }
    inFlow = false;
    keep.push(ln);
  });
  return { rest: keep.join('\n'), flow };
};
const toks = (ln) => [...ln.matchAll(/([\w-]+)=("[^"]*"|\S+)|"([^"]*)"|(\S+)/g)].map((m) => (m[1] ? { k: m[1], v: m[2].replace(/^"|"$/g, '') } : m[3] !== undefined ? { s: m[3] } : { w: m[4] }));
const parseFlow = (lines) => {
  if (!lines.length) throw new Error('flow: no flow block (flow "Name", then a step a line: push "A" "B", sheet, zoom…)');
  const head = toks(lines[0][0].replace(/^flow\b/, ''));
  const opt = Object.fromEntries(head.filter((t) => t.k).map((t) => [t.k, t.v]));
  const steps = lines.slice(1).map(([ln, at]) => [ln.replace(/#.*$/, '').trim(), at]).filter(([ln]) => ln).map(([ln, line]) => {
    const t = toks(ln), kind = t[0].w;
    if (!STEPS.includes(kind)) throw new Error(`flow line ${line}: no "${kind}" step (${STEPS.join(', ')})`);
    const o = Object.fromEntries(t.filter((q) => q.k).map((q) => [q.k, q.v]));
    const [dur, bounce] = (o.spring || DEFAULTS[kind].join(',')).split(',').map(Number);
    return { kind, names: t.filter((q) => q.s !== undefined).map((q) => q.s), sp: spring(dur, bounce ?? 0), wait: o.wait != null ? +o.wait : +(opt.wait ?? 0.9), line };
  });
  return { name: head.find((t) => t.s !== undefined)?.s || 'Flow', steps, loop: opt.loop !== '0', bar: +(opt.bar || 0) };
};

// ── a screen's SVG as leaves: each drawn thing with its box, groups and defs kept in place (a part is taken out of them)
const attrsOf = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const tokenize = (body) => {
  const out = [];
  const re = /<(clipPath|linearGradient|radialGradient|filter|text|svg|foreignObject|symbol|pattern|mask)\b[^>]*>[\s\S]*?<\/\1>|<g\b[^>]*>|<\/g>|<[a-zA-Z]+\b[^>]*\/>/g;
  for (const m of body.matchAll(re)) {
    const s = m[0], tag = /^<\/?(\w+)/.exec(s)[1];
    if (s.startsWith('</g')) out.push({ t: 'close', s });
    else if (tag === 'g') out.push({ t: 'open', s });
    else if (['clipPath', 'linearGradient', 'radialGradient', 'filter', 'symbol', 'pattern', 'mask'].includes(tag)) out.push({ t: 'def', s, tag });
    else out.push({ t: 'leaf', s, tag, box: boxOf(s, tag) });
  }
  return out;
};
const boxOf = (s, tag) => {
  const a = attrsOf(s.slice(0, s.indexOf('>') + 1)), n = (k) => +a[k] || 0;
  if (tag === 'rect' || tag === 'image' || tag === 'svg' || tag === 'foreignObject') return [n('x'), n('y'), n('width'), n('height')];
  if (tag === 'path' && a['data-box']) return a['data-box'].split(/[\s,]+/).map(Number);
  if (tag === 'circle') return [n('cx') - n('r'), n('cy') - n('r'), 2 * n('r'), 2 * n('r')];
  if (tag === 'text') { const sz = +a['font-size'] || 14; return [n('x'), n('y') - sz * 0.8, 1, sz]; }
  if (tag === 'line') return [Math.min(n('x1'), n('x2')), Math.min(n('y1'), n('y2')), Math.abs(n('x2') - n('x1')), Math.abs(n('y2') - n('y1'))];
  const pts = (a.points || a.d || '').match(/-?[\d.]+/g)?.map(Number) || [];
  const xs = pts.filter((_, i) => i % 2 === 0), ys = pts.filter((_, i) => i % 2 === 1);
  return xs.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)] : [0, 0, 0, 0];
};
// a drawn thing moved by dx, dy (a component's <use> written out where it is put: each place then moves on its own)
const shift = (s, dx, dy) => {
  const head = s.slice(0, s.indexOf('>') + 1), rest = s.slice(head.length);
  let h = head.replace(/\b(x|cx|x1|x2)="(-?[\d.]+)"/g, (m, k, v) => `${k}="${n2(+v + dx)}"`).replace(/\b(y|cy|y1|y2)="(-?[\d.]+)"/g, (m, k, v) => `${k}="${n2(+v + dy)}"`);
  h = h.replace(/data-box="([^"]+)"/, (m, v) => { const q = v.split(/\s+/).map(Number); return `data-box="${n2(q[0] + dx)} ${n2(q[1] + dy)} ${q[2]} ${q[3]}"`; });
  h = h.replace(/\bpoints="([^"]+)"/, (m, v) => `points="${v.trim().split(/[\s,]+/).map((q, i) => n2(+q + (i % 2 ? dy : dx))).join(' ')}"`);
  if (/^<path\b/.test(h)) h = h.replace(/\bd="([^"]+)"/, (m, d) => `d="${shiftPath(d, dx, dy)}"`);
  return h + rest;
};
const shiftPath = (d, dx, dy) => d.replace(/([MLHVACSQTZmlhvacsqtz])([^MLHVACSQTZmlhvacsqtz]*)/g, (m, c, args) => {
  const v = (args.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
  if (c !== c.toUpperCase() || c === 'Z') return m; // (relative moves stay as they are)
  const xy = (i) => (i % 2 ? dy : dx);
  const out = c === 'H' ? v.map((q) => q + dx) : c === 'V' ? v.map((q) => q + dy) : c === 'A' ? v.map((q, i) => (i % 7 === 5 ? q + dx : i % 7 === 6 ? q + dy : q)) : v.map((q, i) => q + xy(i));
  return c + out.map(n2).join(' ');
});
const unuse = (svg) => {
  const syms = Object.fromEntries([...svg.matchAll(/<symbol id="([^"]+)"[^>]*>([\s\S]*?)<\/symbol>/g)].map((m) => [m[1], m[2]]));
  return svg.replace(/<use href="#([^"]+)" x="(-?[\d.]+)" y="(-?[\d.]+)"\/>/g, (m, id, x, y) => tokenize(syms[id] || '').map((t) => (t.t === 'leaf' ? shift(t.s, +x, +y) : t.s)).join(''));
};
// a screen: its body (shapes, no <svg> round them), its page colour, its leaves
let SCR = 0;
const screenOf = (sc) => {
  const pre = `s${SCR++}-`; // (each screen's ids its own: lay numbers them from 0 in every screen)
  const svg = unuse(sc.svg).replace(/\bid="([^"]+)"/g, `id="${pre}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${pre}$1)`).replace(/href="#([^"]+)"/g, `href="#${pre}$1"`);
  const body = svg.slice(svg.indexOf('</defs>') + 7, svg.lastIndexOf('</svg>'));
  const web = sc.html.slice(sc.html.indexOf('</style>') + 8).trim();
  const style = /<style>([\s\S]*?)<\/style>/.exec(sc.html)?.[1] || '';
  // (its colours by name: the page's CSS variables, and the same as data-vars the board reads)
  const vars = /data-vars='([^']*)'/.exec(sc.svg)?.[1] || '';
  const svgStyle = /<style>([\s\S]*?)<\/style>/.exec(sc.svg)?.[1] || '';
  return { name: sc.name, w: sc.w, h: sc.h, toks: tokenize(body), web, style, svgStyle, vars, marks: sc.marks };
};
const inside = (b, c, e = 0.5) => b[0] >= c[0] - e && b[1] >= c[1] - e && b[0] + b[2] <= c[0] + c[2] + e && b[1] + b[3] <= c[1] + c[3] + e;
const textOf = (s) => s.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
// the card that holds these words: the smallest filled box round them that isn't the whole screen
const cardOf = (scr, words) => {
  const tx = scr.toks.filter((t) => t.t === 'leaf' && t.tag === 'text' && textOf(t.s).trim() === words);
  if (!tx.length) throw new Error(`"${words}": no such words in screen "${scr.name}"`);
  const at = tx[0].box;
  const boxes = scr.toks.filter((t) => t.t === 'leaf' && (t.tag === 'rect' || (t.tag === 'path' && /data-box/.test(t.s))) && !/fill="none"/.test(t.s) && /fill="/.test(t.s))
    .filter((t) => inside([at[0], at[1], 1, 1], t.box, 0) && !(t.box[2] >= scr.w - 1 && t.box[3] >= scr.h - 1));
  if (!boxes.length) throw new Error(`"${words}" in "${scr.name}": in no box with a fill (give the card bg=)`);
  const card = boxes.sort((p, q) => p.box[2] * p.box[3] - q.box[2] * q.box[3])[0];
  const a = attrsOf(card.s.slice(0, card.s.indexOf('>') + 1));
  const r = a['data-r'] ? +a['data-r'].split(' ')[0] : +a.rx || 0;
  return { tok: card, box: card.box, r, fill: a.fill, words };
};
// a screen's leaves in a box, taken out as a part of their own (the rest stays the screen's); the card's own box out too
const takePart = (scr, box, dropCard) => {
  const part = [];
  scr.toks = scr.toks.map((t) => (t.t === 'leaf' && inside(t.box, box) ? (t !== dropCard && part.push(t), { ...t, t: 'gone' }) : t));
  return part;
};
const svgOfToks = (ts) => ts.filter((t) => t.t !== 'gone').map((t) => t.s).join('');

// ── the timeline: each layer's place at every key (translate x y, scale about its origin, opacity)
export const flowOf = (src, base) => {
  const t0 = performance.now();
  const { rest, flow } = splitFlow(src);
  const F = parseFlow(flow);
  const raw = compile(rest, base, { mark: true });
  const ms = { lay: performance.now() - t0 }; // (the time: lay laying out the screens, then the timeline; the profile reads it)
  const byName = new Map(raw.map((sc) => [sc.name, sc]));
  const W = raw[0].w, H = raw[0].h;
  const get = (nm, step) => { const sc = byName.get(nm); if (!sc) throw new Error(`flow line ${step.line}: no screen "${nm}" (${[...byName.keys()].join(', ')})`); return sc; };
  // the times: each step held (wait), then moving (its spring, sampled FPS a second)
  const times = [0];
  const marks = [];
  let T = 0;
  for (const st of F.steps) {
    T += st.wait;
    times.push(T);
    const n = Math.ceil(st.sp.settle * FPS);
    marks.push({ start: T, len: st.sp.settle, i0: times.length - 1, n });
    for (let i = 1; i <= n; i++) times.push(T + (i / n) * st.sp.settle);
    T += st.sp.settle;
  }
  T += F.steps.at(-1)?.wait ?? 1; // (the last screen held before it all starts again)
  times.push(T);
  const K = times.length;
  // layers: one per screen (in the order they first come, over those before), a dim over each, parts and flying cards
  const layers = [];
  // (every layer's point p is at p·s + t: a scale about a point P is written as its translate, P·(1 − s))
  const layer = (o) => { const l = { a: Array(K).fill(0), s: Array(K).fill(1), t: Array.from({ length: K }, () => [0, 0]), segs: [], ...o }; layers.push(l); return l; };
  const scr = new Map();
  const bars = [];
  const screenLayer = (nm, step) => {
    if (!scr.has(nm)) {
      const s = screenOf(get(nm, step));
      if (s.w !== W) throw new Error(`screen "${nm}": ${s.w} wide, the flow's first is ${W}`);
      const L = layer({ kind: 'screen', name: nm, scr: s });
      L.dim = layer({ kind: 'dim', name: `${nm} dim` });
      // (bar=N: the bottom N px of a screen is its tab bar, a layer of its own: it stays put while the screens over it move,
      // as UITabBarController's bar does through a push; Leo 12 Dec, the bar slid out with its screen)
      if (F.bar) {
        const box = [0, H - F.bar, W, F.bar], tk = takePart(s, box);
        if (tk.length) bars.push((L.bar = layer({ kind: 'part', name: `${nm} bar`, toks: tk, card: { box }, of: L, whole: true })));
      }
      scr.set(nm, L);
    }
    return scr.get(nm);
  };
  // the first screen shown from the start
  const first = F.steps[0]?.names[0];
  if (!first) throw new Error('flow: its first step names the screen it starts on');
  const L0 = screenLayer(first, F.steps[0]);
  L0.a.fill(1);
  L0.bar?.a.fill(1);
  // a layer's values from key i on: what it was at i-1, unless a step sets them
  const hold = (from) => { for (const L of layers) for (let i = from; i < K; i++) { L.a[i] = L.a[from - 1]; L.s[i] = L.s[from - 1]; L.t[i] = [...L.t[from - 1]]; if (L.rect) L.rect[i] = [...L.rect[from - 1]]; } };
  const stack = []; // (what is on screen, and how it came: to undo with pop, dismiss…)
  let shown = first;
  const steps = [];
  F.steps.forEach((st, si) => {
    const m = marks[si];
    hold(m.i0); // (all held as they were, through this step and on; the step then sets its own)
    const at = (i) => st.sp.at((i / m.n) * st.sp.settle); // (the spring's progress at this step's key i)
    const lerp = (a, b, p) => a + (b - a) * p;
    const anim = (L, fn) => { for (let i = 0; i <= m.n; i++) fn(L, m.i0 + i, at(i), i / m.n); for (let j = m.i0 + m.n + 1; j < K; j++) fn(L, j, 1, 1); };
    const [A0, B0] = st.names;
    const undo = ['pop', 'dismiss', 'uncover', 'unzoom'].includes(st.kind);
    if (undo) {
      const want = { pop: 'push', dismiss: 'sheet', uncover: 'cover', unzoom: 'zoom' }[st.kind];
      const last = stack.pop();
      if (!last || last.kind !== want) throw new Error(`flow line ${st.line}: ${st.kind} with no ${want} before it`);
      Object.assign(st, { names: [last.B, last.A], from: last });
    } else if (A0 !== shown && st.kind !== 'bounce') throw new Error(`flow line ${st.line}: ${st.kind} "${A0}": "${shown}" is on screen then`);
    const [a, b] = st.names;
    const LA = screenLayer(a, st), LB = st.kind === 'bounce' ? LA : screenLayer(b, st);
    const D = 0.12; // (how dark the screen under a push gets: untested idea, from looking at iOS, not measured on a phone)
    // (a sheet's top 10 under the status bar; the screen under it 92% and darker: untested idea, from looking at iOS)
    const SHEET = { top: 69, s: 0.92, dim: 0.35 };
    switch (st.kind) {
      case 'push': case 'pop': {
        const fwd = st.kind === 'push', [U, O] = fwd ? [LA, LB] : [LB, LA]; // (U under, O over)
        anim(O, (L, i, p) => { const q = fwd ? p : 1 - p; L.t[i] = [lerp(W, 0, q), 0]; L.a[i] = q < 0.001 ? 0 : 1; });
        anim(U, (L, i, p) => { const q = fwd ? p : 1 - p; L.t[i] = [lerp(0, -W * 0.3, q), 0]; L.a[i] = 1; U.dim.a[i] = D * q; U.dim.t[i] = [...L.t[i]]; });
        break;
      }
      case 'sheet': case 'dismiss': {
        const fwd = st.kind === 'sheet', [U, O] = fwd ? [LA, LB] : [LB, LA];
        anim(O, (L, i, p) => { const q = fwd ? p : 1 - p; L.t[i] = [0, lerp(H, SHEET.top, q)]; L.a[i] = q < 0.001 ? 0 : 1; L.sheet = SHEET.top; });
        anim(U, (L, i, p) => { const q = fwd ? p : 1 - p; L.s[i] = lerp(1, SHEET.s, q); L.t[i] = [(W / 2) * (1 - L.s[i]), lerp(0, SHEET.top - 14, q)]; L.a[i] = 1; U.dim.s[i] = L.s[i]; U.dim.t[i] = [...L.t[i]]; U.dim.a[i] = SHEET.dim * q; });
        break;
      }
      case 'cover': case 'uncover': {
        const fwd = st.kind === 'cover', O = fwd ? LB : LA;
        anim(O, (L, i, p) => { const q = fwd ? p : 1 - p; L.t[i] = [0, lerp(H, 0, q)]; L.a[i] = q < 0.001 ? 0 : 1; });
        break;
      }
      case 'tab': {
        // (the one on top fades, the other whole under it: no dip to black half way; the new tab fades in over the old, or
        // the old one fades out off the new)
        if (layers.indexOf(LB) > layers.indexOf(LA)) {
          anim(LA, (L, i, p, u) => { L.a[i] = u >= 1 ? 0 : 1; });
          anim(LB, (L, i, p, u) => { L.a[i] = Math.min(1, u / 0.6); });
        } else {
          anim(LA, (L, i, p, u) => { L.a[i] = Math.max(0, 1 - u / 0.6); });
          anim(LB, (L) => {}); LB.a.fill(1, m.i0);
        }
        break;
      }
      case 'zoom': case 'unzoom': {
        const fwd = st.kind === 'zoom', [U, O] = fwd ? [LA, LB] : [LB, LA];
        const words = fwd ? st.names[2] : st.from.words;
        if (fwd && !words) throw new Error(`flow line ${st.line}: zoom "A" "B" "<words on the card it grows from>"`);
        const c = cardOf(U.scr, words).box, k = c[2] / W;
        anim(O, (L, i, p) => { const q = Math.max(0, fwd ? p : 1 - p); L.s[i] = lerp(k, 1, q); L.t[i] = [lerp(c[0], 0, q), lerp(c[1], 0, q)]; L.a[i] = Math.min(1, q / 0.25); });
        anim(U, (L, i, p) => { const q = fwd ? p : 1 - p; L.a[i] = 1; U.dim.t[i] = [...L.t[i]]; U.dim.a[i] = 0.3 * Math.max(0, Math.min(1, q)); });
        st.words = words;
        break;
      }
      case 'hero': {
        const words = st.names[2];
        if (!words) throw new Error(`flow line ${st.line}: hero "A" "B" "<words on the card>"`);
        const ca = cardOf(LA.scr, words), cb = cardOf(LB.scr, words);
        // each card, its box and insides, out of its screen into a part that stays at its screen's depth (sa, sb: shown as
        // the screen goes, A's before the step, B's after); in the step a copy flies over both screens: the card's box (fly)
        // and the insides of each (ma, mb). (The parts were over every screen: after the step A's card still showed over
        // the screens on top of A, Leo's "z problems", 12 Dec)
        const ta = takePart(LA.scr, ca.box), tb = takePart(LB.scr, cb.box);
        const sa = layer({ kind: 'part', name: `${a} · ${words}`, toks: ta, card: ca, of: LA, after: LA, whole: true });
        const sb = layer({ kind: 'part', name: `${b} · ${words}`, toks: tb, card: cb, of: LB, after: LB, whole: true });
        sa.segs.push({ S: LA, from: 0, to: m.i0 });
        sb.segs.push({ S: LB, from: m.i0 + m.n, to: K }); // (from the step's last key: the copy is gone there)
        const fly = layer({ kind: 'rect', name: `card · ${words}`, fill: ca.fill, rect: Array.from({ length: K }, () => [...ca.box, ca.r]) }); // (under the insides)
        const ma = layer({ kind: 'part', name: `${a} · ${words} · moving`, toks: ta.filter((t) => t !== ca.tok), card: ca, of: LA });
        const mb = layer({ kind: 'part', name: `${b} · ${words} · moving`, toks: tb.filter((t) => t !== cb.tok), card: cb, of: LB });
        // (only in the step: the keys after it hidden)
        const during = (L, fn) => { for (let i = 0; i < m.n; i++) fn(L, m.i0 + i, at(i), i / m.n); for (let j = m.i0 + m.n; j < K; j++) L.a[j] = 0; };
        // (B fades in over A in the first 35% of the time, A goes once B is whole: never both half way, never black; at
        // half each the two screens' words lay over each other, and both out at once was a dip to black)
        const clamp = (v) => Math.max(0, Math.min(1, v));
        anim(LA, (L, i, p, u) => { L.a[i] = clamp(1 - (u - 0.35) / 0.15); });
        anim(LB, (L, i, p, u) => { L.a[i] = clamp(u / 0.35); });
        during(fly, (L, i, p) => { L.rect[i] = [0, 1, 2, 3].map((j) => lerp(ca.box[j], cb.box[j], p)).concat(lerp(ca.r, cb.r, p)); L.a[i] = 1; });
        // (each card's insides ride on the card's corner at their own size, as SwiftUI lays a matched view's words out again
        // in its new frame rather than scaling them: grown with the card, a template's words came out twice as big. A's fade
        // out in the first 25% of the time, B's in from 40% to 80%)
        const ride = (L, i, tx, ty) => { L.s[i] = 1; L.t[i] = [tx, ty]; };
        during(ma, (L, i, p, u) => { ride(L, i, lerp(0, cb.box[0] - ca.box[0], p), lerp(0, cb.box[1] - ca.box[1], p)); L.a[i] = clamp(1 - u / 0.25); });
        during(mb, (L, i, p, u) => { ride(L, i, lerp(ca.box[0] - cb.box[0], 0, p), lerp(ca.box[1] - cb.box[1], 0, p)); L.a[i] = clamp((u - 0.4) / 0.4); });
        break;
      }
      case 'bounce': {
        const words = st.names[1];
        const c = cardOf(LA.scr, words);
        const part = layer({ kind: 'part', name: `${a} · ${words}`, toks: takePart(LA.scr, c.box), card: c, of: LA, bounce: true, after: LA });
        part.center = [c.box[0] + c.box[2] / 2, c.box[1] + c.box[3] / 2];
        part.own = Array(K).fill(0); // (its own scale about its centre: none before the step, the spring's in it, whole after)
        anim(part, (L, i, p) => { L.own[i] = Math.max(0, p); });
        part.segs.push({ S: LA, from: 0, to: K });
        break;
      }
    }
    // the tab bars: B's stays put through the step when both screens have one; else the one there is goes as its screen
    // goes; after it, the shown screen's (or, under a sheet, the one under it). Only one bar shows at a time.
    if (bars.length && st.kind !== 'bounce') {
      const ba = LA.bar, bb = LB.bar;
      const put = (Lb, i, S) => { Lb.a[i] = S ? S.a[i] : 1; Lb.s[i] = S ? S.s[i] : 1; Lb.t[i] = S ? [...S.t[i]] : [0, 0]; };
      for (const Lb of bars) for (let i = m.i0; i < K; i++) Lb.a[i] = 0;
      for (let i = m.i0; i < K; i++) {
        if (bb && (ba || i > m.i0 + m.n)) put(bb, i);
        else if (bb) put(bb, i, LB);
        else if (ba) put(ba, i, LA);
      }
    }
    if (!undo && st.kind !== 'bounce') stack.push({ kind: st.kind, A: a, B: b, words: st.words });
    if (st.kind !== 'bounce') shown = b;
    steps.push({ step: st.kind, from: a, to: b, line: st.line, start: n2(m.start), settle: n2(st.sp.settle), spring: { duration: st.sp.duration, bounce: st.sp.bounce }, css: cssLinear(st.sp) });
  });
  // parts and flying cards that go as their screen goes (p·S.s + S.t), with their own scale k about their centre c first
  for (const L of layers) for (const g of L.segs) {
    const S = g.S;
    for (let i = g.from; i < g.to; i++) {
      if (L.kind === 'rect') {
        const b = g.box;
        L.rect[i] = [b[0] * S.s[i] + S.t[i][0], b[1] * S.s[i] + S.t[i][1], b[2] * S.s[i], b[3] * S.s[i], g.r * S.s[i]];
        L.a[i] = S.a[i];
        continue;
      }
      const k = L.own ? L.own[i] : 1, c = L.center || [0, 0];
      L.s[i] = k * S.s[i];
      L.t[i] = [c[0] * (1 - k) * S.s[i] + S.t[i][0], c[1] * (1 - k) * S.s[i] + S.t[i][1]];
      L.a[i] = g.gone ? 0 : S.a[i] * (L.own ? Math.min(1, L.own[i] * 4) : 1);
    }
  }
  // (a part that is its screen's (after): right over that screen, not over the screens that come on top of it later)
  for (const P of layers.filter((L) => L.after)) {
    layers.splice(layers.indexOf(P), 1);
    let at = layers.indexOf(P.after.dim) + 1;
    while (layers[at]?.after === P.after) at++;
    layers.splice(at, 0, P);
  }
  // (the bars over every screen that has one: a screen that slides in over a bar that stays has none of its own there)
  if (bars.length) {
    const top = Math.max(...layers.map((L, i) => (L.kind === 'screen' && L.bar ? layers.indexOf(L.dim) : -1)));
    const rest = layers.filter((L) => !bars.includes(L));
    rest.splice(rest.indexOf(layers[top]) + 1, 0, ...bars);
    layers.splice(0, layers.length, ...rest);
  }
  ms.timeline = performance.now() - t0 - ms.lay;
  return { F, W, H, T, times, layers, steps, ms, screens: raw.length };
};

// ── the board's file: one SVG, each layer a <g> with its moves (the GPU board plays them: shapes.ts groupMoves)
const keyList = (vals) => vals.join(';');
export const boardSvg = ({ W, H, T, times, layers }) => {
  const kt = times.map((t) => +(t / T).toFixed(5)).join(';');
  const rep = 'repeatCount="indefinite"';
  const tr = (L) => {
    const moves = L.t.some((v) => v[0] || v[1]), scales = L.s.some((v) => v !== 1), fades = L.a.some((v) => v !== 1);
    return (moves ? `<animateTransform attributeName="transform" type="translate" values="${keyList(L.t.map((v) => `${n2(v[0])} ${n2(v[1])}`))}" keyTimes="${kt}" dur="${+T.toFixed(4)}s" ${rep}/>` : '') +
      (scales ? `<animateTransform attributeName="transform" type="scale" additive="sum" values="${keyList(L.s.map((v) => +v.toFixed(4)))}" keyTimes="${kt}" dur="${+T.toFixed(4)}s" ${rep}/>` : '') +
      (fades ? `<animate attributeName="opacity" values="${keyList(L.a.map((v) => +v.toFixed(3)))}" keyTimes="${kt}" dur="${+T.toFixed(4)}s" ${rep}/>` : '');
  };
  let defs = '', body = `<rect x="0" y="0" width="${W}" height="${H}" fill="#000"/>`, cid = 0;
  for (const L of layers) {
    if (L.kind === 'rect') {
      const r = L.rect;
      const an = (attr, j) => `<animate attributeName="${attr}" values="${keyList(r.map((v) => n2(v[j])))}" keyTimes="${kt}" dur="${+T.toFixed(4)}s" ${rep}/>`;
      body += `<rect x="${n2(r[0][0])}" y="${n2(r[0][1])}" width="${n2(r[0][2])}" height="${n2(r[0][3])}" rx="${n2(r[0][4])}" fill="${L.fill}" opacity="${L.a[0]}">${an('x', 0)}${an('y', 1)}${an('width', 2)}${an('height', 3)}${an('rx', 4)}<animate attributeName="opacity" values="${keyList(L.a.map((v) => +v.toFixed(3)))}" keyTimes="${kt}" dur="${+T.toFixed(4)}s" ${rep}/></rect>`;
      continue;
    }
    const inner = L.kind === 'dim' ? `<rect x="0" y="0" width="${W}" height="${H}" fill="#000"/>` : svgOfToks(L.kind === 'screen' ? L.scr.toks : L.toks);
    if (L.kind === 'dim' && L.a.every((v) => v === 0)) continue;
    // (a sheet: its top corners round, as iOS's; a screen's own edge cuts what is in it)
    let clip = '';
    if (L.kind === 'screen') { const id = `fc${cid++}`; defs += `<clipPath id="${id}"><rect x="0" y="0" width="${W}" height="${H}"${L.sheet ? ' rx="10"' : ''}/></clipPath>`; clip = ` clip-path="url(#${id})"`; }
    body += `<g data-layer="${L.name.replace(/"/g, '')}" opacity="${L.a[0]}"${clip}>${tr(L)}${inner}</g>`;
  }
  // (every screen's colours: each page has only those it uses)
  const scs = layers.filter((L) => L.kind === 'screen').map((L) => L.scr);
  const vars = { dark: {}, light: {} };
  for (const q of scs) { try { const v = JSON.parse(q.vars.replace(/&#39;/g, "'")); Object.assign(vars.dark, v.dark); Object.assign(vars.light, v.light); } catch { /* (none) */ } }
  const s0 = { svgStyle: scs.map((q) => q.svgStyle).join(''), vars: JSON.stringify(vars).replace(/'/g, '&#39;') };
  return `<!doctype html><meta charset="utf-8"><style>${s0.svgStyle}body{margin:0;background:#000}</style><svg width="${W}" height="${H}" style="display:block" data-flow="1" data-vars='${s0.vars}'><defs>${defs}</defs><g clip-path="url(#stage)"><clipPath id="stage"><rect x="0" y="0" width="${W}" height="${H}"/></clipPath>${body}</g></svg>`;
};

// ── the HTML twin: lay's own HTML of each screen, each a layer moved by Web Animations from the same keys
export const twinHtml = ({ W, H, T, times, layers }) => {
  const off = times.map((t) => +(t / T).toFixed(5));
  const css = [...new Set(layers.filter((L) => L.kind === 'screen').map((L) => L.scr.style))].join('\n');
  const js = [];
  const kf = (L) => off.map((o, i) => `{offset:${o},transform:'translate(${n2(L.t[i][0])}px,${n2(L.t[i][1])}px) scale(${+L.s[i].toFixed(4)})',opacity:${+L.a[i].toFixed(3)}}`).join(',');
  let html = '';
  let n = 0;
  for (const L of layers) {
    const id = `L${n++}`;
    if (L.kind === 'rect') {
      html += `<div id="${id}" style="position:absolute;left:0;top:0;background:${L.fill}"></div>`;
      js.push(`go('${id}',[${off.map((o, i) => `{offset:${o},left:'${n2(L.rect[i][0])}px',top:'${n2(L.rect[i][1])}px',width:'${n2(L.rect[i][2])}px',height:'${n2(L.rect[i][3])}px',borderRadius:'${n2(L.rect[i][4])}px',opacity:${+L.a[i].toFixed(3)}}`).join(',')}]);`);
      continue;
    }
    if (L.kind === 'dim') { if (L.a.some((v) => v)) { html += `<div id="${id}" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;background:#000;transform-origin:0 0"></div>`; js.push(`go('${id}',[${kf(L)}]);`); } continue; }
    if (L.kind === 'part') {
      // (a part: the screen's own element for that box, copied out; in the screen the original is hidden while the copy shows)
      const mk = L.of.scr.marks.findIndex((q) => Math.abs(q.x - L.card.box[0]) < 0.6 && Math.abs(q.y - L.card.box[1]) < 0.6 && Math.abs(q.w - L.card.box[2]) < 0.6 && Math.abs(q.h - L.card.box[3]) < 0.6);
      if (mk < 0) throw new Error(`${L.name}: the HTML has no element at its box`);
      html += `<div id="${id}" data-of="${L.of.id}" data-k="${mk}" data-plain="${L.bounce || L.whole ? 0 : 1}" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;pointer-events:none;transform-origin:0 0"></div>`;
      js.push(`go('${id}',[${kf(L)}]);`);
      continue;
    }
    L.id = id;
    html += `<div id="${id}" style="position:absolute;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden;transform-origin:0 0${L.sheet ? ';border-radius:10px 10px 0 0' : ''}">${L.scr.web}</div>`;
    js.push(`go('${id}',[${kf(L)}]);`);
  }
  // (parts: their element copied out of the screen's HTML (marks: lay's boxes, data-k), placed where it is in the screen, the
  // original hidden; a flying card's part without its own fill: the card flies)
  const setup = `for(const p of document.querySelectorAll('[data-of]')){const scr=document.getElementById(p.dataset.of);const el=scr.querySelector('[data-k="'+p.dataset.k+'"]');const r=el.getBoundingClientRect(),s=scr.getBoundingClientRect();const c=el.cloneNode(true);c.style.position='absolute';c.style.left=(r.left-s.left)+'px';c.style.top=(r.top-s.top)+'px';c.style.width=r.width+'px';c.style.height=r.height+'px';c.style.margin='0';if(p.dataset.plain==='1'){c.style.background='transparent';c.style.boxShadow='none';c.style.outline='none'}p.append(c);el.style.visibility='hidden'}`;
  return `<!doctype html>\n<meta charset="utf-8">\n<style>${css}\nbody{margin:0;background:#000}#stage{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#000}#stage>div{will-change:transform,opacity}</style>\n<div id="stage">${html}</div>\n<script>\n${setup}\nconst anims=[];const go=(id,k)=>anims.push(document.getElementById(id).animate(k,{duration:${Math.round(T * 1000)},iterations:Infinity,easing:'linear'}));\n${js.join('\n')}\n// (the board and a test read it: ?t=seconds holds it there)\nconst q=new URLSearchParams(location.search).get('t');if(q!=null)for(const a of anims){a.pause();a.currentTime=+q*1000}\nwindow.__flow={T:${n2(T)},seek:(s)=>{for(const a of anims){a.pause();a.currentTime=s*1000}}};\n</script>\n`;
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, outDir = path.dirname(file)] = process.argv.slice(2);
  const t0 = performance.now();
  const fl = flowOf(fs.readFileSync(file, 'utf8'), path.dirname(path.resolve(file)));
  const base = path.join(outDir, path.basename(file, '.lay'));
  const svg = boardSvg(fl), web = twinHtml(fl);
  fs.writeFileSync(`${base}.flow.html`, svg);
  fs.writeFileSync(`${base}.flow.web.html`, web);
  fs.writeFileSync(`${base}.flow.json`, JSON.stringify({ name: fl.F.name, w: fl.W, h: fl.H, seconds: fl.T, keys: fl.times.length, steps: fl.steps }, null, 1));
  console.log(`${fl.F.name}: ${fl.steps.length} steps, ${n2(fl.T)} s, ${fl.times.length} keys, ${fl.layers.length} layers · board ${(svg.length / 1024).toFixed(0)} KB, HTML ${(web.length / 1024).toFixed(0)} KB · ${Math.round(performance.now() - t0)} ms`);
}
