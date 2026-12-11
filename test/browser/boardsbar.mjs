// A page's boards (Leo, 11 Dec: a page and its board are one view): no boards part in the bar and no board rows in the ⋯
// menu; the corner button opens the page's board over it and goes back; ⌘− on a page with none makes one of the page
// and opens it. No +board in the comment box.
// Not part of `npm test`. Run: node test/browser/boardsbar.mjs (needs playwright).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8420, 30);
const B = `http://localhost:${PORT}`;
// Each engine on a lab of its own: the one before made a board of /e.
const L = freshLab('labit-boardsbar-', (dir) => {
  fs.writeFileSync(path.join(dir, 'd.html'), '<!doctype html><meta charset="utf-8"><title>Page d</title>\n<h1>Page d</h1>\n<p id="t">Words</p>\n');
  fs.writeFileSync(path.join(dir, 'e.html'), '<!doctype html><meta charset="utf-8"><title>Page e</title>\n<h1>Page e</h1>\n');
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const keys = () => JSON.parse(fs.readFileSync(path.join(L.dir, '.lab/server.json'), 'utf8'));
const board = (body) => fetch(B + '/_lab/api/board', { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'x-lab-admin': keys().token }, body: JSON.stringify(body) }).then((r) => r.json());
const boards = async () => (await (await fetch(`${B}/_lab/api/board`)).json()).boards;
const until = async (fn, ms = 6000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await fn()) return true;
  return false;
};

try {
  for (const eng of engines('chromium,webkit')) {
    await L.up();
    await board({ action: 'new', topic: 'Hero options', of: '/d' });
    await board({ action: 'new', topic: 'Spacing', of: '/d' });
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const shadow = (f) => p.evaluate((src) => new Function('r', src)(document.querySelector('[data-lab-comments]').shadowRoot), f);
      const view = () => p.evaluate(() => Boolean(document.querySelector('[data-lab-board-view]')));
      const btn = () => shadow("const b = r.querySelector('.boards-btn'); return b ? { shown: !b.hidden, text: b.textContent } : null;");
      const menu = () => shadow("const m = r.querySelector('.more-menu'); return { open: m.matches(':popover-open') || !m.hidden, items: [...m.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.textContent) };");

      const zb = () => shadow("const b = r.querySelector('.zb'); return Boolean(b && b.getClientRects().length)");
      await p.goto(B + '/d');
      await until(zb, 6000);
      check(eng, 'a page with two boards has no boards part in the bar', !(await btn())?.shown, JSON.stringify(await btn()));
      await shadow("r.querySelector('.more').click()");
      await sleep(300);
      const m1 = await menu();
      check(eng, 'the ⋯ menu has no board rows and no new board', m1.open && !m1.items.some((t) => /Hero options|Spacing|new board/.test(t)), JSON.stringify(m1));
      await p.keyboard.press('Escape');
      await until(async () => !(await menu()).open, 3000);
      check(eng, 'the corner button is there on a page', await zb());
      await shadow("r.querySelector('.zb').click()");
      const opened = await until(view, 6000);
      check(eng, "the corner button opens the page's board over it", opened && /^#board=(hero-options|spacing)$/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
      await sleep(1200);
      await shadow("r.querySelector('.zb').click()");
      check(eng, 'and on the board it goes back to the page', await until(async () => !(await view()), 6000));

      // no +board in the comment box
      await sleep(500);
      await p.click('#t');
      await p.waitForFunction(() => document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('.float textarea'), null, { timeout: 8000 });
      await sleep(300);
      check(eng, 'no +board in the comment box', (await shadow("return r.querySelectorAll('.float .quick .own').length")) === 0);
      await p.keyboard.press('Escape');

      // a page with none: ⌘− makes a board of the page and opens it
      await p.goto(B + '/e');
      await until(zb, 6000);
      await sleep(500);
      const before = (await boards()).length;
      await p.mouse.move(500, 400);
      await p.keyboard.press('Control+Minus');
      const made = await until(view, 8000);
      const mine = (await boards()).filter((x) => x.of === '/e');
      check(eng, '⌘− on a page with no board makes one of the page and opens it', made && (await boards()).length === before + 1 && mine.length >= 1, JSON.stringify(mine));
      // Esc only goes out, never in (Leo, 11 Dec: "escape exit canvas now it also enters it"): on the board over its page,
      // with nothing picked or open, Esc leaves it as it is.
      await sleep(800);
      for (let i = 0; i < 3; i++) {
        await p.keyboard.press('Escape');
        await sleep(400);
      }
      check(eng, 'Esc on the board over its page stays on the board', (await view()) && /^#board=/.test(await p.evaluate(() => location.hash)), await p.evaluate(() => location.hash));
      check(eng, 'no page errors', !errors.length, errors.join(' | '));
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
