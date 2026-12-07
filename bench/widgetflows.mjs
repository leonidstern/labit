// How long the widget's own flows take, from the action to the screen showing it (ready) and to nothing moving any more
// (settled): the ⌘K switcher, the pins list, a status-line fold, a question with choices tried in the page and answered,
// a picture pasted and sent, an area dragged, the phone's bottom sheet, and the board actions (over HTTP). The flows the
// other benches never reach (labserver: the server; anchoring: placing pins; boardfps: drawing a board).
// Chromium and WebKit, headless. Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: node bench/widgetflows.mjs (needs playwright; NODE_PATH can point at a node_modules that has it).
//   ENGINES=chromium,webkit   REPS=8 (each flow, on one lab per engine)   ONLY=switcher,sheet (flows whose name has one)
//   LABEL=after (the results file's suffix)
//
// ready: from just before the action (the page's clock) to the frame the condition first holds. settled: to the last
// change after it (a mutation in the page or the widget, or an animation running) before 150 ms of quiet; 3 s at most.
// The board actions, a sent picture and a page picked in ⌘K are timed on this process's clock, to the server's answer and to the comment
// being there. WebKit's clock steps in whole ms.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { claimPort } from '../test/browser/port.mjs';
import { playwright, engines, freshLab, labEnv, sleep } from '../test/browser/harness.mjs';

const pw = playwright();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPS = Number(process.env.REPS || 8);
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const want = (flow) => !ONLY || ONLY.some((o) => flow.includes(o));
const PORT = claimPort(12700, 30);
const B = `http://localhost:${PORT}`;

// ---------- the lab: a long page with pins at its foot, two more pages, a page per question, one for a folded thread ----------
const page = (title, body, extra = '') => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>body{margin:30px;font:17px/1.6 system-ui}main{max-width:640px}</style>${extra}<main>${body}</main>`;
const WORDS = 'comments on pages read by your agent as plain text with pins on the words a thread under each and answers that come back while you look'.split(' ');
const sentence = (n, len) => Array.from({ length: len }, (_, i) => WORDS[(n * 7 + i * 3) % WORDS.length]).join(' ');
const PARAS = Array.from({ length: 30 }, (_, i) => `<p id="p${i}">${sentence(i, 34)}.</p>`).join('');
const ASK = '<p id="a">First line. labit puts the <a id="lnk" href="#g">full guide</a> on the page, not in chat. Then more words after it.</p><p id="b">Second paragraph with <em>quiet</em> words.</p><p id="c">Third paragraph of filler words.</p>' +
  Array.from({ length: 14 }, (_, i) => `<p>Filler ${i} with some words so the page has a length.</p>`).join('');
const CHOICES = ['this short guide on the page', 'the guide right on the page', 'the full guide, on the page, right beside every sentence you write and every word you weigh'];
const QUOTE = { exact: 'the full guide on the page', prefix: 'labit puts ', suffix: ', not in chat' };
const PINS = 40; // on /index, on its last ten paragraphs (the clicks and drags below are on its first ones)

const L = freshLab('labit-widgetflows-', (dir) => {
  fs.writeFileSync(path.join(dir, 'labit.json'), JSON.stringify({ port: PORT }));
  fs.writeFileSync(path.join(dir, 'index.html'), page('Home', `<h1>Home</h1>${PARAS}`));
  fs.writeFileSync(path.join(dir, 'pricing.html'), page('Pricing', `<h1>Pricing</h1>${PARAS.slice(0, 2000)}`));
  fs.writeFileSync(path.join(dir, 'checkout.html'), page('Checkout', `<h1>Checkout</h1><p>Pay here.</p>`));
  fs.writeFileSync(path.join(dir, 'fold.html'), page('Fold', '<p id="a">first line</p><p id="b">second line</p>'));
  for (let i = 0; i < REPS; i++) fs.writeFileSync(path.join(dir, `ask${i}.html`), page(`Ask ${i}`, ASK));
}, { base: B, env: () => labEnv({ LAB_SETTLE_MS: '0' }, { settings: false }), root: '.', port: PORT });

const keys = () => JSON.parse(fs.readFileSync(path.join(L.dir, '.lab/server.json'), 'utf8'));
const post = async (body, who = 'person', route = '/_lab/api/comments') => {
  const k = who === 'person' ? {} : who === 'agent' ? { 'x-lab-admin': keys().agent, 'x-lab-agent': '1' } : { 'x-lab-admin': keys().token };
  const r = await fetch(B + route, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, ...k }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => ({})) };
};
const comments = async (pg) => (await (await fetch(`${B}/_lab/api/comments?page=${pg}`)).json()).comments || [];
const anchorOn = (sel, docY) => ({ selector: sel, x: 0.2, y: 0.5, docX: 0.1, docY, width: 1000, element: `<p id="${sel.slice(1)}">` });

async function seed() {
  for (let i = 0; i < PINS; i++) await post({ page: '/index', name: 'Sam', text: `${sentence(i, 6)} (pin ${i})`, anchor: anchorOn(`#p${20 + (i % 10)}`, 1600 + 60 * (i % 10)) });
  const root = (await post({ page: '/fold', name: 'Leo', text: 'make it red', anchor: anchorOn('#a', 20) })).json.comment;
  for (const [text, intent] of [['on it, first', 'working'], ['on it, second', 'working'], ['made it red', 'done']]) await post({ page: '/fold', name: 'Claude', parent: root.id, text, intent }, 'agent');
  const anchor = { kind: 'text', selector: '#a', x: 0.3, y: 0.2, docX: 0.3, docY: 80, width: 1000, element: '<p id="a">', text: '…labit puts [the full guide on the page], not in chat…', quote: QUOTE };
  for (let i = 0; i < REPS; i++) {
    const r = (await post({ page: `/ask${i}`, name: 'leo', text: 'which reads best?', anchor })).json.comment;
    await post({ page: `/ask${i}`, name: 'Claude', text: 'Which reads best?', parent: r.id, choices: CHOICES, recommend: 0 }, 'agent');
  }
}

// ---------- timing ----------
const times = new Map(); // `${eng} ${flow} ${step}` -> { ready: [], settled: [], fails }
const row = (eng, flow, step) => times.get(`${eng}\u0001${flow}\u0001${step}`) || times.set(`${eng}\u0001${flow}\u0001${step}`, { ready: [], settled: [], fails: 0, why: '' }).get(`${eng}\u0001${flow}\u0001${step}`);
// In the page: `r` is the widget's shadow root.
const R = 'document.querySelector("[data-lab-comments]")?.shadowRoot';
// The last change from `from` on, once 150 ms passed with none (3 s at most).
const QUIET = ([from, quiet, max]) => new Promise((done) => {
  let last = from;
  const seen = () => (last = performance.now());
  const mo = new MutationObserver(seen);
  const watch = (n) => mo.observe(n, { subtree: true, childList: true, attributes: true, characterData: true });
  watch(document);
  for (const n of document.querySelectorAll('*')) if (n.shadowRoot) watch(n.shadowRoot);
  const end = from + max;
  (function tick() {
    const now = performance.now();
    if (document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)) seen();
    if (now >= end || now - last >= quiet) return mo.disconnect(), done(last);
    requestAnimationFrame(tick);
  })();
});
/** Times one step: `act` (from Node) and `cond`, a function body run in the page with `r` (the widget's root) and `a`. */
async function step(p, eng, flow, name, act, cond, arg) {
  const t = row(eng, flow, name);
  try {
    const t0 = await p.evaluate(() => performance.now());
    await act();
    const fn = `(() => { const r = ${R}; const a = ${JSON.stringify(arg ?? null)}; return (() => { ${cond} })() ? performance.now() : 0; })()`;
    const t1 = await (await p.waitForFunction(fn, null, { polling: 'raf', timeout: 10000 })).jsonValue();
    const t2 = await p.evaluate(QUIET, [t1, 150, 3000]);
    t.ready.push(t1 - t0);
    t.settled.push(t2 - t0);
    return true;
  } catch (e) {
    t.fails++;
    t.why ||= String(e.message).split('\n')[0].slice(0, 120);
    return false;
  }
}
/** Times a step on this process's clock: `act`, then `until` polled every 5 ms (10 s at most). */
async function nodeStep(eng, flow, name, act, until = async () => true) {
  const t = row(eng, flow, name);
  try {
    const t0 = performance.now();
    const got = await act();
    const t1 = performance.now();
    let ok = false;
    for (const end = t1 + 10000; performance.now() < end && !(ok = await until(got)); ) await sleep(5);
    if (!ok) throw new Error('not there in 10 s');
    t.ready.push(t1 - t0);
    t.settled.push(performance.now() - t0);
    return got;
  } catch (e) {
    t.fails++;
    t.why ||= String(e.message).split('\n')[0].slice(0, 120);
    return null;
  }
}
const inRoot = (p, body, arg) => p.evaluate(([b, a]) => new Function('r', 'a', b)(document.querySelector('[data-lab-comments]')?.shadowRoot, a), [body, arg]);
const ready = async (p) => {
  await p.waitForFunction(`${R}?.querySelector('.scrim')`, null, { timeout: 15000 });
  await p.waitForTimeout(300);
};
const open = async (p, url) => {
  await p.goto(B + url);
  await ready(p);
};

// ---------- the flows ----------
const FLOWS = {
  // ⌘K: a page picked from it (the page loads with the widget); opened with its list, a row moved to, closed.
  async switcher(p, eng) {
    await open(p, '/index');
    // (the picks first: a CPU profile's coverage is of the page it ends on, so the opens are on that one)
    for (let i = 0; i < Math.ceil(REPS / 2); i++) {
      await sleep(400); // (the last close's leave)
      await p.keyboard.press('Control+k');
      await p.waitForFunction(`${R}?.querySelector('.switch:popover-open .sw-row[data-kind="page"]:not(.cur)')`, null, { timeout: 8000 }).catch(() => {});
      const to = await inRoot(p, 'return [...r.querySelectorAll(\'.sw-row[data-kind="page"]:not(.cur)\')].map((x) => x.dataset.page)');
      const go = to.find((x) => /pricing/.test(x)) || to[0];
      // (a new page: its clock starts again, so this one is timed on the bench's clock, to the widget up in the new page)
      await nodeStep(eng, 'switcher', 'pick a page (loaded, widget up)', () => inRoot(p, 'r.querySelector(`.sw-row[data-kind="page"][data-page="${a}"]`).click()', go),
        () => p.evaluate((go) => location.pathname.replace(/\.html$/, '') === go && Boolean(document.querySelector('[data-lab-comments]')?.shadowRoot?.querySelector('.scrim')), go).catch(() => false));
      await open(p, '/index');
    }
    for (let i = 0; i < REPS; i++) {
      await step(p, eng, 'switcher', 'open (list shown)', () => p.keyboard.press('Control+k'), `const b = r.querySelector('.switch'); return b && b.matches(':popover-open') && r.querySelector('.sw-list .sw-row')`);
      await step(p, eng, 'switcher', 'arrow down', () => p.keyboard.press('ArrowDown'), 'return r.querySelector(".sw-row.on")');
      await step(p, eng, 'switcher', 'close (Escape)', () => p.keyboard.press('Escape'), `const b = r.querySelector('.switch'); return b && !b.matches(':popover-open') && b.hidden`);
    }
  },
  // The pins list (⋯ → pins): opened with its rows, a pin gone to from a row (its card open), closed.
  async pins(p, eng) {
    await open(p, '/index');
    for (let i = 0; i < REPS; i++) {
      await step(p, eng, 'pins list', 'open (rows shown)', () => inRoot(p, "if (r.querySelector('.pinswin').hidden) r.querySelector('.moved-btn').dispatchEvent(new MouseEvent('click'))"), "return r.querySelector('.pinswin:not([hidden]) .choice')");
      await step(p, eng, 'pins list', 'go to a pin (card open)', () => inRoot(p, "[...r.querySelectorAll('.pinswin:not([hidden]) .choice')][a].click()", (i * 7) % PINS), "return r.querySelector('button.pin.open') && r.querySelector('.card:not(.out)')");
      await step(p, eng, 'pins list', 'close the card (Escape)', () => p.keyboard.press('Escape'), "return !r.querySelector('.card:not(.out)')");
      await inRoot(p, "if (!r.querySelector('.pinswin').hidden) r.querySelector('.moved-btn').dispatchEvent(new MouseEvent('click'))");
      await p.evaluate(() => scrollTo(0, 0));
    }
  },
  // A thread with an agent's status lines: opened folded, unfolded, folded again.
  async fold(p, eng) {
    await open(p, '/fold');
    await p.waitForFunction(`${R}?.querySelector('button.pin')`, null, { timeout: 8000 });
    for (let i = 0; i < REPS; i++) {
      await step(p, eng, 'status fold', 'open (folded)', () => inRoot(p, "r.querySelector('button.pin').click()"), "return r.querySelector('.card:not(.out) .body > .updates')");
      await inRoot(p, "window.__n = r.querySelector('.card:not(.out) .body').children.length");
      await step(p, eng, 'status fold', 'unfold', () => inRoot(p, "r.querySelector('.card:not(.out) .updates').click()"), "const b = r.querySelector('.card:not(.out) .body'); return b && b.children.length > window.__n");
      await step(p, eng, 'status fold', 'fold again', () => inRoot(p, "r.querySelector('.card:not(.out) .updates').click()"), "const b = r.querySelector('.card:not(.out) .body'); return b && b.children.length === window.__n");
      await step(p, eng, 'status fold', 'close (Escape)', () => p.keyboard.press('Escape'), "return !r.querySelector('.card:not(.out)')");
    }
  },
  // A question with choices on its words: opened, a long version tried in the page and a short one (its block holds its
  // height), the next with ↓, one picked (sent), the pick back from the server, put back.
  async ask(p, eng) {
    for (let i = 0; i < REPS; i++) {
      await open(p, `/ask${i}`);
      await p.waitForFunction(`${R}?.querySelector('button.pin')`, null, { timeout: 8000 });
      const has = (n) => `return document.querySelector('#a').textContent.includes(${JSON.stringify(CHOICES[n])})`;
      await step(p, eng, 'ask + try-out', 'open (rows shown)', () => inRoot(p, "r.querySelector('button.pin').click()"), "return r.querySelectorAll('.card:not(.out) .choice').length >= 4");
      await step(p, eng, 'ask + try-out', 'try the long one (in the page)', () => inRoot(p, "r.querySelectorAll('.choice')[3].dispatchEvent(new PointerEvent('pointerenter'))"), has(2));
      // (pointing tries a row without ticking it: ↓ goes from the ticked one, the page's words, to the first version)
      await step(p, eng, 'ask + try-out', 'ArrowDown: the first version', () => p.keyboard.press('ArrowDown'), has(0));
      await step(p, eng, 'ask + try-out', 'try another (pointer)', () => inRoot(p, "r.querySelectorAll('.choice')[2].dispatchEvent(new PointerEvent('pointerenter'))"), has(1));
      await step(p, eng, 'ask + try-out', 'pick (sent)', () => inRoot(p, "r.querySelectorAll('.choice')[2].click()"), "const c = [...r.querySelectorAll('.choice')]; return c.length && c.every((x) => x.disabled || x.getAttribute('aria-disabled') === 'true')");
      await step(p, eng, 'ask + try-out', 'pick back from the server', () => null, "return r.querySelector('.choice.picked')");
      await step(p, eng, 'ask + try-out', 'close (Escape)', () => p.keyboard.press('Escape'), "return !r.querySelector('.card:not(.out)')");
    }
  },
  // A picture pasted into a new comment and sent: the box, the thumbnail, the comment saved with its picture.
  async upload(p, eng) {
    await open(p, '/index');
    const paste = () => p.evaluate(async () => {
      const cv = Object.assign(document.createElement('canvas'), { width: 3000, height: 2000 });
      const g = cv.getContext('2d');
      g.fillStyle = '#e63';
      g.fillRect(0, 0, 3000, 2000);
      const dt = new DataTransfer();
      dt.items.add(new File([await new Promise((r) => cv.toBlob(r, 'image/png'))], 'image.png', { type: 'image/png' }));
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
      (document.activeElement?.shadowRoot?.activeElement || document.activeElement).dispatchEvent(ev);
    });
    for (let i = 0; i < REPS; i++) {
      const at = await p.evaluate((n) => { const b = document.querySelector(`#p${n}`).getBoundingClientRect(); return { x: b.left + 120 + 30 * n, y: b.top + b.height / 2 }; }, 1 + (i % 4));
      if (!(await step(p, eng, 'upload', 'click: the box', () => p.mouse.click(at.x, at.y), "return r.querySelector('textarea')"))) continue;
      await p.locator('textarea').first().focus();
      await step(p, eng, 'upload', 'paste: the thumbnail', paste, "return r.querySelectorAll('.atts .p img').length === 1");
      const text = `the header overlaps ${eng} ${i}`;
      await p.locator('textarea').first().fill(text);
      await nodeStep(eng, 'upload', 'send: saved with its picture', () => p.locator('textarea').first().press('Enter'), async () => (await comments('/index')).some((c) => c.text === text && c.images?.length === 1));
      await p.keyboard.press('Escape');
      await sleep(200);
    }
  },
  // An area dragged over words: the zone drawn while the pointer moves, the box for its comment once it is let go.
  async drag(p, eng) {
    await open(p, '/index');
    for (let i = 0; i < REPS; i++) {
      const sc = await p.evaluate((n) => { const b = document.querySelector(`#p${n}`).getBoundingClientRect(); return { l: b.left + 10, t: b.top, b: b.bottom }; }, 2 + (i % 3));
      await step(p, eng, 'drag zone', 'drag an area (its box open)', async () => {
        await p.mouse.move(sc.l, sc.t - 12);
        await p.mouse.down();
        await p.mouse.move(sc.l + 220, sc.b + 12, { steps: 8 });
        await p.mouse.up();
      }, "return r.querySelector('.zone.draft') && r.querySelector('.float textarea')");
      await step(p, eng, 'drag zone', 'drop it (Escape)', () => p.keyboard.press('Escape'), "return !r.querySelector('.zone.draft')");
    }
  },
  // Board actions over HTTP (lib/boardact.ts): a board seeded from a page in three frames, a file copied in, the list.
  async board(_p, eng) {
    for (let i = 0; i < REPS; i++) {
      const made = await nodeStep(eng, 'board actions', 'new, 3 frames of a page', () => post({ action: 'new', topic: `Bench ${eng} ${i}`, of: '/pricing', variants: 3 }, 'owner', '/_lab/api/board'), async (r) => r.status < 300);
      const name = made?.json?.name || made?.json?.board?.name;
      if (name) await nodeStep(eng, 'board actions', 'add: a file copied in', () => post({ action: 'add', name, target: 'checkout.html' }, 'owner', '/_lab/api/board'), async (r) => r.status < 300);
      await nodeStep(eng, 'board actions', 'list', () => post({ action: 'list' }, 'owner', '/_lab/api/board'), async (r) => r.status < 300);
    }
  },
};
// The phone's bottom sheet: opened by a tap on a pin (the page scrolled to it), pulled up full, pulled back to half.
const DRAG = ([segs]) => (async () => {
  const root = document.querySelector('[data-lab-comments]').shadowRoot;
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const handle = root.querySelector('.card:not(.out) .handle');
  const hr = handle.getBoundingClientRect();
  const x = hr.left + hr.width / 2;
  const send = (type, y) => {
    const e = new Event(type, { bubbles: true, cancelable: true, composed: true });
    Object.defineProperty(e, 'touches', { value: type === 'touchend' ? [] : [{ clientX: x, clientY: y }] });
    handle.dispatchEvent(e);
  };
  let y = hr.top + hr.height / 2;
  send('touchstart', y);
  let t = await frame();
  for (const [speed, dist] of segs) {
    const ys = y, ts = t;
    while (Math.abs(y - ys) < Math.abs(dist)) {
      t = await frame();
      y = ys + Math.sign(dist) * Math.abs(speed) * (t - ts);
      send('touchmove', y);
    }
  }
  await frame();
  send('touchend', y);
})();
async function sheet(browser, eng) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: eng !== 'firefox', hasTouch: true, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => localStorage.setItem('lab-name', 'tess'));
  const p = await ctx.newPage();
  try {
    for (let i = 0; i < REPS; i++) {
      await open(p, '/fold');
      await p.waitForFunction(`${R}?.querySelector('.pin')`, null, { timeout: 8000 });
      const at = await inRoot(p, "const b = r.querySelector('.pin').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }");
      // open: the card that stays (the slide-in and the read mark draw it again)
      if (!(await step(p, eng, 'phone sheet', 'tap a pin (sheet up)', () => p.touchscreen.tap(at.x, at.y), "return r.querySelector('.card:not(.out) > .body .handle, .card:not(.out) .handle')"))) continue;
      await step(p, eng, 'phone sheet', 'pull up (full)', () => p.evaluate(DRAG, [[[1.6, -70]]]), "return r.querySelector('.card.full:not(.out)')");
      await step(p, eng, 'phone sheet', 'pull down (half)', () => p.evaluate(DRAG, [[[0.9, 90]]]), "const c = r.querySelector('.card:not(.out)'); return c && !c.classList.contains('full')");
    }
  } finally {
    await ctx.close();
  }
}

// ---------- run ----------
const ENGS = engines('chromium,webkit');
try {
  for (const eng of ENGS) {
    await L.up();
    await seed();
    const browser = await pw[eng].launch();
    try {
      for (const [flow, run] of Object.entries(FLOWS)) {
        if (!want(flow)) continue;
        const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
        await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); localStorage.setItem('lab-hint-seen', '1'); });
        const p = await ctx.newPage();
        p.on('pageerror', (e) => console.log(`${eng} ${flow} pageerror: ${e.message}`));
        const s = performance.now();
        await run(p, eng).catch((e) => console.log(`${eng} ${flow} stopped: ${String(e.message).split('\n')[0]}`));
        console.log(`${eng} ${flow}: ${((performance.now() - s) / 1000).toFixed(1)} s`);
        await ctx.close();
      }
      if (want('sheet')) await sheet(browser, eng).catch((e) => console.log(`${eng} sheet stopped: ${String(e.message).split('\n')[0]}`));
    } finally {
      await browser.close();
    }
  }
} finally {
  await L.stop();
}

// ---------- the table ----------
const pct = (l, q) => (l.length ? [...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(q * l.length))] : NaN);
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
const cols = [['engine', 8], ['flow', 14], ['step', 33], ['n', 3], ['ready p50', 9], ['p95', 7], ['settled p50', 11], ['p95', 7], ['fails', 5]];
const lines = [cols.map(([h, w]) => h.padEnd(w)).join('  ')];
const why = [];
for (const [k, t] of times) {
  const [eng, flow, name] = k.split('\u0001');
  lines.push([eng, flow, name, String(t.ready.length), f1(pct(t.ready, 0.5)), f1(pct(t.ready, 0.95)), f1(pct(t.settled, 0.5)), f1(pct(t.settled, 0.95)), String(t.fails)].map((v, i) => v.padEnd(cols[i][1])).join('  '));
  if (t.fails) why.push(`${eng} ${flow} / ${name}: ${t.fails} failed (${t.why})`);
}
const sh = (c) => { try { return execSync(c, { cwd: HERE, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return '?'; } };
const date = new Date().toISOString().slice(0, 10);
const out = `the widget's flows, from the action to ready and to settled (ms), ${date}
code: ${sh('git log -1 --format="%h %s"')}
machine: ${sh('sysctl -n machdep.cpu.brand_string') || os.cpus()[0]?.model}, ${os.cpus().length} cores, load ${os.loadavg().map((v) => v.toFixed(1)).join(' ')}; headless; ${REPS} reps a flow
ready: to the frame its condition first holds. settled: to the last change before 150 ms of quiet. board actions, send, pick a page: this process's clock (ready: the answer; settled: the comment there).

${lines.join('\n')}
${why.length ? `\n${why.join('\n')}\n` : ''}`;
console.log(`\n${out}`);
fs.mkdirSync(path.join(HERE, 'results'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'results', `widgetflows-${date}${process.env.LABEL ? `-${process.env.LABEL}` : ''}.txt`), out);
process.exit(0);
