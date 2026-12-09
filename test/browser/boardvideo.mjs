// Videos on a board (board/videos.ts): a video frame plays on the canvas in place of its poster, with WebGPU where the engine
// has it and in 2D (?gpu=2d); a sync group plays in step; off the screen or too small it shows its poster; with reduced motion
// only a tap plays it; a pin on it is on its picture, as on a picture frame, and keeps the moment it was put on: opening it
// holds that video and its sync group on that frame, paused as a page's video is (P plays it again). Its right-click
// menu is a page video's: pause, play, speed, comment at its moment. Not part of `npm test`.
// Run: node test/browser/boardvideo.mjs (needs playwright and ffmpeg).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { claimPort } from './port.mjs';
import { playwright, engines, freshLab, labEnv, sleep, check, finish, withAlt, LAB } from './harness.mjs';

const pw = playwright();
if (spawnSync('ffmpeg', ['-version']).error) {
  console.log('ffmpeg is not installed: skipped');
  process.exit(0);
}
const PORT = claimPort(8860, 30);
const B = `http://localhost:${PORT}`;
// A clip: red then blue, each half its length, 640×1280 at 30 fps (h264: what both engines play), a 2x picture: a 320×640 frame.
const clip = (file, d) => spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=red:s=640x1280:d=${d / 2}:r=30`, '-f', 'lavfi', '-i', `color=c=blue:s=640x1280:d=${d / 2}:r=30`, '-filter_complex', '[0][1]concat=n=2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', file]);
const L = freshLab('labit-boardvideo-', (dir) => {
  clip(path.join(dir, 'long.mp4'), 2);
  clip(path.join(dir, 'short.mp4'), 1.2);
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B, env: () => labEnv({ LABIT_CHROME: undefined }) });
const add = (...args) => spawnSync(process.execPath, [LAB, 'board', 'add', 'vid', ...args], { cwd: L.dir, env: labEnv(), encoding: 'utf8' });
const drawn = (p) => p.evaluate(() => window.__labBoard?.drawn());
const vids = async (p) => Object.fromEntries((await drawn(p))?.frames.filter((f) => 'video' in f).map((f) => [f.id, f.video]) || []);
try {
  for (const eng of engines()) {
    await L.up();
    await fetch(`${B}/_lab/api/board?name=vid`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ frames: [] }) });
    for (const [f, sync] of [['long.mp4', 'm1'], ['short.mp4', 'm1'], ['long.mp4', '']]) {
      const r = add(f, ...(sync ? ['--sync', sync] : []));
      if (r.status) console.log(r.stdout, r.stderr);
    }
    const browser = await pw[eng].launch(eng === 'chromium' ? { args: ['--enable-unsafe-webgpu', '--autoplay-policy=no-user-gesture-required'], ...(process.platform === 'darwin' && fs.existsSync('/Applications/Google Chrome.app') && { channel: 'chrome' }) } : {});
    try {
      for (const gpu of ['', '2d']) {
        const as = `${eng}${gpu ? ' 2d' : ''}`;
        const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
        await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
        const p = await ctx.newPage();
        const errors = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.goto(`${B}/_lab/board/vid${gpu ? '?gpu=2d' : ''}`);
        let v;
        for (let i = 0; i < 80; i++) {
          v = await vids(p);
          if (Object.values(v).every((x) => x?.playing && x.drawn)) break;
          await sleep(150);
        }
        const kind = (await drawn(p))?.gpu;
        const has = await p.evaluate(async () => (await navigator.gpu?.requestAdapter().catch(() => null))?.info?.architecture ?? null);
        check(as, `drawn with ${kind}`, gpu ? kind === '2d' : kind === (has && has !== 'swiftshader' ? 'webgpu' : kind), `WebGPU here: ${has ?? 'none'}`);
        check(as, 'every video on the screen plays and is drawn', Object.keys(v).length === 3 && Object.values(v).every((x) => x?.playing && x.drawn), JSON.stringify(v));
        // the canvas shows the video: its colour at a frame's middle changes from red to blue as it plays
        const colourAt = async (id) => {
          const shot = await p.screenshot();
          return p.evaluate(async ([b64, id]) => {
            const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
            const c = new OffscreenCanvas(img.width, img.height);
            const x = c.getContext('2d');
            x.drawImage(img, 0, 0);
            const k = img.width / innerWidth;
            const r = (document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelector(`#lab-board .f[data-id="${id}"]`).getBoundingClientRect();
            return [...x.getImageData(Math.round((r.x + r.width / 2) * k), Math.round((r.y + r.height / 2) * k), 1, 1).data].slice(0, 3);
          }, [shot.toString('base64'), id]);
        };
        const seen = new Set();
        for (let i = 0; i < 30 && seen.size < 2; i++) {
          const [r, , bl] = await colourAt('c');
          if (r > 180 && bl < 80) seen.add('red');
          if (bl > 180 && r < 80) seen.add('blue');
          await sleep(100);
        }
        check(as, 'the canvas draws the video\'s frames (red, then blue)', seen.size === 2, [...seen].join());
        // a sync group in step: both at the same time (the short one waits on its end while the long one finishes)
        let worst = 0;
        for (let i = 0; i < 12; i++) {
          const g = await vids(p);
          if (g.a.t < 1.1 && g.b.t < 1.1) worst = Math.max(worst, Math.abs(g.a.t - g.b.t));
          await sleep(120);
        }
        check(as, 'a sync group plays in step', worst < 0.1, `worst ${worst.toFixed(3)} s`);
        // the group starts again together when its longest ends
        let wrapped = null;
        for (let i = 0; i < 40 && !wrapped; i++) {
          const g = await vids(p);
          if (g.a.t < 0.3 && g.a.playing) wrapped = g;
          await sleep(50);
        }
        check(as, 'the group loops together', wrapped && Math.abs(wrapped.a.t - wrapped.b.t) < 0.15 && wrapped.b.playing, JSON.stringify(wrapped));
        // a pin on a video frame is on its picture, as on a picture frame
        const pin = await p.evaluate(() => { const r = (document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelector('#lab-board .f[data-id="a"]').getBoundingClientRect(); return window.__labBoard.anchor(r.x + r.width / 4, r.y + r.height / 2, true); });
        check(as, 'a pin on a video frame holds to its picture', pin.frame === 'a' && pin.file === 'a.jpg' && Math.abs(pin.imgX - 0.25) < 0.05 && Math.abs(pin.imgY - 0.5) < 0.05, JSON.stringify(pin));
        // a pin put on a playing video keeps its moment; opening it holds the video (and its sync group) on that frame
        const ra = await p.evaluate(() => { const r = (document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelector('#lab-board .f[data-id="a"]').getBoundingClientRect(); return [r.x + r.width / 4, r.y + r.height / 4]; });
        await withAlt(p, () => p.mouse.click(ra[0], ra[1]));
        await p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('textarea')), null, { timeout: 4000 }).catch(() => {});
        await p.locator('textarea').first().focus().catch(() => {});
        await p.keyboard.type(`moment ${as}`);
        await p.keyboard.press('Enter');
        let saved;
        for (let i = 0; i < 30 && !saved; i++) { await sleep(150); saved = (await (await fetch(`${B}/_lab/api/comments?page=/_board/vid`)).json()).comments?.find((x) => x.text === `moment ${as}`); }
        const m = saved?.anchor?.moment;
        check(as, 'a pin on a playing video keeps its moment (video, its frame, the second)', m?.kind === 'video' && m.frame === 'a' && m.at >= 0 && m.at <= 2 && m.of === 2 && m.playing === true, JSON.stringify(saved?.anchor));
        await sleep(700); // (the videos play on past it)
        await p.evaluate((id) => { for (const n of document.querySelectorAll('*')) for (const pin of n.shadowRoot?.querySelectorAll('.pin:not(.draft)') || []) if (pin.dataset.id === id || pin.closest('[data-id]')?.dataset.id === id) return pin.click(); [...document.querySelectorAll('*')].flatMap((n) => [...(n.shadowRoot?.querySelectorAll('.pin:not(.draft)') || [])]).at(-1)?.click(); }, saved?.id);
        let st;
        for (let i = 0; i < 30; i++) {
          st = await vids(p);
          if (m && st.a && !st.a.playing && Math.abs(st.a.t - m.at) < 0.05) break;
          await sleep(100);
        }
        await sleep(500);
        st = await vids(p);
        check(as, 'opening it holds the video on that frame', m && st.a && !st.a.playing && Math.abs(st.a.t - m.at) < 0.05 && st.a.drawn, JSON.stringify([m?.at, st.a]));
        check(as, 'and the rest of its sync group with it (a shorter one on its last frame)', m && st.b && !st.b.playing && Math.abs(st.b.t - Math.min(m.at, 1.19)) < 0.06, JSON.stringify([m?.at, st.b]));
        check(as, 'a video not in the group plays on', st.c?.playing, JSON.stringify(st.c));
        await p.keyboard.press('Escape');
        await p.keyboard.press('Escape');
        await sleep(500);
        const still = await vids(p);
        check(as, 'closed, it stays paused, as a page\'s video does', !still.a?.playing && !still.b?.playing, JSON.stringify(still));
        await p.mouse.move(5, 5);
        await p.keyboard.press('p');
        let back;
        for (let i = 0; i < 30; i++) {
          back = await vids(p);
          if (back.a?.playing && back.b?.playing) break;
          await sleep(100);
        }
        check(as, 'P plays it again, its sync group with it', back.a?.playing && back.b?.playing, JSON.stringify(back));
        // its right-click menu: a page video's (its moment, pause, speed, comment at that moment)
        const R = '[...document.querySelectorAll("*")].find((n) => n.shadowRoot?.querySelector(".scrim"))?.shadowRoot';
        const menu = () => p.evaluate(`(() => { const m = ${R}?.querySelector('.motion-menu'); return m && !m.hidden ? { head: m.querySelector('.lab-head')?.textContent, rows: [...m.querySelectorAll('button')].map((b) => b.firstChild?.textContent?.trim()) } : null; })()`);
        const pickRow = (re) => p.evaluate(`[...${R}.querySelectorAll('.motion-menu button')].find((b) => ${re}.test(b.textContent))?.click()`);
        // (each run's own spots: a pin "comment at" left sits where its menu was opened, and a right-click on a pin is the pin's menu)
        const [rc, rc2] = await p.evaluate((k) => { const r = (document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelector('#lab-board .f[data-id="c"]').getBoundingClientRect(); return [[r.x + r.width * k, r.y + r.height / 3], [r.x + r.width * k, r.y + r.height * 2 / 3]]; }, gpu ? 0.7 : 0.3);
        await p.mouse.click(rc[0], rc[1], { button: 'right' });
        let mn;
        for (let i = 0; i < 20 && !mn; i++) { await sleep(100); mn = await menu(); }
        check(as, 'a right-click on a board video opens its motion menu', /^at video 0:0\d\.\d of 0:02$|^video 0:0\d\.\d of 0:02$/.test(mn?.head || '') && mn.rows.includes('pause') && mn.rows.some((r) => /^comment at/.test(r)), JSON.stringify(mn));
        await pickRow('/^pause/');
        await sleep(300);
        const pc = (await vids(p)).c;
        check(as, 'its pause pauses that video only', pc && !pc.playing && (await vids(p)).a?.playing, JSON.stringify(await vids(p)));
        await p.mouse.click(rc[0], rc[1], { button: 'right' });
        await sleep(300);
        await pickRow('/^½/');
        await sleep(200);
        const rate = await p.evaluate(() => window.__labBoard.videos().map((v) => v.playbackRate));
        check(as, 'its speed slows that video', rate.filter((r) => r === 0.5).length === 1, JSON.stringify(rate));
        await pickRow('/^comment at/');
        let draft;
        for (let i = 0; i < 20; i++) { await sleep(100); draft = await p.evaluate(`Boolean(${R}?.querySelector('textarea'))`); if (draft) break; }
        await p.keyboard.type(`menu ${as}`);
        await p.keyboard.press('Enter');
        let fromMenu;
        for (let i = 0; i < 30 && !fromMenu; i++) { await sleep(150); fromMenu = (await (await fetch(`${B}/_lab/api/comments?page=/_board/vid`)).json()).comments?.find((x) => x.text === `menu ${as}`); }
        check(as, '"comment at" pins its moment on that frame', fromMenu?.anchor?.moment?.frame === 'c' && Math.abs(fromMenu.anchor.moment.at - pc.t) < 0.06 && fromMenu.anchor.frame === 'c', JSON.stringify(fromMenu?.anchor));
        await p.keyboard.press('Escape');
        await p.mouse.click(rc2[0], rc2[1], { button: 'right' });
        await sleep(300);
        await pickRow('/^1$/');
        await pickRow('/^play$/');
        await sleep(300);
        check(as, 'its play plays it again', (await vids(p)).c?.playing, JSON.stringify(await vids(p)));
        // held by the board itself (the API the widget calls): a video stopped at the second asked
        await p.evaluate(() => window.__labBoard.hold('c', 1.5));
        await sleep(400);
        const hc = (await vids(p)).c;
        check(as, 'held by the board itself (hold): stopped at the second asked, and drawn', hc && !hc.playing && Math.abs(hc.t - 1.5) < 0.05 && hc.drawn, JSON.stringify(hc));
        await p.evaluate(() => window.__labBoard.videos().forEach((v) => v.play()));
        // off the screen: stopped and let go of; so small it is a dot: the poster
        await p.mouse.move(600, 400);
        await p.keyboard.down('Control');
        for (let i = 0; i < 60; i++) await p.mouse.wheel(0, 20);
        await p.keyboard.up('Control');
        await sleep(600);
        const far = await p.evaluate(() => ({ z: __labBoard.camera().z, v: __labBoard.drawn().frames.map((f) => f.video) }));
        check(as, 'zoomed out under 80 px a frame: posters, no video', far.v.every((x) => x === null), JSON.stringify(far));
        await p.goto(`${B}/_lab/board/vid${gpu ? '?gpu=2d' : ''}#-5000,0,1`);
        await sleep(1500);
        const off = await vids(p);
        check(as, 'off the screen: no video plays', Object.values(off).every((x) => x === null), JSON.stringify(off));
        check(as, 'no page errors', !errors.length, errors.join(' | '));
        await ctx.close();
      }
      // reduced motion: posters, a tap plays one
      const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, reducedMotion: 'reduce' });
      const p = await ctx.newPage();
      await p.goto(`${B}/_lab/board/vid`);
      await sleep(2000);
      const none = await vids(p);
      check(eng, 'reduced motion: no video plays by itself', Object.values(none).every((x) => x === null), JSON.stringify(none));
      const r = await p.evaluate(() => { const r = (document.querySelector('[data-lab-board-view]')?.shadowRoot || document).querySelector('#lab-board .f[data-id="c"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      await p.mouse.click(r[0], r[1]);
      await sleep(1500);
      const one = await vids(p);
      check(eng, 'reduced motion: a tap plays that one', one.c?.playing && one.a === null, JSON.stringify(one));
      await ctx.close();
      // A phone (393 wide, touch): the board's rows kept (a, b in one, c under them), each named, a sync group playing whole;
      // a swipe goes along a row and to the row below; a pin on a frame is on the same spot of its picture.
      const cur = await (await fetch(`${B}/_lab/api/board?name=vid`)).json();
      await fetch(`${B}/_lab/api/board?name=vid`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ ...cur, rows: ['Pair'], frames: cur.frames.map((f) => ({ ...f, x: { a: 0, b: 400, c: 0 }[f.id], y: f.id === 'c' ? 1000 : 0, auto: false })) }) });
      const ph = await browser.newContext({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: eng === 'chromium' });
      const q = await ph.newPage();
      await q.goto(`${B}/_lab/board/vid`);
      await q.waitForFunction(() => window.__labBoard?.drawn()?.shown, null, { timeout: 15000 });
      await sleep(2000);
      const rows = await q.evaluate(() => window.__labBoard.rows());
      check(`${eng} phone`, 'the rows are kept: a and b side by side, c under them; named by the board, else by their labels', JSON.stringify(rows?.map((r) => r.ids)) === '[["a","b"],["c"]]' && rows[0].name === 'Pair', JSON.stringify(rows));
      const boxes = await q.evaluate(() => Object.fromEntries(['a', 'b', 'c'].map((id) => { const s = window.__labBoard.box(id).style; return [id, [parseFloat(s.left), parseFloat(s.top)]]; })));
      check(`${eng} phone`, 'laid out in rows', boxes.a[1] === boxes.b[1] && boxes.b[0] > boxes.a[0] && boxes.c[1] > boxes.a[1] && boxes.c[0] === boxes.a[0], JSON.stringify(boxes));
      let pv;
      for (let i = 0; i < 40; i++) {
        pv = await vids(q);
        if (Object.values(pv).every((x) => x?.playing)) break;
        await sleep(150);
      }
      check(`${eng} phone`, 'all three play (a sync group of two and one, under the cap of 4)', Object.values(pv).every((x) => x?.playing), JSON.stringify(pv));
      const seq = await q.evaluate(() => {
        const L = window.__labBoard;
        L.key({ key: 'Tab', code: 'Tab', shiftKey: false, metaKey: false, ctrlKey: false, altKey: false });
        const out = [L.selected()];
        for (const [dx, dy] of [[1, 0], [1, 0], [0, 1], [0, 1], [0, -1], [-1, 0]]) out.push((L.swipe(dx, dy), L.selected()));
        return out;
      });
      check(`${eng} phone`, 'swipes: along the row (stopping at its end), to the row below and back', seq.join() === 'a,b,b,c,c,a,a', seq.join());
      await q.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); // (the world's boxes follow the camera in the next frame)
      await sleep(300);
      const pin = await q.evaluate(() => { const r = window.__labBoard.box('a').getBoundingClientRect(); const a = window.__labBoard.anchor(r.x + r.width / 4, r.y + r.height / 2, true); const s = window.__labBoard.spot(a); return { a, back: [s.left - scrollX - r.x, s.top - scrollY - r.y, r.width, r.height] }; });
      check(`${eng} phone`, 'a pin on a frame is on the same spot of its picture, and drawn back there', Math.abs(pin.a.imgX - 0.25) < 0.02 && Math.abs(pin.a.imgY - 0.5) < 0.02 && Math.abs(pin.back[0] - pin.back[2] / 4) < 2 && Math.abs(pin.back[1] - pin.back[3] / 2) < 2, JSON.stringify(pin));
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
