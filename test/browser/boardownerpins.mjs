// A board's pins and drawings are kept on the page the board belongs to (its "of"), whichever page it is opened over: a board
// of /index opened over /p1 (zoomed out of /p1, or back to it) shows every one of them, not only those on /p1's frame; and
// /p1 itself shows the ones put on its frame (Leo, 11 Dec: "after entering board drawings disappear and they not inside
// canvas"). Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardownerpins.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8720, 30);
const B = `http://localhost:${PORT}`;
const page = (t, h = 1200) => `<!doctype html><meta charset="utf-8"><title>${t}</title><h1>${t}</h1><div style="height:${h}px"></div>\n`;
const L = freshLab('labit-boardownerpins-', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), page('Index'));
  fs.writeFileSync(path.join(dir, 'p0.html'), page('Page 0'));
  fs.writeFileSync(path.join(dir, 'p1.html'), page('Page 1'));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT, view: 'board' }));
}, { base: B });
const post = (anchor, text) => fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Sam', text, anchor: { selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1200, height: 800, kind: 'board', board: 'note', ...anchor } }) });

try {
  for (const eng of engines('webkit,chromium')) {
    await L.up();
    await fetch(`${B}/_lab/api/board?name=note`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/index', frames: [{ id: 'f0', src: '/p0', w: 1200, h: 900, x: 0, y: 0 }, { id: 'f1', src: '/p1', w: 1200, h: 900, x: 1300, y: 0 }] }) });
    await post({ bx: 1250, by: 300 }, 'on the board'); // (between the frames: in view when they are fitted)
    for (const [f, pg] of [['f0', '/p0'], ['f1', '/p1']]) for (const fy of [120, 260]) await post({ frame: f, page: pg, fx: 300, fy, bx: (f === 'f1' ? 1300 : 0) + 300, by: fy }, `${pg} at ${fy}`);
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      const errors = [];
      // (a frame's picture still loading as the page goes: WebKit reports that fetch, cut off, as an error of the page)
      // (and Chrome's going into a page from its frame: the page-to-page view transition it gives up on, "opt-in disabled", is
      // the browser's, with no script of the page's in it)
      p.on('pageerror', (e) => /\/_lab\/shot\/.*access control checks|ViewTransition opt-in disabled/.test(e.message) || errors.push(e.message));
      // Every pin that shows: its words (aria-label's "by Sam" pins), visible and on the screen.
      const shown = () => p.evaluate(() => {
        const r = document.querySelector('[data-lab-comments]')?.shadowRoot;
        return [...(r?.querySelectorAll('.pin:not(.draft)') || [])].filter((n) => {
          const s = getComputedStyle(n);
          const b = n.getBoundingClientRect();
          return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.01 && b.width > 0 && b.bottom > 0 && b.top < innerHeight && b.right > 0 && b.left < innerWidth;
        }).length;
      });
      const until = async (fn, ms = 8000) => {
        for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await fn()) return true;
        return false;
      };
      // The board of /index over /p1, fitted (every frame in view): all five.
      await p.goto(B + '/p1#board=note');
      await p.waitForFunction(() => window.__labBoard && document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f'), null, { timeout: 10000 });
      await sleep(800);
      await p.keyboard.press('Shift+Digit1'); // fit all
      let n = 0;
      await until(async () => (n = await shown()) >= 5);
      check(eng, 'the board of /index opened over /p1 shows all its pins: on both frames and on the board', n === 5, `shown ${n}`);
      // /p1 alone: the two put on its frame.
      await p.goto(B + '/p1');
      await sleep(600);
      await until(async () => (n = await shown()) >= 2);
      check(eng, '/p1 shows the pins put on its frame', n === 2, `shown ${n}`);
      // The round trip (Leo, 11 Dec, still after #833): the board of /index opened from /index, the corner button into the page
      // most in view, and the corner button back out: the board over that page still shows all five.
      const zb = () => p.evaluate(() => document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.zb').click());
      const onBoard = () => p.waitForFunction(() => window.__labBoard && document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f'), null, { timeout: 10000 });
      await p.goto(B + '/index#board=note');
      await onBoard();
      await sleep(1200);
      await zb();
      const into = await until(async () => /^\/p[01]$/.test(await p.evaluate(() => location.pathname)) && !(await p.evaluate(() => Boolean(document.querySelector('[data-lab-board-view]')))), 10000);
      const at = await p.evaluate(() => location.pathname);
      check(eng, 'the corner button on the board goes into a page', into, at);
      await p.evaluate(() => scrollTo(0, 0)); // (it opens scrolled to where the board looked: one pin is above)
      await until(async () => (n = await shown()) >= 2);
      check(eng, `${at}, gone into from the board, shows the pins put on its frame there`, n === 2, `shown ${n}`);
      await sleep(1200);
      await zb();
      await onBoard();
      await sleep(1200);
      await p.keyboard.press('Shift+Digit1');
      await until(async () => (n = await shown()) >= 5);
      check(eng, `and back out of ${at} the board shows all its pins again`, n === 5, `shown ${n} at ${await p.evaluate(() => location.pathname + location.hash)}`);
      // A drawing made on /p1's frame, on /p1: its lines, in its box (the frame's px at the page's scale, the frame centred at
      // the page's width), not a pin in its corner (Leo, 11 Dec: "still no drawings on enter and some stray pins inside").
      await post({ frame: 'f1', page: '/p1', fx: 100, fy: 400, bx: 1400, by: 400, zw: 0.5, zh: 0.1, pinX: 1, pinY: 1, fw: 1200, fh: 900, docW: 600, docH: 90, ink: { mark: 'scribble', pts: [[0, 0, 500, 500, 1000, 1000]], whole: true } }, 'a drawing');
      // (a new tab: /p1's list was read before the drawing came, and a page loaded since shows it, though /p1's own
      // comments didn't change: the lab's kept list of /p1 goes with any change)
      const p2 = await ctx.newPage();
      await p2.goto(B + '/p1');
      let ink = null;
      await until(async () => (ink = await p2.evaluate(() => { const r = document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('svg.ink'); const b = r?.getBoundingClientRect(); return b && b.width ? [Math.round(b.x), Math.round(b.y + scrollY), Math.round(b.width), Math.round(b.height)] : null; })));
      // The frame as wide as the window: 1:1, the box 600 × 90 frame px from (100, 400).
      const want = [100, 400, 600, 90];
      check(eng, '/p1 draws a drawing made on its frame as its lines, in its box', Boolean(ink) && ink.every((v, i) => Math.abs(v - want[i]) <= 20), `${JSON.stringify(ink)} want ~${JSON.stringify(want)}`);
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
