// A link to the board's own page in a pin's card closes the board: a #place link goes there, the page's own address shows
// the page (Leo, 8 Dec: "link to page from board should close board"). Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardlinkclose.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, settle, check, finish } from './harness.mjs';

const pw = playwright();
const DIR = tmp('labit-boardlinkclose-');
const PORT = claimPort(8440, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'chat.html'), '<!doctype html><meta charset="utf-8"><title>Chat</title><h1>Chat</h1><div style="height:2400px"></div><section id="queue"><h2>Queue</h2><p>words</p></section><div style="height:1200px"></div>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const server = startLab(DIR, labEnv());
await labUp(B);
const H = { 'content-type': 'application/json', origin: B };
await fetch(`${B}/_lab/api/board?name=shots`, { method: 'PUT', headers: H, body: JSON.stringify({ v: 1, rev: 0, of: '/chat', frames: [{ id: 'a', src: '/chat', w: 600, h: 500 }] }) });
const post = (text) =>
  fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: H, body: JSON.stringify({ page: '/chat', name: 'tester', text, anchor: { kind: 'board', board: 'shots', frame: 'a', fx: 40, fy: 40, bx: 40, by: 40, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 600, height: 500 } }) }).then((r) => r.json());
const made = await post(`It is in the queue section: ${B}/chat#queue and the page is ${B}/chat for all of it`);
if (!made.comment) console.log('post', JSON.stringify(made).slice(0, 300));
try {
  for (const eng of engines()) {
    for (const deep of [true, false]) {
      const what = deep ? 'a #place link' : "the page's own address";
      const browser = await pw[eng].launch();
      try {
        const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
        await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
        const p = await ctx.newPage();
        p.on('pageerror', (e) => console.log('pageerror', e.message));
        await p.goto(`${B}/chat#board=shots`);
        await p.waitForFunction(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f[data-id="a"]'), null, { timeout: 8000 });
        await settle(p, 2000);
        const sh = (fn, arg) => p.evaluate(([f, a]) => new Function('r', 'arg', f)([...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot, a), [fn, arg]);
        await sh('r.querySelector("button.pin").click()');
        await sleep(700);
        const clicked = await sh('const a = [...r.querySelectorAll("a.link")].find((x) => (arg ? x.getAttribute("href") === "#queue" : !x.getAttribute("href").includes("#"))); if (!a) return [...r.querySelectorAll("a")].map((x) => x.getAttribute("href")).join(" "); a.click(); return true;', deep);
        check(eng, `${what}: the card shows it as a link`, clicked === true, String(clicked));
        await sleep(1500);
        check(eng, `${what}: a click on it closes the board`, !(await p.evaluate(() => Boolean(document.querySelector('[data-lab-board-view]')))));
        check(eng, `${what}: no new tab`, ctx.pages().length === 1, String(ctx.pages().length));
        if (deep) {
          const top = await p.evaluate(() => document.getElementById('queue').getBoundingClientRect().top);
          check(eng, `${what}: the page shows that place`, top > -50 && top < 500, String(top));
        }
      } finally {
        await browser.close();
      }
    }
  }
} finally {
  server.kill();
}
finish();
