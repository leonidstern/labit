// A board's page shots are kept across lab starts (Leo, 7 Dec: "its loading like long": a lab started again took all 43
// shots of the code-map board again, 66 s, one after another). A shot is taken again only when its page could have
// changed: labit's build is another, or a file it serves was saved after the shot was taken.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tmp, rm } from './harness.mjs';
import { shooter } from '../lib/shots.ts';

const was = process.env.LABIT_CHROME;
delete process.env.LABIT_CHROME; // (test/setup.mjs turns shots off for every other test)
const probe = shooter({ dir: tmp('shots-probe'), url: () => '', done: () => {}, anchors: () => [] });
const chrome = probe.can;
process.env.LABIT_CHROME = was;

const dir = tmp('shots-keep');
let asked = 0;
const server = http.createServer((req, res) => {
  asked++;
  res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>p</title><h1>A page</h1>');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;
after(() => {
  server.close();
  rm([dir]);
});
const A = { src: '/p', w: 400, h: 300 };
const make = (kept) => {
  delete process.env.LABIT_CHROME;
  const s = shooter({ dir, url: (src) => `http://127.0.0.1:${port}${src}`, done: () => {}, anchors: () => [], kept });
  process.env.LABIT_CHROME = was;
  return s;
};
// One lab run: the shot asked for once, everything it starts finished.
const run = async (kept) => {
  const s = make(kept);
  const before = asked;
  const got = s.get(A);
  await new Promise((r) => setTimeout(r, 50));
  await s.idle();
  s.close();
  return { took: asked > before, got };
};

test('a shot is kept across lab starts while labit and the files are the same, and taken again when either changes', { skip: !chrome && 'no Chrome here' }, async () => {
  const first = await run(() => ({ build: 'b1', newest: 0 }));
  assert.ok(first.took, 'the first start takes it');
  assert.ok(fs.readdirSync(dir).some((f) => f.endsWith('.webp')));
  const same = await run(() => ({ build: 'b1', newest: 0 }));
  assert.equal(same.took, false, 'started again with nothing changed: the shot there is used, not taken again');
  assert.ok(same.got?.key, 'and handed out at once');
  const rebuilt = await run(() => ({ build: 'b2', newest: 0 }));
  assert.ok(rebuilt.took, 'another labit build: taken again');
  const saved = await run(() => ({ build: 'b2', newest: Date.now() + 1000 }));
  assert.ok(saved.took, 'a file saved after the shot: taken again');
  const without = await run(undefined);
  assert.ok(without.took, 'a lab that says nothing about its files takes it again, as before');
});
