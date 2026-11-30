// lib/watch.ts: a folder and everything under it, watched. On Linux Node's own recursive watcher sees a file replaced by a
// rename (how the lab writes a board, and how many editors save) once and then never again: the second save is silent.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tmp, rm, sleep } from './harness.mjs';
import { watchTree } from '../lib/watch.ts';

const roots = [];
const mk = () => {
  const d = tmp('watch');
  roots.push(d);
  return d;
};
// Every watcher is closed at the end, also when a check failed before its own close(): a watcher left open keeps the
// test file running for good, and the run hangs with no word of what failed.
const watchers = [];
after(() => {
  for (const w of watchers) w.close();
  rm(roots);
});
const atomic = (file, text) => {
  fs.writeFileSync(`${file}.tmp`, text);
  fs.renameSync(`${file}.tmp`, file);
};
// The names heard so far; waits until `want` has been heard (at most 10 s: a busy computer tells of a change late, and
// the wait ends as soon as it is heard).
const hear = (root, skip) => {
  const heard = [];
  const w = watchTree(root, (event, file) => heard.push(file), skip);
  watchers.push(w);
  const until = async (want, ms = 10_000) => {
    for (let t = 0; t < ms && !want(heard); t += 20) await sleep(20);
    return want(heard);
  };
  // macOS starts telling a watcher of changes a moment after fs.watch returns, and a change made before then is never
  // told, however long the wait. ready() writes a file until it is heard, so a test's own first change counts.
  const ready = async () => {
    for (let i = 0; i < 100 && !heard.includes('.ready'); i++) {
      fs.writeFileSync(path.join(root, '.ready'), String(i));
      await sleep(100);
    }
    assert.ok(heard.includes('.ready'), 'the watcher hears changes');
  };
  return { heard, until, ready, w };
};

test('a file replaced by a rename is heard every time, not only the first', async () => {
  const root = mk();
  fs.writeFileSync(path.join(root, 'pins.json'), '0');
  const { heard, until, ready, w } = hear(root);
  await ready();
  for (let i = 1; i <= 4; i++) {
    const before = heard.filter((f) => f === 'pins.json').length;
    atomic(path.join(root, 'pins.json'), String(i));
    assert.ok(await until((h) => h.filter((f) => f === 'pins.json').length > before), `save ${i} was heard`);
  }
  w.close();
});

test('a file in a folder that appears later is heard, also when it was written before the folder was watched', async () => {
  const root = mk();
  const { heard, until, ready, w } = hear(root);
  await ready();
  fs.mkdirSync(path.join(root, 'pins'));
  fs.writeFileSync(path.join(root, 'pins', 'a.html'), 'one'); // right after the folder: its watcher may not be there yet
  assert.ok(await until((h) => h.includes(path.join('pins', 'a.html'))), 'the first file of a new folder');
  const n = heard.filter((f) => f === path.join('pins', 'a.html')).length;
  atomic(path.join(root, 'pins', 'a.html'), 'two');
  assert.ok(await until((h) => h.filter((f) => f === path.join('pins', 'a.html')).length > n), 'its next replacement');
  w.close();
});

test('a folder removed and made again is watched again', async () => {
  const root = mk();
  fs.mkdirSync(path.join(root, 'sub'));
  const { heard, until, ready, w } = hear(root);
  await ready();
  fs.rmSync(path.join(root, 'sub'), { recursive: true });
  await sleep(100);
  fs.mkdirSync(path.join(root, 'sub'));
  await sleep(100);
  const n = heard.length;
  atomic(path.join(root, 'sub', 'x.json'), '1');
  assert.ok(await until((h) => h.length > n && h.includes(path.join('sub', 'x.json'))));
  w.close();
});

test('a folder skip() names is not watched', async () => {
  const root = mk();
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.mkdirSync(path.join(root, 'src'));
  const { heard, until, ready, w } = hear(root, (rel) => rel.split(path.sep).includes('node_modules'));
  await ready();
  fs.writeFileSync(path.join(root, 'node_modules', 'big.js'), '1');
  fs.writeFileSync(path.join(root, 'src', 'a.js'), '1');
  assert.ok(await until((h) => h.includes(path.join('src', 'a.js'))));
  await sleep(200);
  assert.ok(!heard.some((f) => f.includes('big.js')), 'nothing from the skipped folder');
  w.close();
});

test('nothing is heard after close', async () => {
  const root = mk();
  const { heard, w } = hear(root);
  w.close();
  fs.writeFileSync(path.join(root, 'late.txt'), '1');
  await sleep(200);
  assert.deepEqual(heard, []);
});

test('a folder that is not there throws, as fs.watch does', () => {
  assert.throws(() => watchTree(path.join(os.tmpdir(), 'labit-no-such-folder-' + process.pid), () => {}));
});

// A computer out of watchers (inotify's limit) refuses a folder with ENOSPC; fs.watch is made to do that for two of three.
test('folders the computer has no watcher left for are counted and told once, the rest still heard', { skip: process.platform !== 'linux' }, async () => {
  const root = mk();
  for (const d of ['a', 'b', 'c']) fs.mkdirSync(path.join(root, d));
  const real = fs.watch;
  fs.watch = (dir, ...rest) => {
    if (/[\\/][ab]$/.test(String(dir))) throw Object.assign(new Error('ENOSPC: System limit for number of file watchers reached'), { code: 'ENOSPC' });
    return real(dir, ...rest);
  };
  const told = [];
  let w;
  try {
    const heard = [];
    w = watchTree(root, (event, file) => heard.push(file), () => false, (n) => told.push(n));
    fs.writeFileSync(path.join(root, 'c', 'x.txt'), '1');
    for (let t = 0; t < 2000 && !heard.includes(path.join('c', 'x.txt')); t += 20) await sleep(20);
    assert.ok(heard.includes(path.join('c', 'x.txt')), 'the folder that could be watched is');
  } finally {
    fs.watch = real;
    w?.close();
  }
  assert.deepEqual(told, [2]);
});

test('nothing is told when every folder could be watched', () => {
  const root = mk();
  fs.mkdirSync(path.join(root, 'a'));
  const told = [];
  watchTree(root, () => {}, () => false, (n) => told.push(n)).close();
  assert.deepEqual(told, []);
});

// macOS: the native watcher can stop hearing anything, with no error (Leo, 30 Nov: the pages lab reloaded no page on a save).
// Its probe file goes unheard, so it is made again and healed() is told; saves are heard after that.
test('a watcher that stopped hearing is made again (its probe goes unheard)', { skip: process.platform === 'linux' }, async (t) => {
  const root = mk();
  fs.mkdirSync(path.join(root, '.lab'));
  const real = fs.watch;
  let made = 0;
  // The first watcher is deaf: it hears nothing, as the stopped one did.
  t.mock.method(fs, 'watch', (...a) => (++made === 1 ? Object.assign(real(...a.slice(0, 2), () => {}), {}) : real(...a)));
  const heard = [];
  let healed = 0;
  const w = watchTree(root, (e, f) => heard.push(f), (rel) => rel.startsWith('.'), () => {}, () => healed++, () => true, 900);
  watchers.push(w);
  for (let i = 0; i < 100 && !healed; i++) await sleep(50);
  assert.equal(healed, 1, 'told it was made again');
  assert.equal(made, 2);
  for (let i = 0; i < 100 && !heard.includes('page.html'); i++) {
    fs.writeFileSync(path.join(root, 'page.html'), `<p>${i}`);
    await sleep(100);
  }
  assert.ok(heard.includes('page.html'), 'a save is heard after');
  await sleep(1500);
  assert.equal(healed, 1, 'a watcher that hears its probe is left alone');
  assert.ok(!heard.some((f) => f.startsWith('.lab')), 'the probe is never told as a save');
});

test('with no page open it writes no probe (Leo, 30 Nov: "looks wasteful")', { skip: process.platform === 'linux' }, async () => {
  const root = mk();
  fs.mkdirSync(path.join(root, '.lab'));
  const w = watchTree(root, () => {}, (rel) => rel.startsWith('.'), () => {}, () => {}, () => false, 200);
  watchers.push(w);
  await sleep(700);
  assert.ok(!fs.existsSync(path.join(root, '.lab', 'watching')));
});
