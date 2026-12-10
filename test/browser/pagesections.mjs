// A page's sections get a board frame's signals, in real browsers (WebKit and Chrome's engine). Not part of `npm test`; CI
// runs it in the `browser` job. Run: node test/browser/pagesections.mjs (needs playwright).
//
// Leo, 10 Dec ("what from boards can be on pages as well": 1, 2, 3): a section changed since this browser last showed it has
// a blue dot until it has been in view a moment (kept in this browser, never in the page); a section with a pin Claude is on
// glows faintly; a section the lab saw rewritten keeps what it said, ‹ › to look at it in place, the page's own untouched.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { claimPort } from './port.mjs';
import { LAB, playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const until = async (ok, ms = 10000) => { let v; for (let t = 0; t < ms; t += 150) { v = await ok(); if (v) return v; await sleep(150); } return v; };
const html = (a, b) => `<!doctype html><meta charset="utf-8"><title>s</title><body style="margin:40px;font:16px system-ui">
<section id="a" style="height:300px"><h2>Pricing</h2><p id="pa">${a}</p></section>
<div style="height:1400px"></div>
<section style="height:300px"><h2 id="b">Plans</h2><p id="pb">${b}</p></section></body>`;

for (const [n, eng] of engines().entries()) {
  const dir = tmp('labit-sections-');
  const port = String(claimPort(8400 + n * 40, 30));
  const B = `http://localhost:${port}`;
  const env = labEnv({ LAB_SETTLE_MS: '0' }, { settings: false });
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, html('ten a month', 'three plans'));
  const server = startLab(dir, env, { root: '.', port });
  await labUp(B);
  const cli = (...args) => new Promise((done) => execFile(process.execPath, [LAB, ...args], { cwd: dir, env }, (err, out, errOut) => done({ code: err?.code ?? 0, out: out + errOut })));
  const browser = await pw[eng].launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await ctx.addInitScript(() => localStorage.setItem('lab-name', 'leo'));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('pageerror', e.message));
    const marks = () => p.evaluate(() => [...(document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('[data-lab-sections]')?.shadowRoot?.querySelectorAll('.m') || [])].map((m) => m.className.replace('m ', '') + (m.textContent ? `:${m.textContent}` : '')).sort().join(' '));
    const seen = () => p.evaluate(() => JSON.parse(localStorage.getItem('lab-page-seen:/index') || 'null'));
    await p.goto(B + '/');
    const first = await until(seen);
    check(eng, 'a first visit marks every section as seen: nothing new', first && 'a' in first && 'b' in first && !(await marks()).includes('dot'), JSON.stringify([first, await marks()]));

    // Claude rewrites both sections; the page reloads. The one in view is new a moment, then seen; the one below stays new.
    fs.writeFileSync(file, html('twelve a month', 'four plans'));
    const live = await until(() => p.evaluate(() => document.getElementById('pa')?.textContent === 'twelve a month'), 6000);
    check(eng, 'the page shows the rewrite live', Boolean(live), await p.evaluate(() => document.getElementById('pa')?.textContent));
    const dots = await until(async () => /dot.*dot/.test(await marks()) && (await marks()), 6000);
    check(eng, 'both rewritten sections are new', Boolean(dots), await marks());
    const one = await until(async () => (await marks()).split(' ').filter((m) => m === 'dot').length === 1, 4000);
    check(eng, 'the one in view is seen after a moment: its dot goes; the one below keeps it', Boolean(one), await marks());
    await p.evaluate(() => document.getElementById('b').scrollIntoView()); // (b is named by its heading, as on a lab page)
    check(eng, 'scrolled to, the other is seen too', Boolean(await until(async () => !(await marks()).includes('dot'), 4000)), await marks());
    await p.reload();
    await sleep(1500);
    check(eng, 'after a reload nothing is new', !(await marks()).includes('dot'), await marks());

    // Earlier versions: both kept by the lab, ‹ shows the old words in place, › puts the page's own back, nodes untouched.
    const kept = await fetch(`${B}/_lab/api/versions?page=/index`).then((r) => r.json());
    check(eng, 'the lab kept what each section said before', kept.sections?.a?.length === 1 && kept.sections?.b?.length === 1, JSON.stringify(kept));
    await p.evaluate(() => document.getElementById('a').scrollIntoView());
    await until(async () => (await marks()).includes('ver:‹1 earlier›'));
    const own = await p.evaluate(() => (window.__own = document.getElementById('pa')) && 1);
    const chip = (i) => p.evaluate((i) => [...document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('[data-lab-sections]').shadowRoot.querySelectorAll('.ver')].find((v) => v.getBoundingClientRect().top < innerHeight / 2).querySelectorAll('button')[i].click(), i);
    const shown = () => p.evaluate(() => [...document.querySelectorAll('section')].filter((s) => getComputedStyle(s).display !== 'none' && s.getBoundingClientRect().top < innerHeight / 2).map((s) => s.textContent.replace(/\s+/g, ' ').trim()).join('|'));
    await chip(0);
    check(eng, '‹ shows the earlier words in its place', Boolean(await until(async () => (await shown()).includes('ten a month'), 3000)), await shown());
    check(eng, 'the chip says which', (await marks()).includes('earlier 1 of 1'), await marks());
    check(eng, 'an earlier version is not "new"', !(await marks()).includes('dot'), await marks());
    await chip(1);
    check(eng, '› puts the page\'s own back, the same nodes', Boolean(await until(async () => (await shown()).includes('twelve a month'), 3000)) && own && (await p.evaluate(() => document.getElementById('pa') === window.__own)), await shown());

    // Claude on a pin in section b: it glows; once answered, it doesn't. A question doesn't glow.
    const post = (text, sel) => fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Leo', text, anchor: { selector: sel, x: 0.2, y: 0.5, docX: 0.1, docY: 20, width: 1000, element: `<p id="${sel.slice(1)}">` } }) }).then((r) => r.json()).then((j) => j.comment.id);
    const id = await post('make it five plans', '#pb');
    await cli('wait', '--timeout', '5');
    await cli('reply', id, '--progress', 'rewriting the plans');
    check(eng, 'a section Claude is on glows', Boolean(await until(async () => (await marks()).includes('glow'), 6000)), await marks());
    await cli('reply', id, 'done: five plans');
    check(eng, 'answered: no glow', Boolean(await until(async () => !(await marks()).includes('glow'), 6000)), await marks());
    const q = await post('why three?', '#pa');
    await cli('wait', '--timeout', '5');
    await cli('reply', q, '--progress', 'looking');
    await sleep(1500);
    check(eng, 'a question does not glow', !(await marks()).includes('glow'), await marks());
    check(eng, 'the page file is never written by any of it', fs.readFileSync(file, 'utf8') === html('twelve a month', 'four plans'));
    await ctx.close();
  } finally {
    await browser.close();
    await stopLab(server);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
finish();
