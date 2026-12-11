// Old board pictures go (lib/shots.ts sweep): a shot of a page at a size no board shows, untouched for a day, is deleted
// with its strips; one a board shows, or one taken today, stays.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { tmp, rm } from './harness.mjs';
import { shooter } from '../lib/shots.ts';

const dir = tmp('sweep');
after(() => rm([dir]));
const s = shooter({ dir, url: (src) => src, done: () => {}, anchors: () => [] });
after(() => s.close());
const keyOf = (a) => createHash('sha1').update(`${a.src} ${a.w} ${a.h}`).digest('hex').slice(0, 16);
const put = (a, old) => {
  const k = keyOf(a);
  for (const f of [`${k}.json`, `${k}.webp`, `${k}-0.webp`, `${k}-1.webp`, `${k}~1.webp`]) {
    fs.writeFileSync(`${dir}/${f}`, f.endsWith('json') ? JSON.stringify({ src: a.src, v: 1, w: a.w, h: a.h }) : 'x');
    if (old) fs.utimesSync(`${dir}/${f}`, new Date(Date.now() - 2 * 864e5), new Date(Date.now() - 2 * 864e5));
  }
  return k;
};

test('shots no board shows, a day old, go with their strips; shown or new ones stay', () => {
  const shown = { src: '/a', w: 1280, h: 800 }, resized = { src: '/a', w: 390, h: 844 }, today = { src: '/b', w: 1280, h: 800 };
  const [a, b, c] = [put(shown, true), put(resized, true), put(today, false)];
  assert.equal(s.sweep([shown]), 1);
  const left = fs.readdirSync(dir).sort();
  assert.ok(left.includes(`${a}.webp`) && left.includes(`${a}-1.webp`) && left.includes(`${a}~1.webp`), 'a board shows it');
  assert.ok(left.includes(`${c}.json`), 'taken today');
  assert.deepEqual(left.filter((f) => f.startsWith(b)), [], 'gone, strips and its pictures from before saves too');
  assert.equal(s.sweep([shown]), 0);
});
