// Videos on a board: labit board add <board> clip.mp4 copies the video in beside a poster (ffmpeg, its middle frame or
// --poster-at), as a picture frame with a video; --sync groups them; the lab serves the video by its frame's address.
// Skipped where ffmpeg is missing (it makes the test clips too).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { LAB, claimPort, tmp, rm, spawnLab, up } from './harness.mjs';
import { check } from '../lib/board.ts';
import { videoExt } from '../lib/boardact.ts';

const ff = !spawnSync('ffmpeg', ['-version']).error;
const DIR = fs.realpathSync(tmp('boardvideo'));
const OUT = fs.realpathSync(tmp('boardvideo-out')); // a clip outside the lab's folder, by its absolute path
const PORT = claimPort(6400, 90);
const B = `http://localhost:${PORT}`;
// A clip: red for its first half second, then blue, 1 s, 160×320.
const clip = (file, ext = 'mp4') => spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=160x320:d=0.5:r=30', '-f', 'lavfi', '-i', 'color=c=blue:s=160x320:d=0.5:r=30', '-filter_complex', '[0][1]concat=n=2', ...(ext === 'webm' ? ['-c:v', 'libvpx-vp9'] : ['-pix_fmt', 'yuv420p']), file]);
if (ff) {
  clip(path.join(OUT, 'a.mp4'));
  clip(path.join(DIR, 'b.webm'), 'webm');
}
fs.writeFileSync(path.join(DIR, 'fake.mp4'), 'not a video');
// The clipboard: a stand-in for osascript that keeps the path it was given (the Mac's own clipboard is left alone).
const PASTED = path.join(OUT, 'pasted');
const OSA = path.join(OUT, 'osascript');
fs.writeFileSync(OSA, `#!/bin/sh\nfor a; do last="$a"; done\nprintf %s "$last" > ${JSON.stringify(PASTED)}\necho true\n`, { mode: 0o755 });
const lab = spawnLab(DIR, PORT, { env: { ...process.env, LABIT_OSASCRIPT: OSA } });
after(() => {
  lab.kill();
  rm([DIR, OUT]);
});
const labit = (...args) => new Promise((resolve) => execFile(process.execPath, [LAB, 'board', ...args], { cwd: DIR, env: process.env }, (err, out, e) => resolve({ code: err ? err.code : 0, out: out + e })));
const put = (name) => fetch(`${B}/_lab/api/board?name=${name}`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ frames: [] }) });
const board = async (name) => (await fetch(`${B}/_lab/api/board?name=${name}`)).json();

test('videoExt: mp4 and webm by their bytes; a heic or avif picture is no video', () => {
  const ftyp = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from(`ftyp${brand}`), Buffer.alloc(8)]);
  assert.equal(videoExt(ftyp('isom')), 'mp4');
  assert.equal(videoExt(ftyp('qt  ')), 'mp4');
  assert.equal(videoExt(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0])), 'webm');
  for (const b of ['heic', 'avif', 'mif1']) assert.equal(videoExt(ftyp(b)), '', b);
  assert.equal(videoExt(Buffer.from('not a video at all')), '');
});

test('check: a video frame keeps its video and sync group; a video of another frame or a bad name is dropped', () => {
  const f = { id: 'a', src: '/_lab/board/v/a', kind: 'image', file: 'a.jpg', iw: 10, ih: 20, w: 400, h: 800 };
  const ok = check({ frames: [{ ...f, video: 'a.mp4', sync: 'm1' }] }, 'v');
  assert.deepEqual([ok.frames[0].video, ok.frames[0].sync], ['a.mp4', 'm1']);
  assert.equal(check({ frames: [{ ...f, video: 'b.mp4' }] }, 'v').frames[0].video, undefined);
  assert.equal(check({ frames: [{ ...f, video: 'a.mov' }] }, 'v').frames[0].video, undefined);
  assert.equal(check({ frames: [{ ...f, video: 'a.mp4', sync: 'Bad Group' }] }, 'v').frames[0].sync, undefined);
  assert.equal(check({ frames: [{ ...f, video: 'a.mp4' }] }, 'v').frames[0].sync, undefined, 'no group: none');
});

test('board add: a video becomes a frame with its poster, synced, served by range', { skip: !ff && 'no ffmpeg' }, async () => {
  await up(`${B}/_lab/pages`);
  await put('motion');
  const a = await labit('add', 'motion', path.join(OUT, 'a.mp4'), '--label', 'before', '--sync', 'm1');
  assert.equal(a.code, 0, a.out);
  assert.match(a.out, /Added a \(video \.lab\/boards\/motion\/a\.mp4 \(poster a\.jpg, sync m1\)\)/);
  const w = await labit('add', 'motion', 'b.webm', '--sync', 'm1', '--poster-at', '0.1');
  assert.equal(w.code, 0, w.out);
  const got = await board('motion');
  const [fa, fb] = got.frames;
  assert.deepEqual([fa.kind, fa.file, fa.video, fa.sync, fa.iw, fa.ih, fa.label], ['image', 'a.jpg', 'a.mp4', 'm1', 160, 320, 'before']);
  assert.deepEqual([fb.video, fb.sync], ['b.webm', 'm1']);
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards/motion/a.mp4')) && fs.existsSync(path.join(DIR, '.lab/boards/motion/a.jpg')));
  // The poster is the middle (blue) by default, the time asked for (red, at 0.1 s) with --poster-at: its colour, from ffmpeg.
  const colour = (file) => [...spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'crop=2:2:80:160', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']).stdout];
  const [r1, , b1] = colour(path.join(DIR, '.lab/boards/motion/a.jpg'));
  const [r2, , b2] = colour(path.join(DIR, '.lab/boards/motion/b.jpg'));
  assert.ok(b1 > 200 && r1 < 60, `middle poster is blue: ${r1},${b1}`);
  assert.ok(r2 > 200 && b2 < 60, `--poster-at 0.1 is red: ${r2},${b2}`);
  // The poster at the frame's address, the video at ?video, in parts (a browser seeks with ranges).
  const poster = await fetch(`${B}${fa.src}`);
  assert.equal(poster.headers.get('content-type'), 'image/jpeg');
  const part = await fetch(`${B}${fa.src}?video`, { headers: { range: 'bytes=0-99' } });
  assert.deepEqual([part.status, part.headers.get('content-type'), (await part.arrayBuffer()).byteLength], [206, 'video/mp4', 100]);
  assert.equal((await fetch(`${B}${fb.src}?video`)).headers.get('content-type'), 'video/webm');
  // The agent reads it as a video.
  assert.match((await labit('list', 'motion')).out, /a {2}video \.lab\/boards\/motion\/a\.mp4/);
});

test('board add: a file named .mp4 that is no video is refused', async () => {
  await up(`${B}/_lab/pages`);
  await put('refuse');
  const r = await labit('add', 'refuse', 'fake.mp4');
  assert.notEqual(r.code, 0);
  assert.match(r.out, /a picture or a video/);
});

test('copy video: this Mac\'s clipboard gets the video file itself; an unknown frame is refused', { skip: !ff && 'no ffmpeg' }, async () => {
  await up(`${B}/_lab/pages`);
  await put('copy');
  assert.equal((await labit('add', 'copy', path.join(OUT, 'a.mp4'))).code, 0);
  const [f] = (await board('copy')).frames;
  const key = /data-admin="([^"]+)"/.exec(await (await fetch(`${B}/_lab/board/copy`)).text())[1]; // this computer's page key
  const copy = (src, k = key) => fetch(`${B}/_lab/api/copy-video`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'x-lab-admin': k }, body: JSON.stringify({ src }) });
  assert.equal((await copy(`${f.src}?video`, 'nope')).status, 403, 'without the page key');
  const r = await copy(`${f.src}?video`);
  if (process.platform !== 'darwin') return assert.equal(r.status, 501);
  assert.equal(r.status, 200, await r.clone().text());
  assert.equal(fs.readFileSync(PASTED, 'utf8'), path.join(DIR, '.lab/boards/copy/a.mp4'));
  assert.equal((await copy('/_lab/board/copy/nope')).status, 404);
  assert.equal((await copy('/_lab/board/motion/../copy/a')).status, 404);
  assert.equal((await fetch(`${B}/_lab/api/copy-video`, { method: 'POST', headers: { 'content-type': 'text/plain', origin: B }, body: '{}' })).status, 403);
});
