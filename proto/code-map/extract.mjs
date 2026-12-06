// Reads a git repo and writes the map data: files by area, symbols, imports, http calls, tests-by-name.
import { parse } from './ts/parse.mjs'; import { cssPass, classUse } from './css.mjs'; import { wastePass, speedPass } from './waste.mjs';
import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process';
const ROOT = process.argv[2], OUT = process.argv[3];
const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter((f) => /\.(ts|mjs|js|css|yml|yaml|sh|md|html)$/.test(f) || /(^|\/)(package|plugin|labit|tsconfig)\.json$/.test(f))
  .filter((f) => !/^(bench\/results|\.shots|bench\/situations|bench\/drawings)\//.test(f) && !/^bench\/.*\.json$/.test(f));
const AREAS = [
  ['agents', 'Agent plugins', (f) => /^(skills|hooks|\.claude-plugin|\.cursor-plugin|\.agents)\//.test(f) || f === 'plugin.json'],
  ['docs', 'Docs', (f) => /^(docs\/|README|CHANGELOG|LICENSE)/.test(f) || (!f.includes('/') && f.endsWith('.md'))],
  ['front', 'Frontend (browser)', (f) => /^(src|public)\//.test(f)],
  ['server', 'Lab server + CLI', (f) => f === 'local.mjs' || /^lib\//.test(f)],
  ['hosted', 'Hosted colabit', (f) => /^co\//.test(f)],
  ['tests', 'Tests', (f) => /^test\//.test(f)],
  ['bench', 'Benchmarks', (f) => /^bench\//.test(f)],
  ['ci', 'CI, release, scripts', (f) => /^(\.github|ci|scripts)\//.test(f) || /^(package|tsconfig|knip)\.json$|^\.coderabbit|^\.gitignore/.test(f)],
  ['examples', 'Examples', (f) => /^examples\//.test(f)],
];
const areaOf = (f) => (AREAS.find((a) => a[2](f)) || ['other'])[0];
const folderOf = (f) => { const d = path.posix.dirname(f); return d === '.' ? '(root)' : d; };
const set = new Set(files);
const resolve = (from, spec) => {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  for (const c of [base, base + '.ts', base + '.mjs', base + '.js', base + '/index.ts', base.replace(/\.js$/, '.ts')]) if (set.has(c)) return c;
  return null;
};
const out = []; let tsFail = 0;
for (const f of files) {
  const text = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\t/g, '  ');
  const lines = text.split('\n'); if (lines.at(-1) === '') lines.pop();
  const syms = [];
  const code = /\.(ts|mjs|js)$/.test(f);
  lines.forEach((l, i) => {
    let m;
    if (code && (m = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\*?\s+([\w$]+)/.exec(l))) syms.push({ n: m[1] + '()', l: i });
    else if (code && (m = /^(?:export\s+)?(?:const|let|var|class)\s+([\w$]+)/.exec(l))) syms.push({ n: m[1], l: i });
    else if (code && (m = /^\s{0,2}test\((['"`])(.{1,70}?)\1/.exec(l))) syms.push({ n: '✓ ' + m[2], l: i, t: 1 });
    else if (/\.md$/.test(f) && (m = /^(#{1,3})\s+(.{1,70})/.exec(l))) syms.push({ n: m[2], l: i });
    else if (/\.ya?ml$/.test(f) && (m = /^  ([\w-]+):\s*$/.exec(l))) syms.push({ n: m[1], l: i });
    else if (/\.css$/.test(f) && (m = /^\/\* (.{3,60}?) \*\//.exec(l))) syms.push({ n: m[1], l: i });
  });
  const imports = new Set();
  if (code) for (const m of text.matchAll(/(?:from\s+|import\(\s*|require\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) { const r = resolve(f, m[1]); if (r && r !== f) imports.add(r); }
  const http = code ? [...new Set([...text.matchAll(/['"`](\/_lab\/[a-z][a-z/-]*)/g)].map((m) => m[1]))] : [];
  // what the file says it is: its opening comment (or a doc's first paragraph, a workflow's name)
  let desc = '';
  { const got = []; for (const l of lines) { const t = l.trim(); if (!got.length && (!t || t.startsWith('#!') || t === "'use strict';")) continue;
      if (/\.md$/.test(f)) { if (!t || t.startsWith('#') || t.startsWith('<') || t.startsWith('[!') || t.startsWith('!')) { if (got.length) break; continue; } got.push(t); continue; }
      if (/\.ya?ml$/.test(f)) { const m = /^name:\s*(.+)/.exec(t); if (m) { got.push(m[1]); break; } continue; }
      const m = /^(?:\/\/+|\/\*+|\*\/?|<!--)\s?(.*?)(?:\*\/|-->)?$/.exec(t); if (!m) break; if (m[1]) got.push(m[1]); }
    desc = got.join(' ').replace(/\s+/g, ' ').trim(); if (desc.length > 220) desc = desc.slice(0, 217).replace(/\s\S*$/, '') + '…'; }
  // tree-sitter replaces the regex symbols for code: real ranges, and calls into imported files
  let c = [];
  if (code) { const r = parse(f, text, (spec) => spec.startsWith('.') ? resolve(f, spec) : null); if (r) { syms.length = 0; syms.push(...r.syms); c = r.calls.filter((x) => x.to !== f).map((x) => ({ to: x.to, fn: x.fn, n: x.n, from: x.from })); for (const x of c) imports.add(x.to); } else tsFail++; }
  out.push({ p: f, a: areaOf(f), d: folderOf(f), L: lines, s: syms, i: [...imports], c, h: http, ds: desc });
}
// Tests guessed by name: a test file whose name starts with a source file's name (4+ letters) tests it.
const stem = (p) => path.posix.basename(p).replace(/\.(test|spec)?\.?(ts|mjs|js)$/, '').replace(/\.test$/, '');
const srcs = out.filter((o) => ['front', 'server', 'hosted'].includes(o.a) && /\.(ts|mjs|js)$/.test(o.p));
// Each test's links to source, with how we know: import (read from code), name / route / mention (guessed).
const srcSet = new Set(srcs.map((o) => o.p));
const routeOwners = new Map(); for (const o of out) if (o.a === 'server') for (const r of new Set([...o.L.join('\n').matchAll(/(?:===|startsWith\(|case)\s*['"`](\/_lab\/[a-z][a-z/-]*)/g)].map((m) => m[1]))) { const a = routeOwners.get(r) || []; a.push(o.p); routeOwners.set(r, a); }
for (const t of out.filter((o) => o.a === 'tests')) {
  const s = stem(t.p).toLowerCase(), T = new Map(), add = (p, w) => { if (!T.has(p)) T.set(p, w); };
  for (const i of t.i) if (srcSet.has(i)) add(i, 'import');
  for (const o of srcs) { const n = stem(o.p).toLowerCase(); if (n.length >= 4 && (s === n || s.startsWith(n))) add(o.p, 'name'); }
  const text = fs.readFileSync(path.join(ROOT, t.p), 'utf8');
  for (const o of srcs) if (text.includes(o.p) || text.includes("'" + o.p.replace(/\.(ts|mjs|js)$/, ''))) add(o.p, 'mention');
  for (const r of t.h) for (const p of routeOwners.get(r) || []) add(p, 'route');
  t.t = [...T.keys()]; t.tw = [...T.values()];
}
// git: when each file last changed, and how often in the last 7 days
const now = Number(execSync('git log -1 --format=%ct', { cwd: ROOT, encoding: 'utf8' }).trim());
const byP = new Map(out.map((o) => [o.p, o]));
let when = 0, subj = '';
const commits = [];
const big = new Set(); { let h = ''; for (const l of execSync('git log --since=21.days --format=%h --shortstat', { cwd: ROOT, encoding: 'utf8' }).split('\n')) { const m = / (\d+) files? changed/.exec(l); if (m) { if (Number(m[1]) > 150) big.add(h); } else if (l.trim()) h = l.trim(); } }
let skip = false;
for (const l of execSync('git log --since=21.days --name-only --format=%x01%ct%x02%h%x02%s', { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')) {
  if (l.startsWith('\x01')) { const [t, h, s] = l.slice(1).split('\x02'); skip = big.has(h); when = Number(t); subj = s; if (!skip) commits.push({ t: when, h, s: s.slice(0, 90), f: [] }); continue; }
  if (skip) continue;
  const o = byP.get(l.trim()); if (!o || !commits.length) continue; commits.at(-1).f.push(o.p);
  o.g ||= { t: when, n7: 0, n21: 0, s: subj.slice(0, 90) }; o.g.n21++; if (now - when < 7 * 864e2) o.g.n7++;
}
// technology per file, from its kind and what it names (for logos on the map)
const has = (o, re) => re.test(o.L.join('\n'));
for (const o of out) { const t = new Set(), e = path.posix.extname(o.p);
  if (e === '.ts') t.add('typescript'); else if (e === '.mjs' || e === '.js') t.add(o.a === 'front' ? 'javascript' : 'nodedotjs');
  else if (e === '.css') t.add('css'); else if (e === '.md') t.add('markdown'); else if (e === '.html') t.add('html5'); else if (e === '.sh') t.add('gnubash');
  else if (/^\.github\/workflows\//.test(o.p)) t.add('githubactions'); else if (/package\.json$/.test(o.p)) t.add('npm');
  if (/\.(m?js|ts)$/.test(o.p) && has(o, /['"]playwright['"]|from 'playwright|\bchromium\.launch|\bwebkit\.launch/)) t.add('playwright');
  if (has(o, /upstash/i)) t.add('upstash');
  if (o.a === 'agents' && /claude/i.test(o.p + o.L.slice(0, 30).join(' '))) t.add('claude');
  if (/^co\//.test(o.p) && fs.existsSync(path.join(ROOT, 'co/vercel.json'))) t.add('vercel');
  o.tech = [...t]; }
// design tokens: the lab's --lab-* custom properties (light theme), sorted into colours, corners, times, curves and type
const tokens = []; { const css = fs.readFileSync(path.join(ROOT, 'src/lab.css'), 'utf8'), root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] || '';
  for (const m of root.matchAll(/--lab-([\w-]+)\s*:\s*([^;]+);/g)) { const n = m[1], v = m[2].trim(); const k = /^(#|rgba?\()/.test(v) ? 'color' : /^var\(--lab-[\w-]+\)$/.test(v) ? 'alias' : /cubic-bezier/.test(v) ? 'ease' : /^[\d.]+m?s$/.test(v) ? 'time' : /^[\d.]+px$/.test(v) ? 'size' : /font|mono/.test(n) ? 'font' : /shadow/.test(n) ? 'shadow' : 'other'; tokens.push({ n, v, k }); } }
const si = await import('/tmp/c4map/ts/node_modules/simple-icons/index.mjs');
const ICON = { typescript: 'siTypescript', javascript: 'siJavascript', nodedotjs: 'siNodedotjs', css: 'siCss', markdown: 'siMarkdown', html5: 'siHtml5', gnubash: 'siGnubash', githubactions: 'siGithubactions', npm: 'siNpm', upstash: 'siUpstash', redis: 'siRedis', claude: 'siClaude', vercel: 'siVercel', vite: 'siVite' };
const icons = Object.fromEntries(Object.entries(ICON).map(([k, n]) => [k, { t: si[n].title, d: si[n].path }]));
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const cssFiles = out.filter((o) => (o.p.endsWith('.css') && !o.p.startsWith('public/')) || o.p === 'src/board/mount.ts').map((o) => o.p);
const CSS = cssPass(cssFiles, rd, tokens);
CSS.use = classUse(CSS.rules, out.filter((o) => (['front', 'server', 'hosted', 'agents'].includes(o.a) || o.p === 'local.mjs') && !o.p.endsWith('.css') && !o.p.startsWith('public/') && /\.(ts|mjs|js|html|md)$/.test(o.p)).map((o) => o.p), rd);
console.log('css rules', CSS.rules.length, 'classes', Object.keys(CSS.use).length, 'unused', Object.entries(CSS.use).filter(([, u]) => !u.length).map(([c]) => c).join(' '), 'literals', CSS.lit.length, 'token-equal', CSS.lit.filter((x) => x.tok).length, 'near', CSS.lit.filter((x) => x.near).length);
const WASTE = wastePass(ROOT, out, CSS.rules), SPEED = speedPass(ROOT, out, '/tmp/c4map/citimes.json');
console.log('waste', Object.entries(WASTE).map(([k, v]) => k + ' ' + v.length).join(', '), '| speed tests', SPEED.tests.length, 'bench rows', SPEED.bench.length);
const meta = { waste: WASTE, speed: SPEED, css: CSS, repo: 'leonidstern/labit', sha: execSync('git rev-parse --short HEAD', { cwd: ROOT, encoding: 'utf8' }).trim(), areas: AREAS.map(([k, n]) => [k, n]).concat([['other', 'Other']]), now, commits: commits.slice(0, 60).map((c) => ({ ...c, f: c.f.slice(0, 40) })), tsFail, tokens, icons };
fs.writeFileSync(OUT, JSON.stringify({ meta, files: out }));
const n = (k) => out.reduce((a, o) => a + o[k].length, 0);
console.log(out.length, 'files', n('L'), 'lines', n('s'), 'symbols', n('i'), 'imports', out.reduce((a, o) => a + (o.t?.length || 0), 0), 'test links', out.filter((o) => o.h.length).length, 'http files');
console.log('calls', out.reduce((a, o) => a + (o.c?.length || 0), 0), 'ts fails', tsFail, 'git files', out.filter((o) => o.g).length, 'commits', commits.length);
console.log(Object.entries(out.reduce((m, o) => ((m[o.a] = (m[o.a] || 0) + 1), m), {})));
