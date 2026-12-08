// Pins on a board of pictures over its page: one on a picture is on that picture; one in the space beside, between or below
// the pictures is on the board itself, not held to the picture nearby (Leo, 8 Dec: "pinning outside attaching to the
// pictures nearby"). Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardimagepins.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, settle, check, finish } from './harness.mjs';
import { png } from '../pictures.mjs';

const pw = playwright();
const DIR = tmp('labit-boardimagepins-');
const PORT = claimPort(8420, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'chat.html'), '<!doctype html><meta charset="utf-8"><title>Chat</title><h1>Chat</h1><p>words</p>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
fs.mkdirSync(path.join(DIR, '.lab/boards/shots'), { recursive: true });
for (const f of ['a', 'b']) fs.writeFileSync(path.join(DIR, `.lab/boards/shots/${f}.png`), png(560, 962));
const server = startLab(DIR, labEnv());
await labUp(B);
await fetch(`${B}/_lab/api/board?name=shots`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/chat', frames: [
  { id: 'a', src: '/_lab/board/shots/a', kind: 'image', file: 'a.png', iw: 560, ih: 962, w: 560, h: 962 },
  { id: 'b', src: '/_lab/board/shots/b', kind: 'image', file: 'b.png', iw: 560, ih: 962, w: 560, h: 962 },
] }) });
const newest = async () => (await (await fetch(`${B}/_lab/api/comments?page=/chat`)).json()).comments?.filter((c) => !c.parent).sort((x, y) => x.createdAt.localeCompare(y.createdAt)).at(-1);
try {
  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      await p.goto(`${B}/chat#board=shots`);
      await p.waitForFunction(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f[data-id="b"]'), null, { timeout: 8000 });
      await settle(p, 2500);
      const rect = (id) => p.evaluate((i) => { const r = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector(`#lab-board .f[data-id="${i}"]`)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height }; }, id);
      const [a, b] = [await rect('a'), await rect('b')];
      await p.keyboard.press('c'); // the pin tool
      await sleep(300);
      const pinAt = async (name, x, y, frame) => {
        await p.mouse.click(x, y);
        await p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('textarea')), null, { timeout: 4000 }).catch(() => {});
        await p.keyboard.type(`${eng} ${name}`);
        await p.keyboard.press('Enter');
        let c;
        for (let i = 0; i < 30 && c?.text !== `${eng} ${name}`; i++) { await sleep(150); c = await newest(); }
        const an = c?.text === `${eng} ${name}` ? c.anchor : null;
        check(eng, `a pin ${name} is ${frame ? `on picture ${frame}` : 'on the board itself'}`, an?.kind === 'board' && (an.frame || '') === frame, JSON.stringify(an && { frame: an.frame, bx: an.bx }));
        await sleep(300);
      };
      await pinAt('on picture a', a.x + a.w / 2, a.y + a.h / 3, 'a');
      await pinAt('between the pictures', (a.x + a.w + b.x) / 2, a.y + a.h / 3, '');
      await pinAt('right of the pictures', Math.min(b.x + b.w + 80, 1380), b.y + 100, '');
      await pinAt('below picture a', a.x + a.w / 2, Math.min(a.y + a.h + 30, 880), '');
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
finish();
