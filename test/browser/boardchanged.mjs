// What a save changed on a frame (lib/shots.ts changedAreas, board/changed.ts; Leo, 10 Dec: "4", quiet by default), in real
// browsers. Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardchanged.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//
// A page on a board, its picture taken. A save to its stylesheet that recolours one box: the new picture says what changed,
// one box around it (not the rest of the page), and the board outlines it once. A save that changes nothing on the page:
// no boxes. The board opened after a save shows no outline for it (not news).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(9260, 30);
const B = `http://localhost:${PORT}`;
const page = '<!doctype html><meta charset="utf-8"><title>Card</title><link rel="stylesheet" href="card.css"><body style="margin:0;font:16px system-ui;background:#fff">' +
  '<h1 style="margin:40px">Title stays</h1><div id="x" style="position:absolute;left:600px;top:500px;width:200px;height:100px"></div><p style="margin:40px">Text stays too.</p>';
let dir;
const L = freshLab('labit-boardchanged-', (d) => {
  dir = d;
  fs.writeFileSync(path.join(d, 'card.html'), page);
  fs.writeFileSync(path.join(d, 'card.css'), '#x{background:rgb(40,90,200)}\n');
  fs.writeFileSync(path.join(d, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const put = (frames) => fetch(`${B}/_lab/api/board?name=chg`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
const shot = async () => (await (await fetch(`${B}/_lab/api/board?name=chg`)).json()).frames?.[0]?.shot;
const until = async (ok, ms = 20000) => { let s; for (let t = 0; t < ms; t += 200) { s = await shot(); if (ok(s)) return s; await sleep(200); } return s; };
try {
  for (const eng of engines()) {
    await L.up();
    await put([{ id: 'a', src: '/card', w: 1000, h: 800, x: 0, y: 0 }]);
    const first = await until((s) => s?.v);
    check(eng, 'the page has a picture, and nothing changed yet', Boolean(first?.v) && !first.changed, JSON.stringify(first));

    const browser = await pw[eng].launch();
    try {
      const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await p.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      await p.goto(B + '/_lab/board/chg');
      await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 10000 });
      await sleep(800);
      const outlines = () => p.evaluate(() => [...document.querySelector('[data-lab-board-view]').shadowRoot.querySelectorAll('.f>.chg')].length);
      check(eng, 'opened: no outline', (await outlines()) === 0);
      let seen = 0;
      const watch = setInterval(async () => { seen = Math.max(seen, await outlines().catch(() => 0)); }, 50);

      fs.writeFileSync(path.join(dir, 'card.css'), '#x{background:rgb(220,60,40)}\n');
      const after = await until((s) => s?.changed && s.v !== first.v);
      const boxes = after?.changed?.boxes || [];
      const [l, t, r, b] = boxes[0] || [];
      // the box at 600–800 × 500–600 of a 1000 × 800 page: 0.6–0.8 × 0.625–0.75 (16 px blocks round it out a little)
      check(eng, 'a recolouring save: one box, around what changed', boxes.length === 1 && l > 0.57 && l <= 0.6 && r >= 0.8 && r < 0.83 && t > 0.59 && t <= 0.625 && b >= 0.75 && b < 0.78, JSON.stringify(after?.changed));
      for (let i = 0; i < 40 && !seen; i++) await sleep(100);
      clearInterval(watch);
      check(eng, 'the board outlines it once its picture is drawn', seen === 1, `outlines seen: ${seen}`);
      await sleep(1900);
      check(eng, 'and the outline goes', (await outlines()) === 0);

      // The picture from before the save is kept (Leo, 11 Dec: "2", "1 but … just show changed no outline", "6").
      const root = 'document.querySelector("[data-lab-board-view]").shadowRoot';
      check(eng, 'the picture before the save is kept', after?.past?.length === 1 && after.past[0].v === first.v, JSON.stringify(after?.past));
      check(eng, '… and served', (await fetch(`${B}/_lab/shot/${after.key}~${first.v}`)).status === 200);
      await p.waitForFunction(`${root}.querySelector('.f .vf')`, null, { timeout: 5000 }).catch(() => {});
      check(eng, 'the frame has ‹ › under it', await p.evaluate(`Boolean(${root}.querySelector('.f .vf'))`));
      await p.evaluate(`${root}.querySelector('.f .vf .vm').click()`);
      check(eng, 'its toggle shows the picture before', await p.evaluate(`${root}.querySelector('.f .vo')?.getAttribute('src')`) === `/_lab/shot/${after.key}~${first.v}`);
      await p.evaluate(`${root}.querySelector('.f .vf .vm').click()`);
      check(eng, '… and back to now', await p.evaluate(`!${root}.querySelector('.f .vo')`));
      const count = (sel) => p.evaluate(`${root}.querySelectorAll('${sel}').length`);
      await p.evaluate(() => document.activeElement?.blur()); // (the board has the keys)
      await p.keyboard.down('b');
      check(eng, 'holding B shows the before in the changed spot only', (await count('.f>.peek')) === 1 && (await count('.f>.peek>img')) === 1 && (await count('.f>.chg')) === 0);
      await p.keyboard.up('b');
      check(eng, 'letting go: as now', (await count('.f>.peek')) === 0);
      await p.keyboard.press('g');
      check(eng, 'G tints the changed spot', (await count('.f>.chg.tint')) === 1);
      await p.keyboard.press('g');
      check(eng, 'G again: gone', (await count('.f>.chg.tint')) === 0);

      fs.writeFileSync(path.join(dir, 'card.css'), '#x{background:rgb(220,60,40)}\n/* a comment: nothing on the page changes */\n');
      const same = await until((s) => s?.changed && s.at !== after.at, 20000);
      check(eng, 'a save that changes nothing: no boxes', Array.isArray(same?.changed?.boxes) && same.changed.boxes.length === 0, JSON.stringify(same?.changed));
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
