// Big boards (an app's screens, row by row): `board new --rows` fixes the rows; `add` needs a row, a short name with no row
// and no status word in it, a status as --status (built with its branch), and a screen already there is replaced
// (--replaces), its old picture kept as a version. What a board says about itself is checked here, not left to each agent.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, rm } from './harness.mjs';
import { png } from './pictures.mjs';
import { act } from '../lib/boardact.ts';
import { badName, read } from '../lib/board.ts';

const DIR = fs.realpathSync(tmp('boardbig'));
after(() => rm([DIR]));
const env = { root: DIR, origin: 'http://localhost:1', open: () => 0, titleOf: () => '', fileOf: () => null, proxied: false };
const shot = (name, w = 360, h = 780) => {
  const f = path.join(DIR, name);
  fs.writeFileSync(f, png(w, h));
  return name;
};
const add = (file, o) => act('add', { name: 'app', target: shot(file), ...o }, env);

test('a board of rows: rows fixed at the start, each frame in one, placed right of its row', () => {
  const made = act('new', { topic: 'App', rows: 'Home, Trade ,Home' }, env);
  assert.ok(!made.error, made.text);
  assert.deepEqual(read(DIR, 'app').rows, ['Home', 'Trade']);
  assert.match(add('a.png', { label: 'Loaded' }).text, /Say its row: --row "Home"/);
  assert.match(add('a.png', { label: 'Loaded', row: 'Perps' }).text, /No row "Perps" on app: one of Home, Trade/);
  assert.ok(!add('a.png', { label: 'Loaded', row: 'Home' }).error);
  assert.ok(!add('b.png', { label: 'Scrolled', row: 'Home' }).error);
  assert.ok(!add('c.png', { label: 'All', row: 'Trade' }).error);
  const [a, b, c] = read(DIR, 'app').frames;
  assert.equal(a.row, 'Home');
  assert.equal(b.y, a.y, 'beside the row\'s last frame');
  assert.ok(b.x > a.x + a.w);
  assert.ok(c.y > a.y + a.h, 'a new row goes under the others');
  assert.match(act('list', { name: 'app' }, env).text, /rows: Home · Trade/);
});

test('names: no row in front, no status words, short', () => {
  assert.match(add('d.png', { label: 'Home · Positions', row: 'Home' }).text, /starts with its row \("Home"\).*like "Positions"/);
  assert.match(add('d.png', { label: 'Positions (built)', row: 'Home' }).text, /"built" is a status/);
  assert.match(add('d.png', { label: 'Slider: option 4 after', row: 'Home' }).text, /"option 4" is a status/);
  assert.match(add('d.png', { label: 'Positions, with a very long name that says far too much', row: 'Home' }).text, /keep it under 40/);
  assert.equal(badName({ rows: [] }, 'Home · anything (built)'), '', 'a board with no rows keeps its own ways');
  assert.equal(badName({ rows: ['Home'] }, 'Homework list'), '', 'a word that only starts like a row is fine');
});

test('status: built needs its branch; pick; today clears it', () => {
  assert.match(add('e.png', { label: 'Orders', row: 'Home', status: 'built' }).text, /--branch/);
  assert.match(add('e.png', { label: 'Orders', row: 'Home', status: 'done' }).text, /--status is pick/);
  assert.ok(!add('e.png', { label: 'Orders', row: 'Home', status: 'built', branch: 'feat/orders' }).error);
  const id = read(DIR, 'app').frames.at(-1).id;
  let f = read(DIR, 'app').frames.at(-1);
  assert.deepEqual([f.status, f.branch], ['built', 'feat/orders']);
  assert.ok(!act('set', { name: 'app', frame: id, status: 'today' }, env).error);
  f = read(DIR, 'app').frames.at(-1);
  assert.deepEqual([f.status, f.branch], [undefined, undefined]);
  assert.match(act('set', { name: 'app', frame: id, label: 'Home · Orders' }, env).text, /starts with its row/);
});

test('the same screen twice is refused; --replaces keeps the old picture as a version, the frame its place and id', () => {
  const before = read(DIR, 'app').frames.find((f) => f.label === 'Loaded');
  assert.match(add('f.png', { label: 'loaded', row: 'Home' }).text, new RegExp(`${before.id} is already "Loaded" in Home.*--replaces ${before.id}`));
  const out = add('g.png', { replaces: before.id, status: 'built', branch: 'feat/home' });
  assert.ok(!out.error, out.text);
  assert.match(out.text, /kept as version 1/);
  const f = read(DIR, 'app').frames.find((g) => g.id === before.id);
  assert.deepEqual([f.x, f.y, f.w, f.label, f.status], [before.x, before.y, before.w, 'Loaded', 'built']);
  assert.equal(f.versions.length, 1);
  assert.equal(f.versions[0].label, 'Loaded');
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards/app', f.versions[0].file)), 'the old picture is kept');
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards/app', f.file)));
  assert.equal(read(DIR, 'app').frames.length, 4, 'no frame added');
  assert.match(act('list', { name: 'app' }, env).text, /built on feat\/home {2}1 earlier/);
});

test('a board made with no rows works as before', () => {
  assert.ok(!act('new', { topic: 'Free', of: '/' }, env).error);
  const out = act('add', { name: 'free', target: shot('h.png'), label: 'Home · anything (built)' }, env);
  assert.ok(!out.error, out.text);
  assert.match(act('add', { name: 'free', target: shot('i.png'), row: 'Home' }, env).text, /has no rows/);
});
