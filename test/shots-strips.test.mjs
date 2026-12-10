// A long page's sharp strips (lib/shots.ts Tiles) are taken when a board first asks for one, not with every shot: most frames
// are never shown big, and the strips were 42% of a shot's time.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { tmp, rm } from './harness.mjs';
import { shooter } from '../lib/shots.ts';

const was = process.env.LABIT_CHROME;
delete process.env.LABIT_CHROME; // (test/setup.mjs turns shots off for every other test)
const dir = tmp('shots-strips');
let tall = 12000;
const server = http.createServer((_req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(`<!doctype html><title>p</title><body style="margin:0"><div style="height:${tall}px;background:linear-gradient(#fff,#06c)"><h1>A long page</h1></div>`));
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
let done = 0;
const s = shooter({ dir, url: (src) => `http://127.0.0.1:${server.address().port}${src}`, done: () => done++, anchors: () => [] });
process.env.LABIT_CHROME = was;
after(() => {
  s.close();
  server.close();
  rm([dir]);
});
const strips = () => fs.readdirSync(dir).filter((f) => /-\d+\.webp$/.test(f)).sort();

test('a long page is shot without its strips; they are taken when asked for, and dropped when the page changes', { skip: !s.can && 'no Chrome here' }, async () => {
  const A = { src: '/long', w: 1280, h: 800 };
  s.get(A);
  await s.idle();
  const shot = s.get(A);
  assert.ok(shot?.tiles?.n >= 2, 'a page this long has strips');
  assert.deepEqual(strips(), []);
  assert.equal(await s.strips(shot.key), true);
  assert.equal(strips().length, shot.tiles.n);
  assert.equal(await s.strips(shot.key), true); // (there already: not taken again)
  // the page changed: the new picture is written and the old strips go, to be taken again when asked for
  tall = 9000;
  s.stale();
  s.get(A);
  await s.idle();
  assert.equal(done, 2);
  assert.deepEqual(strips(), []);
  const now = s.get(A);
  assert.equal(await s.strips(now.key), true);
  assert.equal(strips().length, now.tiles.n);
  assert.equal(await s.strips('0000000000000000'), false); // (no such shot)
});
