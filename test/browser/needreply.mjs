// Pins waiting on the person (Leo, 9 Dec): where the agent built something and asks if it's right, or asked a question,
// the pins panel says "needs your reply" on the row, the ⋯ menu counts them ("· 1 need reply"), and "need reply · N"
// lists only those. Reading it keeps it there; the person answering takes it off. A pin the agent is on, or finished,
// or has not answered, is not one.
// Not part of `npm test`; CI runs it in the `browser` job.
// Run: node test/browser/needreply.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { claimPort } from './port.mjs';
import { playwright, engines, LAB, tmp, labEnv, startLab, labUp, sleep, check, finish, stopLab } from './harness.mjs';

const pw = playwright({ ciFails: true });

const DIR = tmp('labit-needreply-');
const PORT = claimPort(7990, 30);
const B = `http://localhost:${PORT}`;
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=980"><title>n</title><h1 id="t">Needs reply</h1><p id="a" style="margin:40px 0">One.</p><p id="b">Two.</p><p id="c">Three.</p><p id="d">Four.</p>');
fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
const env = labEnv({ LABIT_EXIT_WITH_PARENT: undefined });
const server = startLab(DIR, env);
await labUp(B);
const post = async (body) => (await (await fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Sam', ...body }) })).json()).comment;
const on = (id, text) => post({ text, anchor: { selector: `#${id}`, x: 0.1, y: 0.5, docX: 0.1, docY: 60, width: 1000, element: `<p id="${id}">` } });
const agent = (...args) => execFileSync(process.execPath, [LAB, 'reply', ...args], { cwd: DIR, env: { ...env, PORT: String(PORT) }, stdio: 'pipe' });

try {
  const built = await on('a', 'centre the title');
  agent(built.id, 'Built (local): moved it left. Ask: ok, or centre it?');
  const working = await on('b', 'make it blue');
  agent(working.id, 'On it');
  await on('c', 'not answered yet');
  const done = await on('d', 'fix the gap');
  agent(done.id, 'Done: the gap is gone');

  for (const eng of engines()) {
    const browser = await pw[eng].launch();
    try {
      const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
      await ctx.addInitScript(() => {
        localStorage.setItem('lab-name', 'Sam');
        localStorage.setItem('lab-on', '1');
      });
      const p = await ctx.newPage();
      await p.goto(B + '/');
      await sleep(1800);
      const shadow = (fn, arg) => p.evaluate(([f, a]) => new Function('r', 'a', f)([...document.querySelectorAll('*')].find((n) => n.shadowRoot).shadowRoot, a), [fn.toString().replace(/^[^{]*{|}$/g, ''), arg]);
      const menu = () => shadow(() => { return r.querySelector('.moved-btn').textContent || ''; });
      check(eng, 'the ⋯ menu counts the one waiting on you', / · 1 need reply/.test(await menu()), await menu());
      const panel = await shadow(() => {
        r.querySelector('.moved-btn').dispatchEvent(new MouseEvent('click'));
        return new Promise((res) => setTimeout(() => res([...r.querySelectorAll('.pinswin .pr')].map((x) => x.textContent)), 500));
      });
      const marked = panel.filter((t) => /needs your reply/.test(t));
      check(eng, 'only the built-and-asks row says needs your reply', marked.length === 1 && /centre the title/.test(marked[0]), JSON.stringify(panel));
      check(eng, 'the one the agent is on still says agent on it', panel.some((t) => /make it blue/.test(t) && /agent on it/.test(t)), JSON.stringify(panel));
      const only = await shadow(() => {
        const btn = () => [...r.querySelectorAll('.pinswin .btn')].find((b) => /^(need reply|all) · /.test(b.textContent));
        btn().click();
        return new Promise((res) => setTimeout(() => {
          const rows = [...r.querySelectorAll('.pinswin .pr')].map((x) => x.textContent);
          btn().click();
          setTimeout(() => res([rows, r.querySelectorAll('.pinswin .pr').length]), 300);
        }, 300));
      });
      check(eng, 'need reply · 1 lists only that one, and all brings the rest back', only[0].length === 1 && /centre the title/.test(only[0][0]) && only[1] >= 3, JSON.stringify(only));
      // Read it: it stays marked (unlike new).
      await shadow(() => {
        r.querySelector('.pinswin .pr .choice').click();
        return new Promise((res) => setTimeout(res, 600));
      });
      await p.keyboard.press('Escape');
      await sleep(400);
      check(eng, 'read, it still counts', / · 1 need reply/.test(await menu()), await menu());
      // The person answers: it is off the list.
      await post({ parent: built.id, text: 'centre it' });
      await sleep(1500);
      check(eng, 'answered, it no longer needs a reply', !/need reply/.test(await menu()), await menu());
      // Resolved, and then the agent answers and asks (Leo's screenshot, 9 Dec: the tick hid it): it waits on you, and its
      // pin drops the done look. (It also leaves the thread as the next engine starts with it.)
      execFileSync(process.execPath, [LAB, 'resolve', built.id], { cwd: DIR, env: { ...env, PORT: String(PORT) }, stdio: 'pipe' });
      agent(built.id, 'Built (local): centred. Ask: ok now?');
      await sleep(1500);
      check(eng, 'resolved before the agent answered, it needs a reply again', / · 1 need reply/.test(await menu()), await menu());
      const face = await shadow(() => { return [...r.querySelectorAll('button.pin')].map((b) => [b.textContent.trim().slice(0, 1), b.classList.contains('resolved') || b.classList.contains('done')]); });
      check(eng, 'and its pin has no tick or done look', !face.some(([t, d]) => t === '✓' && !d) && face.filter(([t]) => t === '✓').length === 1, JSON.stringify(face));
      await ctx.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await stopLab(server);
  fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
}
finish();
