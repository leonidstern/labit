// A page's board view (src/board/overlay.ts), and the board's canvas. It fills the window over its page, with no half
// size and no edge to drag (Leo, 23 Nov, #422). A pan takes the board's pins along with their frames, in the same frame.
// Past the board's edge a pan just stops ("remove weird bounce"). The board is drawn on one canvas (board/draw.ts).
// Not part of `npm test`.
// Run: node test/browser/boardcanvas.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, check, finish, withAlt, stopLab } from './harness.mjs';

const pw = playwright();

const DIR = tmp('labit-boardcanvas-');
const PORT = claimPort(8360, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'pricing.html'), '<!doctype html><meta charset="utf-8"><title>Pricing</title><h1>Pricing one</h1><p>Plan two</p>');
fs.writeFileSync(path.join(DIR, 'canvas.html'), '<!doctype html><meta charset="utf-8"><title>Canvas</title><h1>Canvas</h1><p id="one">one</p><div style="height:900px"></div><p id="two">two</p><div style="height:3000px"></div>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT, flags: { board: true } }));
const server = startLab(DIR, labEnv());
await labUp(B);
await fetch(`${B}/_lab/api/board?name=pricing`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/canvas', frames: [{ id: 'a', src: '/pricing', w: 390, h: 600, x: 0, y: 0 }, { id: 'b', src: '/pricing', w: 820, h: 600, x: 500, y: 0 }] }) });
try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'zz-half'); localStorage.setItem('lab-on', '1'); localStorage.setItem('lab-mode', 'use'); }); // the arrow: ⌥ click pins, on the page as on the board
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      const root = '[...document.querySelectorAll("*")].find((n) => n.shadowRoot?.querySelector(".scrim")).shadowRoot';
      const pins = () => p.evaluate(`[...${root}.querySelectorAll('.pin:not(.draft)')].length`);
      const note = async (x, y, words) => {
        const n = await pins();
        await sleep(200);
        await withAlt(p, () => p.mouse.click(x, y));
        await sleep(400);
        await p.keyboard.type(words);
        await p.keyboard.press('Enter');
        await p.waitForFunction(`[...${root}.querySelectorAll('.pin:not(.draft)')].length > ${n}`, null, { timeout: 4000 });
        await sleep(3600); // its card, open 3 s for undo, has closed
      };
      // a pin of the page itself (on "two", further down), then the board over the page and a pin on frame b
      await p.goto(B + '/canvas');
      await p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 5000 });
      await sleep(800);
      if (!(await pins())) {
        await p.evaluate(() => scrollTo(0, 700));
        await sleep(300);
        const two = await p.evaluate(() => { const r = document.getElementById('two').getBoundingClientRect(); return { x: r.x + 10, y: r.y + r.height / 2 }; });
        await note(two.x, two.y, 'on the page');
      }
      await p.goto(B + '/canvas#board=pricing');
      await p.reload(); // the address only gained its #board: the page is read again, and opens it
      await p.waitForFunction(() => window.__labBoard && document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f[data-id="b"]'), null, { timeout: 8000 });
      await sleep(1200);
      const rect = (sel) => p.evaluate((s) => { const r = (s.startsWith('#lab-board') ? document.querySelector('[data-lab-board-view]').shadowRoot : document).querySelector(s).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom }; }, sel);
      const b0 = await rect('#lab-board .f[data-id="b"]');
      if ((await pins()) < 2) await note(b0.x + b0.w / 2, b0.y + b0.h / 2, 'on the board');
      // What is seen of the pins, each frame while fn runs: [board pin x, y, its position, page pin shown, page pin y, camera z, frame b's x, y]
      const watch = async (fn, ms = 500) => {
        await p.evaluate(`(() => {
          const r = ${root};
          const all = [...r.querySelectorAll('.pin:not(.draft)')];
          // (a page's own pin is held to the screen too with its board open, drawn on the page's frame when the board has one:
          // the board's pin is the one on frame b)
          const board = all.filter((q) => q.style.position === 'fixed').at(-1);
          const page = all.find((q) => q !== board);
          const f = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f[data-id="b"]');
          window.__seen = [];
          const tick = () => {
            if (!window.__seen) return;
            const q = board.getBoundingClientRect();
            const g = f.getBoundingClientRect();
            const v = document.querySelector('[data-lab-board-view]').getBoundingClientRect();
            window.__seen.push([q.x, q.bottom, getComputedStyle(board).visibility, page ? getComputedStyle(page).visibility : '', page ? page.getBoundingClientRect().bottom : 0, window.__labBoard.camera().z, g.x, g.y, v.top, scrollY]);
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        })()`);
        await fn();
        await sleep(ms);
        return p.evaluate(() => { const s = window.__seen; window.__seen = null; return s; });
      };
      const spread = (rows, i) => Math.max(...rows.map((r) => r[i])) - Math.min(...rows.map((r) => r[i]));

      // ----- the canvas: one, under the frames' boxes (empty, never painted: at most a page live in its frame, board/live.ts), as big as the board's box at the screen's px
      const canvas = () => p.evaluate(() => { const r = document.querySelector('[data-lab-board-view]')?.shadowRoot; const c = r?.querySelector('#lab-board canvas.gl'); const box = r?.querySelector('#lab-board').getBoundingClientRect(); return c && { n: r.querySelectorAll('canvas').length, w: c.width, h: c.height, bw: Math.round(box.width * devicePixelRatio), bh: Math.round(box.height * devicePixelRatio), empty: [...r.querySelectorAll('#lab-board .f')].every((f) => [...f.children].every((n) => n.matches('iframe.live'))), gpu: window.__labBoard.drawn().gpu }; });
      const k0 = await canvas();
      check(eng, 'the board is drawn on one canvas the size of its box; the frames\' boxes are empty', Boolean(k0) && k0.n === 1 && Math.abs(k0.w - k0.bw) <= 1 && Math.abs(k0.h - k0.bh) <= 1 && k0.empty && Boolean(k0.gpu), JSON.stringify(k0));
      // ----- the board fills the window over its page (Leo, 23 Nov, #422): no half, no edge to drag
      const v0 = await rect('[data-lab-board-view]');
      const bar = await p.evaluate(() => { const r = document.querySelector('[data-lab-board-view]').shadowRoot; return { grip: Boolean(r.querySelector('.bv-grip, .bv-size')), back: r.querySelector('.bv-close')?.textContent }; });
      check(eng, 'the board opened over the whole window, with back and no size controls', Math.abs(v0.h - 800) < 2 && !bar.grip && /back/.test(bar.back || ''), JSON.stringify([v0, bar]));
      // ----- panning the board moves the pin with its frame, in the same frame
      await p.mouse.move(600, 600);
      const pans = await watch(async () => {
        for (let i = 0; i < 10; i++) {
          await p.mouse.wheel(12, 0);
          await sleep(30);
        }
      });
      const off = pans.map((r) => [r[0] - r[6], r[1] - r[7]]);
      check(eng, 'a pan takes the pin along with its frame, never a frame behind', spread(pans, 6) > 20 && Math.max(...off.map((o) => Math.abs(o[0] - off[0][0]))) < 0.6 && Math.max(...off.map((o) => Math.abs(o[1] - off[0][1]))) < 0.6, JSON.stringify([spread(pans, 6), off[0], off[off.length - 1]]));

      // ----- mid-zoom the labels go with the layer; once the camera rests they are sized for its zoom again
      const iz = () => p.evaluate(() => ({ iz: Number(document.querySelector('[data-lab-board-view]').shadowRoot.querySelector('#lab-board .world').style.getPropertyValue('--iz')), z: window.__labBoard.camera().z }));
      const z0 = await iz();
      await p.keyboard.down('Control');
      for (let i = 0; i < 5; i++) {
        await p.mouse.wheel(0, 8);
        await sleep(30);
      }
      const z1 = await iz();
      await p.keyboard.up('Control');
      await sleep(500);
      const z2 = await iz();
      const sized = (r) => Math.abs(r.iz * r.z - 1) < 0.001;
      check(eng, 'the labels are not sized again mid-zoom, and are at rest', sized(z0) && z1.z < z0.z - 0.01 && z1.iz === z0.iz && sized(z2), JSON.stringify([z0, z1, z2]));

      // ----- past the board's edge a pan just stops
      await p.keyboard.press('Shift+Digit2');
      await sleep(300);
      await p.mouse.move(600, 400);
      for (let i = 0; i < 6; i++) await p.mouse.wheel(3000, 0);
      await sleep(100);
      const edge = await rect('#lab-board .world');
      const past = await watch(async () => {
        for (let i = 0; i < 8; i++) {
          await p.mouse.wheel(900, 0);
          await sleep(20);
        }
      }, 700);
      const now = await rect('#lab-board .world');
      check(eng, 'past the edge a pan just stops: nothing gives way, nothing springs back', spread(past, 6) < 0.5 && Math.abs(now.x - edge.x) < 0.5, JSON.stringify([spread(past, 6), edge.x, now.x]));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server); // gone before its folder is: a board lab may still be writing a page's screenshot there
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}
finish();
