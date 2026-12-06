// Waste and speed, read from the repo with labit's own definitions where it has them: knip.json's entry points (unused
// files and exports), ci/waste.mjs's thresholds (long functions over 150 lines, copied blocks, CSS custom properties never
// read), ci/parts.json (what each widget module is, in plain words). Plus measured speed: CI test times and bench/results.
import fs from 'node:fs'; import path from 'node:path';
const BUILT = /^(public\/_lab\/|co\/co\.js$|co\/api\/_lib\/|dist\/)/;
const glob = (g) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*') + '$');
export function wastePass(ROOT, out, cssRules) {
  const rd = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
  const code = out.filter((o) => /\.(ts|mjs|js)$/.test(o.p) && !o.p.endsWith('.d.ts') && !BUILT.test(o.p));
  const knip = JSON.parse(rd('knip.json') || '{}'), entries = (knip.entry || []).map(glob), ignore = (knip.ignore || []).map(glob);
  const isEntry = (p) => entries.some((r) => r.test(p)), ignored = (p) => ignore.some((r) => r.test(p));
  const W = { built: out.filter((o) => BUILT.test(o.p)).map((o) => o.p), unusedFiles: [], unusedExports: [], localExports: [], longFns: [], copies: [], cssVars: [], twins: [] };
  // 1. files nothing imports (knip's "files"): not an entry, not ignored, no import or path mention from another file
  const inbound = new Map(code.map((o) => [o.p, 0])); for (const o of out) for (const i of o.i) if (inbound.has(i) && i !== o.p) inbound.set(i, inbound.get(i) + 1);
  const allText = out.map((o) => [o.p, o.L.join('\n')]);
  for (const o of code) { if (isEntry(o.p) || ignored(o.p) || inbound.get(o.p) || /^(test|bench|ci|scripts|examples)\//.test(o.p) || /\.test\.[mt]?[jt]s$/.test(o.p)) continue;
    const b = path.posix.basename(o.p).replace(/\.(ts|mjs|js)$/, ''); const named = allText.some(([p, t]) => p !== o.p && (t.includes(o.p) || t.includes('/' + b + '.js') || t.includes("'./" + b)));
    W.unusedFiles.push({ p: o.p, lines: o.L.length, named }); }
  // 2. exports nobody else names (knip's "exports"), and exports only their own file uses
  const words = new Map(); for (const [p, t] of allText) { if (!/\.(ts|mjs|js|html)$/.test(p) || BUILT.test(p)) continue; for (const w of new Set(t.match(/[A-Za-z_$][\w$]*/g) || [])) { if (!words.has(w)) words.set(w, []); words.get(w).push(p); } }
  for (const o of code) { if (ignored(o.p)) continue; for (const s of o.s) { if (!s.x || s.t) continue; const n = s.n.replace(/\(\)$/, ''); const users = (words.get(n) || []).filter((p) => p !== o.p);
      if (users.length) continue; const own = o.L.filter((l, i) => (i < s.l || i > s.e) && new RegExp(`\\b${n.replace(/\$/g, '\\$')}\\b`).test(l)).length;
      (own ? W.localExports : W.unusedExports).push({ p: o.p, n: s.n, l: s.l, e: s.e }); } }
  // 3. long functions (ci/waste.mjs §3: over 150 lines)
  for (const o of code) for (const s of o.s) if (!s.t && (s.k === 'f' || s.k === 'c') && s.e - s.l + 1 > 150) W.longFns.push({ p: o.p, n: s.n, l: s.l, e: s.e, lines: s.e - s.l + 1 });
  W.longFns.sort((a, b) => b.lines - a.lines);
  // 4. copied blocks (ci/waste.mjs §2 runs jscpd at 30 tokens; here: 6 matching meaningful lines in a row, outside tests)
  const sigOf = (o) => o.L.map((t, l) => ({ l, t: t.trim().replace(/\s+/g, ' ') })).filter((x) => x.t.length >= 12 && !/^(\/\/|\/\*|\*|import |export \{|\}\)?;?$|\{$)/.test(x.t));
  const src = code.filter((o) => !/^(test|bench)\//.test(o.p) && !/\.test\.[mt]?[jt]s$/.test(o.p)), sig = new Map(src.map((o) => [o, sigOf(o)])), WIN = 4, seen = new Map();
  for (const [o, s] of sig) for (let i = 0; i + WIN <= s.length; i++) { const k = s.slice(i, i + WIN).map((x) => x.t).join('\n'); if (!seen.has(k)) seen.set(k, []); seen.get(k).push([o, i]); }
  const pairs = new Map();
  for (const occ of seen.values()) { if (occ.length < 2 || occ.length > 5) continue; for (let a = 0; a < occ.length; a++) for (let b = a + 1; b < occ.length; b++) { const [A, i] = occ[a], [B, j] = occ[b]; if (A === B && Math.abs(i - j) < WIN) continue; const key = A.p + '|' + B.p + '|' + (i - j); if (!pairs.has(key)) pairs.set(key, []); pairs.get(key).push([A, i, B, j]); } }
  for (const runs of pairs.values()) { runs.sort((x, y) => x[1] - y[1]); let st = runs[0], pv = runs[0];
    const flush = () => { const [A, i] = st, [, i2] = pv, [, , B, j] = st, sa = sig.get(A), sb = sig.get(B), n = i2 - i + WIN; W.copies.push({ a: { p: A.p, l: sa[i].l, e: sa[i2 + WIN - 1].l }, b: { p: B.p, l: sb[j].l, e: sb[j + n - 1].l }, n }); };
    for (const r of runs.slice(1)) { if (r[1] === pv[1] + 1) pv = r; else { flush(); st = pv = r; } } flush(); }
  W.copies.sort((a, b) => b.n - a.n); W.copies = W.copies.slice(0, 80);
  // 4b. the same helper written twice: one top-level function name defined in several source files
  W.sameName = []; { const by = new Map(); for (const o of src) for (const s of o.s) if (!s.t && s.k === 'f') { const k = s.n; if (!by.has(k)) by.set(k, []); by.get(k).push({ p: o.p, l: s.l, e: s.e, body: o.L.slice(s.l, s.e + 1).map((x) => x.trim()).join('\n') }); }
    for (const [n, d] of by) { const ps = new Set(d.map((x) => x.p)); if (ps.size < 2) continue; const same = d.every((x) => x.body.replace(/\s+/g, '') === d[0].body.replace(/\s+/g, ''));
      const tok = (b) => new Set(b.match(/[\w$]+|[^\s\w]/g) || []); let best = 0, pair = null; for (let i = 0; i < d.length; i++) for (let j = i + 1; j < d.length; j++) { if (d[i].p === d[j].p) continue; const A = tok(d[i].body), B = tok(d[j].body); let both = 0; for (const x of A) if (B.has(x)) both++; const sim = both / Math.max(1, A.size + B.size - both); if (sim > best) { best = sim; pair = [d[i], d[j]]; } }
      if (same || best >= .55) W.sameName.push({ n, same, sim: Math.round(best * 100), at: (pair || d).map(({ p, l, e }) => ({ p, l, e })) }); }
    W.sameName.sort((a, b) => b.sim - a.sim); }
  // 5. CSS custom properties set and never read (ci/waste.mjs §4)
  const defs = new Map(); for (const o of out) { if (!/\.(css|ts|js|mjs)$/.test(o.p) || BUILT.test(o.p)) continue; o.L.forEach((t, l) => { for (const m of t.matchAll(/(--[\w-]+)\s*:/g)) if (!defs.has(m[1])) defs.set(m[1], { f: o.p, l }); }); }
  const reads = allText.filter(([p]) => !BUILT.test(p)).map(([, t]) => t).join('\n');
  for (const [n, d] of defs) { const re = new RegExp(`var\\(\\s*${n}\\b|['"\`]${n}['"\`]|getPropertyValue\\(['"\`]${n}|${n}\\s*\\)`); if (!re.test(reads)) W.cssVars.push({ n, p: d.f, l: d.l }); }
  // 6. twin files: the same name in two places with mostly the same lines
  const byBase = new Map(); for (const o of code) { const b = path.posix.basename(o.p); if (!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(o); }
  for (const list of byBase.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) { const A = new Set(list[a].L.map((l) => l.trim()).filter((l) => l.length > 8)), B = new Set(list[b].L.map((l) => l.trim()).filter((l) => l.length > 8)); let both = 0; for (const x of A) if (B.has(x)) both++; const j = both / Math.max(1, A.size + B.size - both); if (j >= .5) W.twins.push({ a: list[a].p, b: list[b].p, same: Math.round(j * 100) }); }
  // plain words for widget modules (ci/parts.json), shown on file cards for newcomers
  let parts = {}; try { parts = JSON.parse(rd('ci/parts.json')).modules || {}; } catch { }
  for (const o of out) { const k = path.posix.basename(o.p); if (o.p.startsWith('src/widget/') && parts[k]) o.pw = parts[k]; }
  return W;
}
// measured speed: CI test times (from citimes.json) matched to the test that declares them, and the board bench
export function speedPass(ROOT, out, ciFile) {
  const S = { ci: null, tests: [], bench: [] };
  try { const ci = JSON.parse(fs.readFileSync(ciFile, 'utf8')); S.ci = { run: ci.run, at: ci.at, shards: ci.shards, n: ci.tests.length, total: ci.tests.reduce((s, t) => s + t.ms, 0) };
    const names = new Map(); for (const o of out) if (o.a === 'tests') for (const s of o.s) if (s.t) names.set(s.n.slice(2), [o.p, s.l]);
    for (const t of ci.tests) { const hit = names.get(t.n.slice(0, 70)); if (hit && t.ms >= 300) S.tests.push({ n: t.n, ms: t.ms, p: hit[0], l: hit[1] }); } } catch { }
  try { const txt = fs.readFileSync(path.join(ROOT, 'bench/results/boardfps-2026-12-04.txt'), 'utf8');
    for (const l of txt.split('\n')) { const m = /^(chromium|webkit)\s+(\dx)\s+(pins|no pins)\s+(pan|zoom)\s+[\d.]+ > ([\d.]+)\s+[\d.]+ > ([\d.]+)\s+[\d.]+ > ([\d.]+)\s+(?:[\d.]+ > ([\d.]+)\s+[\d.]+ > ([\d.]+)\s+[\d.]+ > ([\d.]+))?/.exec(l); if (m) S.bench.push({ eng: m[1], cpu: m[2], pins: m[3] === 'pins', move: m[4], mean: +m[5], p95: +m[6], slow: +m[7], script: m[8] ? +m[8] : null, style: m[9] ? +m[9] : null, layout: m[10] ? +m[10] : null }); }
    S.benchFile = 'bench/results/boardfps-2026-12-04.txt'; } catch { }
  return S;
}
