import test from 'node:test';
import assert from 'node:assert/strict';
import * as act from '../lib/boardact.ts';

test("a pin's board in a wait lists the frames on it now, and the archived ones in one line", () => {
  const b = { name: 'b', frames: [{ id: 'a', src: '/_lab/a.html', w: 400, h: 300 }, ...Array.from({ length: 120 }, (_, i) => ({ id: `z${i}`, src: `/_lab/z${i}.html`, w: 400, h: 300, state: 'archived' }))] };
  const all = act.text(b, { origin: 'http://x' });
  const shown = act.text(b, { origin: 'http://x', shown: true });
  assert.ok(all.includes('z119'));
  assert.ok(!shown.includes('z119'));
  assert.match(shown, /\(and 120 archived frames: board list b shows them\)/);
  assert.ok(shown.split('\n').length < 10);
});
