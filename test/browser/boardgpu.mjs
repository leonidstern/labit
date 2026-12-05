// A board drawn on its canvas (board/draw.ts) with the lab's screenshots of its pages (lib/shots.ts), no iframes, in real
// browsers: WebGPU where the engine has it, and the 2D canvas (?gpu=2d) everywhere. Not part of `npm test`; CI runs it in
// the `browser` job. Run: node test/browser/boardgpu.mjs (needs playwright, and Chrome for the screenshots).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8330, 30);
const B = `http://localhost:${PORT}`;
// A page painted in one colour top to bottom, as tall as asked: its colour on the canvas says its picture is drawn there.
const page = (title, bg, h) => `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0;background:${bg}}</style><h1 style="margin:0;padding:40px">${title}</h1><div style="height:${h}px"></div>`;
const L = freshLab('labit-boardgpu-', (dir) => {
  fs.writeFileSync(path.join(dir, 'red.html'), page('Red', 'rgb(220,40,40)', 1600));
  fs.writeFileSync(path.join(dir, 'blue.html'), page('Blue', 'rgb(40,40,220)', 300));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B, env: () => labEnv({ LABIT_CHROME: undefined }) });
const put = (frames) => fetch(`${B}/_lab/api/board?name=gpu`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
try {
  for (const eng of engines()) {
    await L.up();
    await put([{ id: 'r', src: '/red', w: 400, h: 600, x: 0, y: 0 }, { id: 'b', src: '/blue', w: 400, h: 600, x: 480, y: 0 }]);
    // Chrome's engine has WebGPU in a headless run only when let (with a GPU: Chrome itself, where it is installed). On
    // SwiftShader, its WebGPU without a GPU, the canvas can't show a frame: the board loses the device and draws in 2D.
    const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu'], ...(process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app') && { channel: 'chrome' }) } : {});
    try {
      for (const gpu of ['', '2d']) {
        const as = `${eng}${gpu ? ' 2d' : ''}`;
        const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
        await ctx.addInitScript(() => localStorage.setItem('lab-name', 'tester'));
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
