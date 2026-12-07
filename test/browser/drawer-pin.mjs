// A pin in a phone's drawer, opened: the page under the drawer does not scroll to make room for it, so its pins stay on
// their spots (Leo, 29 Nov, a pin in Cooking's More drawer: "its moving pins like this after opening from its points").
// The drawer is held to the screen; scrolling the page under it moved only the pins placed on the page, up by the scroll.
// Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/drawer-pin.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, settle, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });

const DIR = tmp('labit-drawerpin-');
const PORT = claimPort(7990, 30);
const B = `http://localhost:${PORT}`;
// A tall page, and a drawer as Base UI draws it: a dialog with a swipe direction, held to the bottom of the screen.
fs.writeFileSync(path.join(DIR, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>d</title>
<body style="margin:0;font:16px sans-serif"><button id="more" style="margin:20px">More</button><div style="height:2400px"></div>
<script>document.getElementById('more').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div role="dialog" data-swipe-direction="down" style="position:fixed;left:0;right:0;bottom:0;height:520px;background:#222;color:#fff"><h2 id="title" style="margin:16px">More</h2><p id="row" style="margin:16px">Top 10 KOL</p><div style="height:300px"></div><p id="low" style="margin:16px">Show holders</p></div>');</script>`);
// A fee drawer as the phone has it ("Fee settings"), where the computer has a "Priority fee" popover; Escape closes it.
fs.writeFileSync(path.join(DIR, 'fee.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>f</title>
<body style="margin:0;font:16px sans-serif"><p id="price" style="margin:20px">Price 0.0025578</p><button id="fees" style="margin:20px">Fees</button><div style="height:1400px"></div>
<script>document.getElementById('fees').onclick = () => { window.opens = (window.opens || 0) + 1; document.body.insertAdjacentHTML('beforeend', '<div role="dialog" data-swipe-direction="down" aria-label="Fee settings" style="position:fixed;left:0;right:0;bottom:0;height:420px;background:#222;color:#fff"><h2 style="margin:16px">Fee settings</h2><p style="margin:16px">Priority fee</p><p style="margin:16px">Slippage</p><button id="reset" style="margin:16px">Reset to defaults</button></div>'); };
addEventListener('keydown', (e) => e.key === 'Escape' && document.querySelector('[role=dialog]')?.remove());</script>`);
// A phone page that scrolls in its <main> (Cooking's): "new ›" brings a pin far down into view by scrolling <main>.
fs.writeFileSync(path.join(DIR, 'box.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>b</title>
<body style="margin:0;font:16px sans-serif;height:100vh;display:flex;flex-direction:column"><header style="height:60px">Header</header><main id="m" style="flex:1;overflow:auto"><p id="top" style="margin:16px">The first row up here.</p><div style="height:1400px"></div><p id="far" style="margin:16px">A row far down the list.</p><div style="height:200px"></div></main></body>`);
// A sticky row in that <main>, its tabs in a box that scrolls sideways (Cooking's position tabs).
fs.writeFileSync(path.join(DIR, 'sticky.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>s</title>
<body style="margin:0;font:16px sans-serif;height:100vh;display:flex;flex-direction:column"><header style="height:60px">Header</header><main id="m" style="flex:1;overflow:auto"><div style="height:300px">Chart</div><div id="row" style="position:sticky;top:0;background:#eee"><div style="overflow:auto;white-space:nowrap;padding:6px"><button id="tab">My Positions</button> <button>Trade History</button></div></div><div style="height:2000px"></div></main></body>`);
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const server = startLab(DIR, labEnv());
await labUp(B);
const post = async (body) => (await (await fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Mia', ...body }) })).json()).comment;
const inMore = { dialog: 'More', dlgText: 'More Top 10 KOL Show holders', opener: '#more', openerText: 'More', state: 'inside open dialog "More"', width: 393, height: 852 };

try {
  await post({ text: 'on the title', anchor: { kind: 'element', selector: '#title', x: 0.05, y: 0.5, element: '<h2 id="title">', text: 'More', ...inMore } });
  await post({ text: 'on the low row', anchor: { kind: 'element', selector: '#low', x: 0.05, y: 0.5, element: '<p id="low">', text: 'Show holders', ...inMore } });
  await post({ text: 'on the More button', anchor: { kind: 'element', selector: '#more', x: 0.2, y: 0.5, element: '<button id="more">', text: 'More', width: 393, height: 852 } });
  const onBox = { width: 393, height: 852 };
  await post({ page: '/box', text: 'top row', anchor: { kind: 'element', selector: '#top', x: 0.05, y: 0.5, element: '<p id="top">', text: 'The first row up here.', ...onBox } });
  await post({ page: '/box', text: 'far row', anchor: { kind: 'element', selector: '#far', x: 0.05, y: 0.5, element: '<p id="far">', text: 'A row far down the list.', ...onBox } });
  await post({ page: '/sticky', text: 'tab pin', anchor: { kind: 'element', selector: '#tab', x: 0.2, y: 0.5, element: '<button id="tab">', text: 'My Positions', width: 393, height: 852 } });
  // Made on a computer, in its "Priority fee" popover (its button "10%"); a pin on the page too.
  await post({ page: '/fee', text: 'reset pin', anchor: { kind: 'element', selector: '#nope-reset', x: 0.3, y: 0.5, width: 1440, height: 900, element: '<button class="reset">', text: 'Reset to defaults', dialog: 'Priority fee', dlgText: 'Priority fee Auto-adjusted Slippage Reset to defaults', opener: '#fee10', openerText: '10%', state: 'inside open dialog "Priority fee"' } });
  await post({ page: '/fee', text: 'price pin', anchor: { kind: 'element', selector: '#price', x: 0.2, y: 0.5, element: '<p id="price">', text: 'Price 0.0025578', width: 393, height: 852 } });
  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });
      await ctx.addInitScript(() => { localStorage.getItem('lab-name') || localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      await p.goto(B + '/');
      await settle(p, 1500);
      await p.evaluate(() => document.getElementById('more').click()); // (its own pin sits on it)
      await settle(p, 800);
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
      check(eng, 'a pin in a phone\'s drawer opened: the page under it is not scrolled, and the drawer\'s pins stay on their spots', open && before.at.length === 3 && after.sy === before.sy && after.at.every((y, i) => Math.abs(y - before.at[i]) <= 2), JSON.stringify({ open, before, after }));
      // A computer's pin in a phone's drawer of another name ("Priority fee" there, "Fee settings" here), opened with a tap:
      // the drawer stays open, and the page's pins don't show while it is (Leo, 29 Nov: "blinking pins on opening one": the
      // drawer was closed as the wrong one and opened again, the page's pins showing in between).
      await p.evaluate((n) => localStorage.setItem('lab-name', n), `fee-${eng}`);
      await p.goto(B + '/fee');
      await settle(p, 1500);
      await p.evaluate(() => document.getElementById('fees').click());
      await settle(p, 900);
      const fee = await p.evaluate(async () => {
        const r = document.querySelector('[data-lab-comments]').shadowRoot;
        const shown = () => [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden' && b.getClientRects().length).map((b) => b.getAttribute('aria-label').slice(0, 9));
        const pin = [...r.querySelectorAll('button.pin')].find((b) => /^comment 1 /.test(b.getAttribute('aria-label') || ''));
        const before = { shown: shown(), opens: window.opens };
        const seen = new Set();
        let alive = true;
        const look = () => { shown().forEach((x) => seen.add(x)); if (alive) requestAnimationFrame(look); };
        look();
        pin?.click();
        await new Promise((res) => setTimeout(res, 1200));
        alive = false;
        return { before, seenDuring: [...seen], opens: window.opens, drawer: Boolean(document.querySelector('[role=dialog]')), card: r.querySelector('.card:not(.out) .msg')?.textContent.includes('reset pin') };
      });
      check(eng, 'a computer\'s pin in a phone drawer of another name, opened: the drawer stays, the page\'s pins never show', fee.card && fee.drawer && fee.opens === 1 && !fee.seenDuring.some((x) => /^comment 2/.test(x)), JSON.stringify(fee));
      await p.evaluate(() => localStorage.setItem('lab-name', 'leo'));
      await p.goto(B + '/');
      await sleep(1500);
      await p.evaluate(() => document.getElementById('more').click());
      await sleep(800);
      // A new comment held on a row low in the open drawer: the page under the drawer is not scrolled or shifted to bring the
      // new pin up (it would move the page and leave the drawer where it is; Leo, 29 Nov: "its closing on my side from
      // mobile", the iOS simulator showed the page moving under Cooking's More drawer as the keyboard came).
      await p.keyboard.press('Escape');
      await sleep(400);
      const held = await p.evaluate(async () => {
        const r = document.querySelector('[data-lab-comments]').shadowRoot;
        if (r.querySelector('.card:not(.out)')) document.body.click();
        const t = document.getElementById('low').parentElement.querySelector('div') || document.getElementById('low');
        const q = document.getElementById('low').getBoundingClientRect();
        const at = { pointerType: 'touch', isPrimary: true, pointerId: 9, clientX: q.left + 120, clientY: q.top + q.height + 30, bubbles: true, composed: true, cancelable: true };
        const el = document.elementFromPoint(at.clientX, at.clientY);
        el.dispatchEvent(new PointerEvent('pointerdown', at));
        await new Promise((ok) => setTimeout(ok, 560));
        el.dispatchEvent(new PointerEvent('pointerup', at));
        await new Promise((ok) => setTimeout(ok, 900));
        return { draft: Boolean(r.querySelector('.float:not(.out)')), sy: scrollY, shifted: document.documentElement.classList.contains('lab-moved') || Boolean(document.querySelector('[style*="translate"]:not([role=dialog])')), drawer: Boolean(document.querySelector('[data-swipe-direction]')), on: el.closest('[role=dialog]') ? 'drawer' : el.localName };
      });
      check(eng, 'a new comment held low in a phone\'s drawer: the page under it is not scrolled or shifted, the drawer stays', held.draft && held.on === 'drawer' && held.sy === 0 && !held.shifted && held.drawer, JSON.stringify(held));
      // "new ›" from a pin on the page to one in the closed drawer: the drawer's thread shows in the sheet at once, before
      // the drawer is open (the app's work opening it comes after), and stays as the drawer comes (Leo, 29 Nov: "can be
      // better?"; the thread used to wait for the dialog: 0.4-1.1 s on a slow phone).
      await p.evaluate((n) => localStorage.setItem('lab-name', n), `step-${eng}`);
      await p.goto(B + '/');
      await settle(p, 1500);
      const onBtn = await p.evaluate(() => { const r = document.querySelector('[data-lab-comments]').shadowRoot; const b = [...r.querySelectorAll('button.pin')].find((x) => /^comment 3 /.test(x.getAttribute('aria-label') || '')); const q = b?.getBoundingClientRect(); return q && [q.left + q.width / 2, q.top + q.height / 2]; });
      if (onBtn) {
        await p.touchscreen.tap(onBtn[0], onBtn[1]);
        await sleep(700);
        const flow = await p.evaluate(async () => {
          const r = document.querySelector('[data-lab-comments]').shadowRoot;
          const say = () => ({ thread: r.querySelector('.card:not(.out) .msg')?.textContent.match(/on the (title|low row|More button)/)?.[0] || null, drawer: Boolean(document.querySelector('[data-swipe-direction]')) });
          const was = say();
          [...r.querySelectorAll('.card .row.nav .btn')].find((x) => /new ·/.test(x.textContent))?.click();
          await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
          const soon = say();
          await new Promise((res) => setTimeout(res, 900));
          return { was, soon, later: say() };
        });
        check(eng, 'on a phone, "new" to a pin in a closed drawer shows its thread at once, then the drawer opens under it', flow.was.thread === 'on the More button' && /title|low row/.test(flow.soon.thread || '') && flow.later.thread === flow.soon.thread && flow.later.drawer, JSON.stringify(flow));
      } else check(eng, 'the button\'s pin is drawn', false);
      // "new ›" from the top row's pin to the far one: <main> scrolls to it, the page does not (Leo, 29 Nov: "surfing new
      // lagging super hard while switching": the page was glided into room added below its end, and the pin stayed down).
      await p.evaluate((n) => localStorage.setItem('lab-name', n), `leo-${eng}`); // (what one engine read is not new to the next)
      await p.goto(B + '/box');
      await settle(p, 1500);
      const top = await p.evaluate(() => { const r = document.querySelector('[data-lab-comments]').shadowRoot; const b = [...r.querySelectorAll('button.pin')].find((x) => /^comment 1 /.test(x.getAttribute('aria-label') || '')); const q = b?.getBoundingClientRect(); return q && [q.left + q.width / 2, q.top + q.height / 2]; });
      if (top) {
        await p.touchscreen.tap(top[0], top[1]);
        await settle(p, 700);
        const t0 = Date.now();
        await p.evaluate(() => [...document.querySelector('[data-lab-comments]').shadowRoot.querySelectorAll('.card .row.nav .btn')].find((x) => /new ·/.test(x.textContent))?.click());
        await sleep(1200);
        const s = await p.evaluate(() => {
          const r = document.querySelector('[data-lab-comments]').shadowRoot;
          const pin = r.querySelector('button.pin.open')?.getBoundingClientRect(), card = r.querySelector('.card:not(.out)')?.getBoundingClientRect();
          return { room: document.getElementById('m').getAttribute('style'), max: document.getElementById('m').scrollHeight, sy: scrollY, main: document.getElementById('m').scrollTop, open: r.querySelector('.card:not(.out) .msg')?.textContent.includes('far row'), pin: pin && Math.round(pin.top), card: card && Math.round(card.top) };
        });
        check(eng, 'on a phone page that scrolls in its <main>, "new" scrolls <main> to the next pin; the page stays', s.open && s.sy === 0 && s.main > 600 && s.pin > 0 && s.pin < s.card, JSON.stringify({ ...s, ms: Date.now() - t0 }));
      } else check(eng, 'the box page\'s pins are drawn', false);
      // A pin on a sticky row in <main>: as <main> scrolls the row moves up, then sticks; the pin is on it in every frame,
      // held by the browser, not faded out and back (Leo, 29 Nov: "pin on sticky row can be not blinked on scrolling").
      await p.goto(B + '/sticky');
      await settle(p, 1500);
      const steps = await p.evaluate(async () => {
        const r = document.querySelector('[data-lab-comments]').shadowRoot, pin = r.querySelector('button.pin'), tab = document.getElementById('tab');
        const gap = () => { const a = pin.getBoundingClientRect(), b = tab.getBoundingClientRect(); return [Math.round(a.left - b.left), Math.round(a.top - b.top), getComputedStyle(pin).visibility[0], Number(getComputedStyle(pin).opacity) > 0.5 ? 1 : 0]; };
        const out = [gap().join()];
        for (const y of [100, 250, 400, 700]) {
          document.getElementById('m').scrollTop = y;
          // (Chrome draws an anchored pin a frame after the scroll that starts to move its anchor; Safari in the same one)
          await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
          out.push(gap().join());
        }
        return { out, held: getComputedStyle(pin).position };
      });
      check(eng, 'a pin on a sticky row in a box that scrolls stays on it in every frame of the scroll, shown', steps.held === 'fixed' && steps.out.every((g) => g === steps.out[0]) && steps.out[0].endsWith(',v,1'), JSON.stringify(steps));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
finish();
