// A proposal is a page beside its screen: its first numbered list is its options, drawn as titles over their columns of
// mocks, and hovering one shows its mocks in the screen's place (Leo, 10 Dec: proposals as pages, "remove it redo things").
// Not part of `npm test`; CI runs it in the `browser` job. Run: node test/browser/boardoptions.mjs
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { png } from '../pictures.mjs';
import { execFileSync } from 'node:child_process';
import { playwright, engines, freshLab, sleep, check, finish, LAB, labEnv } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(12500, 30);
const B = `http://localhost:${PORT}`;
const L = freshLab('labit-boardoptions-', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>k</title><h1>k</h1>');
  for (const n of ['screen', 'm1', 'm2']) fs.writeFileSync(path.join(dir, `${n}.png`), png(360, 780));
  fs.writeFileSync(path.join(dir, 'proposal.html'), '<!doctype html><h1>Bigger chart</h1><ol><li><strong>Taller chart</strong> more room for candles</li><li><strong>Full width</strong> hide the side (recommended)</li></ol>');
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const board = (...args) => execFileSync(process.execPath, [LAB, 'board', ...args], { cwd: L.dir, env: labEnv(), encoding: 'utf8' });
try {
  for (const eng of engines()) {
    await L.up();
    board('new', 'Opts', '--rows', 'Token');
    const scr = /Added (\w+)/.exec(board('add', 'opts', 'screen.png', '--row', 'Token', '--label', 'Chart'))[1];
    const p = /Added (\w+)/.exec(board('add', 'opts', 'proposal.html', '--for', scr))[1];
    board('add', 'opts', 'm1.png', '--for', p, '--option', '1', '--label', 'Tall');
    board('add', 'opts', 'm2.png', '--for', p, '--option', '2', '--label', 'Wide');
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const pg = await ctx.newPage();
      pg.on('pageerror', (e) => console.log('pageerror', e.message));
      await pg.goto(`${B}/_lab/board/opts`);
      const caps = async () => pg.evaluate(() => [...document.querySelector('[data-lab-board-view]').shadowRoot.querySelectorAll('.oc')].map((o) => ({ t: o.textContent, rec: o.classList.contains('rec'), o: o.dataset.o })));
      let c = [];
      for (let t = 0; t < 10000 && c.length < 2; t += 200) { c = await caps(); await sleep(200); }
      check(eng, 'each option\'s title from the page\'s list is over its column', c.length === 2 && /Taller chart/.test(c.find((x) => x.o === '1')?.t) && /Full width/.test(c.find((x) => x.o === '2')?.t), JSON.stringify(c));
      check(eng, 'the recommended option is marked', c.find((x) => x.o === '2')?.rec === true && !/recommended/i.test(c.find((x) => x.o === '2')?.t), JSON.stringify(c));
      const r = await pg.evaluate(() => { const b = document.querySelector('[data-lab-board-view]').shadowRoot.querySelector('.oc[data-o="2"] b')?.getBoundingClientRect(); return b && { x: b.x + 10, y: b.y + b.height / 2 }; });
      await pg.mouse.move(r.x, r.y);
      let shown = false;
      for (let t = 0; t < 3000 && !shown; t += 100) { shown = await pg.evaluate((id) => Boolean(document.querySelector('[data-lab-board-view]').shadowRoot.querySelector(`.f[data-id="${id}"] img.mo`)), scr); await sleep(100); }
      check(eng, 'hovering an option shows its mock in its screen\'s place', shown);
      await pg.mouse.move(5, 880);
      await sleep(300);
      check(eng, 'the screen is itself again after', !(await pg.evaluate((id) => Boolean(document.querySelector('[data-lab-board-view]').shadowRoot.querySelector(`.f[data-id="${id}"] img.mo`)), scr)));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
