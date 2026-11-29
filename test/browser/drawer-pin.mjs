// A pin in a phone's drawer, opened: the page under the drawer does not scroll to make room for it, so its pins stay on
// their spots (Leo, 29 Nov, a pin in Cooking's More drawer: "its moving pins like this after opening from its points").
// The drawer is held to the screen; scrolling the page under it moved only the pins placed on the page, up by the scroll.
// Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/drawer-pin.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });

const DIR = tmp('labit-drawerpin-');
const PORT = claimPort(7990, 30);
const B = `http://localhost:${PORT}`;
// A tall page, and a drawer as Base UI draws it: a dialog with a swipe direction, held to the bottom of the screen.
fs.writeFileSync(path.join(DIR, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>d</title>
<body style="margin:0;font:16px sans-serif"><button id="more" style="margin:20px">More</button><div style="height:2400px"></div>
<script>document.getElementById('more').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div role="dialog" data-swipe-direction="down" style="position:fixed;left:0;right:0;bottom:0;height:520px;background:#222;color:#fff"><h2 id="title" style="margin:16px">More</h2><p id="row" style="margin:16px">Top 10 KOL</p><div style="height:300px"></div><p id="low" style="margin:16px">Show holders</p></div>');</script>`);
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const server = startLab(DIR, labEnv());
await labUp(B);
const post = async (body) => (await (await fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Mia', ...body }) })).json()).comment;
const inMore = { dialog: 'More', dlgText: 'More Top 10 KOL Show holders', opener: '#more', openerText: 'More', state: 'inside open dialog "More"', width: 393, height: 852 };

try {
  await post({ text: 'on the title', anchor: { kind: 'element', selector: '#title', x: 0.05, y: 0.5, element: '<h2 id="title">', text: 'More', ...inMore } });
  await post({ text: 'on the low row', anchor: { kind: 'element', selector: '#low', x: 0.05, y: 0.5, element: '<p id="low">', text: 'Show holders', ...inMore } });
  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      await p.goto(B + '/');
      await sleep(1500);
      await p.tap('#more');
      await sleep(800);
      const pins = () => p.evaluate(() => {
        const r = document.querySelector('[data-lab-comments]').shadowRoot;
        return { sy: scrollY, at: [...r.querySelectorAll('button.pin')].map((b) => Math.round(b.getBoundingClientRect().top)) };
      });
      const before = await pins();
      // The low row's pin: under where the thread's sheet comes, so the page would have been scrolled to bring it up.
      const at = await p.evaluate(() => { const r = document.querySelector('[data-lab-comments]').shadowRoot; const b = [...r.querySelectorAll('button.pin')].find((x) => /^comment 2 /.test(x.getAttribute('aria-label') || '')); const q = b?.getBoundingClientRect(); return q && [q.left + q.width / 2, q.top + q.height / 2]; });
      if (!at) {
        check(eng, 'the drawer\'s pins are drawn', false, JSON.stringify(before));
        continue;
      }
      await p.touchscreen.tap(at[0], at[1]);
      await sleep(1400);
      const after = await pins();
      const open = await p.evaluate(() => Boolean(document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.card:not(.out)')));
      check(eng, 'a pin in a phone\'s drawer opened: the page under it is not scrolled, and the drawer\'s pins stay on their spots', open && before.at.length === 2 && after.sy === before.sy && after.at.every((y, i) => Math.abs(y - before.at[i]) <= 2), JSON.stringify({ open, before, after }));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
finish();
