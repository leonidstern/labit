// CSS pass: every rule (file, lines, selector, classes), which code files name each class, and colours written as
// literals (matching a token, or near one) — the design system as data, for the map's Design area.
const strip = (t) => t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
function rules(file, text, lineOff = 0) {
  const t = strip(text), out = [], stack = []; let start = 0, line = 0;
  const lineAt = []; { let n = 0; for (let i = 0; i < t.length; i++) { lineAt.push(n); if (t[i] === '\n') n++; } lineAt.push(n); }
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '{') { const raw = t.slice(start, i), s = raw.trim(); const off = start + raw.length - raw.trimStart().length;
      stack.push({ s, at: s.startsWith('@') , l: lineAt[off], b: i + 1, kf: /^@keyframes/.test(s) || stack.some((x) => x.kf) }); start = i + 1; }
    else if (c === '}') { const r = stack.pop(); start = i + 1; if (!r || r.at || r.kf) continue;
      const body = t.slice(r.b, i); const cls = [...new Set([...r.s.matchAll(/\.([a-zA-Z_][\w-]*)/g)].map((m) => m[1]))];
      out.push({ f: file, l: r.l + lineOff, e: lineAt[i] + lineOff, s: r.s.replace(/\s+/g, ' ').slice(0, 160), c: cls, m: r.s.startsWith('@') ? '' : stack.filter((x) => x.at).map((x) => x.s.replace(/\s+/g, ' ')).join(' ').slice(0, 80), body }); }
    else if (c === ';' && !stack.length) start = i + 1;
  }
  return out;
}
const num = (v) => { v = v.trim().toLowerCase(); let m;
  if ((m = /^#([0-9a-f]{3,8})$/.exec(v))) { let h = m[1]; if (h.length <= 4) h = [...h].map((x) => x + x).join(''); const n = (i) => parseInt(h.slice(i, i + 2), 16); return [n(0), n(2), n(4), h.length === 8 ? +(n(6) / 255).toFixed(2) : 1]; }
  if ((m = /^rgba?\(([^)]*)\)$/.exec(v))) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); if (p.length >= 3 && p.every((x) => !isNaN(x))) return [p[0], p[1], p[2], p[3] ?? 1]; }
  return null; };
export function cssPass(files, read, tokens) {
  const all = [];
  for (const f of files) {
    if (f.endsWith('.css')) all.push(...rules(f, read(f)));
    else if (/\.(ts|js|mjs)$/.test(f)) { const t = read(f); for (const m of t.matchAll(/const css = `([\s\S]*?)`;/g)) { const off = t.slice(0, m.index).split('\n').length - 1; all.push(...rules(f, m[1], off)); } }
  }
  // token colours (light), to tell a literal that should have been a token
  const toks = tokens.filter((t) => t.k === 'color').map((t) => ({ n: t.n, c: num(t.v) })).filter((t) => t.c);
  const lit = [];
  for (const r of all) { if (r.f === 'src/lab.css' && /:root/.test(r.s)) { delete r.body; continue; }
    const b = r.body.replace(/var\(--[\w-]+\s*,[^;]*?\)\s*\)?/g, '').replace(/--[\w-]+\s*:[^;]*;?/g, (m) => (/^--_brand/.test(m) ? m : ''));
    for (const m of b.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g)) { const c = num(m[0]); if (!c) continue;
      let best = null, bd = 1e9; for (const t of toks) { const d = Math.hypot(c[0] - t.c[0], c[1] - t.c[1], c[2] - t.c[2]) + 255 * Math.abs(c[3] - t.c[3]); if (d < bd) { bd = d; best = t; } }
      lit.push({ f: r.f, l: r.l + b.slice(0, m.index).split('\n').length - 1 + (r.body.split('\n').length > 1 ? 0 : 0), v: m[0], s: r.s.slice(0, 60), tok: bd < 1 ? best.n : '', near: bd >= 1 && bd < 60 ? best.n : '' }); }
    delete r.body; }
  return { rules: all, lit };
}
export function classUse(rules, codeFiles, read) {
  const cls = new Set(rules.flatMap((r) => r.c)), use = {};
  const texts = codeFiles.map((f) => { let t = read(f); t = t.replace(/const css = `[\s\S]*?`;/g, ''); return [f, t]; });
  for (const c of cls) { const n = c.replace(/[-]/g, '\\-'), Q = '[\'"`]', re = new RegExp(`(?<=${Q}|${Q}[^'"\`\\n]*[\\s.])${n}(?=${Q}|[\\s.:\\[][^'"\`\\n]*${Q})`); use[c] = texts.filter(([, t]) => re.test(t)).map(([f]) => f); }
  return use;
}
