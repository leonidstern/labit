// A page's sections get a board frame's signals, in real browsers (WebKit and Chrome's engine). Not part of `npm test`; CI
// runs it in the `browser` job. Run: node test/browser/pagesections.mjs (needs playwright).
//
// Leo, 10 Dec ("what from boards can be on pages as well"): a section with a pin Claude is on glows faintly. (Its earlier versions, ‹ ›, taken out 12 Dec: none is drawn.)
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
    await p.goto(B + '/');
    await sleep(800);
    check(eng, 'no "new" dot: nothing marks a section changed (Leo, 10 Dec: "remove dots")', !(await marks()).includes('dot'), await marks());
    fs.writeFileSync(file, html('twelve a month', 'four plans'));
    const live = await until(() => p.evaluate(() => document.getElementById('pa')?.textContent === 'twelve a month'), 6000);
    check(eng, 'the page shows the rewrite live, with no dot', Boolean(live) && !(await marks()).includes('dot'), await marks());

    check(eng, 'no earlier-versions chip (taken out, 12 Dec)', !(await marks()).includes('ver'), await marks());
    check(eng, 'the lab keeps no versions: /_lab/api/versions is gone', (await fetch(`${B}/_lab/api/versions?page=/index`)).status === 404);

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
