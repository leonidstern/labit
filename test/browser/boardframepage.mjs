// A frame's own page, served at /_lab/board/<board>/<id> (labit names it /_board/<board>/<id>): the corner button there goes to
// the board it is a frame of, never makes a new board for it ("the board couldn't be made"), whether it was zoomed into
// from its board or opened by its address. Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardframepage.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish, LAB } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(8780, 30);
const B = `http://localhost:${PORT}`;
const env = labEnv();
const page = (t) => `<!doctype html><meta charset="utf-8"><title>${t}</title><h1>${t}</h1><div style="height:1200px"></div>\n`;
const L = freshLab('labit-boardframepage-', (dir) => {
  fs.writeFileSync(path.join(dir, 'index.html'), page('Index'));
  fs.writeFileSync(path.join(dir, 'p0.html'), page('Page 0'));
  fs.writeFileSync(path.join(dir, 'idea.html'), page('An idea'));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT, view: 'board' }));
}, { base: B });
const until = async (f, ms = 8000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(150)) if (await f()) return true;
  return false;
};
const boards = async () => ((await (await fetch(`${B}/_lab/api/board`)).json()).boards || []).map((b) => b.name).sort();

try {
  for (const eng of engines('webkit,chromium')) {
    await L.up();
    await fetch(`${B}/_lab/api/board?name=note`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/index', frames: [{ id: 'f0', src: '/p0', w: 1280, h: 1500, x: 0, y: 0 }] }) });
    execFileSync(process.execPath, [LAB, 'board', 'add', 'note', 'idea.html', '--label', 'idea'], { cwd: L.dir, env, stdio: 'pipe' });
    const board = await (await fetch(`${B}/_lab/api/board?name=note`)).json();
    const own = (board.frames || []).find((f) => String(f.src || '').startsWith('/_lab/board/note/'));
    check(eng, "the board has a frame of its own file (/_lab/board/note/…)", Boolean(own), JSON.stringify((board.frames || []).map((f) => f.src)));
    const before = await boards();
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      const said = [];
      p.on('console', (m) => said.push(m.text()));
      await p.goto(B + own.src);
      await p.waitForFunction(() => document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('.zb'), null, { timeout: 10000 });
      await sleep(800);
      await p.evaluate(() => document.querySelector('[data-lab-comments]').shadowRoot.querySelector('.zb').click());
      const on = await until(async () => p.evaluate(() => window.__labBoard?.name === 'note' && Boolean(document.querySelector('[data-lab-board-view]'))));
      check(eng, 'the corner button on a frame\'s own page opens the board it is a frame of', on, await p.evaluate(() => `${location.pathname}${location.hash} board ${window.__labBoard?.name}`));
      const text = await p.evaluate(() => document.querySelector('[data-lab-comments]')?.shadowRoot?.textContent || '');
      check(eng, 'and makes no new board', JSON.stringify(await boards()) === JSON.stringify(before) && !/couldn.t be made/.test(text), `${before} → ${await boards()}`);
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
