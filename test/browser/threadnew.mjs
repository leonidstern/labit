// A thread's "new" line on a phone stays while the thread is open, as the chat's does, so nothing in it moves when the
// card is drawn again (Leo, 8 Dec: tapping his own message in a thread made it jump down onto the agent's answer below it).
// Opening a thread marks it read; the next redraw of the open card (a tap that brings Safari's bar back, a read shared
// from another device, a scroll) drew it without the "new" line, and the messages above it slid down by its height.
// - opened with an agent's answer unread, the "new" line sits above that answer;
// - a tap on your own message and a redraw: the line is still there and no message moves;
// - closed and opened again, it is read: no "new" line.
// Run: node test/browser/threadnew.mjs (needs playwright; NODE_PATH can point at a node_modules that has it). Not part of
// `npm test`; CI runs it in the `browser` job. One line per check; exits 1 if any fails.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { claimPort } from './port.mjs';
import { playwright, engines, LAB, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const paras = Array.from({ length: 20 }, (_, i) => `<p id="p${i}">paragraph ${i} with some words to read on a phone</p>`).join('');

// A lab of its own per engine (what is read is shared by name): Leo's three-line note on #p3 and the agent's answer.
async function lab(n) {
  const dir = tmp('labit-threadnew-');
  const port = String(claimPort(12400 + n * 15, 15));
  const B = `http://localhost:${port}`;
  const env = labEnv({ LAB_SETTLE_MS: '0' }, { settings: false });
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T</title><body style="margin:0 20px;font:16px/1.5 sans-serif">${paras}</body>`);
  const server = startLab(dir, env, { root: '.', port });
  await labUp(B);
  const res = await fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Leo', text: 'small 0 doesnt look good maybe bigger\naligned to left and layed somewhere\nlike calculator layout', anchor: { selector: '#p3', x: 0.2, y: 0.5, docX: 30, docY: 150, width: 390, element: '<p id="p3">' } }) });
  const A = (await res.json()).comment;
  const cli = (...args) => new Promise((done) => execFile(process.execPath, [LAB, ...args], { cwd: dir, env }, () => done()));
  await cli('wait', '--timeout', '3');
  await cli('reply', A.id, 'Done: big 0 left-aligned above the keypad,\ncalculator style. Shots right of the order frames.');
  return { B, stop: async () => (await stopLab(server), fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })) };
}

for (const [n, eng] of engines().entries()) {
  const L = await lab(n);
  const browser = await pw[eng].launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: eng !== 'firefox', deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'Leo'); localStorage.setItem('lab-on', '1'); });
    const p = await ctx.newPage();
    await p.goto(`${L.B}/index`);
    await p.waitForFunction(() => document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelectorAll('.pin').length >= 1, null, { timeout: 8000 });
    await sleep(600);
    const card = '[data-lab-comments] .card:not(.out)';
    // Where each message and the "new" line are, and whether the card is the same element (drawn again or not).
    const look = () => p.evaluate(() => {
      const r = document.querySelector('[data-lab-comments]').shadowRoot;
      const c = r.querySelector('.card:not(.out)');
      if (!c) return null;
      return { el: (c.dataset.t ||= String(Math.random())), line: Boolean(c.querySelector('.body > .newline')), at: [...c.querySelectorAll('.body > .msg')].map((m) => Math.round(m.getBoundingClientRect().top)) };
    });

    await p.locator('[data-lab-comments] .pin').first().tap();
    await p.waitForSelector(card, { timeout: 5000 });
    await sleep(400);
    const opened = await look();
    check(eng, 'opened with the answer unread: a "new" line above it', opened?.line === true && opened.at.length === 2, JSON.stringify(opened));

    // The card is drawn again for many reasons; a tap on your message and a resize (Safari's bar coming back) are two.
    await p.locator(`${card} .msg.mine`).tap();
    await p.evaluate(() => dispatchEvent(new Event('resize')));
    await sleep(1500);
    const after = await look();
    check(eng, 'drawn again while open, the "new" line stays', after?.line === true, JSON.stringify(after));
    check(eng, 'and no message moved', JSON.stringify(after?.at) === JSON.stringify(opened?.at), `${JSON.stringify(opened?.at)} → ${JSON.stringify(after?.at)}`);

    // Closed (a tap on the dimmed page) and opened again: read now, no line.
    await p.mouse.click(195, 60);
    await p.waitForFunction(() => !document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.card:not(.out)'), null, { timeout: 5000 }).catch(() => {});
    await sleep(800);
    await p.locator('[data-lab-comments] .pin').first().tap();
    await p.waitForSelector(card, { timeout: 5000 });
    await sleep(400);
    const again = await look();
    check(eng, 'opened again, it is read: no "new" line', again?.line === false && again.at.length === 2, JSON.stringify(again));
  } finally {
    await browser.close();
    await L.stop();
  }
}
finish();
