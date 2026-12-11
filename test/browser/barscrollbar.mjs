// A page's scrollbar coming or going doesn't push the bar (Leo, 11 Dec: "move pill panel a bit left so if scroll
// appears it wont push it"). The bar sits 32 px from the window's right edge with no scrollbar, and stays there when a
// 15 px scrollbar shows (it is then 17 px from the scrollbar). The scrollbar is a styled one (::-webkit-scrollbar), so
// it takes room in every engine, headless too, as a mouse user's always-on scrollbar does
// (headless Chromium launched without its --hide-scrollbars).
// Checks, short page then the same page made tall: the bar's gap to the window's right edge is 32 px both times;
// the scrollbar did take room (the page got narrower).
// Run: node test/browser/barscrollbar.mjs (needs playwright). Not part of `npm test`; CI runs it in the `browser` job.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, check, finish, stopLab } from './harness.mjs';

const pw = playwright({ ciFails: true });
const DIR = tmp('labit-barscrollbar-');
const PORT = String(claimPort(12700, 30));
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><meta charset="utf-8"><title>S</title><style>::-webkit-scrollbar{width:15px;height:15px}::-webkit-scrollbar-thumb{background:#bbb}</style><body style="margin:20px;font:16px/1.5 sans-serif"><h1>Scroll</h1><div id="tall" style="height:10px"></div></body>');
const server = startLab(DIR, labEnv({}, { settings: false }), { root: '.', port: PORT });
await labUp(B);

const gaps = () => {
  const sr = document.querySelector('[data-lab-comments]').shadowRoot;
  const bar = sr.querySelector('.bar').getBoundingClientRect();
  return { bar: Math.round(window.innerWidth - bar.right), page: document.documentElement.clientWidth, win: window.innerWidth };
};

try {
  for (const eng of engines()) {
    const browser = await pw[eng].launch(eng === 'chromium' ? { ignoreDefaultArgs: ['--hide-scrollbars'] } : {}); // headless Chromium hides scrollbars unless told not to
    try {
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      await p.goto(`${B}/index`);
      await p.waitForFunction(() => document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('.bar'), null, { timeout: 8000 });
      await sleep(400);
      const short = await p.evaluate(gaps);
      await p.evaluate(() => { document.getElementById('tall').style.height = '3000px'; });
      await sleep(200);
      const tall = await p.evaluate(gaps);
      check(eng, 'the scrollbar takes room', tall.page < short.page, JSON.stringify({ short, tall }));
      check(eng, 'no scrollbar: the bar 32 px from the window\'s edge', short.bar === 32, JSON.stringify(short));
      check(eng, 'a scrollbar: the bar where it was', tall.bar === short.bar, `${tall.bar} vs ${short.bar}`);
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}
finish();
