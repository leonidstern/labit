// A page's frame live when zoomed in (board/live.ts; Leo, 9 Dec: "can it be iframe?", "both"), in real browsers (WebKit
// and Chrome's engine). Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardlive.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//
// Fitted (zoomed out) every frame is its picture. Zoomed in till a page can be read, the frames nearest the middle are their
// page in an iframe, three at most, its scripts run and its widget draws nothing. The iframe takes no pointer till its frame
// is clicked: a click before that picks the frame and never reaches the page; after it the page's button works, the wheel
// over it still zooms and pans the board, Esc gives the pointer back, and an ⌥-click over it is a pin on the frame.
// Fitted again, no page is live.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish, withAlt } from './harness.mjs';

const pw = playwright();

const PORT = claimPort(9200, 30);
const B = `http://localhost:${PORT}`;
const counter = '<!doctype html><meta charset="utf-8"><title>Counter</title><link rel="stylesheet" href="counter.css"><body style="margin:0;font:16px system-ui"><h1 id="t">not run</h1>' +
  '<button id="b" style="position:absolute;left:40px;top:120px;width:200px;height:60px">0</button>' +
  '<script>document.getElementById("t").textContent = "ran"; b.onclick = () => (b.textContent = +b.textContent + 1);</script>';
const plain = (t) => `<!doctype html><meta charset="utf-8"><title>${t}</title><h1>${t}</h1><input id="i">`;
const L = freshLab('labit-boardlive-', (dir) => {
  fs.writeFileSync(path.join(dir, 'counter.html'), counter);
  fs.writeFileSync(path.join(dir, 'counter.css'), '@font-face{font-family:B;src:url(brand.woff2)}h1{font-family:B,system-ui;color:rgb(0,0,0)}\n');
  fs.writeFileSync(path.join(dir, 'brand.woff2'), 'not a real font: the page asks for it, and asks again after a save');
  for (const n of ['two', 'three', 'four', 'five']) fs.writeFileSync(path.join(dir, `${n}.html`), plain(n));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const put = (name, frames) => fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
try {
  for (const eng of engines()) {
    await L.up();
    // five pages in a row, 400 px wide, 50 px apart: at 100 % the view (1200 px) has three or four of them
    await put('live', ['counter', 'two', 'three', 'four', 'five'].map((n, i) => ({ id: 'abcde'[i], src: `/${n}`, w: 400, h: 400, x: i * 450, y: 0 })));
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const view = 'document.querySelector("[data-lab-board-view]").shadowRoot';
      const live = () => p.evaluate(() => __labBoard.live());
      const cam = () => p.evaluate(() => __labBoard.camera());
      const until = async (ok, ms = 8000) => { let d; for (let t = 0; t < ms; t += 150) { d = await live(); if (ok(d)) return d; await sleep(150); } return d; };
      const has = (d, id, more = {}) => d.find((x) => x.id === id && Object.entries(more).every(([k, v]) => x[k] === v));

      await p.goto(B + '/_lab/board/live');
      await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 10000 });
      await sleep(600);
      // (on WebGPU a page that is the browser's own HTML is also its live page at every zoom, the nearest 8 at most, its picture under it: Leo 11 and 12 Dec)
      const gpu = await p.evaluate(() => __labBoard.drawn().gpu) === 'webgpu';
      const fitted = (d) => (gpu ? d.length <= 8 && d.every((x) => !x.inside) : d.length === 0);
      check(eng, 'fitted, every frame is its picture: no page live (on WebGPU: 8 at most, none with the pointer)', fitted(await live()), JSON.stringify(await live()));

      const box = await p.evaluate((v) => { const r = new Function(`return ${v}`)().querySelector('#lab-board').getBoundingClientRect(); return [r.x, r.y]; }, view);
      const zoomTo = async (wx, wy, z) => {
        for (let i = 0; i < 80; i++) {
          const c = await cam();
          if (Math.abs(c.z - z) / z < 0.06) break;
          await p.mouse.move(box[0] + (wx + c.x) * c.z, box[1] + (wy + c.y) * c.z);
          await p.keyboard.down('Control');
          await p.mouse.wheel(0, c.z < z ? -20 : 20);
          await p.keyboard.up('Control');
          await sleep(30);
        }
        await sleep(400);
      };
      await zoomTo(200, 200, 1);
      const on = await until((d) => has(d, 'a', { loaded: true }) && d.filter((x) => x.loaded).length >= 3);
      check(eng, 'zoomed in, the frame in the middle is its page, live', has(on, 'a', { loaded: true }), JSON.stringify(on));
      // As many as the lab's machine has memory for (board/live.ts CAP): 3, 5 from 16 GB, 8 from 32 GB.
      const gb = Math.round(os.totalmem() / 2 ** 30);
      const cap = gb >= 32 ? 8 : gb >= 16 ? 5 : 3;
      check(eng, `${cap} pages live at most`, on.length <= cap && on.length >= 2, JSON.stringify(on));
      const fr = () => p.frames().find((f) => f.name() === 'lab-live' && f.url().includes('/counter'));
      check(eng, 'its scripts run', (await fr()?.evaluate(() => document.getElementById('t').textContent)) === 'ran');
      check(eng, 'its widget draws nothing (the board has the pins)', await fr()?.evaluate(() => Boolean(window.__labSpot) && ![...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.pin, .bar, textarea'))));

      // where the page's button is on the screen
      const button = () => p.evaluate((v) => {
        const f = new Function(`return ${v}`)().querySelector('#lab-board .f[data-id="a"] iframe');
        const r = f.getBoundingClientRect();
        const s = r.width / f.offsetWidth;
        const q = f.contentDocument.getElementById('b').getBoundingClientRect();
        return [r.x + (q.x + q.width / 2) * s, r.y + (q.y + q.height / 2) * s];
      }, view);
      const count = async () => fr()?.evaluate(() => document.getElementById('b').textContent);
      const [bx, by] = await button();
      await p.mouse.click(bx, by);
      await sleep(80);
      check(eng, 'a first click picks the frame and never reaches the page (the shield)', (await count()) === '0' && !has(await live(), 'a', { inside: true }), String(await count()));
      const inside = await until((d) => has(d, 'a', { inside: true }), 2000);
      check(eng, 'after it the page has the pointer', has(inside, 'a', { inside: true }), JSON.stringify(inside));
      await p.mouse.click(bx, by);
      await sleep(150);
      check(eng, 'a click then is the page\'s: its button counts', (await count()) === '1', String(await count()));

      // the wheel over the page is still the board's: a pinch (ctrl + wheel) zooms it, a plain wheel pans it
      const c0 = await cam();
      await p.mouse.move(bx, by);
      await p.keyboard.down('Control');
      for (let i = 0; i < 3; i++) await p.mouse.wheel(0, 10);
      await p.keyboard.up('Control');
      await sleep(200);
      const c1 = await cam();
      check(eng, 'a pinch over the page zooms the board', c1.z < c0.z - 0.02, JSON.stringify([c0, c1]));
      await p.mouse.wheel(0, 60);
      await sleep(200);
      const c2 = await cam();
      check(eng, 'a wheel over the page pans the board', Math.abs(c2.y - c1.y) > 20, JSON.stringify([c1, c2]));
      await sleep(400);
      check(eng, 'the page keeps the pointer meanwhile', has(await live(), 'a', { inside: true }), JSON.stringify(await live()));

      await p.keyboard.press('Escape');
      await sleep(150);
      check(eng, 'Esc gives the pointer back to the board', !has(await live(), 'a', { inside: true }), JSON.stringify(await live()));
      const [bx2, by2] = await button();
      await p.mouse.click(bx2, by2);
      await sleep(80);
      check(eng, 'and its button is shielded again', (await count()) === '1', String(await count()));
      await p.keyboard.press('Escape');
      await sleep(400);

      // an ⌥-click over the live page is a pin on its frame
      await withAlt(p, () => p.mouse.click(bx2, by2 - 60));
      await p.waitForFunction(() => Boolean([...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('textarea')), null, { timeout: 4000 }).catch(() => {});
      await p.keyboard.type('pin on a live page');
      await p.keyboard.press('Enter');
      let saved;
      for (let i = 0; i < 60 && !saved; i++) { await sleep(150); saved = (await (await fetch(`${B}/_lab/api/comments?page=/_board/live`)).json()).comments?.find((c) => c.text === 'pin on a live page'); }
      check(eng, 'an ⌥-click over a live page is a pin on its frame', saved?.anchor?.frame === 'a', JSON.stringify(saved?.anchor));
      check(eng, 'and not a click in the page', (await count()) === '1', String(await count()));
      // A save of its stylesheet reaches the live page at once, in place (Leo, 10 Dec: "use iframes for html"): the page is not
      // loaded again (its count stays), and its frame shows it over the old picture till the new one is in.
      fs.appendFileSync(path.join(L.dir, 'counter.css'), 'h1{color:rgb(200,0,0)}\n');
      let color = '';
      for (let i = 0; i < 40 && color !== 'rgb(200, 0, 0)'; i++) { await sleep(100); color = (await fr()?.evaluate(() => getComputedStyle(document.getElementById('t')).color).catch(() => '')) || ''; }
      check(eng, 'a save of its stylesheet shows in the live page at once', color === 'rgb(200, 0, 0)', color);
      check(eng, 'without loading it again', (await count()) === '1', String(await count()));
      // A font it uses saved: swapped in place too (it is asked for again), the page not loaded again.
      fs.writeFileSync(path.join(L.dir, 'brand.woff2'), 'saved again');
      let asked = false;
      for (let i = 0; i < 40 && !asked; i++) { await sleep(100); asked = Boolean(await fr()?.evaluate(() => performance.getEntriesByType('resource').some((e) => /brand\.woff2\?lab-v=/.test(e.name))).catch(() => false)); }
      check(eng, 'a save of its font is swapped in the live page', asked);
      check(eng, 'without loading it again either', (await count()) === '1', String(await count()));
      // A save of the page itself loads it again (as a page with scripts does in a tab).
      fs.writeFileSync(path.join(L.dir, 'counter.html'), counter.replace('not run', 'not run yet'));
      let again = '';
      for (let i = 0; i < 40 && again !== '0'; i++) { await sleep(100); again = (await count().catch(() => '')) || ''; }
      check(eng, 'a save of the page loads it again', again === '0', again);
      // A plain page (no scripts of its own) saved: it changes in place, as in a tab. The same page, what was typed in it stays.
      const two = () => p.frames().find((f) => f.name() === 'lab-live' && f.url().includes('/two'));
      if (two()) {
        await two().evaluate(() => { window.__same = 1; document.getElementById('i').value = 'typed'; });
        fs.writeFileSync(path.join(L.dir, 'two.html'), plain('two').replace('<h1>two</h1>', '<h1>two, saved</h1>'));
        let h = '';
        for (let i = 0; i < 40 && h !== 'two, saved'; i++) { await sleep(100); h = (await two()?.evaluate(() => document.querySelector('h1').textContent).catch(() => '')) || ''; }
        const kept = await two()?.evaluate(() => [window.__same, document.getElementById('i').value]).catch(() => []);
        check(eng, 'a plain page saved changes in place', h === 'two, saved', h);
        check(eng, 'not loaded again: what was typed stays', kept?.[0] === 1 && kept?.[1] === 'typed', JSON.stringify(kept));
      } else check(eng, 'the plain page is live too', false, JSON.stringify(await live()));
      await p.keyboard.press('Escape');

      await p.keyboard.press('Shift+Digit1');
      const gone = await until(fitted, 4000);
      check(eng, 'fitted again, no page is live (on WebGPU: 8 at most, none with the pointer)', fitted(gone), JSON.stringify(gone));
      check(eng, 'no page errors', errors.length === 0, errors.join(' | '));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
