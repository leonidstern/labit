// Big boards (an app's screens): find, --replaces keeping the old picture as a version, proposals and their mocks.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, rm } from './harness.mjs';
import { png } from './pictures.mjs';
import { act } from '../lib/boardact.ts';
import { check, read } from '../lib/board.ts';

const DIR = fs.realpathSync(tmp('boardbig'));
after(() => rm([DIR]));
const env = { root: DIR, origin: 'http://localhost:1', open: () => 0, titleOf: () => '', fileOf: () => null, proxied: false };
const shot = (name, w = 360, h = 780) => {
  const f = path.join(DIR, name);
  fs.writeFileSync(f, png(w, h));
  return name;
};
let n = 0;
const board = () => {
  const name = `app${++n}`;
  assert.ok(!act('new', { topic: name }, env).error);
  return name;
};
// Its frames put in one line by hand, as the board stores them once someone drags them there.
const byHand = (name) => {
  const file = path.join(DIR, '.lab/boards', `${name}.json`);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  let x = 0;
  for (const f of raw.frames) Object.assign(f, { x, y: 0, auto: undefined }), (x += f.w + 80);
  fs.writeFileSync(file, JSON.stringify(raw));
};
const adder = (name) => (o) => act('add', { name, target: shot(`s${Math.random().toString(36).slice(2)}.png`), ...o }, env);

test('a stored status and branch (frame status went, 11 Dec) are dropped as the board is read', () => {
  const name = board();
  assert.ok(!adder(name)({ label: 'Orders' }).error);
  const file = path.join(DIR, '.lab/boards', `${name}.json`);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(raw.frames[0], { status: 'built', branch: 'feat/orders' });
  fs.writeFileSync(file, JSON.stringify(raw));
  const f = read(DIR, name).frames[0];
  assert.deepEqual([f.status, f.branch, f.label], [undefined, undefined, 'Orders']);
});

test('--replaces keeps the old picture as a version, the frame its place and id', () => {
  const name = board();
  const add = adder(name);
  assert.ok(!add({ label: 'Loaded' }).error);
  const before = read(DIR, name).frames[0];
  const out = add({ replaces: before.id });
  assert.ok(!out.error, out.text);
  assert.match(out.text, /kept as version 1/);
  const f = read(DIR, name).frames.find((g) => g.id === before.id);
  assert.deepEqual([f.x, f.y, f.w, f.label], [before.x, before.y, before.w, 'Loaded']);
  assert.equal(f.versions.length, 1);
  assert.equal(f.versions[0].label, 'Loaded');
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards', name, f.versions[0].file)), 'the old picture is kept');
  assert.ok(fs.existsSync(path.join(DIR, '.lab/boards', name, f.file)));
  assert.equal(read(DIR, name).frames.length, 1, 'no frame added by the replace');
  assert.match(act('list', { name }, env).text, /"Loaded" {2}1 earlier/);
});

test('find: by words in name or id, on one board or all', () => {
  const name = board();
  const add = adder(name);
  add({ label: 'Limit form, empty' });
  add({ label: 'Limit, target typed' });
  add({ label: 'Close drawer' });
  const one = act('find', { name, query: 'limit' }, env).text;
  assert.match(one, /^2 found:/);
  assert.match(one, /"Limit form, empty"/);
  assert.match(act('find', { name, query: 'drawer close' }, env).text, /1 found:\n\S+ .*"Close drawer"/);
  assert.match(act('find', { query: 'close drawer' }, env).text, new RegExp(`1 found:\\n${name}  `), 'every board, each line with its board');
  assert.match(act('find', { name, query: 'nothing here' }, env).text, /Nothing has "nothing here"/);
});

test('a proposal page given again with --replaces: its copy changes, the frame stays', () => {
  act('new', { topic: 'Notes' }, env);
  assert.ok(!act('add', { name: 'notes', target: shot('n1.png'), label: 'Chart' }, env).error);
  const s1 = read(DIR, 'notes').frames[0];
  fs.writeFileSync(path.join(DIR, 'chart.html'), '<h1>Chart bigger</h1><ol><li>Taller chart</li><li>Lighter price axis</li></ol>');
  assert.ok(!act('add', { name: 'notes', target: 'chart.html', for: s1.id, label: 'Chart bigger' }, env).error);
  const p = read(DIR, 'notes').frames.find((f) => f.for === s1.id);
  assert.equal(p.kind, undefined);
  assert.equal(p.src, `/_lab/board/notes/${p.id}`);
  assert.match(act('list', { name: 'notes' }, env).text, /2 options/);
  fs.writeFileSync(path.join(DIR, 'chart2.html'), '<h1>Chart bigger</h1><ol><li>Taller chart only</li></ol>');
  assert.match(act('add', { name: 'notes', target: 'chart2.html', replaces: p.id }, env).text, /Changed/);
  assert.equal(read(DIR, 'notes').frames.length, 2);
  assert.match(act('list', { name: 'notes' }, env).text, /1 option\b/);
});

test('a proposal --for a screen sits beside it, the frames after it moved over; --picked ticks its options', () => {
  act('new', { topic: 'Props' }, env);
  const one = act('add', { name: 'props', target: shot('p1.png'), label: 'Chart' }, env);
  const two = act('add', { name: 'props', target: shot('p2.png'), label: 'Orders' }, env);
  assert.ok(!one.error && !two.error);
  byHand('props');
  const [s1, s2] = read(DIR, 'props').frames;
  fs.writeFileSync(path.join(DIR, 'opts.html'), '<h1>Bigger chart</h1><p>Why.</p><ol><li>Taller</li><li>Lighter axis</li><li><b>Full width</b> hide the side</li></ol>');
  const r = act('add', { name: 'props', target: 'opts.html', for: s1.id }, env);
  assert.match(r.text, new RegExp(`beside ${s1.id}`));
  const b = read(DIR, 'props');
  const p = b.frames.find((f) => f.for === s1.id);
  assert.equal(p.for, s1.id);
  assert.equal(p.x, s1.x + s1.w + 40);
  assert.equal(b.frames.find((f) => f.id === s2.id).x, s2.x + p.w + 40);
  assert.ok(!act('set', { name: 'props', frame: p.id, picked: '1,3' }, env).error);
  assert.deepEqual(read(DIR, 'props').frames.find((f) => f.id === p.id).picked, [1, 3]);
  assert.match(act('list', { name: 'props' }, env).text, /3 options, picked 1 "Taller", 3 "Full width"/);
  assert.match(act('set', { name: 'props', frame: p.id, picked: '4' }, env).text, /1 to 3/);
  assert.match(act('set', { name: 'props', frame: s1.id, picked: '1' }, env).text, /no proposal/);
});

test('board find searches a proposal by its options', () => {
  act('new', { topic: 'Search' }, env);
  assert.ok(!act('add', { name: 'search', target: shot('f1.png'), label: 'Axis' }, env).error);
  fs.writeFileSync(path.join(DIR, 'axis.html'), '<h1>Axis</h1><ol><li><b>Lighter</b> the price labels are too heavy</li></ol>');
  assert.ok(!act('add', { name: 'search', target: 'axis.html', for: read(DIR, 'search').frames[0].id }, env).error);
  assert.match(act('find', { name: 'search', query: 'labels heavy' }, env).text, /1 found/);
});

test('on a board laid out by hand, a picture added or moved --after a frame goes right beside it', () => {
  act('new', { topic: 'After' }, env);
  const one = act('add', { name: 'after', target: shot('a1.png'), label: 'Chart' }, env);
  const two = act('add', { name: 'after', target: shot('a2.png'), label: 'Orders' }, env);
  assert.ok(!one.error && !two.error);
  byHand('after');
  const [s1, s2] = read(DIR, 'after').frames;
  assert.ok(Number.isFinite(s1.x) && Number.isFinite(s2.x));
  const m = act('add', { name: 'after', target: shot('a3.png'), after: s1.id, label: 'Mock' }, env);
  assert.ok(!m.error, m.text);
  let b = read(DIR, 'after');
  const mock = b.frames.find((f) => f.label === 'Mock');
  assert.equal(mock.x, s1.x + s1.w + 40);
  assert.equal(mock.y, s1.y);
  assert.equal(b.frames.find((f) => f.id === s2.id).x, s2.x + mock.w + 40);
  // moved back to the end: beside Orders, and the gap it left closes
  assert.ok(!act('move', { name: 'after', frame: mock.id, after: s2.id }, env).error);
  b = read(DIR, 'after');
  const o2 = b.frames.find((f) => f.id === s2.id);
  assert.equal(o2.x, s2.x);
  assert.equal(b.frames.find((f) => f.id === mock.id).x, o2.x + o2.w + 40);
});

test('a picture set --for a proposal --option N is that option\'s mock: in its option\'s column beside the proposal, listed as a mock', () => {
  act('new', { topic: 'Mocks' }, env);
  const one = act('add', { name: 'mocks', target: shot('m1.png'), label: 'Chart' }, env);
  assert.ok(!one.error);
  byHand('mocks');
  const s1 = read(DIR, 'mocks').frames[0];
  fs.writeFileSync(path.join(DIR, 'mopts.html'), '<h1>Chart</h1><ol><li>Taller</li><li>Lighter</li></ol>');
  assert.ok(!act('add', { name: 'mocks', target: 'mopts.html', for: s1.id }, env).error);
  const p = read(DIR, 'mocks').frames.find((f) => f.for === s1.id && !f.option);
  const m = act('add', { name: 'mocks', target: shot('m2.png'), label: 'Mock' }, env);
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
  act('new', { topic: 'Recs' }, env);
  assert.ok(!act('add', { name: 'recs', target: shot('r1.png'), label: 'Axis' }, env).error);
  fs.writeFileSync(path.join(DIR, 'recs.html'), '<h1>Axis</h1><ol><li>Lighter</li><li>Hidden (recommended)</li><li>Both</li></ol>');
  assert.ok(!act('add', { name: 'recs', target: 'recs.html', for: read(DIR, 'recs').frames[0].id }, env).error);
  assert.match(act('list', { name: 'recs' }, env).text, /3 options, recommended 2\b(?!, none)/);
});

test('a placeholder: an empty frame shaped like the screen it follows, marked building, filled by --replaces with no blank version', () => {
  const name = board();
  const add = adder(name);
  const a = add({ label: 'Withdraw' });
  const id = /Added (\w+)/.exec(a.text)[1];
  const p = act('add', { name, target: 'placeholder', label: 'Withdraw: review', after: id }, env);
  assert.ok(!p.error, p.error);
  const pid = /Added (\w+), a placeholder "Withdraw: review" after/.exec(p.text)?.[1];
  assert.ok(pid, p.text);
  let f = read(DIR, name).frames.find((x) => x.id === pid);
  assert.ok(f.building && f.kind === 'image' && f.h > f.w, 'a phone-shaped blank, being built');
  const r = act('add', { name, target: shot('done.png', 360, 780), replaces: pid }, env);
  assert.match(r.text, /Put the picture in placeholder/);
  f = read(DIR, name).frames.find((x) => x.id === pid);
  assert.equal(f.building, undefined);
  assert.equal(f.versions, undefined, 'the blank is no version');
});

test('a picture frame keeps its picture\'s shape: sides held to 200..4000 together (Leo, 11 Dec: "frames bigger than images")', () => {
  const b = check({ v: 1, frames: [
    { id: 'a', src: '/_lab/board/s/a', kind: 'image', file: 'a.webp', iw: 600, ih: 420, w: 200, h: 140 },
    { id: 'b', src: '/_lab/board/s/b', kind: 'image', file: 'b.webp', iw: 1440, ih: 960, w: 6000, h: 4000 },
  ] }, 's');
  assert.deepEqual(b.frames.map((f) => [f.w, f.h]), [[286, 200], [4000, 2667]]);
});
