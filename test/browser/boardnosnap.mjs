// A frame dragged on a board stays where it is dropped (Leo, 30 Nov: "auto-snapping" weird): dropped 40 px under a frame
// whose page is taller than stored, it was pulled to 160 px under it.
// Run: node test/browser/boardnosnap.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const DIR = tmp('labit-nosnap-');
const PORT = claimPort(8640, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'tall.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=390"><title>Tall</title><h1>Tall</h1><div style="height:1200px"></div>');
fs.writeFileSync(path.join(DIR, 'short.html'), '<!doctype html><meta charset="utf-8"><title>Short</title><h1>Short</h1>');
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><meta charset="utf-8"><title>k</title><h1>k</h1>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const server = startLab(DIR, labEnv());
await labUp(B);
const put = (name, frames) => fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
const stored = (name, id) => JSON.parse(fs.readFileSync(path.join(DIR, `.lab/boards/${name}.json`), 'utf8')).frames.find((f) => f.id === id);
try {
  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      const p = await (await browser.newContext({ viewport: { width: 1400, height: 1400 } })).newPage();
      await p.addInitScript(() => localStorage.setItem('lab-name', 'tester'));
      const box = (id) => p.evaluate((i) => {
        const e = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector(`#lab-board .f[data-id="${i}"]`) || document.querySelector(`#lab-board .f[data-id="${i}"]`);
        const r = e.getBoundingClientRect();
        return { y: parseFloat(e.style.top), h: parseFloat(e.style.height), sx: r.x, sy: r.y, sw: r.width, sh: r.height };
      }, id);
      // ----- a hand-placed frame: dropped 40 px under the tall one, it stays there
      const name = `drop${eng}`;
      await put(name, [{ id: 'a', src: '/tall', w: 390, h: 844, x: 0, y: 0 }, { id: 'b', src: '/short', w: 390, h: 844, x: 1200, y: 0 }]);
      await p.goto(`${B}/_lab/board/${name}`);
      let A;
      for (let i = 0; i < 50 && !((A = await box('a')).h > 2000); i++) await sleep(100);
      check(eng, 'the tall page is drawn taller than stored', A.h > 1000, JSON.stringify(A));
      const Bx = await box('b');
      const z = A.sw / 390;
      await p.mouse.move(Bx.sx + Bx.sw / 2, Bx.sy - 10); // (by its name: frames move by it)
      await p.mouse.down();
      await p.mouse.move(A.sx + A.sw / 2, A.sy + A.sh + 40 * z - 10, { steps: 12 });
      const mid = (await box('b')).y;
      await p.mouse.up();
      await sleep(1200);
      const after = await box('b');
      check(eng, 'dropped under the tall frame, it stays where it was dropped (no pull to 160 px under it)', Math.abs(after.y - mid) < 1 && Math.abs(after.y - (A.y + A.h + 40)) < 3, JSON.stringify({ mid, after: after.y, under: A.y + A.h }));
      check(eng, 'the place kept is the one it was dropped at', stored(name, 'b').y === Math.round(after.y), JSON.stringify(stored(name, 'b')));
      await p.reload();
      await sleep(2500);
      check(eng, 'after a reload it is still there', Math.abs((await box('b')).y - after.y) < 1, JSON.stringify(await box('b')));
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}
finish();
