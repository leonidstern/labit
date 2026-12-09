// A board's pictures have previews (lib/images.mjs previewWidth): a board zoomed out fetches them, not the whole pictures
// (a shared board of 369 phone screenshots fetched 39 MB at an overview on a phone), and zoomed in it swaps to the
// picture itself, the preview drawn till that is there. The lab makes them with its screenshot browser, and sends the
// picture itself where it can't.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { LAB, claimPort, tmp, rm, spawnLab, up } from './harness.mjs';
import { imageInfo, previewWidth } from '../lib/images.mjs';
import { shooter } from '../lib/shots.ts';
import { pictures } from '../src/board/pictures.ts';
import { png } from './pictures.mjs';

test('previewWidth: 320 on the long side, never under 160 wide, none for a picture small already', () => {
  assert.equal(previewWidth(2880, 1800), 320);
  assert.equal(previewWidth(1206, 2622), 160, 'a phone screenshot');
  assert.equal(previewWidth(1440, 20000), 160, 'a long page');
  assert.equal(previewWidth(200, 100), 0, 'small already');
  assert.equal(previewWidth(0, 0), 0);
});

test('a zoomed-out board fetches previews, not the pictures; zoomed in it swaps to the picture, the preview drawn till then', async () => {
  const asked = [];
  let hold = null; // the next picture's decode, held till the test lets it go
  const was = { fetch: globalThis.fetch, cib: globalThis.createImageBitmap, dpr: globalThis.devicePixelRatio };
  globalThis.devicePixelRatio = 3; // a phone
  globalThis.fetch = async (url) => (asked.push(String(url)), new Response(new Blob([new Uint8Array(4)])));
  globalThis.createImageBitmap = async (_blob, o) => {
    if (hold) await hold.wait;
    return { width: o?.resizeWidth || 1206, height: 100, close() {} };
  };
  try {
    const ctx = { cam: { x: 0, y: 0, z: 0.03 }, gl: { max: 8192, texture: (bmp) => ({ w: bmp.width }), drop() {} }, signal: new AbortController().signal, paint() {} };
    const pics = pictures(ctx);
    const frame = (id) => ({ id, kind: 'image', src: `/_lab/board/b/${id}`, iw: 1206, ih: 2622, v: 7, w: 390, h: 848, x: 0, y: 0 });
    const cards = ['a', 'b', 'c'].map((id) => ({ s: frame(id), f: frame(id), near: id !== 'c' }));
    for (const c of cards) pics.pictureOf(c, true);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(asked.sort(), ['/_lab/board/b/a?preview&v=7', '/_lab/board/b/b?preview&v=7', '/_lab/board/b/c?preview&v=7'], 'near and far: previews only');
    assert.ok(cards.every((c) => c.tex?.w === 160 && c.from.includes('?preview')), 'each drawn from its preview');
    // Zoomed in on a: its frame is 1170 px on the screen now, more than the preview shows.
    asked.length = 0;
    let go;
    hold = { wait: new Promise((r) => (go = r)) };
    ctx.cam.z = 1;
    pics.pictureOf(cards[0], false);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(asked, ['/_lab/board/b/a?v=7'], 'the picture itself');
    assert.equal(cards[0].tex.w, 160, 'the preview stays drawn while the picture decodes');
    go();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(cards[0].tex.w, 1206, 'then the picture, as wide as it is (never over its own width)');
    assert.equal(cards[0].from, '/_lab/board/b/a?v=7');
  } finally {
    Object.assign(globalThis, { fetch: was.fetch, createImageBitmap: was.cib, devicePixelRatio: was.dpr });
  }
});

// The lab: ?preview on a picture's address. Its tests run with no browser (test/setup.mjs): the picture itself is sent.
const DIR = fs.realpathSync(tmp('boardpreview'));
const PORT = claimPort(6600, 90);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'pricing.html'), '<!doctype html><title>Pricing</title><h1>Pricing</h1>');
const lab = spawnLab(DIR, PORT);
after(() => {
  lab.kill();
  rm([DIR]);
});
const labit = (...args) => new Promise((resolve) => execFile(process.execPath, [LAB, 'board', ...args], { cwd: DIR, env: process.env }, (err, out, e) => resolve({ code: err ? err.code : 0, out: out + e })));

test('?preview with no browser to make one: the picture itself, not marked as a preview', async () => {
  await up(`${B}/_lab/pages`);
  fs.writeFileSync(path.join(DIR, 'shot.png'), png(1206, 2622));
  assert.equal((await labit('new', 'p', '--of', '/pricing')).code, 0);
  const added = await labit('add', 'p', 'shot.png');
  assert.equal(added.code, 0, added.out);
  const id = /Added (\w+)/.exec(added.out)[1];
  const full = await fetch(`${B}/_lab/board/p/${id}`);
  const small = await fetch(`${B}/_lab/board/p/${id}?preview`);
  assert.equal(small.status, 200);
  assert.equal(small.headers.get('x-lab-preview'), null);
  assert.deepEqual(Buffer.from(await small.arrayBuffer()), Buffer.from(await full.arrayBuffer()));
});

// The screenshot browser makes it, where there is one (Chrome on this computer).
const envChrome = process.env.LABIT_CHROME;
delete process.env.LABIT_CHROME;
const shots = shooter({ dir: tmp('boardpreview-shots'), url: () => '', done: () => {}, anchors: () => [] });
process.env.LABIT_CHROME = envChrome;
after(() => shots.close());

test('the screenshot browser draws a picture again as a small webp', { skip: !shots.can && 'no Chrome here' }, async () => {
  const file = path.join(DIR, 'big.png');
  fs.writeFileSync(file, png(1206, 2622));
  const [a, b] = await Promise.all([shots.preview(file, 160), shots.preview(file, 160)]);
  for (const out of [a, b]) {
    const info = imageInfo(out);
    assert.deepEqual([info.ext, info.w, info.h], ['webp', 160, 348]);
  }
  assert.equal(await shots.preview(path.join(DIR, 'nothing.png'), 160), null, 'no file: none');
});
