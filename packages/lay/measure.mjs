// node measure.mjs [themes folder]: each of a project's themes' font measured once in Chromium (each character's advance at
// 10–48 px, at 400–700), into themes/<theme>.fonts.json beside it (the project's, not lay's; the folder: the nearest
// themes/ up from here when not given), so lay sizes text as the page and the board draw it, not by a guess of 0.56 em a character
import fs from 'node:fs';
import path from 'node:path';
const here = path.dirname(new URL(import.meta.url).pathname);
const { chromium } = await import('playwright-core').catch(() => import('playwright')).catch(() => { throw new Error('lay: needs playwright-core or playwright (npm i -D playwright-core)'); }); // (labit's own, beside it)
const chars = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ...'…·•–—€£¥₿°±×÷→←↑↓✓✕©®™≈≤≥%‰₽›‹«»⌫₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹½¼¾∞−'].join('');
// (every pair of them: words kern as much as numbers do, "To" "Ta" "y."; only pairs only numbers kerned left words 2–4 px wide)
const PAIRS = chars;
const b = await chromium.launch();
const pg = await b.newPage();
const { themesDir } = await import('./lay.mjs');
const dir = process.argv[2] ? path.resolve(process.argv[2]) : themesDir(process.cwd());
if (!dir) throw new Error('no themes/ folder here or above: node measure.mjs <themes folder>');
for (const f of fs.readdirSync(dir).filter((q) => q.endsWith('.lay'))) {
  const font = /^font "(.*)"$/m.exec(fs.readFileSync(path.join(dir, f), 'utf8'))?.[1] || 'system-ui, -apple-system, sans-serif';
  const w = await pg.evaluate(({ font, chars, PAIRS }) => {
    const g = document.createElement('canvas').getContext('2d');
    const out = {};
    // (at each size: system fonts change their shapes and spacing with the size, as SF's Text and Display do)
    for (const px of [10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 40, 48]) for (const wt of [400, 500, 600, 700]) {
      g.font = `${wt} ${px}px ${font}`;
      (out[px] ??= {})[wt] = Object.fromEntries([...chars].map((c) => [c, Math.round((g.measureText(c).width / px) * 10000) / 10000]));
      // (pairs that sit closer or further apart than their two widths: in numbers mostly, "7," "1." "$9")
      const kern = {};
      for (const a of PAIRS) for (const b of PAIRS) { const d = (g.measureText(a + b).width - g.measureText(a).width - g.measureText(b).width) / px; if (Math.abs(d) > 0.004) kern[a + b] = Math.round(d * 10000) / 10000; }
      // (as one string, a pair and its 1/10000 em a line: 30× quicker to read than an object of 2–4 thousand pairs)
      out[px][wt].kern = Object.entries(kern).map(([p, d]) => p + Math.round(d * 10000)).join('\n');
    }
    return out;
  }, { font, chars, PAIRS });
  // (a size whose table is the one before it, every advance and pair within 1/2000 em, is left out: lay takes the nearest
  // size it has, so it reads the same. The system font's advances are the same in ems at every size: 14 tables were one,
  // 1.5 MB a theme; Leo 12 Dec "feels too much")
  const same = (a, b) => Object.keys(a).every((wt) => Object.keys(a[wt]).every((c) => (c === 'kern' ? a[wt].kern === b[wt].kern : Math.abs(a[wt][c] - b[wt][c]) < 5e-4)));
  let last = null;
  for (const sz of Object.keys(w).sort((a, b) => a - b)) { if (last && same(w[sz], w[last])) delete w[sz]; else last = sz; }
  // (a weight's pairs the same as at the size before: "=", read as those; most of the file was the pairs written again)
  const szs = Object.keys(w).sort((a, b) => a - b);
  // (and pairs that changed only: "~" then those lines, the rest as before; a pair gone, written as 0)
  const lines = (k) => new Map(k.split('\n').filter(Boolean).map((ln) => [ln.slice(0, 2), ln.slice(2)]));
  for (let i = szs.length - 1; i > 0; i--) for (const wt of Object.keys(w[szs[i]])) {
    const [a, b] = [w[szs[i - 1]][wt]?.kern, w[szs[i]][wt].kern];
    if (a == null) continue;
    if (a === b) { w[szs[i]][wt].kern = '='; continue; }
    const [la, lb] = [lines(a), lines(b)], ch = [];
    for (const [p, v] of lb) if (la.get(p) !== v) ch.push(p + v);
    for (const p of la.keys()) if (!lb.has(p)) ch.push(p + '0');
    if (ch.join('\n').length < b.length) w[szs[i]][wt].kern = '~\n' + ch.join('\n');
  }
  fs.writeFileSync(path.join(dir, f.replace('.lay', '.fonts.json')), JSON.stringify({ font, w }));
  console.log(f, 'sizes kept', Object.keys(w).join(' '));
}
await b.close();
