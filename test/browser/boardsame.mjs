// The same component (lib/same.ts): an area pinned on one board frame is looked for on the board's other pictures, in the
// lab's screenshot browser on its GPU; the copies are kept on the pin, said in the agent's text, and outlined faintly on
// their frames while the pin is pointed at or open. A different button on the same page is no copy. Where the lab's
// Chrome has no GPU WebGPU (CI's Linux), nothing is found and nothing may be said or drawn. Not part of `npm test`; CI
// runs it in the `browser` job.
// Run: node test/browser/boardsame.mjs (needs playwright, and Chrome for the screenshots).
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(12600, 30);
const B = `http://localhost:${PORT}`;
// The "Buy" button at a place of its own on each page; page c also has a green "Sell" button of the same size.
const btn = (top, left, bg, words) => `<button style="position:absolute;top:${top}px;left:${left}px;width:220px;height:56px;border:0;border-radius:12px;background:${bg};color:#fff;font:600 22px system-ui">${words}</button>`;
const page = (title, ...rest) => `<!doctype html><meta charset="utf-8"><title>${title}</title><style>body{margin:0;background:#fff;font:16px system-ui}</style><h1 style="margin:0;padding:24px">${title}</h1>${rest.join('')}<div style="height:700px"></div>`;
const L = freshLab('labit-boardsame-', (dir) => {
  fs.writeFileSync(path.join(dir, 'a.html'), page('Alpha', btn(200, 40, 'rgb(30,90,220)', 'Buy')));
  fs.writeFileSync(path.join(dir, 'b.html'), page('Beta', btn(420, 120, 'rgb(30,90,220)', 'Buy')));
  fs.writeFileSync(path.join(dir, 'c.html'), page('Gamma', btn(120, 60, 'rgb(40,150,80)', 'Sell'), btn(520, 20, 'rgb(30,90,220)', 'Buy')));
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B, env: () => labEnv({ LABIT_CHROME: undefined }) });
const j = { 'content-type': 'application/json', origin: B };
try {
  await L.up();
  await fetch(`${B}/_lab/api/board?name=same`, { method: 'PUT', headers: j, body: JSON.stringify({ v: 1, rev: 0, frames: [{ id: 'a', src: '/a', w: 400, h: 800, x: 0, y: 0 }, { id: 'b', src: '/b', w: 400, h: 800, x: 480, y: 0 }, { id: 'c', src: '/c', w: 400, h: 800, x: 960, y: 0 }] }) });
  // the pictures first (the board asks for them as it is read)
  let shot = false;
  for (let i = 0; i < 100 && !shot; i++) {
    shot = (await (await fetch(`${B}/_lab/api/board?name=same`)).json()).frames?.every((f) => f.shot);
    if (!shot) await sleep(200);
  }
  check('lab', 'the board\'s pages have their pictures', shot);
  // an area over page a's Buy button (40,200 220×56), as the board sends one
  const anchor = { kind: 'board', board: 'same', frame: 'a', fx: 36, fy: 196, fw: 400, fh: 800, zw: 228 / 400, zh: 64 / 800, docW: 228, docH: 64, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1200, height: 800 };
  const made = await (await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: j, body: JSON.stringify({ page: '/_board/same', name: 'tester', text: 'make it bigger', anchor }) })).json();
  const id = made.comment?.id;
  let c;
  for (let i = 0; i < 60 && !c?.same; i++) {
    await sleep(250);
    c = (await (await fetch(`${B}/_lab/api/comments?page=/_board/same`)).json()).comments?.find((x) => x.id === id);
  }
  const gpu = await (async () => {
    // does the lab's Chrome have a GPU? the same question the lab's own matcher asks, in a Chrome launched the same way
    const browser = await pw.chromium.launch(process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {});
    try {
      const p = await browser.newPage();
      await p.goto(`${B}/_lab/favicon.svg`);
      return await p.evaluate(async () => { const a = await navigator.gpu?.requestAdapter().catch(() => null); return Boolean(a && !a.info?.isFallbackAdapter); });
    } finally {
      await browser.close();
    }
  })();
  const text = await (await fetch(`${B}/_lab/api/comments?format=text&page=/_board/same`)).text();
  if (gpu) {
    const got = (c?.same || []).map(([f, x, y]) => `${f}@${x},${y}`).join(' ');
    check('lab', 'the Buy button is found on frames b and c, where they have it', c?.same?.length === 2 && c.same.some(([f, x, y]) => f === 'b' && Math.abs(x - 116) <= 6 && Math.abs(y - 416) <= 6) && c.same.some(([f, x, y]) => f === 'c' && Math.abs(x - 16) <= 6 && Math.abs(y - 516) <= 6), got);
    check('lab', 'the agent is told: same component, also on frames b, c', /^same component: also on frames b, c, fix them all \(2 found/m.test(text), text.split('\n').find((l) => l.startsWith('same')) || 'no line');
    // Pasted pictures (2x screenshots, 600 × 1000 shown 300 wide), a plain pin (a point, no area) on p's orange button: the
    // button's box is found around the point, and the button is found on q, at another place; q's purple one is no copy.
    const browser = await pw.chromium.launch();
    const pics = await (await browser.newPage()).evaluate(async () => {
      const draw = async (...btns) => {
        const c = new OffscreenCanvas(600, 1000);
        const x = c.getContext('2d');
        x.fillStyle = '#f4f4f4';
        x.fillRect(0, 0, 600, 1000);
        for (const [bx, by, bg] of btns) {
          x.fillStyle = bg;
          x.beginPath();
          x.roundRect(bx, by, 300, 80, 20);
          x.fill();
          x.fillStyle = '#fff';
          x.font = '600 36px sans-serif';
          x.fillText('Buy', bx + 120, by + 52);
        }
        const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
        let t = '';
        for (const v of b) t += String.fromCharCode(v);
        return btoa(t);
      };
      return [await draw([100, 200, 'rgb(240,120,30)']), await draw([60, 120, 'rgb(120,60,200)'], [200, 600, 'rgb(240,120,30)'])];
    });
    await browser.close();
    fs.mkdirSync(path.join(L.dir, '.lab/boards/pics'), { recursive: true });
    pics.forEach((b64, i) => fs.writeFileSync(path.join(L.dir, `.lab/boards/pics/${'pq'[i]}.png`), Buffer.from(b64, 'base64')));
    await fetch(`${B}/_lab/api/board?name=pics`, { method: 'PUT', headers: j, body: JSON.stringify({ v: 1, rev: 0, frames: [...'pq'].map((id, i) => ({ id, src: `/_lab/board/pics/${id}`, kind: 'image', file: `${id}.png`, iw: 600, ih: 1000, w: 300, h: 500, x: i * 380, y: 0 })) }) });
    const pt = { kind: 'board', board: 'pics', frame: 'p', fx: 140, fy: 112, file: 'p.png', nw: 600, nh: 1000, imgX: 0.15 + 0.3, imgY: 0.2 + 0.03, selector: '', x: 0, y: 0, docX: 0, docY: 0, width: 1200, height: 800 };
    const pid = (await (await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: j, body: JSON.stringify({ page: '/_board/pics', name: 'tester', text: 'rounder', anchor: pt }) })).json()).comment?.id;
    let pc;
    for (let i = 0; i < 60 && !pc?.same; i++) {
      await sleep(250);
      pc = (await (await fetch(`${B}/_lab/api/comments?page=/_board/pics`)).json()).comments?.find((x) => x.id === pid);
    }
    check('lab', 'a plain pin on a picture: its button is found on q (100,300 150×40 there), not the purple one', pc?.same?.length === 1 && pc.same[0][0] === 'q' && pc.same[0].slice(1).every((v, i) => Math.abs(v - [100, 300, 150, 40][i]) <= 4), JSON.stringify(pc?.same));
  } else {
    check('lab', 'no GPU here: nothing found, nothing said', !c?.same && !/^same component:/m.test(text), JSON.stringify(c?.same));
    console.log('(no GPU WebGPU in Chrome here: the board\'s outlines are not checked)');
  }
  let replied = 0;
  for (const eng of gpu ? engines() : []) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
      await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      await p.goto(`${B}/_lab/board/same`);
      await p.waitForFunction(() => window.__labBoard?.drawn()?.frames.every((f) => f.pic), null, { timeout: 15000 }).catch(() => {});
      await sleep(600);
      const outlines = () => p.evaluate(() => [...(document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelectorAll('#lab-board .f > .same')].map((d) => { const r = d.getBoundingClientRect(); return { f: d.parentElement.dataset.id, w: Math.round(r.width) }; }));
      check(eng, 'nothing outlined while the pin is closed and not pointed at', !(await outlines()).length);
      const pinAt = () => p.evaluate(() => { const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot?.querySelector('button.pin')?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; });
      let pin = await pinAt();
      await p.mouse.move(pin[0], pin[1]);
      await sleep(300);
      if (!replied) check(eng, 'a pin that doesn\'t ask to mark them: no outlines, pointed at or not', !(await outlines()).length);
      // the person asks for them, in a reply (once: the next engine finds it there)
      if (!replied++) await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: j, body: JSON.stringify({ page: '/_board/same', name: 'tester', text: 'and mark the same ones', parent: id }) });
      await sleep(600);
      await p.reload();
      await p.waitForFunction(() => window.__labBoard?.drawn()?.frames.every((f) => f.pic), null, { timeout: 15000 }).catch(() => {});
      await sleep(600);
      pin = await pinAt();
      await p.mouse.move(pin[0], pin[1]);
      await sleep(300);
      const hover = await outlines();
      check(eng, 'pointing at the pin outlines its copies on frames b and c', hover.length === 2 && hover.map((o) => o.f).sort().join() === 'b,c' && hover.every((o) => o.w > 20), JSON.stringify(hover));
      await p.mouse.move(5, 880);
      await sleep(300);
      check(eng, 'and they go as the pointer leaves', !(await outlines()).length);
      await p.mouse.click(pin[0], pin[1]);
      await sleep(900);
      check(eng, 'the pin open: its copies are outlined', (await outlines()).length === 2);
      await p.keyboard.press('Escape');
      await sleep(400);
      check(eng, 'closed again: none', !(await outlines()).length);
      check(eng, 'no page errors', !errors.length, errors.join(' | '));
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
