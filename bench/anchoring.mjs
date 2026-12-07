// How long the pins take to find their spots again after a page changes, and how many they find: a long page (2,000
// paragraphs under 50 headings, with lists, tables, code blocks, look-alike notes, pictures, links, dialogs, shadow-root
// parts, frames and rows of same buttons) with 200 pins of fourteen kinds, made
// in the page by the widget's own code (anchorAt for a click, a click on words and a click in code; zoneAnchor for an
// area), then the page changed in four steps, one after the other: blocks put in above, anchored words reworded,
// sections moved, pinned elements deleted. After each, every pin is placed again with position() (src/widget/anchoring.ts),
// the widget's entry point for a pin's spot (comments.js render calls it for each pin), and each call is timed in the page.
// Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: node bench/anchoring.mjs (needs playwright; NODE_PATH can point at a node_modules that has it; npx fetches esbuild).
//   ENGINES=chromium,webkit (default chromium)   REPS=3 (the page loaded and pinned again for each)   PINS=200
//   LABEL=after (the results file's suffix)   OPEN=40 (pins opened in the widget after the changes; 0 for none)
//   BUNDLE_MAP=<file> (the module's bundle also written there, with its source map, so a profile can name its functions)
//
// The module is bundled on its own (as test/browser/anchoring-torture.mjs does) and bound to the widget's host in the
// lab's page, beside the widget: the same code, its state its own, so its timing is not mixed with the widget's drawing.
// "warm" is the pass a redraw makes after a change: what the module still holds (a pin's proven element, kept while no
// change touched it) is used. "cold" is every pin proven from nothing (forgetLetters first), as on a page load. The
// change's layout is forced before either (its own column), so the first pin doesn't pay for it.
// Outcomes, read per pin after the warm pass: found (its element is the one it was made on), lost (taken off the page,
// "moved"), wrong (placed, on another element; for a deleted element, anywhere). "gone ok": deleted ones it took off.
// The steps add up: the move is done on the page the inserts and rewording made. "none" is the page as made.
// The pins are also posted to the lab (once, through its API): "widget" is what the widget itself shows 1.5 s after the
// change (pins drawn / of them lost), and in Chromium its script time in that while (CDP, the module's own work is not in it).
// Chromium's clock steps in 0.1 ms here, WebKit's in whole ms: per pin, read WebKit's mean, not its p95.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync, execFileSync } from 'node:child_process';
import { claimPort } from '../test/browser/port.mjs';
import { playwright, engines, tmp, labEnv, startLab, labUp, stopLab, sleep } from '../test/browser/harness.mjs';

const pw = playwright();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPS = Number(process.env.REPS || 3);
const PINS = Number(process.env.PINS || 200);
const OPEN = Number(process.env.OPEN ?? 40);
const SIZE = { width: 1440, height: 900 };
const SETTLE = 1500;

// ---------- the page ----------
// Seeded words, so every run makes the same page: most paragraphs say something of their own; every fourth section
// has a note that says the same as the others (look-alikes, as real pages have).
let seed = 7;
const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
const VOCAB = 'account action active address admin agent alert amount answer api app archive area audio author backup balance banner billing block board body border branch browser budget build button cache calendar camera card cart change channel chart check client clip cloud code colour column comment commit config contact content cookie copy cost count cover credit cursor dashboard data date debug default delete deploy design device dialog digest discount display domain draft drawer edit editor email engine error event export feature feed field file filter folder font footer form frame gallery graph grid group guide header heading help history home host icon image import inbox index input invoice issue item key label layer layout lead level library license limit line link list load locale lock log login logo margin market media member menu message meter metric mode modal module monitor month motion name network note notice number offer order owner page panel partner password path payment period picture pin plan player plugin point policy popup port post preview price print profile project prompt queue quota range rate record refund region release report request reset result review role route row rule sample scale schedule scheme screen script search section session setting share sheet shipping signal size slide slot source space status step storage store stream style summary support switch sync tab table tag task team template term test text theme thread ticket time timer title toast token tool topic total track trade trial update upload usage user value version video view volume wallet webhook widget window word work zone'.split(' ');
const sentence = (n) => {
  const w = Array.from({ length: n }, () => VOCAB[Math.floor(rnd() * VOCAB.length)]);
  w[0] = w[0][0].toUpperCase() + w[0].slice(1);
  return w.join(' ');
};
const NOTE = 'See the release notes for what changed in this part and when.';
function longPage() {
  const out = [];
  let para = 0;
  for (let s = 0; s < 50; s++) {
    const body = [`<h2>${s + 1}. ${sentence(3)}</h2>`];
    for (let sub = 0; sub < 2; sub++) {
      body.push(`<h3>${sentence(4)}</h3>`);
      for (let i = 0; i < 20; i++, para++) body.push(`<p>${sentence(18 + Math.floor(rnd() * 22))}. ${sentence(6 + Math.floor(rnd() * 8))}.</p>`);
      if (sub === 0) body.push(`<ul>${Array.from({ length: 5 }, () => `<li>${sentence(5 + Math.floor(rnd() * 6))}</li>`).join('')}</ul>`);
    }
    if (s % 4 === 1) body.push(`<p class="note">${NOTE}</p>`);
    if (s % 5 === 2) body.push(`<table><thead><tr><th>Name</th><th>Plan</th><th>Seats</th></tr></thead><tbody>${Array.from({ length: 6 }, (_, r) => `<tr><td>${sentence(2)}</td><td>${sentence(1)}</td><td>${(r + 2) * (s + 1)}</td></tr>`).join('')}</tbody></table>`);
    if (s % 3 === 0) body.push(`<pre><code>${Array.from({ length: 8 }, (_, l) => `${'  '.repeat(l % 3)}const ${VOCAB[(s * 8 + l) % VOCAB.length]}${l} = await load('${VOCAB[(s * 13 + l) % VOCAB.length]}', { limit: ${(l + 1) * 10} });`).join('\n')}</code></pre>`);
    if (s % 6 === 4) body.push(`<div class="callout"><b>${sentence(2)}</b><p>${sentence(16)}.</p></div>`);
    // What real pages also hold: pictures, links in the words, dialogs opened by a button, parts in a shadow root,
    // a frame, and rows of buttons that all say the same.
    if (s % 7 === 3) body.push(`<figure><img alt="${sentence(3)}" width="640" height="200" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='200'%3E%3Crect width='640' height='200' fill='%23${(0x334455 + s * 4099).toString(16).slice(-6)}'/%3E%3C/svg%3E"><figcaption>${sentence(6)}</figcaption></figure>`);
    if (s % 4 === 2) body.push(`<p class="linked">Read <a href="#s${s}">${sentence(3)}</a> before the ${sentence(4)}.</p>`);
    if (s % 8 === 5) body.push(`<button class="opener" onclick="this.nextElementSibling.show()">Open ${VOCAB[(s * 11) % VOCAB.length]} settings</button><dialog><h3>${sentence(3)}</h3><p>${sentence(14)}.</p><button onclick="this.closest('dialog').close()">Done</button></dialog>`);
    if (s % 9 === 4) body.push(`<lab-part data-words="${sentence(12)}."></lab-part>`);
    if (s % 10 === 6) body.push(`<iframe title="${sentence(2)}" width="600" height="140" srcdoc="<p style='font:16px system-ui'>${sentence(20)}.</p>"></iframe>`);
    if (s % 5 === 0) body.push(`<div class="choices">${Array.from({ length: 6 }, () => '<button>Choose</button>').join(' ')}</div>`);
    out.push(`<section>${body.join('\n')}</section>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A long page</title><style>
body{margin:0;font:16px/1.55 system-ui,sans-serif;color:#222;background:#fff}main{max-width:820px;margin:0 auto;padding:32px}
h2{margin:40px 0 10px}h3{margin:24px 0 8px}table{border-collapse:collapse;width:100%;margin:16px 0}td,th{border-bottom:1px solid #eee;padding:6px 8px;text-align:left}
pre{background:#f5f5f7;padding:14px;border-radius:8px;overflow:auto;font:13px/1.5 ui-monospace,monospace}.note{color:#666;font-style:italic}
.callout{border:1px solid #cde;background:#f4f8fc;border-radius:10px;padding:12px 16px;margin:16px 0}</style></head>
<script>customElements.define('lab-part', class extends HTMLElement { connectedCallback() { if (!this.shadowRoot) this.attachShadow({ mode: 'open' }).innerHTML = '<p style="margin:16px 0">' + this.dataset.words + '</p>'; } });</script>
<body><main><h1>A long page</h1>
${out.join('\n')}
</main></body></html>`;
}

// ---------- the lab ----------
const DIR = tmp('labit-anchoring-');
const PORT = claimPort(12500, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'long.html'), longPage());
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));

// The anchoring module on its own (see above).
const BUILD = tmp('labit-anchoring-build-');
fs.writeFileSync(path.join(BUILD, 'entry.ts'), `export * from ${JSON.stringify(fileURLToPath(new URL('../src/widget/anchoring.ts', import.meta.url)))};\n`);
execFileSync('npx', ['--yes', 'esbuild@0.25.12', path.join(BUILD, 'entry.ts'), '--bundle', '--format=iife', '--global-name=__anchoring', `--outfile=${path.join(BUILD, 'anchoring.js')}`, '--log-level=warning', ...(process.env.BUNDLE_MAP ? ['--sourcemap=inline'] : [])]);
const BUNDLE = fs.readFileSync(path.join(BUILD, 'anchoring.js'), 'utf8') + (process.env.BUNDLE_MAP ? '\n//# sourceURL=anchoring-bench.js\n' : '');
if (process.env.BUNDLE_MAP) fs.writeFileSync(process.env.BUNDLE_MAP, BUNDLE);
fs.rmSync(BUILD, { recursive: true, force: true, maxRetries: 5 });

// ---------- in the page ----------
// The pins: PINS of them, spread evenly down the page over eight kinds (shares of PINS).
const KINDS = { para: 0.2, word: 0.13, heading: 0.1, li: 0.1, cell: 0.075, code: 0.075, area: 0.05, twin: 0.05, img: 0.04, link: 0.05, dialog: 0.04, shadow: 0.03, frame: 0.02, button: 0.04 };
function makePins([kinds, total]) {
  const lib = window.__anchoring;
  const host = document.querySelector('[data-lab-comments]');
  lib.bindAnchoring({ host, layer: host, el: (tag) => document.createElement(tag) });
  const main = document.querySelector('main');
  const of = {
    para: [...main.querySelectorAll('section > p:not(.note):not(.linked)')],
    word: [...main.querySelectorAll('section > p:not(.note):not(.linked)')].filter((_, i) => i % 2 === 1), // (not the same ones as para, mostly)
    heading: [...main.querySelectorAll('h2, h3')],
    li: [...main.querySelectorAll('li')],
    cell: [...main.querySelectorAll('td')],
    code: [...main.querySelectorAll('pre code')],
    area: [...main.querySelectorAll('ul, .callout')],
    twin: [...main.querySelectorAll('p.note')],
    img: [...main.querySelectorAll('figure img')],
    link: [...main.querySelectorAll('p.linked a')],
    dialog: [...main.querySelectorAll('dialog p')],
    shadow: [...main.querySelectorAll('lab-part')].map((x) => x.shadowRoot.querySelector('p')),
    frame: [...main.querySelectorAll('iframe')],
    button: [...main.querySelectorAll('.choices button')],
  };
  // The dialogs open, as a person opens one to pin in it (by its button: the module notes what opened it).
  for (const b of main.querySelectorAll('button.opener')) b.click();
  // A word's box: the nth word of the element's text (its middle, away from both ends).
  const wordAt = (el, nth) => {
    const t = el.firstChild;
    const re = /\S+/g;
    let m, k = 0;
    while ((m = re.exec(t.data)) && k++ < nth);
    const r = document.createRange();
    r.setStart(t, m.index);
    r.setEnd(t, m.index + m[0].length);
    return r.getBoundingClientRect();
  };
  // A line of a code block: its 3rd line's first letters.
  const codeLine = (el) => {
    const t = el.firstChild;
    const from = t.data.split('\n').slice(0, 2).join('\n').length + 1;
    const r = document.createRange();
    r.setStart(t, from + 4);
    r.setEnd(t, from + 10);
    return r.getBoundingClientRect();
  };
  const pins = [];
  let made = 0, unlike = 0;
  for (const [kind, share] of Object.entries(kinds)) {
    const want = Math.round(share * total), list = of[kind];
    for (let j = 0; j < want && list.length; j++) {
      const el = list[Math.floor(((j + 0.5) * list.length) / want)];
      el.scrollIntoView({ block: 'center' });
      const r = el.getBoundingClientRect();
      let anchor;
      if (kind === 'word') {
        const w = wordAt(el, 8);
        anchor = lib.anchorAt(w.left + w.width / 2, w.top + w.height / 2, true);
      } else if (kind === 'code') {
        const w = codeLine(el);
        anchor = lib.anchorAt(w.left + w.width / 2, w.top + w.height / 2);
      } else if (kind === 'area') anchor = lib.zoneAnchor({ x0: r.left + r.width * 0.06, y0: r.top + r.height * 0.06, x1: r.left + r.width * 0.94, y1: r.top + r.height * 0.94 });
      else anchor = lib.anchorAt(r.left + 5, r.top + Math.min(8, r.height / 2));
      // What it is on: the element the module proves for it now, before anything changed (for an area, its box).
      const truth = lib.findTarget(anchor);
      made++;
      if (!truth) continue;
      if (truth !== el && !el.contains(truth) && !truth.contains(el)) unlike++;
      pins.push({ kind, anchor, truth, el });
    }
  }
  scrollTo(0, 0);
  window.__pins = pins;
  return { made, kept: pins.length, unlike, anchors: pins.map((p) => ({ kind: p.kind, anchor: p.anchor })) };
}

// One step: the change (none for the first), its layout, the warm pass, the cold pass, and each pin's outcome.
function step(name) {
  const lib = window.__anchoring;
  const pins = window.__pins;
  const main = document.querySelector('main');
  const sections = () => [...main.querySelectorAll(':scope > section')];
  const live = (k) => pins.filter((p, i) => p.kind === k && p.truth.isConnected && (i % 4 === 1));
  const changes = {
    none() {},
    // Blocks put in above: a new part at the top (heading, two paragraphs, a list), and a note after every second
    // section's heading.
    insert() {
      main.querySelector('h1').insertAdjacentHTML('afterend', '<section><h2>What is new this week</h2><p>Several parts of this page were rewritten and a few were moved around.</p><p>Read the summary first, then the parts that changed.</p><ul><li>New export button</li><li>Faster search</li><li>Fewer settings</li><li>Dark mode</li></ul></section>');
      sections().forEach((s, i) => i % 2 === 0 && s.querySelector('h2')?.insertAdjacentHTML('afterend', `<p class="added">Added in this round: a short paragraph number ${i} so everything below moves down.</p>`));
    },
    // Anchored words reworded, a quarter of each kind (the element stays the same element): a heading gets a word, a
    // paragraph's last word changes (a word pin's own word is never the one changed), a list item and a cell get words
    // in front, a code block gets a new first line.
    reword() {
      for (const p of live('heading')) p.truth.textContent += ' (beta)';
      for (const p of [...live('para'), ...live('word')]) p.truth.textContent = p.truth.textContent.replace(/(\S+)\.$/, 'revised.');
      for (const p of live('li')) p.truth.textContent = `Now: ${p.truth.textContent}`;
      for (const p of live('cell')) p.truth.textContent = `${p.truth.textContent} (edited)`;
      for (const p of live('code')) p.truth.textContent = `// updated\n${p.truth.textContent}`;
    },
    // Six sections moved: three to the end, three to just after the first.
    move() {
      const s = sections();
      const pick = [5, 13, 21, 29, 37, 45].map((i) => s[i]).filter(Boolean);
      pick.slice(0, 3).forEach((x) => main.append(x));
      pick.slice(3).forEach((x) => sections()[0].after(x));
    },
    // A tenth of the pinned elements deleted.
    delete() {
      pins.forEach((p, i) => i % 10 === 5 && p.truth.isConnected && p.truth.remove());
    },
  };
  const t0 = performance.now();
  changes[name]();
  const t1 = performance.now();
  void document.body.offsetHeight; // the change laid out
  const layout = performance.now() - t1;
  const pass = (cold) => {
    if (cold) lib.forgetLetters();
    const ms = [];
    const at = [];
    const s0 = performance.now();
    for (const p of pins) {
      const s = performance.now();
      at.push(lib.position(p.anchor));
      ms.push(performance.now() - s);
    }
    return { total: performance.now() - s0, ms, at };
  };
  const warm = pass(false);
  // The outcome of each pin, as the warm pass left it (findTarget answers from what it just read).
  const outcome = (p, at) => (!p.truth.isConnected ? (at.moved ? 'gone ok' : 'wrong') : at.moved ? 'lost' : lib.findTarget(p.anchor) === p.truth ? 'found' : 'wrong');
  const outs = pins.map((p, i) => outcome(p, warm.at[i]));
  const cold = pass(true);
  const differ = pins.filter((p, i) => outcome(p, cold.at[i]) !== outs[i]).length;
  return { change: t1 - t0, layout, warm: { total: warm.total, ms: warm.ms }, cold: { total: cold.total, ms: cold.ms }, outs, kinds: pins.map((p) => p.kind), present: pins.map((p) => p.truth.isConnected), differ };
}

// What the widget itself shows: its pins, and of them the ones it took off the page.
const widgetNow = () => {
  const r = document.querySelector('[data-lab-comments]')?.shadowRoot;
  const pins = r ? [...r.querySelectorAll('button.pin')] : [];
  return { pins: pins.length, lost: pins.filter((p) => p.classList.contains('moved')).length };
};

// ---------- run ----------
const STEPS = ['none', 'insert', 'reword', 'move', 'delete'];
const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const f1 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(1));
const f3 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(3));
const rows = [];
const kindRows = [];
const notes = [];
let posted = false;

async function runEngine(eng, token) {
  const browser = await pw[eng].launch();
  try {
    const ctx = await browser.newContext({ viewport: SIZE });
    await ctx.addInitScript(() => { try { localStorage.setItem('lab-name', 'bench'); localStorage.setItem('lab-on', '1'); } catch {} });
    await ctx.addInitScript({ content: `${BUNDLE};window.__anchoring = __anchoring;` });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    const cdp = eng === 'chromium' ? await ctx.newCDPSession(p) : null;
    await cdp?.send('Performance.enable');
    const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value * 1000;
    const per = Object.fromEntries(STEPS.map((s) => [s, { warm: [], cold: [], warmMs: [], coldMs: [], layout: [], outs: [], kinds: [], present: [], differ: 0, widget: [], widgetMs: [] }]));
    for (let rep = 0; rep < REPS; rep++) {
      await p.goto(`${B}/long`);
      await p.waitForFunction(() => window.__anchoring && [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 20000 });
      await sleep(800);
      const made = await p.evaluate(makePins, [KINDS, PINS]);
      if (rep === 0) notes.push(`${eng}: ${made.kept} pins of ${made.made} made${made.unlike ? `, ${made.unlike} of them proven on an element other than the one clicked (nor inside it)` : ''}`);
      if (!posted) {
        // The same pins in the lab, for the widget to draw (once: the next engine's widget draws these).
        posted = true;
        for (const [i, { kind, anchor }] of made.anchors.entries()) {
          const res = await fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'x-lab-admin': token }, body: JSON.stringify({ page: '/long', name: 'bench', text: `pin ${i + 1} (${kind})`, anchor }) });
          if (!res.ok) throw new Error(`pin ${i}: ${res.status} ${await res.text()}`);
        }
        await p.reload();
        await p.waitForFunction(() => window.__anchoring && [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')), null, { timeout: 20000 });
        await sleep(800);
        await p.evaluate(makePins, [KINDS, PINS]);
      }
      await sleep(SETTLE);
      for (const name of STEPS) {
        const got = await p.evaluate(step, name);
        const s0 = cdp ? await script() : 0;
        await sleep(SETTLE); // the widget redraws; the module's 400 ms wait for pins it lost runs out
        const x = per[name];
        x.widgetMs.push(cdp ? (await script()) - s0 : NaN);
        x.widget.push(await p.evaluate(widgetNow));
        x.warm.push(got.warm.total);
        x.cold.push(got.cold.total);
        x.warmMs.push(...got.warm.ms);
        x.coldMs.push(...got.cold.ms);
        x.layout.push(got.layout);
        x.outs.push(...got.outs);
        x.kinds.push(...got.kinds);
        x.present.push(...got.present);
        x.differ += got.differ;
      }
      // Pins opened in the widget, once (first run): OPEN of them, spread over the ones it shows on the page, each hovered
      // (its card), clicked (its thread, the words it is on marked, an area drawn) and closed again. ms: from the click
      // to the thread showing its first message, as this script sees it (round trips to the browser included).
      if (rep === 0 && OPEN) {
        const shown = await p.locator('button.pin:not(.moved)').count();
        const ms = [];
        for (let i = 0; i < Math.min(OPEN, shown); i++) {
          const pin = p.locator('button.pin:not(.moved)').nth(Math.floor(((i + 0.5) * shown) / Math.min(OPEN, shown)));
          try {
            await pin.hover({ timeout: 3000 });
            const t = performance.now();
            await pin.click({ timeout: 3000 });
            await p.waitForFunction(() => [...document.querySelectorAll('[data-lab-comments]')].some((n) => n.shadowRoot?.querySelector('.msg')), null, { timeout: 3000 });
            ms.push(performance.now() - t);
            await p.keyboard.press('Escape');
            await p.waitForFunction(() => ![...document.querySelectorAll('[data-lab-comments]')].some((n) => n.shadowRoot?.querySelector('.msg')), null, { timeout: 3000 }).catch(() => {});
          } catch {}
        }
        const o = [...ms].sort((a, b) => a - b);
        notes.push(`${eng}: ${ms.length} of ${Math.min(OPEN, shown)} pins opened in the widget, ${f1(med(o))} ms median from click to thread, p95 ${f1(pct(o, 0.95))} ms`);
      }
      console.log(`${eng} run ${rep + 1}: ${STEPS.map((s) => `${s} ${f1(per[s].warm.at(-1))}/${f1(per[s].cold.at(-1))} ms`).join(', ')}`);
    }
    for (const name of STEPS) {
      const x = per[name];
      const n = x.outs.length / REPS;
      const count = (o) => x.outs.filter((y) => y === o).length / REPS;
      const present = x.present.filter(Boolean).length / REPS;
      const w = [...x.warmMs].sort((a, b) => a - b), c = [...x.coldMs].sort((a, b) => a - b);
      const wl = x.widget.at(-1);
      rows.push({ eng, change: name, pins: n, present, warm: med(x.warm), warmPin: mean(x.warmMs), warmP95: pct(w, 0.95), warmMax: w.at(-1), cold: med(x.cold), coldPin: mean(x.coldMs), coldP95: pct(c, 0.95), coldMax: c.at(-1), layout: med(x.layout), found: (100 * count('found')) / (present || 1), lost: count('lost'), wrong: count('wrong'), goneOk: count('gone ok'), gone: n - present, widget: wl ? `${wl.pins}/${wl.lost}` : '-', widgetMs: med(x.widgetMs) });
      if (x.differ) notes.push(`${eng} ${name}: ${x.differ / REPS} pins came out otherwise from nothing (cold) than as the module held them (warm)`);
      const byKind = {};
      x.outs.forEach((o, i) => {
        const k = (byKind[x.kinds[i]] ||= { found: 0, present: 0 });
        if (x.present[i]) k.present++;
        if (o === 'found') k.found++;
      });
      kindRows.push({ eng, change: name, byKind });
    }
    await ctx.close();
  } finally {
    await browser.close();
  }
}

const server = startLab(DIR, labEnv(), { stdio: 'ignore' });
try {
  await labUp(B);
  const token = JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8')).token;
  for (const eng of engines('chromium')) await runEngine(eng, token);
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}

const table = (cols, list) => [cols.map(([h, , w]) => h.padEnd(w)).join('  '), ...list.map((r) => cols.map(([, get, w]) => get(r).padEnd(w)).join('  '))].map((l) => l.trimEnd()).join('\n');
const main = table([
  ['engine', (r) => r.eng, 8], ['change', (r) => r.change, 6], ['pins', (r) => String(r.pins), 4],
  ['warm ms', (r) => f1(r.warm), 7], ['ms/pin', (r) => f3(r.warmPin), 6], ['p95/pin', (r) => f3(r.warmP95), 7], ['max', (r) => f1(r.warmMax), 5],
  ['cold ms', (r) => f1(r.cold), 7], ['ms/pin', (r) => f3(r.coldPin), 6], ['p95/pin', (r) => f3(r.coldP95), 7], ['max', (r) => f1(r.coldMax), 5],
  ['layout', (r) => f1(r.layout), 6], ['found', (r) => `${f1(r.found)}%`, 6], ['lost', (r) => String(r.lost), 4], ['wrong', (r) => String(r.wrong), 5],
  ['gone ok', (r) => `${r.goneOk}/${r.gone}`, 7], ['widget', (r) => r.widget, 7], ['widget ms', (r) => f1(r.widgetMs), 9],
], rows);
const kinds = Object.keys(KINDS);
const byKind = table([['engine', (r) => r.eng, 8], ['change', (r) => r.change, 6], ...kinds.map((k) => [k, (r) => (r.byKind[k] ? `${r.byKind[k].found / REPS}/${r.byKind[k].present / REPS}` : '-'), Math.max(k.length, 7)])], kindRows);
let commit = '';
try {
  commit = execSync('git log -1 --format=%h\\ %s', { cwd: HERE, encoding: 'utf8' }).trim();
  if (execSync('git status --porcelain -- ../src', { cwd: HERE, encoding: 'utf8' }).trim()) commit += ' + uncommitted changes in src';
} catch {}
const date = new Date().toLocaleDateString('sv'); // yyyy-mm-dd, this computer's day
const out = `pins found again after a page change, ${date}
code: ${commit}
machine: ${os.cpus()[0].model}, ${os.cpus().length} cores, load ${os.loadavg().map((n) => n.toFixed(1)).join(' ')}; window ${SIZE.width}×${SIZE.height}, headless; ${REPS} runs, pooled (totals: median)
a page of 2,000 paragraphs, ${PINS} pins asked for; each change on top of the ones before it.
warm/cold ms: all pins placed with position(), as a redraw after the change / from nothing. layout: the change's own layout.
found: of the pins whose element is still there. gone ok: deleted ones taken off the page, of those deleted. widget: pins drawn/lost.

${main}

found by kind of pin (found/still there):

${byKind}

${notes.join('\n')}
`;
console.log(`\n${out}`);
fs.mkdirSync(path.join(HERE, 'results'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'results', `anchoring-${date}${process.env.LABEL ? `-${process.env.LABEL}` : ''}.txt`), out);
