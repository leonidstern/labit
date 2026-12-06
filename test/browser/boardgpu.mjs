// A board drawn on its canvas (board/draw.ts) with the lab's screenshots of its pages (lib/shots.ts), no iframes, in real
// browsers: WebGPU where the engine has it, and the 2D canvas (?gpu=2d) everywhere. Not part of `npm test`; CI runs it in
// the `browser` job. Run: node test/browser/boardgpu.mjs (needs playwright, and Chrome for the screenshots).
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8330, 30);
const B = `http://localhost:${PORT}`;
// A page painted in one colour top to bottom, as tall as asked: its colour on the canvas says its picture is drawn there.
const page = (title, bg, h) => `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0;background:${bg}}</style><h1 style="margin:0;padding:40px">${title}</h1><div style="height:${h}px"></div>`;
// A flip-book (data-lab-flip): two frames side by side in one PNG, green then yellow, 400 ms each.
const png = (w, h, px) => {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const o = Buffer.alloc(8 + d.length + 4); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; };
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(px(x, y)).copy(raw, y * (w * 3 + 1) + 1 + x * 3);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const L = freshLab('labit-boardgpu-', (dir) => {
  fs.writeFileSync(path.join(dir, 'red.html'), page('Red', 'rgb(220,40,40)', 1600));
  fs.writeFileSync(path.join(dir, 'blue.html'), page('Blue', 'rgb(40,40,220)', 300));
  fs.writeFileSync(path.join(dir, 'flip.png'), png(400, 200, (x) => (x < 200 ? [40, 200, 60] : [240, 210, 30])));
  fs.writeFileSync(path.join(dir, 'flip.html'), `${page('Flip', 'rgb(255,255,255)', 300)}<div style="position:absolute;left:0;top:0;width:400px;height:400px;background:#000" data-lab-flip="flip.png" data-lab-cols="2" data-lab-ms="400,400"></div>`);
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B, env: () => labEnv({ LABIT_CHROME: undefined }) });
const put = (frames) => fetch(`${B}/_lab/api/board?name=gpu`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
try {
  for (const eng of engines()) {
    await L.up();
    await put([{ id: 'r', src: '/red', w: 400, h: 600, x: 0, y: 0 }, { id: 'b', src: '/blue', w: 400, h: 600, x: 480, y: 0 }, { id: 'g', src: '/flip', w: 400, h: 600, x: 960, y: 0 }]);
    // 48 pins down the blue page's right edge (its middle is looked at below): enough for a zoom to have the board draw them (widget/pinghost.ts)
    for (let i = 0; i < 48; i++) {
      const anchor = { kind: 'board', board: 'gpu', frame: 'b', fx: 300 + (i % 4) * 25, fy: 20 + Math.floor(i / 4) * 45, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1200, height: 800 };
      await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/_board/gpu', name: 'tester', text: `pin ${i}`, anchor }) });
    }
    // Chrome's engine has WebGPU in a headless run only when let (with a GPU: Chrome itself, where it is installed). On
    // SwiftShader, its WebGPU without a GPU, the canvas can't show a frame: the board loses the device and draws in 2D.
    const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu'], ...(process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app') && { channel: 'chrome' }) } : {});
    try {
      for (const gpu of ['', '2d']) {
        const as = `${eng}${gpu ? ' 2d' : ''}`;
        const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
        await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
        const p = await ctx.newPage();
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(`${B}/_lab/board/gpu${gpu ? '?gpu=2d' : ''}`);
        // the pictures: the first look asks the lab for them, which takes them and says so (the board is read again)
        let d;
        for (let i = 0; i < 100; i++) {
          d = await p.evaluate(() => window.__labBoard?.drawn());
          if (d?.frames.every((f) => f.pic)) break;
          await sleep(150);
        }
        check(as, 'no page has an iframe', await p.evaluate(() => document.querySelectorAll('iframe').length + [...document.querySelectorAll('*')].reduce((n, e) => n + (e.shadowRoot?.querySelectorAll('iframe').length || 0), 0)) === 0);
        const has = await p.evaluate(async () => (await navigator.gpu?.requestAdapter().catch(() => null))?.info?.architecture ?? null);
        const want = gpu || (has === null ? '2d' : has === 'swiftshader' ? d?.gpu : 'webgpu');
        check(as, `drawn with ${want} (WebGPU here: ${has ?? 'none'})`, d?.gpu === want, JSON.stringify(d?.gpu));
        check(as, 'each page frame shows its screenshot', d?.frames.every((f) => f.pic.startsWith('/_lab/shot/')), JSON.stringify(d?.frames));
        check(as, 'a long page\'s frame is as tall as the page', d?.frames.find((f) => f.id === 'r')?.fh > 1000, JSON.stringify(d?.frames));
        await sleep(300);
        // the canvas itself: red where the red page is, blue where the blue one is (a screenshot of the screen: WebGPU's canvas reads back blank)
        const shot = await p.screenshot();
        const px = await p.evaluate(async ([b64]) => {
          const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
          const c = new OffscreenCanvas(img.width, img.height);
          const x = c.getContext('2d');
          x.drawImage(img, 0, 0);
          const k = img.width / innerWidth;
          const at = (id) => {
            const r = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector(`#lab-board .f[data-id="${id}"]`)?.getBoundingClientRect() || document.querySelector(`#lab-board .f[data-id="${id}"]`)?.getBoundingClientRect();
            return r && [...x.getImageData(Math.round((r.x + r.width / 2) * k), Math.round((r.y + Math.min(r.height, 600) * 0.6) * k), 1, 1).data].slice(0, 3);
          };
          return { r: at('r'), b: at('b') };
        }, [shot.toString('base64')]);
        const near = (c, want) => c && c.every((v, i) => Math.abs(v - want[i]) < 40);
        check(as, 'the red page is drawn red', near(px.r, [220, 40, 40]), JSON.stringify(px.r));
        check(as, 'the blue page is drawn blue', near(px.b, [40, 40, 220]), JSON.stringify(px.b));
        // the flip-book: its frames in turn over its page's picture (the canvas looked at five times over a second and a half)
        const seen = new Set();
        for (let i = 0; i < 5; i++) {
          const g = await p.evaluate(async ([b64]) => {
            const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
            const x = new OffscreenCanvas(img.width, img.height).getContext('2d');
            x.drawImage(img, 0, 0);
            const k = img.width / innerWidth;
            const r = (document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelector('#lab-board .f[data-id="g"]').getBoundingClientRect();
            return [...x.getImageData(Math.round((r.x + r.width * 0.25) * k), Math.round((r.y + r.width * 0.25) * k), 1, 1).data].slice(0, 3);
          }, [(await p.screenshot()).toString('base64')]);
          seen.add(near(g, [40, 200, 60]) ? 'green' : near(g, [240, 210, 30]) ? 'yellow' : JSON.stringify(g));
          await sleep(300);
        }
        check(as, 'a flip-book plays its frames in turn', seen.has('green') && seen.has('yellow'), [...seen].join());
        // A zoom with that many pins: the board draws them (the pins' layer see-through) till the camera rests, then the pins are back.
        const layer = () => p.evaluate(() => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot; return [r?.querySelector('.layer')?.style.opacity, r?.querySelectorAll('.layer > *').length]; });
        await p.mouse.move(600, 400);
        await p.keyboard.down('Control');
        for (let i = 0; i < 4; i++) {
          await p.mouse.wheel(0, -3);
          await sleep(16);
        }
        await p.keyboard.up('Control');
        const [mid, n] = await layer();
        await sleep(600);
        const [rest] = await layer();
        check(as, 'a zoom with many pins has the board draw them, then shows them again', mid === '0' && rest === '' && n >= 48, JSON.stringify({ mid, rest, n }));
        // Far out the pins are smaller with the board (under 15 %), and gone once its frames are smaller than a pin (under 6 %):
        // a frame far off makes the board big enough to zoom that far out.
        const cur = await (await fetch(`${B}/_lab/api/board?name=gpu`)).json();
        if (!cur.frames.some((f) => f.id === 'far')) await fetch(`${B}/_lab/api/board?name=gpu`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ ...cur, frames: [...cur.frames, { id: 'far', src: '/blue', w: 400, h: 600, x: 30000, y: 20000 }] }) });
        await p.goto(`${B}/_lab/board/gpu?far${gpu ? '&gpu=2d' : ''}#4320,3033,0.12`); // the blue page in the middle, at 12 % (a query of its own: loaded anew)
        await p.waitForFunction(() => window.__labBoard?.drawn()?.shown, null, { timeout: 15000 }).catch(() => {});
        await sleep(800);
        await p.mouse.move(600, 400);
        const zoomOut = async (z) => {
          await p.keyboard.down('Control');
          for (let i = 0; i < 200 && (await p.evaluate(() => __labBoard.camera().z)) > z; i++) await p.mouse.wheel(0, 5);
          await p.keyboard.up('Control');
          await sleep(500);
          return p.evaluate(() => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot; const pins = [...r.querySelectorAll('button.pin')]; return { z: __labBoard.camera().z, shown: pins.filter((q) => getComputedStyle(q).visibility !== 'hidden').length, w: Math.max(...pins.map((q) => q.getBoundingClientRect().width)) }; });
        };
        const small = await zoomOut(0.12);
        check(as, 'far out, the pins are smaller with the board', small.shown >= 48 && small.w < 26, JSON.stringify(small));
        const none = await zoomOut(0.055);
        check(as, 'further out, past a pin\'s size, they are not shown', none.shown === 0, JSON.stringify(none));
        // A pin clicked that far out: the board flies in to it, at a zoom its page can be read at (75 %), its comment open.
        await p.goto(`${B}/_lab/board/gpu?fly${gpu ? '&gpu=2d' : ''}#4320,3033,0.12`);
        await p.waitForFunction(() => window.__labBoard?.drawn()?.shown, null, { timeout: 15000 }).catch(() => {});
        await sleep(800);
        const at = await p.evaluate(() => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot.querySelector('button.pin').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
        await p.mouse.click(at[0], at[1]);
        await sleep(900);
        const flown = await p.evaluate(() => ({ z: __labBoard.camera().z, open: Boolean([...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot.querySelector('button.pin.open')) }));
        check(as, 'a pin clicked far out: the board zooms in to it, readable, and it opens', Math.abs(flown.z - 0.75) < 0.01 && flown.open, JSON.stringify(flown));
        check(as, 'no page errors', !errors.length, errors.join(' | '));
        await ctx.close();
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
