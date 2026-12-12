// A board sharp at every zoom, and the pin pointer with the mouse while the board pans, in real browsers (WebKit and
// Chrome's engine), on a 2x screen. Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardsharp.mjs (needs playwright, and Chrome for the screenshots; NODE_PATH can point at a
// node_modules that has it).
//
// A page 1280 × 15040: its picture fits 8192 px (697 wide), so the lab takes it again in sharp strips (lib/shots.ts tiles)
// and the board draws those over it where it is shown big, the ones near the view only (Leo, 9 Dec: "why its live page why
// not webgpu?"). Zoomed in past READ the page's iframe is loaded but hidden: the picture still shows, as sharp as the page
// itself, light as the page's picture is, in the same place to the px, and only a click into the frame shows the page.
// A picture taller than the GPU takes is drawn whole, in parts (draw.ts), not squeezed.
// The drawn pin pointer follows the mouse through a drag that pans (the middle button, Space), and stays with it through a
// wheel pan, over a page, a live page and a picture (Leo, 9 Dec: "when panning i see pin stuck from cursor").
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish } from './harness.mjs';
import { png } from '../pictures.mjs';

const pw = playwright();
const PORT = claimPort(9330, 30);
const B = `http://localhost:${PORT}`;
// Lines of words down the page, a 100vh hero on top (held at the device's height, in the picture and live alike), dark
// colours in a dark scheme (the picture and the live page both light), and a red square to find the page by.
const lines = Array.from({ length: 820 }, (_, i) => `<p style="margin:0;height:17px;white-space:nowrap;overflow:hidden">${i} The quick brown fox jumps over the lazy dog. Pack my box with five dozen liquor jugs ${i}.</p>`).join('');
const tall = '<!doctype html><meta charset="utf-8"><title>Tall</title><style>body{margin:0;font:13px/17px system-ui;color:#222}@media (prefers-color-scheme:dark){body{background:#111;color:#eee}}</style>'
  + '<div style="height:100vh;background:linear-gradient(#e8f0ff,#fff);display:grid;place-items:center;font:600 48px system-ui">Hero</div>'
  + `<div style="padding:0 24px">${lines}</div><div style="height:${15040 - 800 - 820 * 17}px"></div>`
  + '<div style="position:absolute;left:634px;top:2306px;width:24px;height:24px;background:#f00"></div>';
const MARK = [646, 2318]; // the red square's middle, in the page
const L = freshLab('labit-boardsharp-', (dir) => {
  fs.writeFileSync(path.join(dir, 'tall.html'), tall);
  fs.writeFileSync(path.join(dir, 'one.html'), '<!doctype html><meta charset="utf-8"><title>One</title><h1>One</h1>');
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
  fs.mkdirSync(path.join(dir, '.lab/boards/sharp'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.lab/boards/sharp/i.png'), png(600, 12000));
}, { base: B, env: () => labEnv({ LABIT_CHROME: undefined }) });
const put = (frames) => fetch(`${B}/_lab/api/board?name=sharp`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());

// In the page: a screenshot's grey px, how much its edges stand out (mean |Laplacian|) and where its red is (CSS px).
const measure = (b64) => new Promise((done) => {
  (async () => {
    const bm = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c = new OffscreenCanvas(bm.width, bm.height);
    const x = c.getContext('2d');
    x.drawImage(bm, 0, 0);
    const { data } = x.getImageData(0, 0, bm.width, bm.height);
    const [w, h] = [bm.width, bm.height];
    const g = new Float32Array(w * h);
    let [rx, ry, rn] = [0, 0, 0];
    for (let i = 0; i < g.length; i++) {
      const [r, gg, bb] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
      g[i] = 0.3 * r + 0.59 * gg + 0.11 * bb;
      if (r > 200 && gg < 90 && bb < 90) [rx, ry, rn] = [rx + (i % w), ry + Math.floor(i / w), rn + 1];
    }
    let e = 0;
    for (let y = 1; y < h - 1; y++) for (let x2 = 1; x2 < w - 1; x2++) { const i = y * w + x2; e += Math.abs(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]); }
    let mean = 0;
    for (let i = 0; i < g.length; i++) mean += g[i];
    done({ edge: e / ((w - 2) * (h - 2)), mean: mean / g.length, red: rn ? [rx / rn / 2, ry / rn / 2] : null }); // (a 2x screen: px / 2)
  })();
});

try {
  for (const eng of engines()) {
    await L.up();
    await put([
      { id: 't', src: '/tall', w: 1280, h: 800, x: 0, y: 0 },
      { id: 'o', src: '/one', w: 600, h: 600, x: 1400, y: 0 },
      { id: 'i', src: '/_lab/board/sharp/i', kind: 'image', file: 'i.png', iw: 600, ih: 12000, w: 600, h: 12000, x: 2100, y: 0 },
    ]);
    const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu'], ...(process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app') && { channel: 'chrome' }) } : {});
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2, colorScheme: 'dark' });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      const calc = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      const view = 'document.querySelector("[data-lab-board-view]")?.shadowRoot || document';
      const cam = () => p.evaluate(() => __labBoard.camera());
      const frame = async (id) => (await p.evaluate(() => __labBoard.drawn())).frames.find((f) => f.id === id);
      await p.goto(`${B}/_lab/board/sharp`);
      await p.waitForFunction(() => window.__labBoard?.drawn().frames.find((f) => f.id === 't')?.fh > 10000, null, { timeout: 60000 }).catch(() => {});
      check(eng, 'the long page is drawn whole: 15040 tall', (await frame('t'))?.fh === 15040, JSON.stringify(await frame('t')));
      const shot = (await (await fetch(`${B}/_lab/api/board?name=sharp`)).json()).frames.find((f) => f.id === 't').shot;
      check(eng, 'its picture fits 8192 px, and it has sharp strips at 2x, none over 8192', shot?.ih <= 8192 && shot.tiles?.s === 2 && shot.tiles.n === 4 && shot.tiles.sh * 2 <= 8192, JSON.stringify(shot && { iw: shot.iw, ih: shot.ih, tiles: shot.tiles }));
      const strip = await fetch(`${B}/_lab/shot/${shot?.key}-1?v=${shot?.v}`);
      check(eng, 'a strip is served by its key', strip.ok && /image\/webp/.test(strip.headers.get('content-type') || ''), String(strip.status));

      const zoomTo = async (wx, wy, z) => {
        for (let i = 0; i < 200; i++) {
          const c = await cam();
          if (Math.abs(c.z - z) / z < 0.02) break;
          await p.mouse.move((wx + c.x) * c.z, (wy + c.y) * c.z);
          await p.keyboard.down('Control');
          await p.mouse.wheel(0, Math.max(-6, Math.min(6, Math.log(c.z / z) * 100)));
          await p.keyboard.up('Control');
          await sleep(20);
        }
        await sleep(1500);
      };
      // The 600 × 300 around the red square, on the canvas alone (live pages hidden) or with a live page shown.
      const around = async (showLive) => {
        const c = await cam();
        const [sx, sy] = [(MARK[0] + c.x) * c.z, (MARK[1] + c.y) * c.z];
        await p.evaluate(([v, on]) => new Function(`return ${v}`)().querySelectorAll('iframe.live').forEach((f) => (on ? f.style.setProperty('opacity', '1', 'important') : f.style.removeProperty('opacity'))), [view, showLive]);
        await sleep(200);
        const s = (await p.screenshot({ clip: { x: Math.round(sx - 300), y: Math.round(sy - 150), width: 600, height: 300 } })).toString('base64');
        return calc.evaluate(measure, s);
      };
      // Sharp at every zoom: the strips near the view are there, decoded at about the size they are shown (2x screen).
      const sharp = {};
      for (const z of [0.3, 0.6, 0.9]) {
        await zoomTo(MARK[0], MARK[1], z);
        const f = await frame('t');
        const need = 1280 * (await cam()).z * 2;
        const near = (f.strips || []).filter(Boolean);
        check(eng, `at ${Math.round(z * 100)} % its strips near the view are drawn, as wide as shown or more, and not all of them`, near.length >= 1 && near.length < 4 && near.every(([w]) => w >= Math.min(2560, need) * 0.95), JSON.stringify({ strips: f.strips, need: Math.round(need) }));
        sharp[z] = await around(false);
      }
      // At 90 %, a page live: loaded, hidden, and the picture as sharp as it, in the same place and light as it is.
      await p.waitForFunction((v) => new Function(`return ${v}`)().querySelector('.f[data-id="t"] iframe.live.on'), view, { timeout: 10000 }).catch(() => {});
      const lv = await p.evaluate((v) => { const f = new Function(`return ${v}`)().querySelector('.f[data-id="t"] iframe.live.on'); return f && { opacity: getComputedStyle(f).opacity, dark: f.contentWindow.getComputedStyle(f.contentDocument.body).backgroundColor === 'rgb(17, 17, 17)' }; }, view);
      // (on WebGPU a page that is the browser's own HTML is also its live page at every zoom, the nearest 8 at most, its picture under it: Leo 11 and 12 Dec): it shows, in the computer's mode
      const gpuOn = await p.evaluate(() => __labBoard.drawn().gpu) === 'webgpu';
      check(eng, gpuOn ? 'zoomed in, the page is live and shows' : 'zoomed in, the page is loaded live but hidden: the picture is what shows', lv?.opacity === (gpuOn ? '1' : '0'), JSON.stringify(lv));
      check(eng, gpuOn ? 'the live page is in the computer\'s mode (dark here)' : 'the live page is light, as its picture is (the computer is dark here)', lv?.dark === gpuOn, JSON.stringify(lv));
      const live = await around(true);
      const pic = sharp[0.9];
      check(eng, 'the picture at 90 % is about as sharp as the live page (edges 0.75 of it or more)', pic.edge / live.edge >= 0.75, `${(pic.edge / live.edge).toFixed(3)}`);
      check(eng, 'and the swap moves nothing: the red square within 1 px', pic.red && live.red && Math.hypot(pic.red[0] - live.red[0], pic.red[1] - live.red[1]) <= 1, JSON.stringify([pic.red, live.red]));
      check(eng, 'nor changes its colours (mean grey within 12 of 255)', Math.abs(pic.mean - live.mean) <= 12, `${pic.mean.toFixed(1)} ${live.mean.toFixed(1)}`);
      await around(false);
      // A click hands the page the pointer: it shows then.
      const c9 = await cam();
      await p.mouse.click((MARK[0] + c9.x) * c9.z + 200, (MARK[1] + c9.y) * c9.z);
      await p.waitForFunction(() => __labBoard.live().some((x) => x.id === 't' && x.inside), null, { timeout: 3000 }).catch(() => {});
      check(eng, 'a click into it shows the page and hands it the pointer', (await p.evaluate(() => __labBoard.live())).some((x) => x.id === 't' && x.inside), JSON.stringify(await p.evaluate(() => __labBoard.live())));
      await p.keyboard.press('Escape');
      await sleep(200);

      // A picture taller than the GPU takes in one texture: whole, in parts, and drawn to its bottom.
      await p.keyboard.press('Shift+Digit1');
      await sleep(400);
      await zoomTo(2200, 600, 0.6);
      const img = await frame('i');
      check(eng, 'a picture 12000 tall is decoded whole, not squeezed into 8192', img?.h > 8192 && img.w * 20 === img.h, JSON.stringify(img && [img.w, img.h]));
      // panned down to its bottom (its frame 200 × 4000, the picture's shape; a pan keeps the picture it has)
      await p.mouse.move(600, 400);
      for (let i = 0; i < 80 && (3950 + (await cam()).y) * (await cam()).z > 400; i++) await p.mouse.wheel(0, 240);
      await sleep(400);
      const ic = await cam();
      const bottom = await calc.evaluate(measure, (await p.screenshot({ clip: { x: Math.round((2200 + ic.x) * ic.z) - 10, y: Math.round((3950 + ic.y) * ic.z) - 10, width: 20, height: 20 } })).toString('base64'));
      check(eng, 'and its bottom part is drawn (its grey, not the board)', Math.abs(bottom.mean - 153) < 6, `${bottom.mean.toFixed(1)} ${JSON.stringify([ic, await frame('i')])}`);

      // The pin pointer while the board pans: the middle button, Space and a drag, the wheel; the arrow and the pin tool; over a
      // page, a live page and a picture.
      const ptr = () => p.evaluate(() => {
        const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.ptr'))?.shadowRoot.querySelector('.ptr');
        const m = new DOMMatrix(getComputedStyle(r).transform);
        return { x: m.e + 1, y: m.f + 27, show: r.classList.contains('show') };
      });
      const spots = { page: [1700, 300, 0.5], live: [646, 2318, 0.9], picture: [2200, 600, 0.5] }; // (a world point of each, and a zoom)
      let pinTool = false;
      for (const tool of ['arrow', 'pin']) {
        if (tool === 'pin' && !pinTool) {
          await p.keyboard.press('c');
          await sleep(300);
          pinTool = true;
        }
        for (const [over, [fx, fy, z]] of Object.entries(spots)) {
          await p.keyboard.press('Shift+Digit1');
          await sleep(300);
          await zoomTo(fx, fy, z);
          if (over === 'live') await p.waitForFunction((v) => new Function(`return ${v}`)().querySelector('.f[data-id="t"] iframe.live.on'), view, { timeout: 8000 }).catch(() => {});
          for (const how of ['middle', 'space', 'wheel']) {
            const c = await cam();
            const [sx, sy] = [(fx + c.x) * c.z, (fy + c.y) * c.z];
            await p.mouse.move(sx - 20, sy - 20);
            await sleep(60);
            await p.mouse.move(sx, sy);
            await sleep(200);
            if (how === 'middle') await p.mouse.down({ button: 'middle' });
            if (how === 'space') { await p.keyboard.down(' '); await p.mouse.down(); }
            if (how === 'wheel') for (let i = 0; i < 5; i++) await p.mouse.wheel(24, 24);
            else for (let i = 1; i <= 8; i++) await p.mouse.move(sx + i * 12, sy + i * 8);
            await sleep(120);
            const mid = await ptr();
            const at = how === 'wheel' ? [sx, sy] : [sx + 96, sy + 64];
            if (how === 'middle') await p.mouse.up({ button: 'middle' });
            if (how === 'space') { await p.mouse.up(); await p.keyboard.up(' '); }
            await sleep(250);
            const after = await ptr();
            const moved = await cam();
            const near = (q) => Math.hypot(q.x - at[0], q.y - at[1]) < 1.5;
            const panned = Math.abs(moved.x - c.x) + Math.abs(moved.y - c.y) > 1;
            check(eng, `${tool}, ${how} pan over a ${over}: the board pans and the pin pointer is at the mouse${tool === 'pin' ? ', shown once the pan ends' : ', never shown'}`,
              panned && near(mid) && near(after) && (tool === 'pin' ? after.show && (how === 'wheel' || !mid.show) : !after.show && !mid.show), JSON.stringify({ at, mid, after, panned }));
          }
        }
      }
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
