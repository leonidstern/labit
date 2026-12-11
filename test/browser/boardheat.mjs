// Heat tints (lib/shots.ts hot, board/changed.ts; Leo, 11 Dec: only a light tint, zoomed out), in real browsers. Not part
// of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardheat.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//
// A page on a board, its picture taken. A save that changes nothing on the page: not counted, no tint. A save that
// recolours a box: counted, and the frame is tinted green zoomed out (its words too small to read), not zoomed in.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(9600, 30);
const B = `http://localhost:${PORT}`;
const page = '<!doctype html><meta charset="utf-8"><title>Card</title><link rel="stylesheet" href="card.css"><body style="margin:0;font:16px system-ui;background:#fff">' +
  '<h1 style="margin:40px">Title stays</h1><div id="x" style="position:absolute;left:600px;top:500px;width:200px;height:100px"></div>';
let dir;
const L = freshLab('labit-boardheat-', (d) => {
  dir = d;
  fs.writeFileSync(path.join(d, 'card.html'), page);
  fs.writeFileSync(path.join(d, 'card.css'), '#x{background:rgb(40,90,200)}\n');
  fs.writeFileSync(path.join(d, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const put = (frames) => fetch(`${B}/_lab/api/board?name=heat`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
const shot = async () => (await (await fetch(`${B}/_lab/api/board?name=heat`)).json()).frames?.[0]?.shot;
const until = async (ok, ms = 20000) => { let s; for (let t = 0; t < ms; t += 200) { s = await shot(); if (ok(s)) return s; await sleep(200); } return s; };
try {
  for (const eng of engines()) {
    await L.up();
    await put([{ id: 'a', src: '/card', w: 1000, h: 800, x: 0, y: 0 }]);
    const first = await until((s) => s?.v);
    check(eng, 'the page has a picture', Boolean(first?.v), JSON.stringify(first));

    const browser = await pw[eng].launch();
    try {
      const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await p.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      // the board at zoom z; the frame's tint as drawn (its ::after's opacity, once a fade is over)
      const look = async (z) => {
        await p.goto('about:blank');
        await p.goto(`${B}/_lab/board/heat#0,0,${z}`);
        await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 10000 });
      };
      const tint = async () => {
        await sleep(600);
        return p.evaluate(() => {
          const f = document.querySelector('[data-lab-board-view]').shadowRoot.querySelector('.f');
          return f.classList.contains('hot') ? Number(getComputedStyle(f, '::after').opacity) : 0;
        });
      };

      fs.writeFileSync(path.join(dir, 'card.css'), '#x{background:rgb(40,90,200)}\n/* a comment: nothing on the page changes */\n');
      const same = await until((s) => s?.changed && s.at !== first.at);
      check(eng, 'a save that changes nothing: not counted', Boolean(same?.changed) && !same.hot, JSON.stringify(same));
      await look(0.2);
      check(eng, 'zoomed out, nothing changed: no tint', (await tint()) === 0);

      fs.writeFileSync(path.join(dir, 'card.css'), '#x{background:rgb(220,60,40)}\n');
      const after = await until((s) => s?.hot?.length === 1);
      check(eng, 'a recolouring save: counted once', after?.hot?.length === 1, JSON.stringify(after));
      let t = 0;
      for (let i = 0; i < 20 && !t; i++) t = await tint();
      check(eng, 'zoomed out: the frame is tinted lightly', Math.abs(t - 0.12) < 0.01, `opacity ${t}`);
      await look(1);
      check(eng, 'zoomed in: no tint', (await tint()) === 0);
      await look(0.2);
      check(eng, 'zoomed out again: tinted', Math.abs((await tint()) - 0.12) < 0.01);
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
