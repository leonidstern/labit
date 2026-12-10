// A page's sections and their earlier versions (lib/sections.ts): innermost <section id>/<article id> only, a changed one
// keeps its old markup (five at most), nothing in comments or scripts counts, and the page is never written.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tmp, rm } from './harness.mjs';
import { keepChanged, sectionsOf, versionsOf } from '../lib/sections.ts';

const DIR = fs.realpathSync(tmp('sections'));
after(() => rm([DIR]));

test('sections: innermost ones with an id, their inner markup; comments and scripts are not markup', () => {
  const html = `<main><section id="outer"><h2>Out</h2><section id="a"><p>A</p></section><article id="b"><p>B</p></article></section>
  <section><p>no id</p></section><!-- <section id="c">x</section> --><script>"<section id='d'>"</script><section id=e>E</section></main>`;
  const s = sectionsOf(html);
  assert.deepEqual([...s.keys()], ['a', 'b', 'e']);
  assert.equal(s.get('a'), '<p>A</p>');
  assert.equal(s.get('e'), 'E');
  const lab = sectionsOf('<main><section><h2 id="price">Price</h2><p>ten</p></section><section><header><h2 id="plans">Plans</h2></header></section><section><p>x</p><h2 id="late">no</h2></section></main>');
  assert.deepEqual([...lab.keys()], ['price', 'plans'], "a lab page's section is named by the heading it starts with");
});

test('a changed section keeps what it said before, five at most; an unchanged one keeps nothing', () => {
  const page = 'research/pricing.html';
  const v = (t) => sectionsOf(`<section id="a">${t}</section><section id="b">same</section>`);
  let was = v('one');
  for (const [i, t] of ['two', 'three', 'four', 'five', 'six', 'seven'].entries()) {
    const now = v(t);
    assert.deepEqual(keepChanged(DIR, page, was, now, `2026-12-10T00:0${i}:00Z`), ['a']);
    was = now;
  }
  const kept = versionsOf(DIR, page);
  assert.deepEqual(kept.a.map((x) => x.html), ['two', 'three', 'four', 'five', 'six']);
  assert.equal(kept.b, undefined);
  assert.deepEqual(keepChanged(DIR, page, was, v('seven  ')), [], 'whitespace at the ends is no change');
  assert.deepEqual(keepChanged(DIR, page, was, sectionsOf('<section id="z">new</section>')), [], 'a section gone or added keeps nothing');
  assert.deepEqual(versionsOf(DIR, 'never.html'), {});
});
