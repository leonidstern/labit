// Pins across a phone and a computer layout of the same page (Leo, 29 Nov: "phone computer can be also different
// breakpoints/flexboxes etc?", "test diff edge cases"). One tree laid out by CSS alone (a breakpoint, a flex direction
// and order, a grid, a move by position, a container query, words swapped by CSS): a pin stays on its own element, drawn
// on the other layout too. Two trees (a phone's nav and a computer's, one hidden at each width): a phone's pin is kept
// apart on a computer until "phone · N" shows it, and then lands on the computer's twin; a computer's pin lands on the
// phone's twin. Something only the phone has: kept apart, and never put on something else.
// Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/layouts.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });

const DIR = tmp('labit-layouts-');
const PORT = claimPort(8090, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'index.html'), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>layouts</title>
<style>
  body { margin: 0; font: 16px/1.4 sans-serif; }
  section { padding: 12px; border-bottom: 1px solid #ddd; position: relative; }
  .flex { display: flex; flex-direction: column; gap: 8px; }
  .flex > div, .grid > div { padding: 10px; background: #f2f2f2; }
  .grid { display: grid; grid-template-columns: 1fr; gap: 8px; }
  #cm { margin-top: 8px; }
  .cq { container-type: inline-size; }
  .cq .in { display: flex; flex-direction: column; }
  @container (min-width: 600px) { .cq .in { flex-direction: row-reverse; justify-content: space-between; } }
  nav.d, .long { display: none; }
  @media (min-width: 640px) {
    .flex { flex-direction: row; }
    #oa { order: 2; } #ob { order: 1; }
    .grid { grid-template-columns: repeat(3, 1fr); }
    #cm { position: absolute; top: 12px; right: 12px; margin: 0; }
    nav.m, .short, #ponly { display: none; }
    nav.d, .long { display: inline; }
  }
</style>
<nav class="m"><button id="mbuy">Buy</button> <button id="mmenu">Menu</button></nav>
<nav class="d"><button id="dbuy">Buy</button> <a id="dhome" href="#">Home</a></nav>
<section><div class="flex"><div id="fa">Alpha card</div><div id="fb">Beta card</div></div></section>
<section><div class="flex"><div id="oa">First item</div><div id="ob">Second item</div></div></section>
<section><div class="grid"><div id="g1">Grid cell one</div><div id="g2">Grid cell two</div><div id="g3">Grid cell three</div></div></section>
<section><h2 id="cmh">Moved by position</h2><p id="cm">Floating note</p></section>
<section><button id="rbtn"><span class="short">Buy</span><span class="long">Buy SOL now</span></button></section>
<section class="cq"><div class="in"><p id="cqa">Container left</p><p id="cqb">Container right</p></div></section>
<section><p id="ponly">Swipe up for more</p><p id="both">Shown on both</p></section>
<section><span class="short"><button id="msell">Sell</button></span><span class="long"><button id="dsell1">Sell</button> <button id="dsell2">Sell</button></span></section>
<section><span class="short" id="pprice">Price</span><table class="long"><tr><th id="dprice">Price</th></tr></table></section>
<div style="height:600px"></div>`);
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const server = startLab(DIR, labEnv());
await labUp(B);
const post = async (body) => (await (await fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Mia', ...body }) })).json()).comment;
const PHONE = { width: 393, height: 852 };
const COMPUTER = { width: 1280, height: 800 };
const el = (id, tag, text, size, x = 0.3) => ({ kind: 'element', selector: `#${id}`, x, y: 0.5, element: `<${tag} id="${id}">`, text, ...size });

// [name, made on, its element, where it should be on the other layout ('own' its element, an id, or 'apart' / null)]
const CASES = [
  ['flex direction', PHONE, el('fb', 'div', 'Beta card', PHONE), 'fb'],
  ['flex order', PHONE, el('oa', 'div', 'First item', PHONE), 'oa'],
  ['grid columns', PHONE, el('g3', 'div', 'Grid cell three', PHONE), 'g3'],
  ['moved by position', PHONE, el('cm', 'p', 'Floating note', PHONE), 'cm'],
  ['words swapped by CSS', PHONE, el('rbtn', 'button', 'Buy', PHONE), 'rbtn'],
  ['container query', PHONE, el('cqb', 'p', 'Container right', PHONE), 'cqb'],
  ['twin in the other nav', PHONE, el('mbuy', 'button', 'Buy', PHONE), 'apart:dbuy'],
  ['only on the phone', PHONE, el('ponly', 'p', 'Swipe up for more', PHONE), 'apart:none'],
  ['only on the phone, a menu with no twin', PHONE, el('mmenu', 'button', 'Menu', PHONE), 'apart:none'],
  ['two look-alikes on the computer', PHONE, el('msell', 'button', 'Sell', PHONE), 'apart:none'],
  ['the same words, another kind of element', PHONE, el('pprice', 'span', 'Price', PHONE), 'apart:none'],
  ['computer: flex direction', COMPUTER, el('fa', 'div', 'Alpha card', COMPUTER), 'fa'],
  ['computer: twin in the other nav', COMPUTER, el('dbuy', 'button', 'Buy', COMPUTER), 'mbuy'],
  ['computer: only on the computer', COMPUTER, el('dhome', 'a', 'Home', COMPUTER), 'none'],
];

try {
  const made = [];
  for (const [name, , anchor] of CASES) made.push(await post({ text: name, anchor }));
  const num = new Map(made.map((c, i) => [c.id, i + 1]));
  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      for (const [view, other] of [[COMPUTER, false], [COMPUTER, true], [PHONE, false]]) {
        const ctx = await browser.newContext({ viewport: view, ...(view === PHONE ? { hasTouch: true, isMobile: true } : {}) });
        await ctx.addInitScript((o) => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); localStorage.setItem('lab-pins-other', o ? '1' : ''); }, other);
        const p = await ctx.newPage();
        await p.goto(B + '/');
        await sleep(1800);
        // Each pin: shown or not, and the element under it (its tip, 6 px in from its bottom-left corner).
        const seen = await p.evaluate(() => {
          const r = document.querySelector('[data-lab-comments]').shadowRoot;
          return [...r.querySelectorAll('button.pin')].map((b) => {
            const st = getComputedStyle(b), q = b.getBoundingClientRect();
            const shown = st.visibility !== 'hidden' && q.width > 0 && !b.classList.contains('apart');
            const near = shown ? [...document.querySelectorAll('[id]')].filter((n) => n.getClientRects().length).map((n) => ({ id: n.id, q: n.getBoundingClientRect() })).filter(({ q: e }) => q.left + 6 >= e.left - 24 && q.left + 6 <= e.right + 24 && q.bottom - 6 >= e.top - 24 && q.bottom - 6 <= e.bottom + 24).sort((a, b) => a.q.width * a.q.height - b.q.width * b.q.height)[0]?.id : null;
            return { n: Number(/comment (\d+)/.exec(b.getAttribute('aria-label') || '')?.[1]), shown, apart: b.classList.contains('apart'), near };
          });
        });
        const tag = `${eng} ${view === PHONE ? 'phone' : 'computer'}${other ? ' + phone pins shown' : ''}`;
        for (const [i, [name, madeOn, anchor, want]] of CASES.entries()) {
          if (madeOn === view) continue; // (each case is about the other layout)
          const s = seen.find((x) => x.n === num.get(made[i].id)) || { shown: false, apart: false, near: null };
          let ok;
          if (want.startsWith('apart:')) {
            const then = want.slice(6);
            ok = other ? (then === 'none' ? !s.shown : s.shown && s.near === then) : !s.shown;
          } else if (want === 'none') ok = !s.shown;
          else ok = s.shown && s.near === want;
          check(tag, `${name}: ${want.startsWith('apart:') ? (other ? (want === 'apart:none' ? 'on nothing else' : `on #${want.slice(6)}`) : 'kept apart') : want === 'none' ? 'not drawn on anything' : `on #${want}`}`, ok, JSON.stringify(s));
        }
        await ctx.close();
      }
      // The window made wide while the page is open (a phone's pins, a computer's window): the pin on one tree follows
      // its element to the other layout, the one on the phone's nav goes apart.
      {
        const ctx = await browser.newContext({ viewport: { width: 393, height: 852 } });
        await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); localStorage.setItem('lab-pins-other', ''); });
        const p = await ctx.newPage();
        await p.goto(B + '/');
        await sleep(1500);
        await p.setViewportSize({ width: 1280, height: 800 });
        await sleep(1200);
        const r = await p.evaluate(() => {
          const sh = document.querySelector('[data-lab-comments]').shadowRoot;
          const pin = (n) => [...sh.querySelectorAll('button.pin')].find((b) => new RegExp(`^comment ${n} `).test(b.getAttribute('aria-label') || ''));
          const at = (b, id) => { const q = b.getBoundingClientRect(), e = document.getElementById(id).getBoundingClientRect(); return getComputedStyle(b).visibility !== 'hidden' && q.left + 6 >= e.left - 24 && q.left + 6 <= e.right + 24 && q.bottom - 6 >= e.top - 24 && q.bottom - 6 <= e.bottom + 24; };
          return { flex: at(pin(1), 'fb'), twinApart: pin(7).classList.contains('apart') };
        });
        check(eng, 'the window widened with the page open: a pin on one tree follows its element, the phone nav\'s goes apart', r.flex && r.twinApart, JSON.stringify(r));
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.kill();
}
finish();
