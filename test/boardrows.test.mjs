// A board on a phone keeps its rows (src/board/rows.ts): rows by y, top to bottom; frames in a row by x, a phone's width
// each; a row's name from the board, else its labels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneRows, PHONE } from '../src/board/rows.ts';
import { check } from '../lib/board.ts';

const pic = (id, x, y, label, w = 360, h = 783) => ({ id, x, y, w, h, kind: 'image', label });

test('rows as stored: by y (within half a frame), each laid side by side at a phone width in x order', () => {
  const { frames, rows } = phoneRows([
    pic('c', 800, 0, 'Home · c'), pic('a', 0, 0, 'Home · a'), pic('b', 400, 30, 'Home · b'),
    pic('d', 0, 1000, 'Token · d'), pic('e', 400, 1000, 'Token · e'),
    pic('m', 0, 9023, 'M1 before · x'), pic('n', 400, 9023, 'M1 after · x'),
  ]);
  assert.deepEqual(rows.map((r) => r.ids), [['a', 'b', 'c'], ['d', 'e'], ['m', 'n']]);
  const at = Object.fromEntries(frames.map((f) => [f.id, f]));
  assert.deepEqual(['a', 'b', 'c'].map((id) => at[id].x), [0, 470, 940], 'side by side, 80 apart');
  assert.ok(['a', 'b', 'c'].every((id) => at[id].y === 0), 'one row, one y');
  assert.ok(at.d.y > at.a.y + at.a.h && at.m.y > at.d.y + at.d.h, 'rows stacked top to bottom, apart');
  assert.deepEqual([at.a.w, at.a.h, at.a.ow, at.a.oh], [PHONE, Math.round((PHONE * 783) / 360), 360, 783], 'a phone width, its shape kept, its stored size as ow, oh');
});

test('row names: what all its labels start with, else the first one\'s', () => {
  const fs = [pic('a', 0, 0, 'Home · a'), pic('b', 400, 0, 'Home · b'), pic('m', 0, 1000, 'M1 before · x'), pic('n', 400, 1000, 'M1 after · x'), pic('p', 0, 2000, 'plain')];
  assert.deepEqual(phoneRows(fs).rows.map((r) => r.name), ['Home', 'M1 before', '']);
});

test('a page frame keeps its shape, as its picture does; a tall frame and a short one in a row stay one row', () => {
  const { frames, rows } = phoneRows([{ id: 'a', x: 0, y: 0, w: 1280, h: 800 }, { id: 'b', x: 1400, y: 300, w: 1280, h: 800 }]);
  assert.equal(rows.length, 1);
  assert.ok(frames.every((f) => f.h === Math.round((390 * 800) / 1280)));
});

test('a board file\'s rows and a frame\'s row are dropped as it is read (rows went, Leo 11 Dec)', () => {
  const b = check({ rows: ['Signed out', 'Motion'], frames: [{ id: 'a', src: '/x', w: 1280, h: 800, row: 'Motion' }] }, 'r');
  assert.equal(b.rows, undefined);
  assert.equal(b.frames[0].row, undefined);
});
