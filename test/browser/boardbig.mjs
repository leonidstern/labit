// A board of thousands of pictures, zoomed from far out deep into one spot and back, twice, in real browsers: the pictures it
// holds stay as many after the second zoom as after the first (zooming in once sized every picture the zoom had passed, 40 GB
// at 30 000 till Chrome crashed: Leo, 11 Dec, "it lags"), within a budget, and the frames keep coming (rAF gaps: Safari's
// GPU, not the main thread, was what lagged). Manual only (Leo, 11 Dec): not in `npm test` nor CI (not in
// ci/browser-tests.json), it is heavy. Run: node test/browser/boardbig.mjs (BIG=30000 for Leo's 30k board's size).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish } from './harness.mjs';
import { png } from '../pictures.mjs';

const pw = playwright();
const PORT = claimPort(9530, 30);
const B = `http://localhost:${PORT}`;
const N = Number(process.env.BIG || 6000);
const [W, H, G] = [286, 200, 9];
const COLS = Math.round(Math.sqrt((N * (H + G)) / (W + G)));
// 16 greys, 600 × 420 (a pin card at 3x, as Leo's board): a picture a frame, each its own file
const greys = Array.from({ length: 16 }, (_, k) => png(600, 420, (x, y) => (x < 20 || y < 20 ? 40 : 60 + k * 12)));
const L = freshLab('labit-boardbig-', (dir) => {
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
  const at = path.join(dir, '.lab/boards/big');
  fs.mkdirSync(at, { recursive: true });
  const frames = [];
  for (let n = 0; n < N; n++) {
    const id = `p${n + 1}`;
    fs.writeFileSync(path.join(at, `${id}.png`), greys[n % 16]);
    frames.push({ id, src: `/_lab/board/big/${id}`, kind: 'image', file: `${id}.png`, iw: 600, ih: 420, w: W, h: H, x: (n % COLS) * (W + G), y: Math.floor(n / COLS) * (H + G), state: 'live' });
  }
  fs.writeFileSync(path.join(dir, '.lab/boards/big.json'), JSON.stringify({ v: 1, name: 'big', rev: 1, frames }));
}, { base: B, env: () => labEnv({ LABIT_CHROME: undefined }) });

// The pictures the board holds (MB, as decoded: w × h × 4) and the zoom.
const held = (p) => p.evaluate(() => {
  let px = 0;
  for (const f of window.__labBoard.drawn().frames) px += f.w * f.h;
  return { mb: Math.round((px * 4) / 1e6), z: window.__labBoard.camera().z };
});

try {
  for (const eng of engines()) {
    await L.up();
    const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu'], ...(process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app') && { channel: 'chrome' }) } : {});
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '0'); });
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      let crashed = false;
      p.on('crash', () => (crashed = true));
      await p.goto(`${B}/_lab/board/big`);
      await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 120000 });
      for (let i = 0; i < 600 && !(await p.evaluate(() => window.__labBoard.drawn().frames.every((f) => f.w > 0))); i++) await sleep(250);
      await sleep(1000);
      const fit = await held(p);
      // far out a big board holds its pictures 128 wide (pictures.ts THUMB): 6000 at their 320 px previews were 1.7 GB
      check(eng, 'far out, its pictures are held 128 px wide (within 10%)', fit.mb <= ((N * 128 * 90 * 4) / 1e6) * 1.1, JSON.stringify(fit));
      check(eng, `all ${N} pictures are there far out`, await p.evaluate(() => window.__labBoard.drawn().frames.every((f) => f.w > 0)));
      // deep into the middle of the board and back out, as a trackpad pinch does (wheel steps with Ctrl), twice
      const after = [];
      const gaps = [];
      for (let round = 0; round < 2 && !crashed; round++) {
        await p.evaluate(() => {
          const run = (window.__run = (window.__run || 0) + 1);
          window.__gaps = [];
          let last = performance.now();
          const f = (t) => { if (run !== window.__run) return; window.__gaps.push(t - last); last = t; requestAnimationFrame(f); };
          requestAnimationFrame(f);
        });
        await p.mouse.move(600, 400);
        await p.keyboard.down('Control');
        for (let i = 0; i < 300; i++) {
          await p.mouse.wheel(0, i < 150 ? -6 : 6);
          await sleep(8);
        }
        await p.keyboard.up('Control');
        // the camera rests: far pictures are made small again, a few at a time (6 decoding at once): till it holds no fewer, 15 s at most
        let h = await held(p);
        for (let i = 0; i < 30; i++) {
          await sleep(500);
          const n = await held(p);
          if (n.mb >= h.mb && i > 1) break;
          h = n;
        }
        after.push(h);
        gaps.push(...(await p.evaluate(() => window.__gaps)).slice(1));
      }
      check(eng, 'the page lives through two deep zooms', !crashed && after.length === 2);
      // back far out, it holds about what it held far out before: the pictures the zoom passed are not kept sharp (the bug made
      // every one sharp: 6000 here went 1.7 → 6 GB, 30 000 at Leo's 40 GB)
      for (const [k, a] of after.entries()) check(eng, `after deep zoom ${k + 1} and back, the pictures held are within 25% of far out's`, a.mb <= fit.mb * 1.25 + 100, JSON.stringify({ fit, after }));
      gaps.sort((a, c) => a - c);
      const p95 = gaps[Math.floor(gaps.length * 0.95)] || 0;
      // (headless on CI's runners is no 120 Hz screen: a frame within 4 of a 60 Hz screen's frames, 95 times in 100)
      check(eng, 'frames keep coming while it zooms (95% within 67 ms)', p95 <= 67, `p95 ${p95.toFixed(1)} ms of ${gaps.length} frames`);
      check(eng, 'no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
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
