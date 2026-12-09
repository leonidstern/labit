// A pin on a board opened by a click as the board opens: its reply box keeps the cursor. The board's camera settling
// redrew the open card a few ms after the click, and Safari left the cursor nowhere (Leo, 9 Dec: "clicking in safari on
// pin then input focus disappearing right away").
// Run: node test/browser/boardpinfocus.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';
import { png } from '../pictures.mjs';

const pw = playwright();
const DIR = tmp('labit-boardpinfocus-');
const PORT = claimPort(8680, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
fs.mkdirSync(path.join(DIR, '.lab/boards/pf'), { recursive: true });
const ids = Array.from({ length: 12 }, (_, i) => `f${i}`);
for (const id of ids) fs.writeFileSync(path.join(DIR, `.lab/boards/pf/${id}.png`), png(560, 962));
const server = startLab(DIR, labEnv());
await labUp(B);
const frames = ids.map((id, i) => ({ id, src: `/_lab/board/pf/${id}`, kind: 'image', file: `${id}.png`, iw: 560, ih: 962, w: 560, h: 962, x: (i % 6) * 620, y: Math.floor(i / 6) * 1100 }));
await fetch(`${B}/_lab/api/board?name=pf`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) });
await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/_board/pf', name: 'old', text: 'an old pin', anchor: { kind: 'board', board: 'pf', frame: 'f2', fx: 200, fy: 300, selector: '', x: 0, y: 0, docX: 0, docY: 0 } }) });
const state = `(() => { const host = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('button.pin')); const r = host?.shadowRoot; const card = r?.querySelector('.card:not(.out)'); const t = card?.querySelector('textarea'); const pin = r?.querySelector('button.pin')?.getBoundingClientRect(); return { pin: pin && { x: pin.x + pin.width / 2, y: pin.y + pin.height / 2 }, box: Boolean(t), focus: Boolean(card) && r.activeElement?.localName === 'textarea' && card.contains(r.activeElement) }; })()`;
try {
  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      for (const when of ['as the board opens', 'once it has settled']) {
        await p.goto(`${B}/_lab/board/pf`);
        let s;
        // (as it opens: clicked as soon as the board is shown, its pictures and camera still settling)
        await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 8000 });
        await p.waitForFunction(`Boolean(${state}.pin)`, null, { timeout: 8000 });
        if (when !== 'as the board opens') await sleep(2500);
        s = await p.evaluate(state);
        await p.mouse.click(s.pin.x, s.pin.y);
        const lost = [];
        for (let i = 0; i < 20; i++) {
          s = await p.evaluate(state);
          if (!s.focus) lost.push(`${i * 50}ms:${s.box ? 'box' : 'no box'}`);
          await sleep(50);
        }
        check(eng, `a pin opened ${when}: its reply box keeps the cursor`, lost.length === 0, lost.slice(0, 3).join(' '));
        await p.keyboard.press('Escape');
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server);
}
finish();
