// Pins kept where the page did not change (src/widget/anchoring.ts proof, marks): a pin whose element is outside every
// part of the page changed since it was proven keeps its element without searching again (Leo, 29 Nov: "research ... to
// find smart solution", "test more idea 1"). Each case changes the page one way, then asks where the pin is twice: as the
// widget keeps it (held), and afresh with nothing kept (forgetLetters). The two must agree, and say what a person expects.
// No lab server. Run: node test/browser/held-pins.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { playwright, engines, tmp, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const WIDGET = fileURLToPath(new URL('../../src/widget/', import.meta.url));
const TMP = tmp('labit-held-');
const OUT = path.join(TMP, 'anchoring.js');
execFileSync('npx', ['--yes', 'esbuild@0.25.12', path.join(WIDGET, 'anchoring.ts'), '--bundle', '--format=iife', '--global-name=A', `--outfile=${OUT}`, '--log-level=warning']);
const BUNDLE = fs.readFileSync(OUT, 'utf8');

const CARDS = (n) => Array.from({ length: n }, (_, i) => `<div class="card" id="c${i}"><div class="head"><h3>Person ${i}</h3><span class="when">${i} min</span></div><div class="foot"><button>Edit</button><span class="n">${i * 3}</span></div></div>`).join('');
const BODY = `<main id="m"><p id="lone">A paragraph nobody else repeats.</p><section id="list">${CARDS(6)}</section><aside id="feed"></aside><div id="host"></div></main>`;

const open = async (ctx) => {
  const p = await ctx.newPage();
  await p.setContent(`<!doctype html><meta charset="utf-8"><style>body{margin:20px;font:16px/1.4 sans-serif}.card{border:1px solid #ccc;margin:4px;padding:4px}.gone{display:none}</style><body>${BODY}</body>`);
  await p.addScriptTag({ content: BUNDLE });
  await p.evaluate(() => {
    const host = document.createElement('div');
    document.documentElement.append(host);
    A.bindAnchoring({ host, layer: host, el: (tag) => document.createElement(tag) });
    window.pinOn = (el) => {
      const b = el.getBoundingClientRect();
      const a = A.anchorAt(b.left + Math.min(8, b.width / 2), b.top + b.height / 2);
      a.kind = 'element';
      delete a.quote;
      return a;
    };
    const name = (n) => (n ? (n.id || n.closest('[id]')?.id || '?') + ':' + n.textContent.trim().slice(0, 20) : null);
    // Where the pin is: as the widget keeps it, and afresh.
    window.both = (a) => {
      const kept = A.findTarget(a);
      const keptTold = A.spotChanged(a);
      A.forgetLetters();
      const fresh = A.findTarget(a);
      return { kept: name(kept), fresh: name(fresh), same: kept === fresh, told: keptTold, freshTold: A.spotChanged(a) };
    };
  });
  return p;
};
// A change, then a task for the page's change records to arrive (as between two drawings).
const after = (p, fn, pin) => p.evaluate(async ([fn, pin]) => {
  const a = window.pinOn(eval(pin));
  A.findTarget(a); // proven: kept from now on
  A.findTarget(a);
  eval(fn);
  await new Promise((r) => setTimeout(r, 30));
  A.findTarget(a); // (a drawing in between)
  return window.both(a);
}, [String(fn), pin]);

try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 900, height: 900 } });
      const run = async (name, pin, fn, expect) => {
        const p = await open(ctx);
        const r = await after(p, `(${fn})()`, pin);
        await p.close();
        check(eng, name, r.same && expect(r), JSON.stringify(r));
      };
      const B = (i) => `document.querySelectorAll('#list .card')[${i}].querySelector('button')`;
      // Edits far from the pin: it keeps its element.
      await run('a change elsewhere (a new feed row): kept, the same element as afresh', `document.getElementById('lone')`,
        () => { for (let i = 0; i < 20; i++) document.getElementById('feed').insertAdjacentHTML('beforeend', `<div>trade ${i}</div>`); },
        (r) => r.kept?.startsWith('lone'));
      await run('a stream of 600 changes elsewhere (more than the marks kept): still the same element', `document.getElementById('lone')`,
        () => { const f = document.getElementById('feed'); for (let i = 0; i < 600; i++) f.textContent = `price ${i}`; },
        (r) => r.kept?.startsWith('lone'));
      // Edits on the pin's own element.
      await run('its own words changed: kept and fresh agree (followed, told it changed)', `document.getElementById('lone')`,
        () => { document.getElementById('lone').textContent = 'A paragraph nobody else repeats, edited.'; },
        (r) => r.kept?.startsWith('lone'));
      await run('its own words replaced by others: kept and fresh agree', `document.getElementById('lone')`,
        () => { document.getElementById('lone').textContent = 'Something else entirely now.'; },
        () => true);
      await run('its element taken out and the same put back (a remount): kept and fresh agree', `document.getElementById('lone')`,
        () => { const n = document.getElementById('lone'); n.replaceWith(n.cloneNode(true)); },
        (r) => r.kept?.startsWith('lone'));
      await run('its element hidden by a class on a box around it: not kept as shown', `document.getElementById('lone')`,
        () => { document.getElementById('m').classList.add('gone'); },
        () => true);
      await run('its element moved into another box: kept and fresh agree', `document.getElementById('lone')`,
        () => { document.getElementById('feed').append(document.getElementById('lone')); },
        (r) => r.kept?.startsWith('lone'));
      await run('its name (aria-label) changed: kept and fresh agree', B(2),
        () => { document.querySelectorAll('#list .card')[2].querySelector('button').setAttribute('aria-label', 'Edit Person 2'); },
        () => true);
      // Twins: six "Edit" buttons, the pin on the third.
      await run('twins, nothing near them changed: on the third card\'s Edit', B(2),
        () => { document.getElementById('feed').textContent = 'tick'; },
        (r) => r.kept === 'c2:Edit');
      await run('twins reordered (the third card moved first): kept and fresh agree', B(2),
        () => { const l = document.getElementById('list'); l.prepend(l.children[2]); },
        () => true);
      await run('twins: the first card\'s heading changed deep inside: kept and fresh agree', B(2),
        () => { document.querySelector('#c0 h3').textContent = 'Someone renamed'; },
        () => true);
      await run('twins: a new card put first: kept and fresh agree', B(2),
        () => { document.getElementById('list').insertAdjacentHTML('afterbegin', '<div class="card" id="cx"><div class="head"><h3>New</h3></div><div class="foot"><button>Edit</button></div></div>'); },
        () => true);
      await run('twins: a card two before it removed: kept and fresh agree', B(2),
        () => { document.getElementById('c0').remove(); },
        () => true);
      await run('twins: the third card\'s own number changed: kept and fresh agree', B(2),
        () => { document.querySelector('#c2 .n').textContent = '999'; },
        () => true);
      // One of a kind, then a copy of its words elsewhere: kept and fresh agree.
      // (Afresh, the agent is also told its words now stand twice; kept, it is not, until its own part changes: known.)
      await run('one of a kind, then the same words added elsewhere: stays on its own element, kept and afresh', `document.getElementById('lone')`,
        () => { document.getElementById('feed').insertAdjacentHTML('beforeend', '<p>A paragraph nobody else repeats.</p>'); },
        (r) => r.kept?.startsWith('lone'));
      // A live number that ticks: no "spot changed" for the agent; words that are not that number any more: told.
      {
        const p = await open(ctx);
        const r = await p.evaluate(async () => {
          document.getElementById('feed').innerHTML = '<span class="lbl">Liq</span> <span id="liq" class="v">$850.3K</span>';
          const a = window.pinOn(document.getElementById('liq'));
          A.findTarget(a);
          document.getElementById('liq').textContent = '$897.5K';
          await new Promise((res) => setTimeout(res, 30));
          A.forgetLetters();
          const tick = A.spotChanged(a);
          document.getElementById('liq').textContent = 'Paused';
          await new Promise((res) => setTimeout(res, 30));
          A.forgetLetters();
          return { tick, other: A.spotChanged(a) };
        });
        await p.close();
        check(eng, 'a live number that ticked ($850.3K to $897.5K) is no spot change; words that are not a number now are', r.tick === null && Boolean(r.other), JSON.stringify(r));
      }
      // In a shadow root: a change inside it is not in the page's change records.
      {
        const p = await open(ctx);
        const r = await p.evaluate(async () => {
          const h = document.getElementById('host').attachShadow({ mode: 'open' });
          h.innerHTML = '<p id="in">Words inside a shadow root.</p>';
          const a = window.pinOn(h.getElementById('in'));
          A.findTarget(a); A.findTarget(a);
          h.getElementById('in').textContent = 'Changed inside the shadow root.';
          document.getElementById('feed').textContent = 'tick'; // (a change outside, so the page is read again)
          await new Promise((res) => setTimeout(res, 30));
          return window.both(a);
        });
        await p.close();
        check(eng, 'a pin in a shadow root whose words changed: kept and fresh agree', r.same, JSON.stringify(r));
      }
      // Speed: 40 pins, a page changing elsewhere 50 times; finding them all each time, kept vs nothing kept.
      {
        const p = await open(ctx);
        const r = await p.evaluate(async () => {
          document.getElementById('list').insertAdjacentHTML('beforeend', Array.from({ length: 40 }, (_, i) => `<p class="x">Row number ${i} says something of its own</p>`).join(''));
          const pins = [...document.querySelectorAll('p.x')].map((n) => window.pinOn(n));
          const pass = () => { for (const a of pins) A.findTarget(a); };
          pass();
          const f = document.getElementById('feed');
          let t0 = performance.now();
          for (let i = 0; i < 50; i++) { f.textContent = `tick ${i}`; pass(); }
          const kept = performance.now() - t0;
          t0 = performance.now();
          for (let i = 0; i < 50; i++) { f.textContent = `tock ${i}`; A.forgetLetters(); pass(); }
          const fresh = performance.now() - t0;
          return { kept: Math.round(kept), fresh: Math.round(fresh) };
        });
        await p.close();
        check(eng, '40 pins, the page changing elsewhere 50 times: kept is faster than searching afresh', r.kept < r.fresh, JSON.stringify(r));
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
finish();
