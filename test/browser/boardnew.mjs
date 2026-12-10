// A board's status dots and what they mean, in real browsers (WebKit and Chrome's engine). Not part of `npm test`; CI runs
// it in the `browser` job. Run: node test/browser/boardnew.mjs (needs playwright).
//
// Leo, 10 Dec: the dots alone were confusing; a new screen should say so until it has been seen. A key beside the zoom names
// the dots the board has. A frame added or changed since this browser last looked carries a "new" dot until it has been on
// the screen a moment; that is kept in this browser (localStorage), never in the board. A first visit shows nothing as new.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8330, 30);
const B = `http://localhost:${PORT}`;
const page = (h1) => `<!doctype html><meta charset="utf-8"><title>${h1}</title><h1>${h1}</h1>`;
const L = freshLab('labit-boardnew-', (dir) => {
  for (const n of ['home', 'trade', 'token', 'swap']) fs.writeFileSync(path.join(dir, `${n}.html`), page(n));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const get = (name) => fetch(`${B}/_lab/api/board?name=${name}`).then((r) => r.json());
const put = (name, body) => fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify(body) }).then((r) => r.json());
try {
  for (const eng of engines()) {
    await L.up();
    const frames = [
      { id: 'a', src: '/home', w: 400, h: 400, x: 0, y: 0, status: 'pick' },
      { id: 'b', src: '/trade', w: 400, h: 400, x: 500, y: 0, status: 'built', branch: 'feat/x' },
      { id: 'c', src: '/token', w: 400, h: 400, x: 1000, y: 0 },
    ];
    await put('n', { v: 1, rev: 0, frames });
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      const key = () => p.evaluate(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('.zm .key')?.textContent ?? null);
      const seen = () => p.evaluate(() => JSON.parse(localStorage.getItem('lab-board-seen:n') || 'null'));
      const until = async (ok, ms = 15000) => { let v; for (let t = 0; t < ms; t += 150) { v = await ok(); if (v) return v; await sleep(150); } return v; };

      await p.goto(B + '/_lab/board/n');
      await until(() => p.evaluate(() => __labBoard.drawn().shown));
      await sleep(800);
      check(eng, 'the key names the dots the board has, in words', (await key()) === 'your pickbuilt, not live', JSON.stringify(await key()));
      const first = await until(seen, 3000);
      check(eng, 'a first visit marks every frame as seen: nothing shows as new', first && ['a', 'b', 'c'].every((id) => id in first), JSON.stringify(first));

      // A new frame comes in while the board is open: "new" in the key, then gone once it has been on the screen a moment.
      const now = await get('n');
      await put('n', { ...now, frames: [...now.frames, { id: 'd', src: '/swap', w: 400, h: 300, x: 500, y: 450 }] });
      const said = await until(async () => ((await key()) || '').startsWith('new') && (await key()), 5000);
      check(eng, 'a frame added since you looked: "new" in the key', String(said).startsWith('new'), JSON.stringify(said));
      const gone = await until(async () => (await seen())?.d && !((await key()) || '').includes('new'), 8000);
      check(eng, 'on the screen a moment, it is seen: the new dot goes', Boolean(gone), JSON.stringify([await seen(), await key()]));

      // Kept in this browser: a reload shows nothing new; another browser (a guest) has its own.
      await p.reload();
      await until(() => p.evaluate(() => __labBoard.drawn().shown));
      await sleep(800);
      check(eng, 'after a reload it stays seen', !((await key()) || '').includes('new'), JSON.stringify(await key()));
      const board = await get('n');
      check(eng, 'nothing about seen is written into the board', !JSON.stringify(board).includes('seen'), JSON.stringify(board).slice(0, 200));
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
