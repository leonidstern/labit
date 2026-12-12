// A page and its board as one view (#830), the parts a bench found wrong (12 Dec). Not part of `npm test`; CI runs it in
// the `browser` job.
// - The page a board is of shows its own pins only, not those of every page its frames show, on its own elements; its
//   new count is the board's (every page's new pins).
// - ⌘− on a page that is a frame of a board (and has none of its own) goes out to that board, never makes a new one.
// - A pin put on another frame's page while the board is open shows on it at once.
// - Zoomed in from the board, scrolled, out and straight back in: the page is where it was scrolled to.
// Run: node test/browser/boardpagezoom.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const DIR = tmp('labit-boardpagezoom-');
const PORT = claimPort(9640, 30);
const B = `http://localhost:${PORT}`;
const page = (n) => `<!doctype html><meta charset="utf-8"><title>${n}</title><body style="margin:0;font:16px system-ui"><h1 id="h" style="margin:40px">Heading of ${n}</h1>${Array.from({ length: 40 }, (_, k) => `<p style="margin:40px">Line ${k} of ${n}</p>`).join('')}</body>`;
for (const n of ['p0', 'p1', 'p2']) fs.writeFileSync(path.join(DIR, `${n}.html`), page(n));
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT, flags: { board: true } }));
const server = startLab(DIR, labEnv());
const post = (u, m, body) => fetch(`${B}${u}`, { method: m, headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify(body) });
const host = () => [...document.querySelectorAll('*')].find((x) => x.shadowRoot?.querySelector('.scrim'));
try {
  await labUp(B);
  await post('/_lab/api/board?name=world', 'PUT', { v: 1, rev: 0, of: '/p0', frames: ['p0', 'p1', 'p2'].map((n, i) => ({ id: n, src: `/${n}`, w: 1200, h: 3600, x: i * 1400, y: 0 })) });
  for (const n of ['p0', 'p1', 'p2']) await post('/_lab/api/comments', 'POST', { page: `/${n}`, name: 'Sam', text: `pin on ${n}`, anchor: { selector: '#h', x: 0.5, y: 0.5, docX: 0.5, docY: 60, width: 1200 } });
  let added = 0;
  for (const eng of engines()) {
    const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu'] } : {});
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript((who) => { localStorage.setItem('lab-name', who); localStorage.setItem('lab-on', '1'); }, `leo-${eng}`); // (a name each: what one reads is read for the other, by name)
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const pins = () => p.evaluate(`(${host})().shadowRoot.querySelectorAll('button.pin:not(.draft)').length`);
      // ----- the board's own page: its pin alone
      await p.goto(`${B}/p0`);
      await p.waitForFunction(`(${host})()?.shadowRoot?.querySelector('button.pin')`, null, { timeout: 8000 }).catch(() => {});
      await sleep(2500); // (the board's pages are read after the page's own pins)
      check(eng, "the board's own page shows its own pin only", (await pins()) === 1, String(await pins()));
      const newCount = () => p.evaluate(`(() => { const t = (${host})().shadowRoot.querySelector('.list-btn')?.textContent || ''; return Number((t.match(/\\d+/) || [0])[0]); })()`);
      check(eng, "… and counts every page's new pin, as its board does (one new count)", (await newCount()) === 3 + added, String(await newCount()));
      // the lab takes the frames' pictures (else the zoom waits for them)
      await p.goto(`${B}/p0#board=world`);
      for (let i = 0; i < 120 && !(await p.evaluate(() => window.__labBoard?.drawn?.().frames?.every((f) => f.pic)).catch(() => false)); i++) await sleep(250);
      // ----- ⌘− on a frame's page with no board of its own: to that board
      await p.goto(`${B}/p1`);
      await p.waitForFunction(`(${host})()?.shadowRoot?.querySelector('button.pin')`, null, { timeout: 8000 }).catch(() => {});
      await sleep(1500);
      await p.keyboard.press(process.platform === 'darwin' ? 'Meta+Minus' : 'Control+Minus');
      await p.waitForFunction(() => window.__labBoard?.name, null, { timeout: 8000 }).catch(() => {});
      await sleep(900);
      const boards = (await (await fetch(`${B}/_lab/api/board`)).json()).boards.map((b) => b.name);
      check(eng, '⌘− on a frame of a board opens that board', (await p.evaluate(() => window.__labBoard?.name)) === 'world', String(await p.evaluate(() => window.__labBoard?.name)));
      check(eng, '… and makes no new board', boards.length === 1, JSON.stringify(boards));
      check(eng, 'the same new count on the board', (await newCount()) === 3 + added, String(await newCount()));
      // ----- a pin put on another frame's page while the board is open shows on the board, without a reload
      const before = await pins();
      added++; // (the next engine's run counts it too)
      await post('/_lab/api/comments', 'POST', { page: '/p2', name: 'Ann', text: 'new on p2', anchor: { selector: '#h', x: 0.5, y: 0.5, docX: 0.5, docY: 60, width: 1200 } });
      let after = before;
      for (let i = 0; i < 100 && after <= before; i++) { await sleep(30); after = await pins(); }
      check(eng, "a new pin on another frame's page shows on the open board", after === before + 1, JSON.stringify({ before, after }));
      // ----- a page's pin opened on its frame: its comment stays beside it through a zoom
      const gap = () => p.evaluate(`(() => { const r = (${host})().shadowRoot; const c = r.querySelector('.card:not(.out)')?.getBoundingClientRect(); const q = [...r.querySelectorAll('button.pin')].find((b) => b.classList.contains('open') || b.getAttribute('aria-expanded') === 'true')?.getBoundingClientRect(); return c && q ? [Math.round(c.x - q.x), Math.round(c.y - q.y)] : null; })()`);
      await p.evaluate(`[...(${host})().shadowRoot.querySelectorAll('button.pin:not(.draft)')].find((b) => getComputedStyle(b).visibility !== 'hidden' && b.getBoundingClientRect().top > 0)?.click()`);
      await sleep(700);
      const ga = await gap();
      await p.mouse.move(600, 400);
      for (let k = 0; k < 3; k++) { await p.keyboard.down('Control'); await p.mouse.wheel(0, 80); await p.keyboard.up('Control'); await sleep(60); }
      await sleep(600);
      const gb = await gap();
      check(eng, "a page pin's comment on its frame stays beside it through a zoom", ga && gb && Math.abs(ga[0] - gb[0]) <= 2 && Math.abs(ga[1] - gb[1]) <= 2, JSON.stringify([ga, gb]));
      await p.keyboard.press('Escape');
      await sleep(300);
      // ----- into p1 from the board, scroll, out, straight back in: where it was scrolled
      await p.evaluate(() => window.__labBoardZoomInto('p1'));
      for (let i = 0; i < 60 && (await p.evaluate(() => Boolean(document.querySelector('[data-lab-board-view]')))); i++) await sleep(50);
      await sleep(600);
      await p.evaluate(() => scrollTo(0, 1500));
      await sleep(400);
      const y0 = await p.evaluate(() => scrollY);
      await p.keyboard.press(process.platform === 'darwin' ? 'Meta+Minus' : 'Control+Minus');
      await p.waitForFunction(() => window.__labBoard?.name, null, { timeout: 8000 }).catch(() => {});
      await sleep(900);
      await p.evaluate(() => window.__labBoardZoomInto('p1'));
      for (let i = 0; i < 60 && (await p.evaluate(() => Boolean(document.querySelector('[data-lab-board-view]')))); i++) await sleep(50);
      await sleep(600);
      const y1 = await p.evaluate(() => scrollY);
      check(eng, 'scrolled, out and straight back in: the page where it was scrolled (within 2 px)', Math.abs(y1 - y0) <= 2, JSON.stringify({ y0, y1 }));
      check(eng, 'no page errors', errors.length === 0, errors.join(' | '));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}
finish();
