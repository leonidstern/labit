// CI test times: every "✔ name (N ms)" in the test shards' logs of one main run (gh api …/jobs/<id>/logs), median over Node versions.
import fs from 'node:fs';
const dir = process.argv[2], run = process.argv[3], out = process.argv[4];
const by = new Map();
for (const f of fs.readdirSync(dir)) for (const l of fs.readFileSync(dir + '/' + f, 'utf8').split('\n')) {
  const m = /^\S+Z (\s*)[✔✖] (.+) \(([\d.]+)ms\)\s*$/.exec(l); if (!m) continue; const k = m[2]; if (!by.has(k)) by.set(k, []); by.get(k).push(+m[3]); }
const med = (a) => { a = [...a].sort((x, y) => x - y); return a[a.length >> 1]; };
const t = [...by].map(([n, a]) => ({ n, ms: Math.round(med(a)) })).sort((a, b) => b.ms - a.ms);
fs.writeFileSync(out, JSON.stringify({ run, at: new Date().toISOString().slice(0, 10), shards: fs.readdirSync(dir).length, tests: t }));
console.log(t.length, 'tests; top:', t.slice(0, 8).map((x) => x.ms + ' ' + x.n.slice(0, 50)).join(' | '));
