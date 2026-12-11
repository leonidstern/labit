// A board in the page that links it (src/board/overlay.ts): a click on the board's link opens it over the same page (no
// navigation, #board=<name>) over the whole window, a pin on frame b is the page's comment with the board's anchor, and
// closing it (‹ back, Esc, the browser's back) leaves the page scrolled where it was. Not part of `npm test`.
// Run: node test/browser/boardview.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, sleep, check, finish, withAlt, stopLab } from './harness.mjs';

const pw = playwright();

const DIR = tmp('labit-boardview-');
const PORT = claimPort(8300, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'pricing.html'), '<!doctype html><meta charset="utf-8"><title>Pricing</title><h1>Pricing one</h1><p>Plan two</p>');
fs.writeFileSync(path.join(DIR, 'canvas.html'), '<!doctype html><meta charset="utf-8"><title>Canvas</title><h1>Canvas</h1><div style="height:1500px"></div><section><h2>Pins in scrolling boxes</h2><a class="pr-row" id="go" href="/_lab/board/pricing?of=%2Fcanvas">open the board</a><div style="height:60px"></div><a class="pr-row" id="go2" href="/_lab/board/other?of=%2Fcanvas">open the other board</a></section><div style="height:2000px"></div>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT, flags: { board: true } }));
const server = startLab(DIR, labEnv());
await labUp(B);
await fetch(`${B}/_lab/api/board?name=pricing`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/canvas', frames: [{ id: 'a', src: '/pricing', w: 390, h: 844, x: 0, y: 0 }, { id: 'b', src: '/pricing', w: 820, h: 600, x: 500, y: 0 }] }) });
await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/canvas', name: 'Sam', text: 'a page pin', anchor: { selector: '#go2', x: 0.5, y: 0.5, docX: 300, docY: 3000, width: 600 } }) });
await fetch(`${B}/_lab/api/board?name=other`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/canvas', frames: [{ id: 'z', src: '/pricing', w: 390, h: 844, x: 0, y: 0 }] }) });
try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      // The pin is not stored: its POST is read and aborted.
      const posts = [];
      await ctx.route('**/_lab/api/comments**', (r) => {
        if (r.request().method() !== 'POST') return r.continue();
        posts.push(r.request().postDataJSON());
        return r.abort();
      });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      await p.goto(B + '/canvas');
      await p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 5000 });
      await sleep(600);
      await p.evaluate(() => document.getElementById('go').scrollIntoView({ block: 'center' }));
      await sleep(300);
      const y0 = await p.evaluate(() => scrollY);
      const url0 = p.url();
      // A click on the page's own link follows it (the page is in comment mode, but a link keeps its click).
      await p.click('#go', { modifiers: ['Alt'] }) /* with the pin a plain click comments; ⌥ follows the link */;
      await p.waitForFunction(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f[data-id="b"]'), null, { timeout: 6000 });
      await sleep(800);
      const st = await p.evaluate(() => ({ path: location.pathname, hash: location.hash, view: Boolean(document.querySelector('[data-lab-board-view]')), pills: [...document.querySelectorAll('*')].filter((n) => n.shadowRoot?.querySelector('.scrim')).length }));
      check(eng, 'the link opens the board over the same page, one widget', st.path === '/canvas' && st.hash === '#board=pricing' && st.view && st.pills === 1, JSON.stringify(st));
      // a tap on frame b pins
      const b = await p.evaluate(() => { const r = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .f[data-id="b"]').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; });
      // The board says what is under a point once it is mounted (window.__labBoard): wait for it, and say what was there if it never is.
      const ready = await p.waitForFunction(([x, y]) => window.__labBoard?.contains?.(x, y), [b.x + 60, b.y + 80], { timeout: 4000 }).then(() => true, () => false);
      if (!ready) console.log('board not ready:', JSON.stringify(await p.evaluate(([x, y]) => ({ api: Boolean(window.__labBoard), has: Boolean(window.__labBoard?.contains), at: window.__labBoard?.contains?.(x, y), scrollY, hit: document.elementFromPoint(x, y)?.outerHTML.slice(0, 80) }), [b.x + 60, b.y + 80])));
      await withAlt(p, () => p.mouse.click(b.x + 60, b.y + 80));
      await sleep(400);
      await p.keyboard.type('frame b note');
      await p.keyboard.press('Enter');
      // The new comment's post (a pin of the page saying where it was found again, 3 s after load, is a move: not it).
      const made = () => posts.find((x) => !x.action);
      for (let i = 0; i < 30 && !made(); i++) await sleep(100);
      const sent = made();
      check(eng, 'a pin on frame b posts to the page with the board anchor', sent?.page === '/canvas' && sent.anchor?.kind === 'board' && sent.anchor.board === 'pricing' && sent.anchor.frame === 'b' && Math.abs(sent.anchor.fx - 60 / (b.w / 820)) < 3, JSON.stringify(sent));
      await sleep(300);
      await p.keyboard.press('Escape'); // the draft (if any) goes first
      await sleep(200);
      // A chat message sent with the board open says which board (Leo, 26 Nov: the agent read it as about the page alone).
      await p.evaluate(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.chat-btn')).shadowRoot.querySelector('.chat-btn').click());
      await sleep(500);
      await p.keyboard.type('the frames look alike');
      await p.keyboard.press('Enter');
      for (let i = 0; i < 30 && !posts.some((x) => x.text === 'the frames look alike'); i++) await sleep(100);
      const said = posts.find((x) => x.text === 'the frames look alike');
      check(eng, 'a chat message sent with the board open names the board', said?.anchor?.kind === 'page' && said.anchor.board === 'pricing', JSON.stringify(said?.anchor));
      await p.keyboard.press('Escape'); // the chat closes
      await sleep(300);
      // the whole window over the page, with no half and no edge to drag (Leo, 23 Nov, #422), and no back: the page and its
      // board are one, the corner button goes back (Leo, 11 Dec)
      const whole = await p.evaluate(() => { const v = document.querySelector('[data-lab-board-view]'); const r = v.getBoundingClientRect(); const c = v.shadowRoot.querySelector('.bv-close'); return { h: r.height, top: r.top, size: Boolean(v.shadowRoot.querySelector('.bv-size, .bv-grip')), back: Boolean(c && c.getClientRects().length) }; });
      check(eng, 'a board opens over the whole window, with no back and no size controls', Math.abs(whole.h - 800) < 4 && whole.top === 0 && !whole.size && !whole.back, JSON.stringify(whole));
      await p.evaluate(() => document.querySelector('[data-lab-board-view]').shadowRoot.querySelector('.bv-close').click()); // back to the page (the corner button's way when the board shows no frame of it): Esc on a board over its page does nothing, it only goes out (Leo, 11 Dec)
      await sleep(400);
      // closed from here, then opened from the link again
      const y1 = await p.evaluate(() => scrollY);
      check(eng, 'back takes it away and the address loses #board', await p.evaluate(() => !document.querySelector('[data-lab-board-view]') && !location.hash));
      await p.evaluate(() => document.getElementById('go').scrollIntoView({ block: 'center' }));
      await sleep(200);
      const y2 = await p.evaluate(() => scrollY);
      await p.click('#go', { modifiers: ['Alt'] }) /* with the pin a plain click comments; ⌥ follows the link */;
      await p.waitForFunction(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board'), null, { timeout: 6000 });
      await sleep(500);
      await p.mouse.wheel(0, 600); // over the board: pans it, never the page
      await sleep(400);
      const camLeft = await p.evaluate(() => window.__labBoard.camera());
      await p.evaluate(() => document.querySelector('[data-lab-board-view]').shadowRoot.querySelector('.bv-close').click());
      await sleep(500);
      const after = await p.evaluate(() => ({ y: scrollY, view: Boolean(document.querySelector('[data-lab-board-view]')), hash: location.hash }));
      check(eng, 'back closes it and the page is where it was scrolled', !after.view && !after.hash && Math.abs(after.y - y2) < 2 && p.url() === url0, JSON.stringify({ ...after, y2, y1, y0 }));
      await p.click('#go', { modifiers: ['Alt'] }) /* with the pin a plain click comments; ⌥ follows the link */;
      await p.waitForFunction(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board'), null, { timeout: 6000 });
      await sleep(600);
      const camBack = await p.evaluate(() => window.__labBoard.camera());
      check(eng, 'opened again, the board is at the zoom and place it was left at (Leo, 21 Nov: "closing/opening board drawer should not move zoom/position inside board")', Math.abs(camBack.z - camLeft.z) < 1e-3 && Math.abs(camBack.x - camLeft.x) < 1.5 && Math.abs(camBack.y - camLeft.y) < 1.5, JSON.stringify([camLeft, camBack]));
      await p.goBack();
      await sleep(500);
      const back = await p.evaluate(() => ({ y: scrollY, view: Boolean(document.querySelector('[data-lab-board-view]')), path: location.pathname }));
      check(eng, 'back closes it, same page, same scroll', !back.view && back.path === '/canvas' && Math.abs(back.y - y2) < 2, JSON.stringify(back));
      // a page's pin under the board is hidden, every time the board is opened (it was shown the second time)
      await p.evaluate(() => (location.hash = ''));
      await sleep(500);
      const hiddenPin = () => p.evaluate(() => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; const pin = [...r.querySelectorAll('button.pin')].find((b) => !b.classList.contains('draft')); const q = pin?.getBoundingClientRect(); return pin ? { hidden: getComputedStyle(pin).visibility === 'hidden', y: Math.round(q.y), top: Math.round(document.querySelector('[data-lab-board-view]')?.getBoundingClientRect().top ?? -1) } : null; });
      for (const round of [1, 2]) {
        await p.evaluate(() => { const r = document.getElementById('go2').getBoundingClientRect(); scrollBy(0, r.top - 600); });
        await sleep(300);
        await p.evaluate(() => (location.hash = '#board=other'));
        await p.waitForFunction(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board'), null, { timeout: 6000 });
        await sleep(1000);
        const hp = await hiddenPin();
        check(eng, `a page pin under the board is hidden (opened ${round === 1 ? 'first' : 'again'})`, hp && hp.hidden, JSON.stringify(hp));
        await p.evaluate(() => document.querySelector('[data-lab-board-view]').shadowRoot.querySelector('.bv-close').click());
        await sleep(600);
      }
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server); // gone before its folder is: a board lab may still be writing a page's screenshot there
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}
finish();
