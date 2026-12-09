// How a big board loads over a slow line: the time until every frame in view has its picture, what was fetched by then,
// and what a second open asks again. A real board (FROM), copied into the bench's own lab; Chromium, its network held to
// MBPS and RTT (DevTools' throttling), a cold cache, then the same page opened again in the same tab.
// Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: FROM=<project>/.lab/boards/<name>.json node bench/boardload.mjs (needs playwright; NODE_PATH can point at a
// node_modules that has it).   HASH=#x,y,z (the camera; default: fitted)   MBPS=10   RTT=40 (ms)   REPS=2
//   ENTRY=<other clone>/local.mjs: that labit's lab instead (before/after on one machine)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { claimPort } from '../test/browser/port.mjs';
import { playwright, tmp, labEnv, labUp, stopLab, sleep, LAB } from '../test/browser/harness.mjs';

const pw = playwright();
const FROM = process.env.FROM;
if (!FROM) throw new Error('FROM=<project>/.lab/boards/<name>.json');
const NAME = path.basename(FROM, '.json');
const ENTRY = process.env.ENTRY || LAB;
const HASH = process.env.HASH || '';
const MBPS = Number(process.env.MBPS || 10);
const RTT = Number(process.env.RTT || 40);
const REPS = Number(process.env.REPS || 2);
const SIZE = { width: 1440, height: 900 };

const DIR = tmp('labit-boardload-');
const PORT = claimPort(12600, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const to = path.join(DIR, '.lab', 'boards');
fs.mkdirSync(to, { recursive: true });
fs.cpSync(FROM, path.join(to, `${NAME}.json`));
fs.cpSync(FROM.replace(/\.json$/, ''), path.join(to, NAME), { recursive: true });

// Every frame in the board's view drawn with a picture (its preview or the picture itself), and how long that took.
const SHOWN = `(async () => {
  const t0 = performance.now();
  while (!window.__labBoard) await new Promise((r) => setTimeout(r, 20));
  const b = await (await fetch('/_lab/api/board?name=${NAME}')).json();
  const at = Object.fromEntries(b.frames.map((f) => [f.id, f]));
  for (;;) {
    const cam = window.__labBoard.camera();
    const box = document.querySelector('[data-lab-board-view]')?.shadowRoot?.querySelector('#lab-board')?.getBoundingClientRect();
    const d = window.__labBoard.drawn();
    if (box && d.frames.length) {
      const inView = d.frames.filter((f) => { const g = at[f.id]; if (!g) return false; const [l, t] = [(g.x + cam.x) * cam.z, (g.y + cam.y) * cam.z]; return l < box.width && t < box.height && l + g.w * cam.z > 0 && t + f.fh * cam.z > 0; });
      if (inView.length && inView.every((f) => f.w > 0)) return { at: performance.now() - t0, inView: inView.length };
    }
    if (performance.now() - t0 > 60000) return { at: NaN, inView: 0 };
    await new Promise((r) => requestAnimationFrame(r));
  }
})()`;

const runs = [];
const server = spawn(process.execPath, [ENTRY, '--new', '--no-open', '--port', String(PORT)], { cwd: DIR, env: labEnv() });
try {
  await labUp(B);
  const browser = await pw.chromium.launch();
  try {
    // The previews made once (the lab makes them the first time they're asked), so each run measures loading, not making.
    const warm = await browser.newPage();
    await warm.goto(`${B}/_lab/board/${NAME}${HASH}`);
    await sleep(15000);
    await warm.close();
    for (let rep = 0; rep < REPS; rep++) {
      const ctx = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 2 });
      await ctx.addInitScript(() => { try { localStorage.setItem('lab-on', '0'); } catch {} });
      const p = await ctx.newPage();
      const cdp = await ctx.newCDPSession(p);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: RTT, downloadThroughput: (MBPS * 1e6) / 8, uploadThroughput: (MBPS * 1e6) / 8 });
      // (Playwright's requests: the board's worker fetches the pictures, and a page's DevTools session doesn't see those.)
      const got = [];
      let bytes = 0;
      p.on('requestfinished', async (r) => {
        if (!r.url().includes(`/_lab/board/${NAME}/`)) return;
        const res = await r.response();
        got.push({ url: r.url(), status: res?.status() || 0 });
        bytes += (await r.sizes().catch(() => null))?.responseBodySize || 0;
      });
      await p.goto(`${B}/_lab/board/${NAME}${HASH}`, { waitUntil: 'commit' });
      const s = await p.evaluate(SHOWN);
      const first = { shown: s.at, inView: s.inView, asked: got.filter((g) => !g.url.includes('video')).length, video: got.filter((g) => g.url.includes('video')).length, mb: bytes / 1048576 };
      await sleep(4000);
      // Opened again: what it asks the lab for again (a 304 is still a round trip each).
      got.length = 0;
      bytes = 0;
      await p.goto('about:blank');
      await p.goto(`${B}/_lab/board/${NAME}${HASH}`, { waitUntil: 'commit' });
      const s2 = await p.evaluate(SHOWN);
      await sleep(1000);
      runs.push({ ...first, again: s2.at, againAsked: got.filter((g) => !g.url.includes('video')).length, again304: got.filter((g) => g.status === 304).length });
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await stopLab(server);
}
const mid = (k) => runs.map((r) => r[k]).sort((a, b) => a - b)[Math.floor((runs.length - 1) / 2)];
const f = (n) => (Number.isNaN(n) ? '-' : n.toFixed(n < 10 ? 1 : 0));
console.log(`${NAME} ${HASH || 'fitted'} · ${MBPS} Mbps, ${RTT} ms · ${path.dirname(ENTRY)} · ${REPS} runs (median)`);
console.log(`in view drawn ${f(mid('shown'))} ms (${mid('inView')} frames) · pictures asked by then ${mid('asked')}, videos ${mid('video')} · ${f(mid('mb'))} MB`);
console.log(`opened again: drawn ${f(mid('again'))} ms · pictures asked again ${mid('againAsked')} (304: ${mid('again304')})`);
