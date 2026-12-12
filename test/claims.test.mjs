// The claim check (ci/metrics.mjs unprovenClaims): a speed or comparison claim in the docs needs its proof beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkClaims } from '../ci/metrics.mjs';

const doc = (text) => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'claims-')), 'doc.md'); fs.writeFileSync(f, text); return f; };
const prints = (out, status = 0) => () => ({ out, err: '', status });

test('a claim with no proof fails', () => {
  const p = checkClaims([doc('lay is 2.5× faster than HTML.\n')], prints(''));
  assert.equal(p.length, 1);
  assert.match(p[0], /"2\.5× faster".*no <!-- measured/);
});

test('a timed claim with no proof fails, one in a code block does not count', () => {
  assert.equal(checkClaims([doc('A screen compiles in 8 ms.\n\n```\nsleep in 3 s\n```\n')], prints('')).length, 1);
});

test('a measured claim passes when the command prints a number within 10%', () => {
  assert.deepEqual(checkClaims([doc('lay is 2.5× faster. <!-- measured: node bench.mjs -->\n')], prints('ratio 2.6\n')), []);
});

test('a stale number fails: the command printed something else', () => {
  const p = checkClaims([doc('Compiles in 8 ms.\n<!-- measured: node bench.mjs -->\n')], prints('12.4 ms\n'));
  assert.equal(p.length, 1);
  assert.match(p[0], /printed 12\.4/);
});

test('a wider tolerance can be given', () => {
  assert.deepEqual(checkClaims([doc('Compiles in 8 ms. <!-- measured: node bench.mjs ±60% -->\n')], prints('12.4\n')), []);
});

test('a failing command fails the claim', () => {
  assert.match(checkClaims([doc('30% fewer lines. <!-- measured: node gone.mjs -->\n')], prints('', 1))[0], /failed/);
});

test('a source link stands for a number that is not ours', () => {
  assert.deepEqual(checkClaims([doc('iOS defaults to about 250 ms.\n<!-- source: https://developer.apple.com/x -->\n')], prints('')), []);
});

test('the proof counts only in its own paragraph', () => {
  assert.equal(checkClaims([doc('In 8 ms.\n\nOther text. <!-- source: https://example.com -->\n')], prints('')).length, 1);
});
