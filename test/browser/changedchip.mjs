// A save that changes the page in place outlines what changed in labit's green, and a change out of view gets a chip
// ("1 change below ↓") that scrolls to it and then goes; nothing is kept anywhere (Leo, 10 Dec: "go" on the changed flash).
// Run: node test/browser/changedchip.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';
const pw = playwright();
const PORT = claimPort(10740, 30);
const B = `http://localhost:${PORT}`;
const page = (top, low) => `<!doctype html><meta charset="utf-8"><title>t</title><body style="margin:0">
<h1 id="top">${top}</h1><div style="height:2400px"></div><p id="low">${low}</p>`;
const L = freshLab('labit-changedchip-', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), page('Top', 'Low'));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const save = (t) => fs.writeFileSync(path.join(L.dir, 'index.html'), t);
const chip = (pg) => pg.evaluate(() => { const c = document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.changed-chip'); return c ? c.textContent : null; });
try {
  for (const eng of engines()) {
    await L.up();
    save(page('Top', 'Low'));
    const browser = await pw[eng].launch();
    const ctx = await browser.newContext({ viewport: { width: 800, height: 600 } });
    await ctx.addInitScript(() => localStorage.setItem('lab-name', 'tester'));
    const pg = await ctx.newPage();
    await pg.goto(B + '/');
    await pg.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot), null, { timeout: 5000 });
    await sleep(1500);
    await pg.evaluate(() => { window.__kept = 1; });
    save(page('Top 2', 'Low'));
    await pg.waitForFunction(() => document.getElementById('top').textContent === 'Top 2', null, { timeout: 6000 }).catch(() => {});
    await sleep(200);
    check(eng, 'a change in view gets no chip', (await chip(pg)) === null);
    save(page('Top 2', 'Low 2'));
    await pg.waitForFunction(() => document.getElementById('low').textContent === 'Low 2', null, { timeout: 6000 }).catch(() => {});
    await sleep(300);
    const said = await chip(pg);
    check(eng, 'a change out of view gets a chip', said === '1 change below ↓', String(said));
    await pg.evaluate(() => document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.changed-chip').click());
    await sleep(1200);
    const r = await pg.evaluate(() => { const b = document.getElementById('low').getBoundingClientRect(); return { kept: window.__kept, inView: b.top >= 0 && b.bottom <= innerHeight }; });
    check(eng, 'the chip takes you to it, patched in place', r.kept === 1 && r.inView, JSON.stringify(r));
    check(eng, 'and goes once it is seen', (await chip(pg)) === null);
    await browser.close();
  }
  finish();
} finally { await L.stop(); }
