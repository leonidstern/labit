// A long page's sharp strips (lib/shots.ts Tiles) are taken after the pictures, not with each one: they were 42% of a shot's
// time and held every picture back. A frame shown big before they are there asks for its own at once.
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

const until = async (ok) => {
  for (let i = 0; i < 600 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  return ok();
};

test('a long page\'s picture is written before its strips; they follow on their own, and are taken again when the page changes', { skip: !s.can && 'no Chrome here' }, async () => {
  const A = { src: '/long', w: 1280, h: 800 };
  let at = null;
  const seen = setInterval(() => at ??= (s.get(A) && strips().length === 0 ? 'picture first' : null), 5);
  s.get(A);
  await s.idle();
  const shot = s.get(A);
  assert.ok(shot?.tiles?.n >= 2, 'a page this long has strips');
  assert.ok(await until(() => strips().length === shot.tiles.n), 'its strips follow on their own');
  clearInterval(seen);
  assert.equal(at, 'picture first');
  await s.strips(shot.key); // (the run that took them has ended: on a slow machine it was still going, and kept the old ones' promise)
  // gone (a lab whose strips were never taken): a board asking for one has them taken at once
  for (const f of strips()) fs.rmSync(`${dir}/${f}`);
  assert.equal(await s.strips(shot.key), true);
  assert.equal(strips().length, shot.tiles.n);
  assert.equal(await s.strips(shot.key), true); // (there already: not taken again)
  // the page changed: the new picture, then its own strips
  tall = 9000;
  s.stale();
  s.get(A);
  await s.idle();
  assert.equal(done, 3); // (the new picture, then its outline of what changed)
  const now = s.get(A);
  assert.ok(await until(() => strips().length === now.tiles.n));
  assert.equal(await s.strips('0000000000000000'), false); // (no such shot)
});
