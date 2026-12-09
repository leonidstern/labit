// A board's frames when one page is saved, and when a picture far from the view is made small and fetched sharp again (issue 428), in
// real browsers (WebKit and Chrome's engine). Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardframes.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//
// A frame is the lab's picture of its page (lib/shots.ts): a save takes that page's picture again and the board shows the
// new one; the board, its camera and the other frames are not touched. Its pins are stored on the board by frame and spot.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish, withAlt } from './harness.mjs';

const pw = playwright();

const PORT = claimPort(8290, 30);
const B = `http://localhost:${PORT}`;
const page = (title, h1) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${h1}</h1><div style="height:150px"></div>`;
// Each engine on a lab of its own: the one before it saved pricing.html and left a pin on the board.
const L = freshLab('labit-boardframes-', (dir) => {
  fs.writeFileSync(path.join(dir, 'pricing.html'), page('Pricing', 'Pricing one'));
  fs.writeFileSync(path.join(dir, 'checkout.html'), page('Checkout', 'Checkout one'));
  fs.writeFileSync(path.join(dir, 'index.html'), page('k', 'Keys'));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const put = (name, frames) => fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
const save = (f, text) => fs.writeFileSync(path.join(L.dir, f), text);
try {
  for (const eng of engines()) {
    await L.up();
    await put('two', [{ id: 'a', src: '/pricing', w: 400, h: 400, x: 0, y: 0 }, { id: 'b', src: '/checkout', w: 400, h: 400, x: 500, y: 0 }]);
    // a on its own at the left, nine more far to the right: going to those lets a's picture go
    await put('many', [{ id: 'a', src: '/pricing', w: 300, h: 300, x: 0, y: 0 }, ...Array.from({ length: 9 }, (_, i) => ({ id: 'n' + i, src: '/checkout', w: 300, h: 300, x: 5000 + (i % 3) * 340, y: Math.floor(i / 3) * 340 }))]);
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      const view = 'document.querySelector("[data-lab-board-view]").shadowRoot';
      const drawn = () => p.evaluate(() => __labBoard.drawn());
      const picOf = (d, id) => d.frames.find((f) => f.id === id);
      const cam = () => p.evaluate(() => __labBoard.camera());
      const until = async (ok, ms = 15000) => { let d; for (let t = 0; t < ms; t += 150) { d = await drawn(); if (ok(d)) return d; await sleep(150); } return d; };

      // ----- one changed page: only its frame's picture changes; the other frame, the board and its camera stay as they were
      await p.goto(B + '/_lab/board/two');
      const d0 = await until((d) => d.frames.every((f) => f.pic));
      await sleep(500);
      await p.evaluate(() => (window.__kept = 1));
      const c0 = await cam();
      save('pricing.html', page('Pricing', 'Pricing two'));
      const d1 = await until((d) => picOf(d, 'a').pic !== picOf(d0, 'a').pic);
      await sleep(800);
      const d2 = await drawn();
      check(eng, 'the saved page\'s frame shows its new picture', picOf(d1, 'a').pic !== picOf(d0, 'a').pic, JSON.stringify([d0.frames, d1.frames]));
      check(eng, 'the other frame keeps its picture', picOf(d2, 'b').pic === picOf(d0, 'b').pic, JSON.stringify(d2.frames));
      check(eng, 'the board page is not reloaded', await p.evaluate(() => window.__kept === 1));
      check(eng, 'the camera did not move', JSON.stringify(await cam()) === JSON.stringify(c0), JSON.stringify([c0, await cam()]));

      // ----- a picture let go far from the view and fetched again: its pin stays on its spot
      await p.goto(B + '/_lab/board/many');
      await until((d) => d.shown);
      await sleep(800);
      // the board's box on the screen, and a zoom about a world point until the camera is at z
      const box = await p.evaluate((v) => { const r = new Function(`return ${v}`)().querySelector('#lab-board').getBoundingClientRect(); return [r.x, r.y]; }, view);
      const zoomTo = async (wx, wy, z) => {
        for (let i = 0; i < 80; i++) {
          const c = await cam();
          if (Math.abs(c.z - z) / z < 0.08) break;
          await p.mouse.move(box[0] + (wx + c.x) * c.z, box[1] + (wy + c.y) * c.z);
          await p.keyboard.down('Control');
          await p.mouse.wheel(0, c.z < z ? -20 : 20);
          await p.keyboard.up('Control');
          await sleep(30);
        }
        await sleep(400);
      };
      await p.keyboard.press('Shift+Digit1');
      await sleep(300);
      await zoomTo(150, 150, 1);
      await until((d) => picOf(d, 'a').pic);
      const rect = (id) => p.evaluate(([v, i]) => { const r = new Function(`return ${v}`)().querySelector(`#lab-board .f[data-id="${i}"]`).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }, [view, id]);
      const ra = await rect('a');
      await withAlt(p, () => p.mouse.click(ra.x + ra.w * 0.6, ra.y + ra.w * 0.4));
      await p.waitForFunction(() => Boolean([...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('textarea')), null, { timeout: 4000 }).catch(() => {});
      await p.keyboard.type('pin on a');
      await p.keyboard.press('Enter');
      let saved;
      for (let i = 0; i < 60 && !saved; i++) { await sleep(150); saved = (await (await fetch(`${B}/_lab/api/comments?page=/_board/many`)).json()).comments?.[0]; }
      check(eng, 'the pin is stored on the board by frame', saved?.anchor?.frame === 'a', JSON.stringify(saved?.anchor));
      await p.keyboard.press('Escape');
      // to the nine on the right: a's picture is made small, its preview (kept, so a pan back never shows it empty; a
      // preview is 320 px at most: lib/images.mjs previewWidth)
      const small = (f) => f.w && f.w <= 320 && f.from.includes('?preview');
      const sharp = picOf(await until((d) => picOf(d, 'a').w > 320), 'a').w;
      await p.keyboard.press('Shift+Digit1');
      await sleep(300);
      await zoomTo(5500, 500, 0.7);
      const gone = await until((d) => small(picOf(d, 'a')), 6000);
      check(eng, 'far from the view, a\'s picture is made small: its preview', picOf(gone, 'a').pic && small(picOf(gone, 'a')) && sharp > 320, JSON.stringify([sharp, picOf(gone, 'a')]));
      // back to a
      await p.keyboard.press('Shift+Digit1');
      await sleep(300);
      await zoomTo(150, 150, 1);
      const back = await until((d) => picOf(d, 'a').w > 320);
      check(eng, 'back near it, a\'s picture is drawn sharp again, from the picture itself', picOf(back, 'a').w > 320 && !picOf(back, 'a').from.includes('?preview'), JSON.stringify(picOf(back, 'a')));
      const rb = await rect('a');
      const pin = await p.evaluate(() => { const b = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot.querySelector('button.pin'); const q = b?.getBoundingClientRect(); return q && { x: q.x, y: q.y + q.height }; });
      const s = rb.w / 300;
      check(eng, 'its pin is still on its spot', pin && Math.abs(pin.x - (rb.x + saved.anchor.fx * s)) < 14 && Math.abs(pin.y - (rb.y + saved.anchor.fy * s)) < 14, JSON.stringify([pin, rb, saved?.anchor]));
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
