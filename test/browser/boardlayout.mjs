// The layout check after a save (lib/shots.ts layoutOf, local.mjs /_lab/layout; Leo, 11 Dec: picked "layout check after
// reshoots"; the agent is told, the board shows nothing of it), in real browsers. Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/boardlayout.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//
// A phone-wide page on a board. A save that puts a label too long for its fixed-width button: the new picture's shot has
// the fault, and the agent is told it once (with the frame and its width). A save that mends it: no fault. A save that makes the page wider than its frame: one fault for the page, not one per line it cuts.
import fs from 'node:fs';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { execFile } from 'node:child_process';
import { playwright, engines, freshLab, labEnv, LAB, sleep, check, finish } from './harness.mjs';

const pw = playwright();
const PORT = claimPort(9290, 30);
const B = `http://localhost:${PORT}`;
const page = (body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Card</title><body style="margin:0;font:16px system-ui;background:#fff"><h1 style="margin:20px">Title</h1>${body}<p style="margin:20px">Text stays.</p>`;
const LONG = 'Subscribe to the weekly newsletter';
const tooLong = page(`<button style="width:120px;white-space:nowrap;margin:20px">${LONG}</button>`);
const fits = page('<button style="width:120px;white-space:nowrap;margin:20px">Subscribe</button>');
// (and a clipped chip row: cut by an overflow: hidden, drawn to scroll: kept, not told)
const wide = page('<div style="width:600px;margin:20px">A row laid out wider than a phone</div><p style="white-space:nowrap">one line cut</p><p style="white-space:nowrap">another line cut, and more and more words to run past the edge</p><div style="width:100px;overflow:hidden;white-space:nowrap">chips chips chips chips chips</div>');
let dir;
const L = freshLab('labit-boardlayout-', (d) => {
  dir = d;
  fs.writeFileSync(path.join(d, 'card.html'), fits);
  fs.writeFileSync(path.join(d, 'labit.json'), JSON.stringify({ port: PORT }));
}, { base: B });
const put = (frames) => fetch(`${B}/_lab/api/board?name=lay`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ v: 1, rev: 0, frames }) }).then((r) => r.json());
const shot = async () => (await (await fetch(`${B}/_lab/api/board?name=lay`)).json()).frames?.[0]?.shot;
const until = async (ok, ms = 20000) => { let s; for (let t = 0; t < ms; t += 200) { s = await shot(); if (ok(s)) return s; await sleep(200); } return s; };
// What `labit reply` prints, as the lab answers it (the agent's key, from the lab's folder).
const told = async () => {
  const srv = JSON.parse(fs.readFileSync(path.join(dir, '.lab/server.json'), 'utf8'));
  const r = await fetch(`${B}/_lab/layout`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-lab-admin': srv.agent || srv.token, 'x-lab-agent': '1' }, body: JSON.stringify({ page: '/card' }) });
  return (await r.text()).split('\n').filter(Boolean).map((l) => l.replace(/^- /, ''));
};
// A pin on the page, and the agent's answer to it with labit reply: what the command prints.
const pin = () => fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/card', name: 'Leo', text: 'shorter label', anchor: { selector: 'button', x: 0.5, y: 0.5, docX: 0.1, docY: 20, width: 390 } }) }).then((r) => r.json()).then((j) => j.comment.id);
const reply = (id) => new Promise((done) => execFile(process.execPath, [LAB, 'reply', id, 'Done', '--done'], { cwd: dir, env: labEnv() }, (err, out, errOut) => done(out + errOut)));
const save = async (html, was) => {
  fs.writeFileSync(path.join(dir, 'card.html'), html);
  return until((s) => s?.layout && s.v !== was.v);
};
try {
  for (const eng of engines()) {
    await L.up();
    await put([{ id: 'a', src: '/card', w: 390, h: 700, x: 0, y: 0, label: 'Phone' }]);
    const first = await until((s) => s?.v);
    check(eng, 'the page has a picture, not checked (nothing saved yet)', Boolean(first?.v) && !first.layout, JSON.stringify(first));

    const browser = await pw[eng].launch();
    try {
      const p = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await p.addInitScript(() => { localStorage.setItem('lab-name', 'tester'); localStorage.setItem('lab-on', '1'); });
      await p.goto(B + '/_lab/board/lay');
      await p.waitForFunction(() => window.__labBoard?.drawn().shown, null, { timeout: 10000 });

      const bad = await save(tooLong, first);
      check(eng, 'a label too long for its button: one fault, on the shot', bad?.layout?.hi.length === 1 && bad.layout.hi[0].startsWith('text overflows its box: "Subscribe to the weekly') && bad.layout.news.length === 1, JSON.stringify(bad?.layout));
      const said = await reply(await pin());
      check(eng, 'labit reply tells the agent, with the frame and its width', said.includes(`Layout check after your save (fix, then answer again):\n- text overflows its box on frame Phone (390 px): "${LONG}"`), said);
      check(eng, 'and only once', (await told()).length === 0 && !(await reply(await pin())).includes('Layout'));

      const good = await save(fits, bad);
      check(eng, 'a save that mends it: no fault', good?.layout?.hi.length === 0 && good.layout.news.length === 0, JSON.stringify(good?.layout));
      check(eng, 'nothing to tell', (await told()).length === 0);

      const wider = await save(wide, good);
      const hi = wider?.layout?.hi || [];
      check(eng, 'a page wider than its frame: one fault for the page, with its widest part', hi.length === 1 && /^the page scrolls sideways: \d+ px wide \(widest: <div> "A row laid out/.test(hi[0]), JSON.stringify(wider?.layout));
      check(eng, 'text cut by an overflow: hidden with no ellipsis: kept apart, not told', wider?.layout?.lo.length === 1 && wider.layout.lo[0].includes('chips'), JSON.stringify(wider?.layout?.lo));
      const wid = await told();
      check(eng, 'the agent hears the one line', wid.length === 1 && wid[0].startsWith('the page scrolls sideways on frame Phone (390 px):'), JSON.stringify(wid));
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
  fs.rmSync(L.dir, { recursive: true, force: true, maxRetries: 5 });
}
finish();
