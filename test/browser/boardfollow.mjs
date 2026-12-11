// Pins on a picture follow what they are on when the picture is replaced (lib/refind.ts; Leo, 11 Dec). Not part of
// `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardfollow.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//
// A list of rows drawn on a canvas, then again with a header put on top (all moves down), one row deleted (the rows under
// it move up), one row rewritten in place. In the page: a pin on a moved row moves with it, one on the
// rewritten row stays on it, one on the deleted row is gone, an area moves with its row. Then in a lab: board add
// --replaces moves the pins on the frame (the lab's own browser finds them), and the deleted one shows as lost.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish, LAB } from './harness.mjs';
import { refind } from '../../lib/refind.ts';

const pw = playwright();
const PORT = claimPort(9440, 30);
const B = `http://localhost:${PORT}`;
const env = labEnv();
const L = freshLab('labit-boardfollow-', (d) => {
  fs.writeFileSync(path.join(d, 'list.html'), '<!doctype html><meta charset="utf-8"><title>List</title><h1>List</h1>');
  fs.writeFileSync(path.join(d, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B, env: () => env });

// Rows 110 px tall, 40 apart, each an avatar and three bars of its own (seeded); a header 120 tall above them, or none.
const draw = async ([rows, header]) => {
  const c = new OffscreenCanvas(600, 1300);
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, 600, 1300);
  if (header) (x.fillStyle = '#234'), x.fillRect(20, 20, 560, 80), (x.fillStyle = '#fc4'), x.fillRect(40, 45, 200, 30);
  rows.forEach((r, i) => {
    let seed = r * 7919 + 13;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const y = (header ? 160 : 40) + i * 150;
    x.fillStyle = `hsl(${Math.floor(rnd() * 360)} 60% 45%)`;
    x.fillRect(30, y + 20, 70, 70);
    x.fillStyle = '#fff';
    x.fillRect(45 + rnd() * 30, y + 35 + rnd() * 30, 12, 12);
    // three lines of "words": letters of their own heights, a space between words
    for (let l = 0; l < 3; l++) {
      x.fillStyle = l ? '#777' : '#111';
      const end = 250 + rnd() * 320;
      for (let lx = 130; lx < end; lx += rnd() < 0.2 ? 12 : 9) {
        const h = (l ? 8 : 12) + rnd() * 8;
        x.fillRect(lx, y + 15 + l * 32 + (l ? 16 : 22) - h, 7, h);
      }
    }
  });
  const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
};
const OLD = [[0, 1, 2, 3, 4, 5, 6, 7], false];
const NEW = [[0, 1, 3, 4, 105, 6, 7], true]; // (2 deleted; 105: row 5 rewritten)
// Pins (in the picture before) and where each should be after: [name, spot, expected point or null (gone)]
const CASES = [
  ['a pin on a moved row moves with it', [300, 245], [300, 365]],
  ['a pin on the deleted row is gone', [300, 395], null],
  ['a pin on the rewritten row stays on it', [300, 845], [300, 815]],
  ['a pin on an avatar under the deleted row moves up with it', [65, 995], [65, 965]],
  ['an area on a moved row moves with it', [130, 205, 300, 60], [130, 325]],
];
const near = (got, want) => (want ? Array.isArray(got) && Math.hypot(got[0] - want[0], got[1] - want[1]) <= 6 : got === null);

try {
  for (const eng of engines()) {
    await L.up();
    const browser = await pw[eng].launch();
    try {
      const p = await browser.newPage();
      p.on('pageerror', (e) => console.log('pageerror', e.message));
      const [was, now] = [await p.evaluate(draw, OLD), await p.evaluate(draw, NEW)];
      const t = Date.now();
      const got = await p.evaluate(`(${String(refind)})(${JSON.stringify(was)}, ${JSON.stringify(now)}, ${JSON.stringify(CASES.map((c) => c[1]))})`);
      const ms = Date.now() - t;
      CASES.forEach(([name, , want], i) => check(eng, `page: ${name}`, near(got[i], want), `${JSON.stringify(got[i])}, ${ms} ms all`));

      // In a lab: a frame of the picture, the pins on it, the picture replaced.
      const dir = L.dir;
      fs.mkdirSync(path.join(dir, '.lab/boards/rows'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.lab/boards/rows/a.png'), Buffer.from(was, 'base64'));
      fs.writeFileSync(path.join(dir, 'new.png'), Buffer.from(now, 'base64'));
      await fetch(`${B}/_lab/api/board?name=rows`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, of: '/list', frames: [{ id: 'a', src: '/_lab/board/rows/a', kind: 'image', file: 'a.png', iw: 600, ih: 1300, w: 300, h: 650, x: 0, y: 0 }] }) });
      const ids = [];
      for (const [name, s] of CASES) {
        const area = s[2] ? { zw: s[2] / 600, zh: s[3] / 1300, imgX2: (s[0] + s[2]) / 600, imgY2: (s[1] + s[3]) / 1300, docW: s[2] / 2, docH: s[3] / 2 } : {};
        const anchor = { kind: 'board', board: 'rows', frame: 'a', fx: s[0] / 2, fy: s[1] / 2, file: 'a.png', nw: 600, nh: 1300, imgX: s[0] / 600, imgY: s[1] / 1300, ...area, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1000 };
        const r = await (await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/list', name: 'tester', text: name, anchor }) })).json();
        ids.push(r.comment?.id);
      }
      execFileSync(process.execPath, [LAB, 'board', 'add', 'rows', 'new.png', '--replaces', 'a'], { cwd: dir, env, stdio: 'pipe' });
      const pins = async () => (await (await fetch(`${B}/_lab/api/comments?page=/list`)).json()).comments || [];
      let after = [];
      for (let t = 0; t < 100; t++) {
        after = (await pins()).filter((c) => ids.includes(c.id));
        if (after.some((c) => c.anchor.gone)) break;
        await sleep(200);
      }
      CASES.forEach(([name, , want], i) => {
        const a = after.find((c) => c.id === ids[i])?.anchor;
        const at = a && !a.gone ? [Math.round(a.imgX * 600), Math.round(a.imgY * 1300)] : null;
        check(eng, `lab: ${name}`, near(at, want), JSON.stringify(a && { imgX: a.imgX, imgY: a.imgY, fx: a.fx, fy: a.fy, gone: a.gone }));
      });
      const area = after.find((c) => c.id === ids[4])?.anchor;
      check(eng, 'lab: the area keeps its size', area && Math.abs((area.imgY2 - area.imgY) * 1300 - 60) <= 2, JSON.stringify(area && [area.imgY, area.imgY2]));

      // The board draws the deleted one's pin as lost, the others where they are.
      await p.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      await p.goto(`${B}/list#board=rows`);
      await p.waitForFunction(() => window.__labBoard?.drawn?.().shown, null, { timeout: 10000 }).catch(() => {});
      const moved = await p.evaluate((as) => as.map((a) => Boolean(a && window.__labBoard?.spot(a).moved)), after.map((c) => c.anchor));
      check(eng, 'board: only the deleted row\'s pin is lost', moved.join() === CASES.map((c) => !c[2]).join(), moved.join());
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
}
finish();
