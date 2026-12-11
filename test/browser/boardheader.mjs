// Frames move by their name over them, as in Figma; a drag inside a frame doesn't move it, it draws a box that picks what is
// wholly in it: drawings too, which Delete takes away and ⌘Z brings back (Leo, 11 Dec: "make move canvases by its header like
// figma, but allow select inside"). Fast drags by the name land where they were let go. Not part of `npm test`; CI runs it
// in the `browser` job.
// Run: node test/browser/boardheader.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8810, 30);
const B = `http://localhost:${PORT}`;
const page = (t) => `<!doctype html><meta charset="utf-8"><title>${t}</title><h1>${t}</h1><div style="height:600px"></div>\n`;
const L = freshLab('labit-boardheader-', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), page('Index'));
  fs.writeFileSync(path.join(dir, 'p0.html'), page('Page 0'));
  fs.writeFileSync(path.join(dir, 'p1.html'), page('Page 1'));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const until = async (f, ms = 6000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(120)) if (await f()) return true;
  return false;
};
const json = async (u) => (await fetch(B + u)).json();
const frameAt = async (id) => (await json('/_lab/api/board?name=h')).frames.find((f) => f.id === id);
const drawings = async () => ((await json('/_lab/api/comments?page=%2Findex')).comments || []).filter((c) => !c.parent && c.anchor?.ink).length;
const ink = (fx, fy, zw = 0.2, zh = 0.1, pts = [[0, 0, 500, 1000, 1000, 0]]) => ({ selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1200, height: 800, kind: 'board', board: 'h', frame: 'a', page: '/p0', fx, fy, fw: 600, fh: 400, zw, zh, pinX: 1, pinY: 1, docW: 120, docH: 40, bx: fx, by: fy, ink: { mark: 'scribble', pts, whole: true } });

try {
  for (const eng of engines('webkit,chromium')) {
    await L.up();
    await fetch(`${B}/_lab/api/board?name=h`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/index', frames: [{ id: 'a', src: '/p0', w: 600, h: 400, x: 0, y: 0 }, { id: 'b', src: '/p1', w: 600, h: 400, x: 800, y: 0 }] }) });
    // two small scribbles, and a long line corner to corner of 480 × 200 (50,120 → 530,320 in the frame)
    for (const a of [ink(100, 150), ink(300, 250), ink(50, 120, 0.8, 0.5, [[0, 0, 1000, 1000]])]) await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Sam', text: 'scribble', anchor: a }) });
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      await p.goto(B + '/index#board=h');
      await p.waitForFunction(() => window.__labBoard?.box?.('a'), null, { timeout: 10000 });
      await sleep(1500);
      const rect = (id) => p.evaluate((i) => { const r = window.__labBoard.box(i).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, id);
      const zoom = () => p.evaluate(() => window.__labBoard.camera().z);
      const drag = async (x0, y0, dx, dy, n = 12, wait = 16) => {
        await p.mouse.move(x0, y0);
        await p.mouse.down();
        for (let i = 1; i <= n; i++) {
          await p.mouse.move(x0 + (dx * i) / n, y0 + (dy * i) / n);
          if (wait) await sleep(wait);
        }
        await p.mouse.up();
        await sleep(400);
      };

      // Inside: no move.
      let a = await rect('a');
      const was = await frameAt('a');
      await drag(a.x + a.w * 0.8, a.y + a.h * 0.8, 120, 60);
      check(eng, 'a drag inside a frame does not move it', JSON.stringify(await frameAt('a')) === JSON.stringify(was), JSON.stringify([was.x, was.y, (await frameAt('a')).x]));

      // By its name: it moves.
      a = await rect('a');
      const z = await zoom();
      await drag(a.x + 40, a.y - 10, 150, 0);
      const moved = await frameAt('a');
      check(eng, 'a drag by its name moves the frame', Math.abs(moved.x - (was.x + 150 / z)) <= 3 && Math.abs(moved.y - was.y) <= 3, `${was.x} → ${moved.x} (want ${Math.round(was.x + 150 / z)})`);

      // Fast, by its name: each lands where let go.
      let ok = true, said = [];
      for (let k = 0; k < 3; k++) {
        a = await rect('a');
        const s = await frameAt('a');
        const dx = k % 2 ? -200 : 200;
        await drag(a.x + 40, a.y - 10, dx, 0, 20, 0);
        const e = await frameAt('a');
        said.push(Math.round(e.x - s.x));
        ok &&= Math.abs(e.x - (s.x + dx / z)) <= 4;
      }
      check(eng, 'fast drags by its name land where they are let go', ok, JSON.stringify(said));

      a = await rect('a');
      const k = a.w / 600;
      const selN = () => p.evaluate(() => document.querySelector('[data-lab-comments]').shadowRoot.querySelectorAll('.pin.ink.sel').length);
      // where a drawing's line is on the screen: n of the way along its first stroke's first segment (spot: its zone there)
      const on = (i, n) => p.evaluate(([i, n]) => { const c = window.__labBoardWidget.W.S.comments.filter((x) => x.anchor?.ink)[i]; const z = window.__labBoard.spot(c.anchor).zone; const q = c.anchor.ink.pts[0]; return [z.left - scrollX + ((q[0] + (q[2] - q[0]) * n) / 1000) * z.width, z.top - scrollY + ((q[1] + (q[3] - q[1]) * n) / 1000) * z.height]; }, [i, n]);
      const boxAt = async ([x, y], dy = 0) => drag(x - 12, y - 12 + dy, 24, 24, 6);
      // A small box over a bit of the long line picks it (it need not hold all of it); one beside the line, not on it, does not.
      await boxAt(await on(2, 0.7), -45); // (45 px over the line)
      check(eng, 'a small box near the long line, not on it, picks nothing', (await selN()) === 0, `picked ${await selN()}`);
      await boxAt(await on(2, 0.5));
      check(eng, 'a small box over a bit of the long line picks it', (await selN()) === 1, `picked ${await selN()}`);
      check(eng, 'a box inside a frame does not pick the frame', (await p.evaluate(() => window.__labBoard.selected())) === '' );
      // Shift-click on another drawing's line adds it (Shift and a box over a live page selects its words, as before)
      const s0 = await on(1, 0.5); // (the second scribble, well off the long line)
      await p.mouse.move(s0[0], s0[1]);
      await sleep(200);
      await p.keyboard.down('Shift');
      await p.mouse.click(s0[0], s0[1]);
      await p.keyboard.up('Shift');
      await sleep(400);
      check(eng, 'Shift-click on another drawing adds it to the pick', (await selN()) === 2, `picked ${await selN()}`);
      // A box inside around all three picks them; Delete takes them away, ⌘Z (Control-Z) brings them back.
      await drag(a.x + 20 * k, a.y + 60 * k, 540 * k, 320 * k); // (begun off every line: a press on one is the drawing's)
      const picked = await p.evaluate(() => document.querySelector('[data-lab-comments]').shadowRoot.querySelectorAll('.pin.ink.sel').length);
      check(eng, 'a box inside the frame picks the drawings in it', picked === 3, `picked ${picked}`);
      await p.keyboard.press('Delete');
      check(eng, 'Delete takes them all away', await until(async () => (await drawings()) === 0), `left ${await drawings()}`);
      await p.keyboard.press('Control+z');
      check(eng, '⌘Z brings them back', await until(async () => (await drawings()) === 3), `now ${await drawings()}`);
      // Picked drawings move together by a drag from one's line, a fast one too; written where let go; ⌘Z puts them back.
      await sleep(600);
      const inks = async () => ((await json('/_lab/api/comments?page=%2Findex')).comments || []).filter((c) => !c.parent && c.anchor?.ink);
      const long = async () => (await inks()).find((c) => c.anchor.zw === 0.8).anchor;
      const sc2 = async () => (await inks()).find((c) => c.anchor.zw !== 0.8 && c.anchor.fy > 200).anchor;
      const [l0, s0b] = [await long(), await sc2()];
      await p.mouse.click(5, 790); // (nothing picked)
      await boxAt(await on(2, 0.5));
      const q = await on(1, 0.5);
      await p.mouse.move(q[0], q[1]);
      await sleep(200);
      await p.keyboard.down('Shift');
      await p.mouse.click(q[0], q[1]);
      await p.keyboard.up('Shift');
      await sleep(300);
      check(eng, 'two drawings picked to move', (await selN()) === 2, `picked ${await selN()}`);
      const g = await on(2, 0.5);
      await p.mouse.move(g[0], g[1]);
      await sleep(200);
      await drag(g[0], g[1], 60, 40, 3, 0); // fast: 3 moves, no wait
      const want = (a0, a1) => Math.abs(a1.fx - a0.fx - 60 / k) <= 2 && Math.abs(a1.fy - a0.fy - 40 / k) <= 2;
      const okMove = await until(async () => want(l0, await long()) && want(s0b, await sc2()));
      check(eng, 'a fast drag from a picked line moves both picked drawings, written where let go', okMove, JSON.stringify([l0.fx, (await long()).fx, l0.fy, (await long()).fy, s0b.fy, (await sc2()).fy, 40 / k]));
      check(eng, 'they stay picked', (await selN()) === 2, `picked ${await selN()}`);
      await p.keyboard.press('Control+z');
      check(eng, '⌘Z puts the moved drawings back', await until(async () => Math.abs((await long()).fx - l0.fx) < 0.5 && Math.abs((await sc2()).fx - s0b.fx) < 0.5), JSON.stringify([l0.fx, (await long()).fx]));
      check(eng, 'a drawing shows no hand cursor', await p.evaluate(() => [...document.querySelector('[data-lab-comments]').shadowRoot.querySelectorAll('.ink path.hit')].every((n) => getComputedStyle(n).cursor !== 'pointer')));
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
