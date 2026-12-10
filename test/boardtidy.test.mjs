// Clearing a board up, safely (Leo, 10 Dec: "safe cleanup proposals, super safe"): tidy only says what could go and
// changes nothing; archive keeps files and places and refuses frames with open pins or waiting on a pick; restore puts
// frames back where they stood.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, rm } from './harness.mjs';
import { png } from './pictures.mjs';
import { act } from '../lib/boardact.ts';
import { read } from '../lib/board.ts';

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
const add = (name, o) => {
  const f = `s${Math.random().toString(36).slice(2)}.png`;
  fs.writeFileSync(path.join(DIR, f), png(360, 780));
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
