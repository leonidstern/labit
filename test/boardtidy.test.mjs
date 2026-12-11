// Clearing a board up, safely (Leo, 10 Dec: "safe cleanup proposals, super safe"): tidy only says what could go and
// changes nothing; archive keeps files and places and refuses frames with open pins or waiting on a pick; restore puts
// frames back where they stood.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { tmp, rm } from './harness.mjs';
import { png } from './pictures.mjs';
import { act } from '../lib/boardact.ts';
import { read, imageFile } from '../lib/board.ts';
import { shooter } from '../lib/shots.ts';

const DIR = fs.realpathSync(tmp('boardtidy'));
after(() => rm([DIR]));
const pinned = new Set();
const env = { root: DIR, origin: 'http://localhost:1', open: () => 0, titleOf: () => '', fileOf: () => null, proxied: false, pins: (b, f) => (pinned.has(f.id) ? 1 : 0) };
let n = 0;
const board = () => {
  const name = `tidy${++n}`;
  assert.ok(!act('new', { topic: name, rows: 'Home,Trade' }, env).error);
  return name;
};
const add = (name, o, pic = png(360, 780)) => {
  const f = `s${Math.random().toString(36).slice(2)}.png`;
  fs.writeFileSync(path.join(DIR, f), pic);
  const out = act('add', { name, target: f, ...o }, env);
  assert.ok(!out.error, out.text);
  return read(DIR, name).frames.at(-1).id;
};

test('tidy names what could go and why, and changes nothing', () => {
  const name = board();
  const keep = add(name, { label: 'Loaded', row: 'Home' });
  const debug = add(name, { label: 'Loaded debug overlay', row: 'Home' });
  const old = add(name, { label: 'All', row: 'Trade' });
  const fresh = add(name, { label: 'All', row: 'Trade' });
  const before = fs.readFileSync(path.join(DIR, '.lab/boards', `${name}.json`), 'utf8');
  const out = act('tidy', { name }, env);
  assert.ok(!out.error, out.text);
  assert.match(out.text, /Nothing changed/);
  assert.match(out.text, new RegExp(`${debug} "Loaded debug overlay": its name says "debug"`));
  assert.match(out.text, new RegExp(`${old} "All": the same name as ${fresh}`));
  assert.doesNotMatch(out.text, new RegExp(`^${keep} `, 'm'));
  assert.doesNotMatch(out.text, new RegExp(`^${fresh} `, 'm'), 'the newest of a pair stays');
  assert.match(out.text, /Ask the person first/);
  assert.equal(fs.readFileSync(path.join(DIR, '.lab/boards', `${name}.json`), 'utf8'), before, 'the board file is untouched');
});

test('tidy keeps frames with open pins or waiting on a pick out of its list', () => {
  const name = board();
  const asked = add(name, { label: 'old Home', row: 'Home' });
  const waits = add(name, { label: 'draft Trade', row: 'Trade', status: 'pick' });
  pinned.add(asked);
  const out = act('tidy', { name }, env);
  assert.match(out.text, new RegExp(`${asked} \\(1 open pin\\)`));
  assert.match(out.text, new RegExp(`${waits} \\(waits for a pick\\)`));
  assert.doesNotMatch(out.text, /^Could go/);
  pinned.delete(asked);
});

test('archive: off the board with its file and place kept; open pins and picks refused; restore puts it back', () => {
  const name = board();
  const a = add(name, { label: 'Loaded', row: 'Home' });
  const b = add(name, { label: 'Scrolled', row: 'Home' });
  const c = add(name, { label: 'Pick me', row: 'Home', status: 'pick' });
  const at = read(DIR, name).frames.find((f) => f.id === b);
  pinned.add(a);
  const out = act('archive', { name, frames: [a, b, c] }, env);
  assert.ok(!out.error, out.text);
  assert.match(out.text, new RegExp(`Archived ${b}: off the board, files kept`));
  assert.match(out.text, new RegExp(`Kept: ${a} \\(1 open pin`));
  assert.match(out.text, new RegExp(`${c} \\(waits for the person's pick`));
  const after = read(DIR, name).frames;
  assert.deepEqual(after.map((f) => f.state), ['live', 'archived', 'live']);
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards', name, after[1].file)), 'the picture stays on disk');
  assert.match(act('restore', { name }, env).text, new RegExp(`1 archived on ${name}[^\\n]*\\n${b} `));
  assert.match(act('restore', { name, frames: [b] }, env).text, new RegExp(`Back on ${name}: ${b}`));
  const back = read(DIR, name).frames.find((f) => f.id === b);
  assert.equal(back.state, 'live');
  assert.deepEqual([back.x, back.y], [at.x, at.y], 'where it stood');
  assert.match(act('restore', { name, frames: [b] }, env).text, /is not archived/);
  assert.match(act('archive', { name, frames: ['z999'] }, env).text, /No frame z999/);
  pinned.delete(a);
});

test('a phone shot among phone shots is drawn at their width, not bigger (Leo, 10 Dec: "random bigger pictures")', () => {
  const name = board();
  const shot = (w, h) => {
    const f = `p${Math.random().toString(36).slice(2)}.png`;
    fs.writeFileSync(path.join(DIR, f), png(w, h));
    return f;
  };
  assert.ok(!act('add', { name, target: shot(1206, 2622), row: 'Home', label: 'One', width: 360 }, env).error);
  const out = act('add', { name, target: shot(1206, 2622), row: 'Home', label: 'Two' }, env);
  assert.match(out.text, /tip: drawn 360 wide, as the other screens in Home are/);
  const two = read(DIR, name).frames.at(-1);
  assert.deepEqual([two.w, two.h], [360, 783]);
  // In another row with none like it yet: the board's own shots decide.
  act('add', { name, target: shot(1206, 2622), row: 'Trade', label: 'Three' }, env);
  assert.equal(read(DIR, name).frames.at(-1).w, 360);
  // A wide picture isn't like them: drawn as itself (2x).
  act('add', { name, target: shot(1600, 1000), row: 'Home', label: 'Wide' }, env);
  assert.equal(read(DIR, name).frames.at(-1).w, 800);
  // --width wins; resizing keeps the picture's shape.
  act('add', { name, target: shot(1206, 2622), row: 'Home', label: 'Big', width: 603 }, env);
  const big = read(DIR, name).frames.at(-1);
  assert.equal(big.w, 603);
  act('add', { name, target: big.id, width: 360 }, env);
  assert.deepEqual((({ w, h }) => [w, h])(read(DIR, name).frames.find((f) => f.id === big.id)), [360, 783]);
});

// The same screen twice (Leo, 11 Dec): told from the pictures themselves, in the lab's browser (lib/shots.ts looks).
const was = process.env.LABIT_CHROME;
delete process.env.LABIT_CHROME; // (test/setup.mjs turns shots off for every other test)
const server = http.createServer((req, res) => {
  let body = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  try {
    body = fs.readFileSync(path.join(DIR, decodeURIComponent(req.url)));
  } catch {}
  res.writeHead(200, { 'content-type': typeof body === 'string' ? 'image/svg+xml' : 'image/png' }).end(body);
});
const shots = shooter({ dir: tmp('boardtidy-shots'), url: (src) => `http://127.0.0.1:${server.address()?.port}${src}`, done: () => {}, anchors: () => [] });
process.env.LABIT_CHROME = was;
after(() => (shots.close(), server.close()));

test('tidy names two frames whose pictures are the same screen, and not a third that is another', { skip: !shots.can && 'no Chrome here' }, async () => {
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const name = board();
  const rows = png(360, 780, (x, y) => (y % 60 < 20 && x > 20 && x < 300 ? 30 : 240)); // lines of "text"
  const one = add(name, { label: 'Withdraw: filled', row: 'Home' }, rows);
  const two = add(name, { label: 'Withdraw: address', row: 'Trade' }, rows);
  const other = add(name, { label: 'Settings', row: 'Home' }, png(360, 780, (x, y) => (x % 90 < 30 && y > 100 ? 30 : 240)));
  const fr = read(DIR, name).frames;
  const looks = await shots.looks(fr.map((f) => ({ src: `/${path.relative(DIR, imageFile(DIR, name, f.file))}`, file: imageFile(DIR, name, f.file) })));
  assert.ok(looks.every(Boolean), 'each picture has its look');
  const out = act('tidy', { name }, { ...env, looks: Object.fromEntries(fr.map((f, i) => [f.id, looks[i]])) });
  assert.match(out.text, new RegExp(`^${one} "Withdraw: filled" and ${two} "Withdraw: address" look the same \\(layout 1\\.00\\)$`, 'm'));
  assert.doesNotMatch(out.text, new RegExp(`${other} `), 'another screen is not one of them');
  assert.match(out.text, /Nothing changed/);
});
