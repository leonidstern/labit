// dom2lay: a real page in the browser → lay, with no AI. Reads what the browser laid out (sizes, padding, gaps,
// colours, fonts, measured text widths, SVGs) and writes lay lines that rebuild it.
//   node dom2lay.mjs <url> --find "Available to trade" --w 350 [--vw 1024] [--name perps-panel] > out.lay
import fs from 'node:fs';
import path from 'node:path';
import { webkit } from '/Users/leonidstern/claude_reserved_folder/labit-board-video/node_modules/playwright-core/index.mjs';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const url = process.argv[2], find = arg('--find'), want = +arg('--w', 350), vw = +arg('--vw', 1024), name = arg('--name', 'page');
// --theme <name>: the project's theme (its colours, font and icon pack, themes/<name>.lay); icons of its pack are named,
// others copied as art. None: lay's own (labit), and every icon is copied.
const THEME = (process.argv.includes('--theme') && process.argv[process.argv.indexOf('--theme') + 1]) || '';
const TDIR = THEME && (await import('./lay.mjs')).themesDir(process.cwd()); // (the project's themes/, the nearest up from here)
const packFile = THEME && /^icons "([^"]+)"/m.exec(fs.readFileSync(path.join(TDIR, `${THEME}.lay`), 'utf8'))?.[1];
const pack = packFile ? JSON.parse(fs.readFileSync(path.join(TDIR, packFile), 'utf8')).icons : {};
const packD = {}; for (const [k, sz] of Object.entries(pack)) for (const [s, v] of Object.entries(sz)) if (v.els[0]) packD[v.els[0].d.replace(/\s+/g, ' ').trim()] = k;
const tokens = { bg: '#000000', card: '#131313', raise: '#1e1e1e', input: '#282828', fg: '#ffffff', dim: 'rgba(255,255,255,0.5)', quiet: 'rgba(255,255,255,0.05)', green: '#16dc55', red: '#fb3e25', yellow: '#ffe669', purple: '#c99cff', violet: '#a65ffb', 'purple-tint': '#2a1d3a', 'green-tint': '#13271a', 'red-tint': '#391d19', 'yellow-tint': '#2f2c1d' };
const t0 = Date.now();
const b = await webkit.launch();
let res;
try {
  const p = await b.newPage({ viewport: { width: vw, height: 900 } });
  const T = [Date.now()];
  await p.goto(url, { waitUntil: 'load', timeout: 30000 }); T.push(Date.now());
  await p.waitForTimeout(+arg('--settle', 5000)); T.push(Date.now());
  res = await p.evaluate(({ find, want, tokens }) => {
    // (any CSS colour, oklch too, → rgba through a 1px canvas)
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true });
    const norm = (c) => { if (!c || c === 'transparent') return null; g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const [r, gg, bb, a] = g.getImageData(0, 0, 1, 1).data; return a ? `rgba(${r},${gg},${bb},${+(a / 255).toFixed(3)})` : null; };
    const hex = (c0) => { const c = /^rgba?\(/.test(c0 || '') && !/\//.test(c0) ? c0 : norm(c0); const m = /rgba?\(([^)]+)\)/.exec(c || ''); if (!m) return null; const [r, g, b2, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); if (a === 0) return null; return a < 1 ? `rgba(${r},${g},${b2},${+a.toFixed(3)})` : '#' + [r, g, b2].map((v) => v.toString(16).padStart(2, '0')).join(''); };
    const tok = Object.fromEntries(Object.entries(tokens).map(([k, v]) => [v, k]));
    // (a colour within a hair of a theme token is that token: rgba(253,253,253,0.502) → dim)
    const rgbaOf = (h) => { const m = /^#(..)(..)(..)$/.exec(h); if (m) return [...m.slice(1).map((x) => parseInt(x, 16)), 1]; const n = /rgba\(([^)]+)\)/.exec(h); return n ? n[1].split(',').map(Number) : null; };
    const TOK = Object.entries(tokens).map(([k, v]) => [k, rgbaOf(v)]);
    const C = (c) => { const h = hex(c); if (!h) return h; if (tok[h]) return tok[h]; const a = rgbaOf(h); const best = TOK.map(([k, b]) => [k, Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]), Math.abs(a[3] - b[3])]).filter(([, d, da]) => d <= 12 && da <= 0.03).sort((x, y) => x[1] - y[1])[0]; return best ? best[0] : h; };
    const leaf = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === find);
    let root = leaf; while (root && !(root.getBoundingClientRect().width >= want - 2 && root.getBoundingClientRect().width <= want + 40)) root = root.parentElement;
    const R = (e) => e.getBoundingClientRect();
    const art = {}; let nArt = 0;
    const shown = (e) => { const cs = getComputedStyle(e), r = R(e); return r.width >= 1 && r.height >= 1 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.02 && !(r.width <= 2 && r.height <= 2 && cs.overflow !== 'visible') && !/^rect\(0/.test(cs.clip) && !/inset\(50%/.test(cs.clipPath); }; // (not screen-reader-only text: "(opens in new tab)", a 1 px heading)
    const svgOf = (e) => {
      const P = (q) => { const n = (a) => +(q.getAttribute(a) || 0); switch (q.localName) {
        case 'path': return q.getAttribute('d');
        case 'circle': { const [cx, cy, r] = [n('cx'), n('cy'), n('r')]; return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`; }
        case 'rect': { const [x, y, w, h] = [n('x'), n('y'), n('width'), n('height')]; const r = Math.min(n('rx'), w / 2, h / 2); return r ? `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z` : `M${x} ${y}h${w}v${h}h${-w}z`; }
        case 'line': return `M${n('x1')} ${n('y1')}L${n('x2')} ${n('y2')}`;
        case 'polyline': case 'polygon': { const v = q.getAttribute('points').trim().split(/[\s,]+/); return 'M' + v.reduce((a, x, i) => a + (i % 2 ? ` ${x}` : i ? `L${x}` : x), '') + (q.localName === 'polygon' ? 'z' : ''); } } };
      const els = [];
      for (const q of e.querySelectorAll('path,circle,rect,line,polyline,polygon')) {
        if (q.closest('defs,mask,clipPath')) continue;
        const cs = getComputedStyle(q);
        const fill = cs.fill === 'none' ? 'none' : hex(cs.fill) || 'none', stroke = cs.stroke === 'none' ? null : hex(cs.stroke);
        els.push({ d: P(q), fill, stroke, sw: parseFloat(cs.strokeWidth) || 1, rule: cs.fillRule, cap: cs.strokeLinecap, join: cs.strokeLinejoin, op: +cs.opacity * +cs.fillOpacity });
      }
      const vb = (e.getAttribute('viewBox') || `0 0 ${R(e).width} ${R(e).height}`).split(/[\s,]+/).map(Number);
      return { vb, els, color: hex(getComputedStyle(e).color) };
    };
    const kidsOf = (e) => {
      const out = [];
      // (::before / ::after with a background: a box laid over, e.g. the sliding tab under "Buy")
      for (const ps of ['::before', '::after']) {
        const q = getComputedStyle(e, ps);
        if (q.content === 'none' || !C(q.backgroundColor) || !/absolute|fixed/.test(q.position)) continue;
        const r = R(e), w = parseFloat(q.width), h = parseFloat(q.height), l = parseFloat(q.left), t = parseFloat(q.top);
        if (w >= 1 && h >= 1) out.push({ pseudo: { w, h, bg: C(q.backgroundColor), r: parseFloat(q.borderTopLeftRadius) || 0 }, r: { left: r.left + (l || 0), top: r.top + (t || 0), width: w, height: h, right: r.left + l + w, bottom: r.top + t + h }, abs: true });
      }
      const flat = (n) => [...n.childNodes].flatMap((k) => (k.nodeType === 1 && getComputedStyle(k).display === 'contents' ? flat(k) : [k]));
      for (const k of flat(e)) {
        if (k.nodeType === 3 && k.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(k); const r = rg.getBoundingClientRect(); if (r.width >= 1) out.push({ text: k, r }); }
        else if (k.nodeType === 1 && shown(k)) out.push({ el: k, r: R(k), abs: /absolute|fixed/.test(getComputedStyle(k).position) });
      }
      return out;
    };
    const visual = (e) => { const cs = getComputedStyle(e); return C(cs.backgroundColor) || (parseFloat(cs.borderTopWidth) >= 1 && C(cs.borderTopColor)) || (parseFloat(cs.borderBottomWidth) >= 1 && C(cs.borderBottomColor)); };
    const textLine = (s, cs, r) => { const st = s.replace(/\s+/g, ' ').trim().replace(/"/g, "'"); return `text "${st}" ${Math.round(parseFloat(cs.fontSize) * 10) / 10} ${cs.fontWeight} c=${C(cs.color) || 'fg'} w=${Math.ceil(r.width)}`; };
    // ── the page as a tree of nodes, then lines. Offsets become padding and gaps; centred things say so.
    const near = (a, b, t = 0.75) => Math.abs(a - b) <= t;
    const q2 = (v) => Math.round(v * 2) / 2;
    const textNode = (s, cs, r) => ({ k: 'text', s: s.replace(/\s+/g, ' ').trim().replace(/"/g, "'"), size: Math.round(parseFloat(cs.fontSize) * 10) / 10, weight: +cs.fontWeight, c: C(cs.color) || 'fg', w: Math.ceil(r.width), r });
    // a block's name: its id, test id or label, else its first words; once each (a second "fees" is "fees-2")
    const usedNames = {};
    const baseOf = (e) => ((e.innerText || e.textContent || '').split(/\n/).map((t) => t.trim()).find((t) => /[a-z]{2}/i.test(t)) || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-').filter(Boolean).slice(0, 3).join('-');
    const named = new WeakMap(); // element -> its name's base (an inner block saying the same is not named again)
    const inNamed = (e) => { const b = baseOf(e); for (let p = e.parentElement; p; p = p.parentElement) if (named.get(p) === b) return true; return false; };
    const nameOf = (e) => {
      named.set(e, baseOf(e));
      const raw = e.dataset?.testid || e.getAttribute('aria-label') || (e.id && !/^[:\d]|base-ui|radix|headlessui/.test(e.id) ? e.id : '') || (e.innerText || e.textContent || '').split(/\n/).map((t) => t.trim()).find((t) => /[a-z]{2}/i.test(t)) || 'block';
      const b = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').split('-').filter(Boolean).slice(0, 3).join('-') || 'block';
      usedNames[b] = (usedNames[b] || 0) + 1;
      return usedNames[b] > 1 ? `${b}-${usedNames[b]}` : b;
    };
    const node = (e, d = 0) => {
      const cs = getComputedStyle(e), r = R(e);
      const rad = Math.round(parseFloat(cs.borderTopLeftRadius) || 0);
      if (e.localName === 'svg') { const k = `a${nArt++}`; art[k] = svgOf(e); return { k: 'art', key: k, w: Math.round(r.width), h: Math.round(r.height), r }; }
      // (a chart canvas: lay's own chart, same size; the pixels are the app's, not readable as shapes)
      if (e.localName === 'canvas') return r.width > 120 && r.height > 80 ? { k: 'raw', line: `chart candles w=${Math.round(r.width)} h=${Math.round(r.height)} n=${Math.round(r.width / 9)} seed=7`, r } : { k: 'box', o: { w: Math.round(r.width), h: Math.round(r.height) }, kids: [], r };
      if (e.localName === 'img') return { k: 'box', o: { w: Math.round(r.width), h: Math.round(r.height), r: rad || undefined, ...(e.currentSrc || e.src ? { src: e.currentSrc || e.src } : { bg: 'raise' }) }, kids: [], r };
      if (e.localName === 'input' || e.localName === 'textarea') {
        const v = e.value || e.placeholder || '', pc = e.value ? cs.color : getComputedStyle(e, '::placeholder').color;
        const f = document.createElement('span'); f.style.font = cs.font; f.textContent = v; document.body.append(f); const tw = Math.ceil(f.getBoundingClientRect().width); f.remove();
        return { k: 'row', o: { w: Math.round(r.width), h: Math.round(r.height), pl: q2(parseFloat(cs.paddingLeft) || 0) || undefined, bg: C(cs.backgroundColor) || undefined, r: rad || undefined }, kids: [{ k: 'text', s: v.replace(/"/g, "'"), size: parseFloat(cs.fontSize), weight: +cs.fontWeight, c: C(pc) || 'dim', w: tw }], r };
      }
      let ks = kidsOf(e);
      const bg = C(cs.backgroundColor);
      const o = { bg: bg || undefined, r: rad ? Math.min(rad, Math.round(r.height / 2)) : undefined };
      const bt = parseFloat(cs.borderTopWidth) || 0, bl = parseFloat(cs.borderLeftWidth) || 0;
      if (bt >= 1 && parseFloat(cs.borderBottomWidth) >= 1 && bl >= 1) o.line = C(cs.borderTopColor);
      // (a drop shadow: its first, not inset; a rounded box that hides what spills: clip)
      const sh = cs.boxShadow !== 'none' && !/inset/.test(cs.boxShadow) && /^(rgba?\([^)]*\)|#\w+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px\s+([\d.]+)px/.exec(cs.boxShadow);
      const h8 = (c) => { const v = (/rgba?\(([^)]+)\)/.exec(c) || [, ''])[1].split(/[\s,/]+/).filter(Boolean).map(Number); return v.length >= 3 ? '#' + [v[0], v[1], v[2], Math.round((v[3] ?? 1) * 255)].map((x) => x.toString(16).padStart(2, '0')).join('') : c; };
      if (sh) o.shadow = `${+sh[2]},${+sh[3]},${+sh[4]},${h8(sh[1])}`;
      if (cs.overflow !== 'visible' && rad && ks.length) o.clip = 1;
      if (!ks.length) return { k: 'box', o: { w: Math.round(r.width), h: Math.round(r.height), ...o }, kids: [], r };
      const plain = !bg && !o.line;
      if (ks.length === 1 && ks[0].text && plain && near(ks[0].r.width, r.width, 2)) return textNode(ks[0].text.textContent, cs, ks[0].r);
      if (ks.length === 1 && ks[0].el && plain && near(ks[0].r.width, r.width, 1) && near(ks[0].r.height, r.height, 1)) return node(ks[0].el, d);
      const abs = ks.filter((k) => k.abs).map((k) => { const n = k.pseudo ? { k: 'box', o: { r: Math.round(k.pseudo.r) || undefined, bg: k.pseudo.bg }, kids: [], r: k.r } : node(k.el, d + 1); n.at = [Math.round(k.r.left - r.left), Math.round(k.r.top - r.top), Math.round(k.r.width), Math.round(k.r.height)]; return n; });
      const fl = ks.filter((k) => !k.abs);
      // (blocks only: a box of two or more things with a surface, or one the page names itself)
      // (not the screen itself, not a wrapper saying what its parent says, not a small icon-and-number pair)
      const pb = e.parentElement && baseOf(e.parentElement);
      if ((d >= 1 && fl.length >= 2 && (bg || o.line || d <= 4) && baseOf(e) && !inNamed(e) && (baseOf(e) !== pb || r.width * r.height < 0.8 * R(e.parentElement).width * R(e.parentElement).height) && r.width >= 100) || e.dataset?.testid || (e.id && !/^[:\d]|base-ui|radix|headlessui/.test(e.id))) o.name = nameOf(e);
      if (!fl.length) return { k: 'col', o: { w: Math.round(r.width), h: Math.round(r.height), ...o }, kids: abs, r };
      const tracks = cs.display.includes('grid') ? cs.gridTemplateColumns.split(' ').filter((t) => /px$/.test(t)).length : 0;
      if (tracks > 1 && fl.length > tracks && fl.every((k) => k.el)) {
        const pl = q2(parseFloat(cs.paddingLeft) || 0), pr = q2(parseFloat(cs.paddingRight) || 0), pt = q2(parseFloat(cs.paddingTop) || 0), pbm = q2(parseFloat(cs.paddingBottom) || 0);
        const g = { cols: tracks, gap: q2(parseFloat(cs.columnGap) || 0) || undefined, gapy: parseFloat(cs.rowGap) !== parseFloat(cs.columnGap) ? q2(parseFloat(cs.rowGap) || 0) : undefined, px: pl && pl === pr ? pl : undefined, pl: pl !== pr ? pl || undefined : undefined, pr: pl !== pr ? pr || undefined : undefined, pt: pt || undefined, pb: pbm || undefined, w: Math.round(r.width), ...o };
        return { k: 'grid', o: g, kids: [...fl.map((k) => node(k.el, d + 1)), ...abs], r };
      }
      const row = fl.length > 1 && fl.every((k, i) => !i || k.r.left >= fl[i - 1].r.right - 1) && fl.some((k, i) => i && k.r.top < fl[i - 1].r.bottom - 1);
      const kind = row || (fl.length === 1 && cs.display.includes('flex') && cs.flexDirection === 'row') ? 'row' : 'col';
      const inner = { l: r.left + bl, t: r.top + bt, r: r.right - (parseFloat(cs.borderRightWidth) || 0), b: r.bottom - (parseFloat(cs.borderBottomWidth) || 0) };
      const kids = fl.map((k) => (k.text ? textNode(k.text.textContent, cs, k.r) : node(k.el, d + 1)));
      const X = kind === 'row' ? ['left', 'right', 'l', 'r'] : ['top', 'bottom', 't', 'b'];
      const Y = kind === 'row' ? ['top', 'bottom', 't', 'b'] : ['left', 'right', 'l', 'r'];
      // along: lead, gaps, trail
      const lead = q2(fl[0].r[X[0]] - inner[X[2]]), trail = q2(inner[X[3]] - fl[fl.length - 1].r[X[1]]);
      const gaps = fl.slice(1).map((k, i) => q2(k.r[X[0]] - fl[i].r[X[1]]));
      // a row's one big gap that pushes what follows to its edge (a label and its value): a spacer, not a fixed gap, so
      // the row still holds when its width changes
      let push = -1;
      if (kind === 'row' && gaps.length && trail < 1.5) {
        const mx = Math.max(...gaps), i = gaps.indexOf(mx), rest = gaps.filter((_, j) => j !== i);
        if (mx >= 16 && gaps.filter((g) => near(g, mx)).length === 1 && (!rest.length || mx > 2 * Math.max(...rest))) push = i;
      }
      const counts = {}; gaps.forEach((g, i) => i !== push && (counts[g] = (counts[g] || 0) + 1));
      const gap = Object.keys(counts).length ? +Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : 0;
      const out = [];
      kids.forEach((n, i) => { if (i && i - 1 === push) out.push({ k: 'spacer' }); else if (i && gaps[i - 1] - gap >= 0.5) out.push({ k: 'box', o: kind === 'row' ? { w: q2(gaps[i - 1] - gap) } : { h: q2(gaps[i - 1] - gap) }, kids: [] }); out.push(n); });
      if (gap) o.gap = gap;
      const just = lead > 1.5 && near(lead, trail, 1.5) ? 'center' : lead > 1.5 && trail < 1.5 ? 'end' : null;
      if (just && kind === 'row') o.justify = just;
      else if (lead >= 0.5) o[kind === 'row' ? 'pl' : 'pt'] = lead;
      // across: centred, all at one offset, or each its own
      const mid = (k) => (k.r[Y[0]] + k.r[Y[1]]) / 2, cmid = (inner[Y[2]] + inner[Y[3]]) / 2;
      const offs = fl.map((k) => q2(k.r[Y[0]] - inner[Y[2]]));
      if (fl.every((k) => near(mid(k), cmid, 1)) && (kind === 'row' || fl.some((k) => !near(k.r.width, inner.r - inner.l, 1)))) { if (kind === 'col') o.align = 'center'; }
      else if (kind === 'row') { o.align = 'start'; if (offs.every((v) => near(v, offs[0]))) { if (offs[0] >= 0.5) o.pt = offs[0]; } else out.forEach((n) => { const i = kids.indexOf(n); if (i >= 0 && offs[i] >= 0.5) { const w = { k: 'col', o: { pt: offs[i] }, kids: [n] }; out[out.indexOf(n)] = w; } }); }
      else { o.align = 'start'; if (offs.every((v) => near(v, offs[0]))) { if (offs[0] >= 0.5) o.pl = offs[0]; } else out.forEach((n) => { const i = kids.indexOf(n); if (i >= 0 && offs[i] >= 0.5) { const w = { k: 'row', o: { pl: offs[i] }, kids: [n] }; out[out.indexOf(n)] = w; } }); }
      // sizes only when the content does not already make them
      const contentAlong = fl[fl.length - 1].r[X[1]] - inner[X[2]];
      const crossMax = Math.max(...fl.map((k) => k.r[Y[1]] - inner[Y[2]]));
      const W = Math.round(r.width), H = Math.round(r.height);
      if (kind === 'row') { o.w = W; if (!(near(crossMax, H) && !o.pt) || !near(contentAlong, inner.r - inner.l)) o.h = H; if (near(crossMax, H) && !o.pt && o.align !== 'start') delete o.h; o.h = o.h ?? (near(H, Math.max(...fl.map((k) => k.r.height)) + (o.pt || 0), 1) ? undefined : H); }
      else { o.w = W; o.h = near(contentAlong, H, 1) ? undefined : H; }
      const bb = parseFloat(cs.borderBottomWidth) || 0;
      if (bt < 1 && bb >= 1) out.push({ k: 'box', o: { h: 1, bg: C(cs.borderBottomColor) }, kids: [] });
      return { k: kind, o, kids: [...out, ...abs], r }; // (positioned ones over the flow, as the browser paints them: a drawer over the form)
    };
    // ── print: drop what lay would do anyway (a column's child fills its width; colour fg; weight 400)
    const print = (n, d, parentInnerW, parentAlign) => {
      const I = '  '.repeat(d);
      const at = n.at ? ` at=${n.at[0]},${n.at[1]} w=${n.at[2]} h=${n.at[3]}` : '';
      if (n.k === 'text') return [`${I}text "${n.s}" ${n.size}${n.weight !== 400 ? ' ' + n.weight : ''}${n.c !== 'fg' ? ' ' + n.c : ''} w=${n.w}${at}`];
      if (n.k === 'raw') return [`${I}${n.line}${at}`];
      if (n.k === 'spacer') return [`${I}spacer`];
      if (n.k === 'art') return [`${I}art "${n.key}" w=${n.w} h=${n.h}${at}`];
      const o = { ...n.o };
      if (n.at) { delete o.w; delete o.h; }
      else if (o.w && parentInnerW != null && near(o.w, parentInnerW, 1) && !['center', 'end'].includes(parentAlign)) delete o.w;
      const { name: nm, ...rest } = o;
      const opts = Object.entries(nm ? { name: nm, ...rest } : rest).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${v}`).join(' ');
      const p = (o.pl || 0) + (o.pr || 0);
      const innerW = n.k === 'col' ? (n.o.w ?? parentInnerW) - p : null;
      return [`${I}${n.k}${opts ? ' ' + opts : ''}${at}`, ...n.kids.flatMap((k) => print(k, d + 1, n.k === 'col' ? innerW : null, n.o.align))];
    };
    let bgEl = root; while (bgEl && !C(getComputedStyle(bgEl).backgroundColor)) bgEl = bgEl.parentElement;
    return { font: getComputedStyle(root).fontFamily, bg: bgEl && C(getComputedStyle(bgEl).backgroundColor), lay: print(node(root), 1, null), art, w: Math.round(R(root).width), h: Math.round(R(root).height), rect: (({ x, y, width, height }) => [x, y, width, height])(R(root)) };
  }, { find, want, tokens });
  T.push(Date.now()); console.error(`launch→ ${T[0] - t0} ms · load ${T[1] - T[0]} ms · settle ${T[2] - T[1]} ms · read page → lay ${T[3] - T[2]} ms`);
  if (!process.argv.includes('--noshot')) await p.screenshot({ path: `tests/${name}-real.png`, clip: { x: res.rect[0], y: res.rect[1], width: res.rect[2], height: res.rect[3] } });
} finally { await b.close(); }
// icons from the theme's pack: name them instead of copying them
let named = 0;
// (pictures: saved in lay/img/ once, served by the lab from /lay/img/)
const imgDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'img');
for (const [i, l] of res.lay.entries()) {
  const m = / src=(\S+)/.exec(l);
  if (!m || m[1].startsWith('/lay/')) continue;
  try {
    const r = await fetch(m[1]); if (!r.ok) throw 0;
    const buf = Buffer.from(await r.arrayBuffer()), ext = (/image\/(png|jpeg|webp|gif|svg)/.exec(r.headers.get('content-type') || '') || [, 'png'])[1].replace('jpeg', 'jpg').replace('svg', 'svg');
    const f = `${(await import('node:crypto')).createHash('sha1').update(m[1]).digest('hex').slice(0, 10)}.${ext}`;
    fs.mkdirSync(imgDir, { recursive: true }); fs.writeFileSync(path.join(imgDir, f), buf);
    res.lay[i] = l.replace(m[0], ` src=/lay/img/${f}`);
  } catch { res.lay[i] = l.replace(m[0], ' bg=raise'); }
}
const lines = res.lay.map((l) => l.replace(/art "(a\d+)" w=(\d+) h=(\d+)/, (m, k, w, h) => { const a = res.art[k]; const nm = a?.els.length && packD[a.els[0].d.replace(/\s+/g, ' ').trim()]; if (nm) { named++; delete res.art[k]; return `icon ${nm} ${Math.max(+w, +h)}${a.color && a.color !== '#ffffff' ? '' : ' fg'}`; } return `art "${name}-${k}" w=${w} h=${h}`; }));
fs.writeFileSync(new URL(`./parts/art/${name}.json`, import.meta.url), JSON.stringify(Object.fromEntries(Object.entries(res.art).map(([k, v]) => [`${name}-${k}`, v]))));
process.stdout.write(`screen "${name}" ${res.w}x${res.h}${THEME ? ` theme=${THEME}` : ''} p=0 gap=0 bg=${res.bg || 'bg'}\n${lines.join('\n')}\n`);
console.error(`font ${res.font} · ${lines.length} lines, ${Object.keys(res.art).length} svgs, ${named} pack icons, ${Date.now() - t0} ms`);
