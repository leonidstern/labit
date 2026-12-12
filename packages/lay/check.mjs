// node check.mjs <file.lay>…: where the board's picture and the browser's page of a screen part. lay places every box
// itself for the shapes the board draws; here the page's own HTML is laid out in Chromium and each box compared.
// Lists each box more than 2 px off (worst first), so drift shows before anyone sees it.
import fs from 'node:fs';
import path from 'node:path';
import { compile } from './lay.mjs';
const here = path.dirname(new URL(import.meta.url).pathname);
// --blitz: laid out by Blitz, not Chromium (blitz.mjs): no browser to start, ~30 ms a file
if (process.argv.includes('--blitz')) {
  const { blitzCheck } = await import('./blitz.mjs');
  let bad = 0;
  for (const file of process.argv.slice(2).filter((a) => a !== '--blitz')) {
    for (const r of await blitzCheck(compile(fs.readFileSync(file, 'utf8'), path.dirname(path.resolve(file)), { mark: true }))) {
      bad += r.off.length;
      console.log(`${path.basename(file)} · ${r.name}: ${r.off.length ? `${r.off.length} of ${r.boxes} boxes more than 2px off` : `all ${r.boxes} boxes within 2px`} (Blitz)`);
      for (const o of r.off.slice(0, 8)) console.log(`  ${o.d === Infinity ? 'missing' : Math.round(o.d) + 'px'}  ${o.m.s ? `text "${o.m.s.slice(0, 28)}"` : o.m.kind}  lay ${[o.m.x, o.m.y, o.m.w, o.m.h].map(Math.round)}  blitz ${o.b?.map(Math.round)}`);
    }
  }
  process.exit(bad ? 1 : 0);
}
const { chromium } = await import('playwright').catch(() => import(path.join(here, '../../labit-race-nopics/node_modules/playwright/index.mjs')));
const TOL = 2;
const b = await chromium.launch();
const pg = await b.newPage();
let bad = 0;
for (const file of process.argv.slice(2)) {
  const screens = compile(fs.readFileSync(file, 'utf8'), path.dirname(path.resolve(file)), { mark: true });
  for (const sc of screens) {
    await pg.setViewportSize({ width: Math.ceil(sc.w), height: Math.ceil(sc.h) });
    await pg.setContent(sc.html.replace('</style>', '*{animation:none!important}</style>')); // (where things land, not on their way)
    await pg.evaluate(() => document.fonts.ready);
    const got = await pg.evaluate(() => [...document.querySelectorAll('[data-k]')].map((e) => { const r = e.localName === 'span' && e.style.whiteSpace !== 'normal' && !e.style.width ? (() => { const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(), b = e.getBoundingClientRect(); return { x: t.x, width: t.width, y: b.y, height: b.height }; })() : e.getBoundingClientRect(); // (its words across, its line box down) // (a text's own words: a column stretches its span)
      return [+e.dataset.k, r.x, r.y, r.width, r.height]; }));
    const off = [];
    for (const [k, x, y, w, h] of got) {
      const m = sc.marks[k];
      const d = Math.max(Math.abs(m.x - x), Math.abs(m.y - y), Math.abs(m.w - w), Math.abs(m.h - h));
      const size = Math.max(Math.abs(m.w - w), Math.abs(m.h - h)); // (a box of another size moves the boxes after it: those first)
      if (!(d <= TOL)) off.push({ d, size, k, m, x, y, w, h });
    }
    off.sort((a, b) => (b.size > TOL) - (a.size > TOL) || (a.size > TOL ? a.k - b.k : b.d - a.d)); // (the innermost box of another size first: its parents only follow it)
    bad += off.length;
    const what = (m) => (m.s ? `text "${m.s.slice(0, 28)}"` : m.comp ? `${m.kind} of ${m.comp}` : m.kind);
    const r = (v) => Math.round(v);
    console.log(`${path.basename(file)} · ${sc.name}: ${off.length ? `${off.length} of ${got.length} boxes more than ${TOL}px off` : `all ${got.length} boxes within ${TOL}px`}`);
    for (const o of off.slice(0, 8)) console.log(`  ${r(o.d)}px  ${what(o.m)}  lay ${r(o.m.x)},${r(o.m.y)} ${r(o.m.w)}×${r(o.m.h)}  page ${r(o.x)},${r(o.y)} ${r(o.w)}×${r(o.h)}`);
  }
}
await b.close();
process.exitCode = bad ? 1 : 0;
