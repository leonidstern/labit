// The board page in real browsers (WebKit and Chrome's engine): frames on one canvas, panned and zoomed, the lab's
// pictures of their pages in them (no page is live in a board), opening one, the board file followed, phones too. Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/board.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });

const PORT = claimPort(8080, 30);
const B = `http://localhost:${PORT}`;
// Each engine on a lab of its own: the one before added a frame to 'three' and saved pricing.html.
const L = freshLab('labit-board-', (dir) => {
  fs.writeFileSync(path.join(dir, 'pricing.html'), '<!doctype html><meta charset="utf-8"><title>Pricing</title><h1>Pricing one</h1><div style="height:200px"></div>');
  fs.writeFileSync(path.join(dir, 'checkout.html'), '<!doctype html><meta charset="utf-8"><title>Checkout</title><h1>Checkout</h1>');
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><meta charset="utf-8"><title>k</title><h1>Keys</h1><p>text</p>');
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const put = (name, frames, extra = {}) => fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames, ...extra }) }).then((r) => r.json());
const grid = (n) => Array.from({ length: n }, (_, i) => ({ id: 'f' + i, src: '/pricing', w: 300, h: 300, x: (i % 5) * 340, y: Math.floor(i / 5) * 340 }));
try {
  for (const eng of engines()) {
    await L.up();
    await put('ten', grid(10));
    await put('three', [{ id: 'a', src: '/pricing', w: 390, h: 844 }, { id: 'b', src: '/pricing', w: 820, h: 1180 }, { id: 'c', src: '/checkout', w: 390, h: 844 }]); // no page: a board about a page opens over it (boardhome.mjs)
    await put('two', [{ id: 'a', src: '/pricing', w: 300, h: 300, x: 0, y: 0 }, { id: 'b', src: '/pricing', w: 300, h: 300, x: 500, y: 0 }]);
    await put('wide', [{ id: 'a', src: '/pricing', w: 1000, h: 700, x: 0, y: 0 }, { id: 'b', src: '/pricing', w: 1000, h: 700, x: 4000, y: 3000 }]);
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => localStorage.setItem('lab-name', 'tester'));
      const p = await ctx.newPage();
      const cam = () => p.evaluate(() => __labBoard.camera());
      const bw = (ms = 2500) => sleep(ms);
      // ----- ten frames: each a picture of its page, no page live in the board
      const pics = async (n, ms = 30000) => {
        for (let t = 0; t < ms; t += 150) {
          const d = await p.evaluate(() => __labBoard.drawn());
          if (d.frames.filter((f) => f.pic).length >= n) return d;
          await sleep(150);
        }
        return p.evaluate(() => __labBoard.drawn());
      };
      await p.goto(B + '/_lab/board/ten');
      const d10 = await pics(10);
      const ten = await p.evaluate(() => { const v = document.querySelector('[data-lab-board-view]')?.shadowRoot; return { cards: v?.querySelectorAll('#lab-board .f').length, frames: document.querySelectorAll('iframe').length + (v?.querySelectorAll('iframe').length || 0), hosts: document.querySelectorAll('[data-lab-comments]').length }; });
      // (on WebGPU a page that is the browser's own HTML is also its live page at every zoom, the nearest 8 at most, its picture under it: Leo 11 and 12 Dec)
      check(eng, 'ten frames: all ten are on the board, each drawn from the lab\'s picture of its page, no iframe (on WebGPU: 8 at most)', ten.cards === 10 && ten.frames <= (d10.gpu === 'webgpu' ? 8 : 0) && d10.frames.every((f) => f.pic.startsWith('/_lab/shot/')), JSON.stringify({ ...ten, d10 }));
      check(eng, 'the board page has one widget (its own)', ten.hosts === 1, String(ten.hosts));
      // A page frame's name shows right away, with no size (Leo, 26 Nov: "show frame names right away, their resolution no needed to show at all").
      const names = await p.evaluate(() => [...document.querySelector('[data-lab-board-view]').shadowRoot.querySelectorAll('#lab-board .f')].map((t) => t.getAttribute('aria-label')));
      check(eng, 'every page frame is named, no size', names.length === 10 && names.every((t) => t === '/pricing'), JSON.stringify(names.slice(0, 3)));
      // ----- inputs
      const c0 = await cam();
      await p.mouse.move(600, 400);
      await p.mouse.wheel(0, 300);
      await sleep(200);
      const c1 = await cam();
      check(eng, 'a wheel pans the board, never the page', c1.y < c0.y - 1 && (await p.evaluate(() => scrollY)) === 0 && c1.z === c0.z, JSON.stringify([c0, c1]));
      await p.keyboard.press('Shift+Digit2');
      await sleep(200);
      check(eng, 'Shift+2 goes to 100%', (await cam()).z === 1);
      await p.keyboard.press('Shift+Digit1');
      await sleep(200);
      const fit = await cam();
      check(eng, 'Shift+1 fits everything again', fit.z < 1 && Math.abs(fit.z - c0.z) < 0.01, JSON.stringify(fit));
      // zoom about the cursor: the world point under it stays under it
      const box = await p.evaluate(() => { const r = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board').getBoundingClientRect(); return [r.x, r.y]; }); // under the view's bar
      const under = (c, x, y) => [(x - box[0]) / c.z - c.x, (y - box[1]) / c.z - c.y];
      const before = under(await cam(), 700, 300);
      await p.keyboard.down('Control');
      await p.mouse.move(700, 300);
      await p.mouse.wheel(0, -20);
      await p.keyboard.up('Control');
      await sleep(200);
      const z1 = await cam();
      const after = under(z1, 700, 300);
      check(eng, 'Ctrl + wheel zooms about the cursor', z1.z > fit.z && Math.abs(before[0] - after[0]) < 0.5 && Math.abs(before[1] - after[1]) < 0.5, JSON.stringify([fit.z, z1.z, before, after]));
      check(eng, 'a pinch never zooms the page (no gesture reached it)', (await p.evaluate(() => visualViewport.scale)) === 1);
      // ----- Tab moves to a frame; Enter, or a double-click, opens its page in the tab, and back is the board where it was
      await p.keyboard.press('Shift+Digit1');
      await sleep(200);
      await p.keyboard.press('Tab');
      await sleep(400);
      const tabbed = await p.evaluate(() => __labBoard.selected());
      check(eng, 'Tab moves the camera to a frame', Boolean(tabbed), JSON.stringify(tabbed));
      const atTab = await cam();
      await Promise.all([p.waitForURL(B + '/pricing', { timeout: 5000 }).catch(() => {}), p.keyboard.press('Enter')]);
      check(eng, 'Enter on the frame Tab moved to opens its page', new URL(p.url()).pathname === '/pricing', p.url());
      await p.goBack();
      await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 8000 }).catch(() => {});
      const backCam = await cam();
      check(eng, '… and back is the board where it was', Math.abs(backCam.x - atTab.x) <= 1 && Math.abs(backCam.y - atTab.y) <= 1 && Math.abs(backCam.z - atTab.z) < 0.01, JSON.stringify([atTab, backCam]));
      await p.keyboard.press('Shift+Digit1');
      await sleep(300);
      const ff = await p.locator('#lab-board .f[data-id="f0"]').boundingBox();
      await Promise.all([p.waitForURL(B + '/pricing', { timeout: 5000 }).catch(() => {}), p.mouse.dblclick(ff.x + ff.width / 2, ff.y + ff.height / 2)]);
      check(eng, 'a double-click on a frame opens its page', new URL(p.url()).pathname === '/pricing', p.url());
      await p.goBack();
      await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 8000 }).catch(() => {});
      // ----- finite edges
      await p.keyboard.press('Shift+Digit1');
      for (let i = 0; i < 10; i++) await p.mouse.wheel(-4000, -4000);
      await sleep(300);
      const edge = await cam();
      check(eng, 'panning stops at the edge: some of the board stays in view', (await p.evaluate(() => { const r = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board .world').getBoundingClientRect(); return r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight; })), JSON.stringify(edge));
      // ----- two boards, one with frames far apart
      await p.goto(B + '/_lab/board/wide');
      await bw(2500);
      const w = await p.evaluate(() => __labBoard.camera());
      check(eng, 'frames far apart: fit shows both', w.z < 0.3, JSON.stringify(w));
      // ----- save a frame's page: the board does not reload, the frames of that page get a new picture, the others keep theirs
      await p.goto(B + '/_lab/board/three');
      const d3 = await pics(3);
      await p.evaluate(() => (window.__same = 1));
      const picOf = (d, id) => d.frames.find((f) => f.id === id)?.pic;
      fs.writeFileSync(path.join(L.dir, 'pricing.html'), fs.readFileSync(path.join(L.dir, 'pricing.html'), 'utf8').replace('Pricing one', 'Pricing two'));
      let d3b = d3;
      for (let t = 0; t < 15000 && (picOf(d3b, 'a') === picOf(d3, 'a') || picOf(d3b, 'b') === picOf(d3, 'b')); t += 200) { await sleep(200); d3b = await p.evaluate(() => __labBoard.drawn()); }
      await sleep(500);
      d3b = await p.evaluate(() => __labBoard.drawn());
      check(eng, 'a save does not reload the board; frames of that page show its new picture, the others keep theirs', (await p.evaluate(() => window.__same === 1)) && picOf(d3b, 'a') !== picOf(d3, 'a') && picOf(d3b, 'b') !== picOf(d3, 'b') && picOf(d3b, 'c') === picOf(d3, 'c'), JSON.stringify([d3.frames, d3b.frames]));
      // ----- the board file changes: the board follows
      const ids = () => p.evaluate(() => [...(document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelectorAll('#lab-board .f') || [])].map((f) => f.dataset.id).join());
      const ids0 = await ids();
      await put('three', [{ id: 'a', src: '/pricing', w: 390, h: 844 }, { id: 'b', src: '/pricing', w: 820, h: 1180 }, { id: 'c', src: '/checkout', w: 390, h: 844 }, { id: 'd', src: '/checkout', w: 820, h: 1180 }], { rev: (await (await fetch(`${B}/_lab/api/board?name=three`)).json()).rev });
      await sleep(2500);
      const ids1 = await ids();
      check(eng, 'a frame added to the board file shows up', ids0 === 'a,b,c' && ids1 === 'a,b,c,d', `${ids0} -> ${ids1}`);
      // ----- a board that does not exist
      await p.goto(B + '/_lab/board/nothere');
      await sleep(1200);
      check(eng, 'a board that does not exist says so', /no board called nothere/i.test(await p.evaluate(() => document.body.textContent + (document.querySelector('[data-lab-board-view]')?.shadowRoot?.textContent || ''))));
      // ----- the board's own address is the one board: the view a page's board link opens, over an empty page
      await p.goto(B + '/_lab/board/three');
      await bw(1500);
      await p.mouse.move(600, 400);
      await p.mouse.wheel(30, 40);
      await sleep(900);
      const alone = await p.evaluate(() => { const v = document.querySelector('[data-lab-board-view="three"]'); const r = v?.getBoundingClientRect(); return { view: Boolean(v), whole: Boolean(r) && r.top === 0 && r.left === 0 && r.width === innerWidth && r.height === innerHeight, inView: Boolean(v?.shadowRoot?.querySelector('#lab-board .world')), name: v?.shadowRoot?.querySelector('.bv-name')?.textContent, half: Boolean(v?.shadowRoot?.querySelector('.bv-size, .bv-grip')), close: Boolean(v?.shadowRoot?.querySelector('.bv-close')), title: document.title, hash: location.hash, entries: history.length }; });
      check(eng, 'the board page is the board view over the whole window, named, with no half and no close (nothing is under it)', alone.view && alone.whole && alone.inView && alone.name === 'board three' && !alone.half && !alone.close && alone.title === 'board three', JSON.stringify(alone));
      check(eng, 'the board page keeps its camera in the address', /^#-?\d+,-?\d+,[\d.]+$/.test(alone.hash), alone.hash);
      const kept = await p.evaluate(() => __labBoard.camera());
      await p.reload();
      await bw(1500);
      const back = await p.evaluate(() => __labBoard.camera());
      // the address keeps whole px and a rounded zoom
      check(eng, '… and a reload comes back there', Math.abs(back.x - kept.x) <= 1 && Math.abs(back.y - kept.y) <= 1 && Math.abs(back.z - kept.z) < 0.01, JSON.stringify([kept, back, alone.hash]));
      const backs = [];
      for (const how of ['button', 'Shift+KeyB', 'Escape']) {
        await p.goto(B + '/_lab/board/three?of=%2Fcheckout');
        await bw(1200);
        const label = await p.evaluate(() => document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('.bv-close')?.textContent);
        if (how === 'button') await p.click('[data-lab-board-view] .bv-close');
        else await p.keyboard.press(how);
        await p.waitForURL(B + '/checkout', { timeout: 4000 }).catch(() => {});
        backs.push([how, label, new URL(p.url()).pathname]);
      }
      check(eng, 'a board page that names its page (?of=) goes back to it: "‹ back", ⇧B, Esc on an empty board', backs.every(([, label, at]) => label === '‹ back' && at === '/checkout'), JSON.stringify(backs));
      // ----- the pointer: the plain one on a board, the page's pin with ⌥ held (between the frames and on them), the hand with Space, the label's own
      await p.goto(B + '/pricing');
      await sleep(2500);
      const curAt = async (x, y) => { await p.mouse.move(x - 3, y - 3); await p.mouse.move(x, y); await sleep(120); return p.evaluate(([x, y]) => { let e = document.elementFromPoint(x, y); for (let i = 0; i < 3 && e?.shadowRoot && e.matches('[data-lab-board-view]'); i++) e = e.shadowRoot.elementFromPoint(x, y) || e; return { cursor: getComputedStyle(e).cursor, cls: e.className || e.id }; }, [x, y]); };
      const onPage = await curAt(600, 300);
      await p.goto(B + '/_lab/board/two');
      await bw(3500);
      const [f0, f1] = await p.evaluate(() => [...document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelectorAll('#lab-board .f')].map((f) => { const r = f.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }));
      const gap = await curAt((f0.x + f0.w + f1.x) / 2, f0.y + f0.h / 2);
      const empty = await curAt(600, 760);
      const onFrame = await curAt(f0.x + f0.w / 2, f0.y + f0.h / 2);
      const drawn = () => p.evaluate(() => [...document.querySelectorAll('*')].map((n) => n.shadowRoot?.querySelector('.ptr')).find(Boolean)?.classList.contains('show'));
      check(eng, 'a page in comment mode hides the system pointer (the drawn pin shows)', onPage.cursor === 'none', JSON.stringify(onPage));
      // Leo, 21 Nov: "regular cursor to operate on boards opt to call comment".
      check(eng, 'a board: the plain pointer between the frames, on the empty canvas and on a frame', [gap, empty, onFrame].every((c) => c.cursor === 'default'), JSON.stringify([gap, empty, onFrame]));
      check(eng, 'no drawn pin on the board without ⌥', (await drawn()) !== true);
      await p.keyboard.down('Alt');
      const altGap = await curAt((f0.x + f0.w + f1.x) / 2, f0.y + f0.h / 2);
      const altEmpty = await curAt(600, 760);
      const altFrame = await curAt(f0.x + f0.w / 2, f0.y + f0.h / 2);
      check(eng, '⌥ held: the page\'s pin pointer between the frames, on the empty canvas and on a frame', [altGap, altEmpty, altFrame].every((c) => c.cursor === onPage.cursor), JSON.stringify([altGap, altEmpty, altFrame]));
      check(eng, '⌥ held: the drawn pin shows on the board', (await drawn()) === true);
      await p.keyboard.up('Alt');
      const label = await curAt(f0.x + 10, f0.y - 8);
      check(eng, 'over the frame\'s name (drawn on the canvas): no hand', label.cursor !== 'pointer', JSON.stringify(label));
      await p.mouse.move(600, 760);
      await p.keyboard.down('Space');
      await sleep(200);
      const space = await curAt(600, 760);
      const spaceFrame = await curAt(f0.x + f0.w / 2, f0.y + f0.h / 2);
      await p.keyboard.up('Space');
      await sleep(200);
      const released = await curAt(600, 760);
      check(eng, 'Space held: the hand over the canvas and the frames; let go: the plain pointer again', space.cursor === 'grab' && spaceFrame.cursor === 'grab' && released.cursor === 'default', JSON.stringify([space, spaceFrame, released]));
      await ctx.close();
      // ----- a phone: first view is every frame at a phone's width, side by side, live; no page zoom
      const ph = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const q = await ph.newPage();
      await q.goto(B + '/_lab/board/three');
      await sleep(2500);
      const first = await q.evaluate(() => ({ cam: __labBoard.camera(), pics: __labBoard.drawn().frames.filter((f) => f.pic).length, vv: visualViewport.scale }));
      const widths = await q.evaluate(() => [...document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelectorAll('#lab-board .f')].map((f) => f.offsetWidth));
      check(eng, 'phone: the first view is every frame, 390 wide, the ones in view drawn', widths.length > 1 && widths.every((w) => w === 390) && first.pics >= 1 && first.cam.z < 0.9 && first.vv === 1, JSON.stringify({ ...first, widths }));
      await ph.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
