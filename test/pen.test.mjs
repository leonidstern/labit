// The pen's line as it is drawn (src/widget/pen.ts): what a move adds to the stroke. Made-up hands, sent as a browser sends
// them: a move a frame (60 a second), holding the places the pen went through since the last (getCoalescedEvents).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { penMove, penPlaces, penAhead } from '../src/widget/pen.ts';

// A hand: where it is at ms t. Its places every 1000/hz ms, the moves a frame; the stroke as drag.ts builds it.
function draw(at, T, { hz = 240, coalesced = true, pen = false, p = 0.5 } = {}) {
  const pn = { at: null, t: 0 };
  const st = [{ x: at(0).x, y: at(0).y }];
  const samples = [];
  for (let t = 0; t <= T; t += 1000 / hz) samples.push({ t, ...at(t), pen, p });
  let from = 1;
  const adds = [];
  for (let f = 1; f * (1000 / 60) <= T; f++) {
    let to = from;
    while (to < samples.length && samples[to].t <= f * (1000 / 60)) to++;
    const list = samples.slice(from, to);
    from = to;
    if (!list.length) continue;
    const add = penMove(pn, st.at(-1), coalesced ? list : [list.at(-1)]);
    adds.push(add.length);
    st.push(...add);
  }
  return { st, adds, pn };
}
const near = (st, x, y) => Math.min(...st.map((q) => Math.hypot(q.x - x, q.y - y)));
// How far the straight pieces of the stroke are from a place.
const toLine = (st, x, y) => {
  let best = Infinity;
  for (let i = 1; i < st.length; i++) {
    const [a, b] = [st[i - 1], st[i]];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const l = dx * dx + dy * dy;
    const u = l ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(x - a.x - u * dx, y - a.y - u * dy));
  }
  return best;
};

test('a straight hand adds a point a move, not a point a place', () => {
  const { adds } = draw((t) => ({ x: 100 + 0.6 * t, y: 200 + 0.2 * t }), 1000);
  assert.ok(Math.max(...adds) <= 2, `most points one move added: ${Math.max(...adds)}`);
  assert.ok(adds.reduce((n, a) => n + a, 0) <= adds.length * 1.1);
});

test('a quick circle keeps the places between the frames: it is nearer the hand than one place a frame gives', () => {
  const circle = (t) => ({ x: 400 + 70 * Math.cos((2 * Math.PI * 2.5 * t) / 1000), y: 300 + 70 * Math.sin((2 * Math.PI * 2.5 * t) / 1000) });
  const err = (st) => Array.from({ length: 150 }, (_, i) => { const q = circle(40 + i * 4); return toLine(st, q.x, q.y); }).reduce((n, v) => n + v, 0) / 150; // on average
  const all = draw(circle, 800, { pen: true });
  const one = draw(circle, 800, { pen: true, coalesced: false });
  assert.ok(all.st.length > one.st.length, `${all.st.length} points against ${one.st.length}`);
  assert.ok(err(all.st) < err(one.st), `${err(all.st).toFixed(2)} px off the circle on average, against ${err(one.st).toFixed(2)}`);
});

test('a sharp turn goes through the hand\'s own turning point (an arrow\'s head, a corner)', () => {
  const corner = (t) => (t < 200 ? { x: 100 + t, y: 300 } : { x: 300, y: 300 - Math.min(t - 200, 150) });
  const { st } = draw(corner, 400);
  assert.ok(near(st, 300, 300) < 2.5, `${near(st, 300, 300).toFixed(1)} px from the corner`);
});

test('the first move of a stroke goes all the way to the pointer (its speed is not known yet)', () => {
  const pn = { at: null, t: 0 };
  const [p] = penMove(pn, { x: 100, y: 100 }, [{ x: 140, y: 100, t: 16, pen: false, p: 0.5 }]);
  assert.deepEqual([p.x, p.y], [140, 100]);
});

test('a slow hand\'s shake is taken out: points are nearer a straight line than the pointer is', () => {
  let r = 5;
  const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
  const { st } = draw((t) => ({ x: 100 + 0.04 * t + (rnd() - 0.5) * 1.2, y: 200 + (rnd() - 0.5) * 1.2 }), 3000, { pen: true });
  const rms = Math.sqrt(st.slice(2).reduce((n, q) => n + (q.y - 200) ** 2, 0) / (st.length - 2));
  assert.ok(rms < 0.3, `rms ${rms.toFixed(2)} px (the pointer's own is 0.35)`);
});

test('a pen\'s pressure sets the width, a mouse\'s speed does', () => {
  const line = (t) => ({ x: 100 + 0.2 * t, y: 200 });
  const pressed = draw(line, 800, { pen: true, p: 0.5 }).st.at(-1).w;
  assert.ok(Math.abs(pressed - (1.5 + 0.5 * 4)) < 0.05, `${pressed}`);
  const mouse = draw(line, 800).st.at(-1).w;
  assert.ok(Math.abs(mouse - (5 - 0.2 * 1.8)) < 0.1, `${mouse}`);
});

test('places: the coalesced moves when the browser has them, else the move itself', () => {
  const m = (x) => ({ pageX: x, pageY: 5, timeStamp: x, pressure: 0.4, pointerType: 'pen' });
  assert.deepEqual(penPlaces({ ...m(3), getCoalescedEvents: () => [m(1), m(2), m(3)] }).map((s) => s.x), [1, 2, 3]);
  assert.deepEqual(penPlaces({ ...m(3), getCoalescedEvents: () => [] }).map((s) => s.x), [3]);
  assert.deepEqual(penPlaces(m(3)).map((s) => s.x), [3]);
});

test('ahead: half of the way to the last predicted place within 24 ms, 20 px at most, nothing when none', () => {
  const e = { pageX: 100, pageY: 100, timeStamp: 0 };
  const p = (x, t) => ({ pageX: x, pageY: 100, timeStamp: t });
  assert.equal(penAhead(e), null);
  assert.equal(penAhead({ ...e, getPredictedEvents: () => [] }), null);
  assert.deepEqual(penAhead({ ...e, getPredictedEvents: () => [p(110, 8), p(120, 17), p(500, 40)] }), { x: 110, y: 100 });
  assert.deepEqual(penAhead({ ...e, getPredictedEvents: () => [p(400, 17)] }), { x: 120, y: 100 });
});
