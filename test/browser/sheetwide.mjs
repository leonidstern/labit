// A phone on a page wider than its screen (Leo, 6 Dec: a page with a box too wide for the phone, and the chat sheet was
// as wide as the page: its right side, the bubbles and the reply box were off the screen). With a phone's viewport and
// touch, on a page with a 1400 px wide box: the chat sheet and a pin's thread sheet each stand inside what the screen
// shows, 8 px in from both sides. Not part of `npm test`; CI runs it in the `browser` job. Run: node
// test/browser/sheetwide.mjs (needs playwright; NODE_PATH can point at a node_modules that has it). One line per check;
// exits 1 if any fails.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });

for (const [n, eng] of engines().entries()) {
  const dir = tmp('labit-sheetwide-');
  const port = String(claimPort(9480 + n * 15, 15));
  const B = `http://localhost:${port}`;
  const env = labEnv({ LAB_SETTLE_MS: '0' }, { settings: false });
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>s</title><body style="margin:20px"><p id="p">a page</p><div style="width:1400px;height:200px;background:#eee">too wide</div></body>');
  const server = startLab(dir, env, { root: '.', port });
  const browser = await pw[eng].launch();
  try {
    await labUp(B);
    const r = await fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Ann', text: 'our pins right?', anchor: { kind: 'element', selector: '#p', x: 0.5, y: 0.5, docX: 40, docY: 30, width: 390 } }) });
    await r.json();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: eng === 'chromium', deviceScaleFactor: 2 });
    await ctx.addInitScript(() => localStorage.setItem('lab-name', 'leo'));
    const p = await ctx.newPage();
    const shadow = (fn, arg) => p.evaluate(([f, a]) => new Function('r', 'a', f)([...document.querySelectorAll('*')].find((x) => x.shadowRoot?.querySelector('.scrim')).shadowRoot, a), [fn.toString().replace(/^[^{]*{|}$/g, ''), arg]);
    await p.goto(B + '/');
    await sleep(1800);
    // What the screen shows, in the page's px, and where a sheet is in it.
    const inside = (sel) => p.evaluate((s) => {
      const host = [...document.querySelectorAll('*')].find((x) => x.shadowRoot?.querySelector('.scrim'));
      const e = host.shadowRoot.querySelector(s);
      const b = e.getBoundingClientRect();
      const v = visualViewport;
      return { left: Math.round(b.left - v.offsetLeft), right: Math.round(v.offsetLeft + v.width - b.right), shown: Math.round(v.width), layout: innerWidth };
    }, sel);
    await shadow(() => { r.querySelector('.chat-btn').click(); });
    await sleep(1200);
    const chat = await inside('.chatwin');
    check(eng, 'the chat sheet stands inside the screen, 8 px in on both sides', Math.abs(chat.left - 8) <= 1 && Math.abs(chat.right - 8) <= 1, JSON.stringify(chat));
    await shadow(() => { r.querySelector('.chatwin .x, .chatwin [aria-label="Close"]')?.click(); });
    await p.keyboard.press('Escape');
    await sleep(600);
    await p.evaluate(() => document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.scrim').click());
    await sleep(500);
    await p.tap('[data-lab-comments] .pin');
    await sleep(1200);
    const card = await inside('.card');
    check(eng, "a pin's thread sheet stands inside the screen, 8 px in on both sides", Math.abs(card.left - 8) <= 1 && Math.abs(card.right - 8) <= 1, JSON.stringify(card));
  } finally {
    await browser.close();
    server.kill();
  }
}
finish();
