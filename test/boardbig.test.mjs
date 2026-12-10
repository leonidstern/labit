// Big boards (an app's screens, row by row): rows, --row, --status (built with its branch), --replaces keeping the old
// picture as a version. Nothing is refused for how it is named or placed: the answer gives tips (Leo, 10 Dec: "better
// tools not grab their processes"); only a --status that is none of the three is.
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
let n = 0;
const board = (rows) => {
  const name = `app${++n}`;
  assert.ok(!act('new', { topic: name, rows }, env).error);
  return name;
};
const adder = (name) => (o) => act('add', { name, target: shot(`s${Math.random().toString(36).slice(2)}.png`), ...o }, env);

test('a board of rows: each frame in one, placed right of its row', () => {
  const name = board('Home, Trade ,Home');
  const add = adder(name);
  assert.deepEqual(read(DIR, name).rows, ['Home', 'Trade']);
  for (const [label, row] of [['Loaded', 'Home'], ['Scrolled', 'Home'], ['All', 'Trade']]) assert.ok(!add({ label, row }).error);
  const [a, b, c] = read(DIR, name).frames;
  assert.equal(a.row, 'Home');
  assert.equal(b.y, a.y, 'beside the row\'s last frame');
  assert.ok(b.x > a.x + a.w);
  assert.ok(c.y > a.y + a.h, 'a new row goes under the others');
  assert.match(act('list', { name }, env).text, /rows: Home · Trade/);
});

test('no row, or a row not there yet: added all the same, with a tip; the new row is the board\'s', () => {
  const name = board('Home,Trade');
  const add = adder(name);
  const none = add({ label: 'Loose' });
  assert.ok(!none.error);
  assert.match(none.text, /tip: --row puts it in its area/);
  const perps = add({ label: 'Book', row: 'Perps' });
  assert.ok(!perps.error);
  assert.match(perps.text, /tip: made a new row "Perps"/);
  assert.deepEqual(read(DIR, name).rows, ['Home', 'Trade', 'Perps']);
});

test('names: a row in front, a status word or a long name are added, with a tip', () => {
  const name = board('Home');
  const add = adder(name);
  assert.match(add({ label: 'Home · Positions', row: 'Home' }).text, /tip: the row already says "Home": "Positions" alone/);
  assert.match(add({ label: 'Positions (built)', row: 'Home' }).text, /tip: "built" reads as a status/);
  assert.match(add({ label: 'Slider: option 4 after', row: 'Home' }).text, /tip: "option 4" reads as a status/);
  assert.match(add({ label: 'Positions, with a very long name that says far too much', row: 'Home' }).text, /tip: names over 40/);
  assert.equal(read(DIR, name).frames.length, 4);
  assert.doesNotMatch(add({ label: 'Orders', row: 'Home' }).text, /tip:/, 'a good name gets none');
  assert.equal(badName({ rows: [] }, 'Home · anything (built)'), '', 'a board with no rows gets no name tips');
  assert.equal(badName({ rows: ['Home'] }, 'Homework list'), '', 'a word that only starts like a row is fine');
});

test('status: built without its branch gets a tip; a typo is refused; today clears it', () => {
  const name = board('Home');
  const add = adder(name);
  const nob = add({ label: 'Orders', row: 'Home', status: 'built' });
  assert.ok(!nob.error);
  assert.match(nob.text, /tip: --branch/);
  assert.match(add({ label: 'Orders', row: 'Home', status: 'done' }).error, /--status is pick/);
  assert.ok(!add({ label: 'Fills', row: 'Home', status: 'built', branch: 'feat/orders' }).error);
  let f = read(DIR, name).frames.at(-1);
  assert.deepEqual([f.status, f.branch], ['built', 'feat/orders']);
  assert.ok(!act('set', { name, frame: f.id, status: 'today' }, env).error);
  f = read(DIR, name).frames.at(-1);
  assert.deepEqual([f.status, f.branch], [undefined, undefined]);
});

test('the same screen twice gets a tip; --replaces keeps the old picture as a version, the frame its place and id', () => {
  const name = board('Home');
  const add = adder(name);
  assert.ok(!add({ label: 'Loaded', row: 'Home' }).error);
  const before = read(DIR, name).frames[0];
  const twice = add({ label: 'loaded', row: 'Home' });
  assert.ok(!twice.error);
  assert.match(twice.text, new RegExp(`tip: ${before.id} is "Loaded" in Home too: --replaces ${before.id}`));
  const out = add({ replaces: before.id, status: 'built', branch: 'feat/home' });
  assert.ok(!out.error, out.text);
  assert.match(out.text, /kept as version 1/);
  const f = read(DIR, name).frames.find((g) => g.id === before.id);
  assert.deepEqual([f.x, f.y, f.w, f.label, f.status], [before.x, before.y, before.w, 'Loaded', 'built']);
  assert.equal(f.versions.length, 1);
  assert.equal(f.versions[0].label, 'Loaded');
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards', name, f.versions[0].file)), 'the old picture is kept');
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards', name, f.file)));
  assert.equal(read(DIR, name).frames.length, 2, 'no frame added by the replace');
  assert.match(act('list', { name }, env).text, /built on feat\/home {2}1 earlier/);
});

test('a board made with no rows: no tips; --row gives it its first row', () => {
  assert.ok(!act('new', { topic: 'Free', of: '/' }, env).error);
  const out = act('add', { name: 'free', target: shot('h.png'), label: 'Home · anything (built)' }, env);
  assert.ok(!out.error, out.text);
  assert.doesNotMatch(out.text, /tip:/);
  assert.ok(!act('add', { name: 'free', target: shot('i.png'), row: 'Home', label: 'Start' }, env).error);
  assert.deepEqual(read(DIR, 'free').rows, ['Home']);
});

test('find: by words in name, row or id, on one board or all; list and find by status', () => {
  const name = board('Order forms,Perps');
  const add = adder(name);
  add({ label: 'Limit form, empty', row: 'Order forms' });
  add({ label: 'Limit, target typed', row: 'Order forms', status: 'pick' });
  add({ label: 'Close drawer', row: 'Perps', status: 'built', branch: 'fix/close' });
  const one = act('find', { name, query: 'limit' }, env).text;
  assert.match(one, /^2 found:/);
  assert.match(one, /"Limit form, empty"/);
  assert.match(act('find', { name, query: 'perps close' }, env).text, /1 found:\n\S+ .*"Close drawer"  built on fix\/close/);
  assert.match(act('find', { query: 'close drawer' }, env).text, new RegExp(`1 found:\\n${name}  `), 'every board, each line with its board');
  assert.match(act('find', { name, query: 'nothing here' }, env).text, /Nothing has "nothing here"/);
  assert.match(act('find', { name, query: 'limit', status: 'pick' }, env).text, /^1 found:/);
  const picks = act('list', { name, status: 'pick' }, env).text;
  assert.match(picks, /"Limit, target typed"/);
  assert.doesNotMatch(picks, /"Close drawer"/);
  assert.match(act('list', { name, status: 'soon' }, env).error, /--status is pick/);
});

test('sync: built frames whose branch merged go back to today; unknown branches are said', () => {
  const name = board('Home');
  const add = adder(name);
  add({ label: 'A', row: 'Home', status: 'built', branch: 'feat/done' });
  add({ label: 'B', row: 'Home', status: 'built', branch: 'feat/open' });
  add({ label: 'C', row: 'Home', status: 'built', branch: 'feat/lost' });
  const merged = (branch) => (branch === 'feat/done' ? true : branch === 'feat/open' ? false : null);
  const out = act('sync', { name }, { ...env, merged });
  assert.match(out.text, /1 shipped, back to today: \S+\. Could not tell for feat\/lost/);
  assert.deepEqual(read(DIR, name).frames.map((f) => f.status || 'today'), ['today', 'built', 'built']);
  assert.match(act('sync', { name }, { ...env, merged: () => false }).text, /Nothing shipped yet: 2 built frames/);
});

test('words (.md) are a text frame: kept in the board, named by their heading, new words with --replaces', () => {
  act('new', { topic: 'Notes', rows: 'Token' }, env);
  fs.writeFileSync(path.join(DIR, 'chart.md'), '# Chart bigger\n\n1. Taller chart\n2. Lighter price axis\n');
  const r = act('add', { name: 'notes', target: 'chart.md', row: 'Token', status: 'pick' }, env);
  assert.ok(!r.error, r.text);
  assert.match(r.text, /text, \d+ words/);
  const f = read(DIR, 'notes').frames[0];
  assert.equal(f.kind, 'text');
  assert.equal(f.label, 'Chart bigger');
  assert.equal(f.src, `/_lab/board/notes/${f.id}`);
  assert.match(f.text, /Lighter price axis/);
  assert.equal(f.status, 'pick');
  fs.writeFileSync(path.join(DIR, 'chart2.md'), '# Chart bigger\n\n1. Taller chart only\n');
  assert.ok(!act('add', { name: 'notes', target: 'chart2.md', replaces: f.id }, env).error);
  assert.match(read(DIR, 'notes').frames[0].text, /Taller chart only/);
  assert.equal(read(DIR, 'notes').frames.length, 1);
  fs.writeFileSync(path.join(DIR, 'empty.md'), '  \n');
  assert.match(act('add', { name: 'notes', target: 'empty.md', row: 'Token', label: 'Blank' }, env).text, /empty/);
});

test('a proposal --for a screen sits beside it in its row, the frames after it moved over; --picked ticks its options', () => {
  act('new', { topic: 'Props', rows: 'Token' }, env);
  const one = act('add', { name: 'props', target: shot('p1.png'), row: 'Token', label: 'Chart' }, env);
  const two = act('add', { name: 'props', target: shot('p2.png'), row: 'Token', label: 'Orders' }, env);
  assert.ok(!one.error && !two.error);
  const [s1, s2] = read(DIR, 'props').frames;
  fs.writeFileSync(path.join(DIR, 'opts.md'), '# Bigger chart\n\nWhy.\n\n1. Taller\n2. Lighter axis\n3. Full width\n');
  const r = act('add', { name: 'props', target: 'opts.md', for: s1.id }, env);
  assert.match(r.text, new RegExp(`beside ${s1.id}`));
  const b = read(DIR, 'props');
  const p = b.frames.find((f) => f.kind === 'text');
  assert.equal(p.for, s1.id);
  assert.equal(p.row, 'Token');
  assert.equal(p.x, s1.x + s1.w + 40);
  assert.equal(b.frames.find((f) => f.id === s2.id).x, s2.x + p.w + 40);
  assert.ok(!act('set', { name: 'props', frame: p.id, picked: '1,3' }, env).error);
  assert.deepEqual(read(DIR, 'props').frames.find((f) => f.id === p.id).picked, [1, 3]);
  assert.match(act('list', { name: 'props' }, env).text, /3 options, picked 1 "Taller", 3 "Full width"/);
  assert.match(act('set', { name: 'props', frame: p.id, picked: '4' }, env).text, /1 to 3/);
  assert.match(act('set', { name: 'props', frame: s1.id, picked: '1' }, env).text, /no proposal/);
});

test('board find searches a proposal by its words', () => {
  act('new', { topic: 'Search', rows: 'Token' }, env);
  fs.writeFileSync(path.join(DIR, 'axis.md'), '# Axis\n\nThe price labels are too heavy.\n');
  assert.ok(!act('add', { name: 'search', target: 'axis.md', row: 'Token' }, env).error);
  assert.match(act('find', { name: 'search', query: 'labels heavy' }, env).text, /1 found/);
});

test('on a board laid out by hand, a picture added or moved --after a frame goes right beside it, in its row', () => {
  act('new', { topic: 'After', rows: 'Token' }, env);
  const one = act('add', { name: 'after', target: shot('a1.png'), row: 'Token', label: 'Chart' }, env);
  const two = act('add', { name: 'after', target: shot('a2.png'), row: 'Token', label: 'Orders' }, env);
  assert.ok(!one.error && !two.error);
  const [s1, s2] = read(DIR, 'after').frames;
  assert.ok(Number.isFinite(s1.x) && Number.isFinite(s2.x));
  const m = act('add', { name: 'after', target: shot('a3.png'), after: s1.id, label: 'Mock' }, env);
  assert.ok(!m.error, m.text);
  let b = read(DIR, 'after');
  const mock = b.frames.find((f) => f.label === 'Mock');
  assert.equal(mock.x, s1.x + s1.w + 40);
  assert.equal(mock.y, s1.y);
  assert.equal(mock.row, 'Token');
  assert.equal(b.frames.find((f) => f.id === s2.id).x, s2.x + mock.w + 40);
  // moved back to the end: beside Orders, and the gap it left closes
  assert.ok(!act('move', { name: 'after', frame: mock.id, after: s2.id }, env).error);
  b = read(DIR, 'after');
  const o2 = b.frames.find((f) => f.id === s2.id);
  assert.equal(o2.x, s2.x);
  assert.equal(b.frames.find((f) => f.id === mock.id).x, o2.x + o2.w + 40);
});

test('a picture set --for a proposal --option N is that option\'s mock: in its option\'s column beside the proposal, listed as a mock', () => {
  act('new', { topic: 'Mocks', rows: 'Token' }, env);
  const one = act('add', { name: 'mocks', target: shot('m1.png'), row: 'Token', label: 'Chart' }, env);
  assert.ok(!one.error);
  const s1 = read(DIR, 'mocks').frames[0];
  fs.writeFileSync(path.join(DIR, 'mopts.md'), '# Chart\n\n1. Taller\n2. Lighter\n');
  assert.ok(!act('add', { name: 'mocks', target: 'mopts.md', for: s1.id }, env).error);
  const p = read(DIR, 'mocks').frames.find((f) => f.kind === 'text');
  const m = act('add', { name: 'mocks', target: shot('m2.png'), row: 'Token', label: 'Mock' }, env);
  assert.ok(!m.error);
  const mk = read(DIR, 'mocks').frames.find((f) => f.label === 'Mock');
  assert.match(act('set', { name: 'mocks', frame: mk.id, for: p.id, option: 3 }, env).text, /1 to 2/);
  assert.match(act('set', { name: 'mocks', frame: mk.id, for: p.id, option: 2 }, env).text, /mock of/);
  const got = read(DIR, 'mocks').frames.find((f) => f.id === mk.id);
  assert.equal(got.option, 2);
  assert.equal(got.for, p.id);
  const pp = read(DIR, 'mocks').frames.find((f) => f.id === p.id);
  assert.ok(got.x > pp.x + pp.w, 'right of the proposal');
  assert.ok(got.y > pp.y, 'under room for its option\'s words');
  assert.match(act('list', { name: 'mocks' }, env).text, new RegExp(`mock of ${p.id} option 2(?!, shown on hover)`));
  assert.match(act('list', { name: 'mocks' }, env).text, /1 mock\b/);
  // added straight in as a mock
  const n = act('add', { name: 'mocks', target: shot('m3.png'), for: p.id, option: 1, label: 'Mock 1' }, env);
  assert.match(n.text, /mock of.*column/);
  // option 1's column comes before option 2's, which moved right to make room; the screen after the proposal too
  const bd = read(DIR, 'mocks');
  const [c1, c2] = [bd.frames.find((f) => f.label === 'Mock 1'), bd.frames.find((f) => f.id === mk.id)];
  assert.ok(c1.x < c2.x);
  assert.equal(c1.y, c2.y);
  assert.match(act('add', { name: 'mocks', target: shot('m4.png'), for: s1.id, option: 1 }, env).text, /--option goes with --for <proposal>/);
});

test('board list says which options are recommended', () => {
  act('new', { topic: 'Recs', rows: 'Token' }, env);
  fs.writeFileSync(path.join(DIR, 'recs.md'), '# Axis\n\n1. Lighter\n2. Hidden (recommended)\n3. Both\n');
  assert.ok(!act('add', { name: 'recs', target: 'recs.md', row: 'Token' }, env).error);
  assert.match(act('list', { name: 'recs' }, env).text, /3 options, recommended 2\b(?!, none)/);
});

test('a placeholder: an empty frame shaped like the screen it follows, marked building, filled by --replaces with no blank version', () => {
  const name = board('Money');
  const add = adder(name);
  const a = add({ row: 'Money', label: 'Withdraw' });
  const id = /Added (\w+)/.exec(a.text)[1];
  const p = act('add', { name, target: 'placeholder', label: 'Withdraw: review', after: id }, env);
  assert.ok(!p.error, p.error);
  const pid = /Added (\w+), a placeholder "Withdraw: review" after/.exec(p.text)?.[1];
  assert.ok(pid, p.text);
  let f = read(DIR, name).frames.find((x) => x.id === pid);
  assert.ok(f.building && f.kind === 'image' && f.h > f.w, 'a phone-shaped blank, being built');
  const r = act('add', { name, target: shot('done.png', 360, 780), replaces: pid, status: 'built', branch: 'b' }, env);
  assert.match(r.text, /Put the picture in placeholder/);
  f = read(DIR, name).frames.find((x) => x.id === pid);
  assert.equal(f.building, undefined);
  assert.equal(f.versions, undefined, 'the blank is no version');
  assert.equal(f.status, 'built');
});

test('an .html page added to a board of rows gets the tip to send words and mocks instead', () => {
  const name = board('Token');
  fs.writeFileSync(path.join(DIR, 'opts.html'), '<!doctype html><h1>Options</h1>');
  const r = act('add', { name, target: 'opts.html', row: 'Token' }, env);
  assert.ok(!r.error, r.error);
  assert.match(r.text + (r.tips || []).join(' '), /one screenshot, soft when zoomed in.*options\.md --for <screen>.*--option N/);
});

test('a proposal shown long (--layout text) keeps its mocks off the board, on hover; --layout screens lays them out again', () => {
  act('new', { topic: 'Long', rows: 'Token' }, env);
  assert.ok(!act('add', { name: 'long', target: shot('l1.png'), row: 'Token', label: 'Chart' }, env).error);
  fs.writeFileSync(path.join(DIR, 'lopts.md'), '# Chart\n\n1. Taller\n2. Lighter\n');
  const s1 = read(DIR, 'long').frames[0];
  assert.ok(!act('add', { name: 'long', target: 'lopts.md', for: s1.id }, env).error);
  const p = read(DIR, 'long').frames.find((f) => f.kind === 'text');
  assert.ok(!act('add', { name: 'long', target: shot('l2.png'), for: p.id, option: 1 }, env).error);
  const mock = () => read(DIR, 'long').frames.find((f) => f.option === 1);
  assert.ok(Number.isFinite(mock().x));
  assert.match(act('set', { name: 'long', frame: p.id, layout: 'text' }, env).text, /Changed/);
  assert.equal(mock().x, undefined);
  assert.match(act('list', { name: 'long' }, env).text, /shown as text/);
  assert.match(act('set', { name: 'long', frame: p.id, layout: 'wide' }, env).error || '', /screens .* or text/);
  act('set', { name: 'long', frame: p.id, layout: 'screens' }, env);
  assert.ok(Number.isFinite(mock().x));
});
