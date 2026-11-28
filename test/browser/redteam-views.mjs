// Red team (round 1), views and layouts: pins made on another view of the address (?tab=, client router pushState,
// back/forward), with params the app writes after load, in a dialog that only one view has, on a live number that is
// remounted with a new generated id, in a box that scrolls inside a dialog, and on the page's other layout (a window
// resized across the phone breakpoint, an app whose phone and computer layouts are different trees).
// Leo's rules: a pin whose dialog is closed or whose view is not shown waits (hidden, in the pins panel under "in …",
// "on …", "made on a phone"); it is never told gone. Pins sit on their spot, and swap at once when the view changes.
// Run: NODE_PATH=<node_modules with playwright> node test/browser/redteam-views.mjs
import fs from 'node:fs';
import http from 'node:http';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const DIR = fs.realpathSync(tmp('labit-rtviews-'));
const PORT = claimPort(12200, 40);
const APP_PORT = PORT + 40;
const B = `http://localhost:${PORT}`;
fs.writeFileSync(`${DIR}/labit.json`, JSON.stringify({ port: PORT }));
// One app for every path. Tabs by ?tab= (no param: Team, the default, as most apps do), drawn by a client router
// (pushState, popstate). A path with "chart" writes interval= after load (as Cooking's trade page does) and its buttons
// change it with replaceState. A path with "lay" has both layouts in the page, one hidden by @media at 640 px (Tailwind's
// `hidden sm:block`). A path with "tw" draws one layout or the other at 768 px (Tailwind md, React's useMediaQuery): two
// different trees. Billing has "Edit card", a dialog only that view has (put in <body> with generated ids, as Radix).
// Team has "Pick token", a dialog with a list that scrolls, and a live price remounted with a new generated id each tick.
const APP = `<!doctype html><meta charset="utf-8"><title>app</title><style>body{margin:20px;font:16px/1.4 sans-serif}.dlg{position:fixed;top:80px;left:200px;width:380px;background:#fff;border:1px solid #999;padding:16px}
.mob{display:none;margin-left:180px}@media (max-width:639px){.desk{display:none}.mob{display:block}}#lst{height:200px;overflow:auto;border:1px solid #ccc}#lst p{height:30px;margin:0;line-height:30px}</style>
<body><nav><a href="?tab=team" id="t-team">Team</a> <a href="?tab=billing" id="t-billing">Billing</a> <button id="i1h">1h</button> <button id="i4h">4h</button></nav><p id="ivl">Chart</p><main id="view"></main><section id="lay"></section>
<script>
const gid = () => ':r' + Math.random().toString(36).slice(2, 6) + ':';
const views = {
  team: '<h1>Team</h1><p id="ada">Ada Byron owns this workspace and pays for it.</p><p>SOL <span id="pxw"></span></p><button id="pick">Pick token</button>',
  billing: '<h1>Billing</h1><p id="card">Card ending 4242 is charged on the first of every month.</p><button id="' + gid() + '" class="edit">Edit card</button>',
};
const q = () => new URLSearchParams(location.search);
const draw = () => { document.getElementById('view').innerHTML = views[q().get('tab') || 'team']; price(); };
const price = () => { const w = document.getElementById('pxw'); if (w) w.innerHTML = '<span class="px" id="' + gid() + '">$' + (140 + Math.random() * 5).toFixed(2) + '</span>'; };
setInterval(price, 300);
document.addEventListener('click', (e) => { const a = e.target.closest('nav a'); if (!a) return; e.preventDefault(); const u = new URL(a.getAttribute('href'), location.href); const i = q().get('interval'); if (i) u.searchParams.set('interval', i); history.pushState({}, '', u); draw(); });
addEventListener('popstate', draw);
const iv = (v) => { const u = new URL(location.href); u.searchParams.set('interval', v); history.replaceState(history.state, '', u); document.getElementById('ivl').textContent = 'Chart: ' + v + ' candles'; };
document.getElementById('i1h').onclick = () => iv('1h'); document.getElementById('i4h').onclick = () => iv('4h');
if (location.pathname.includes('chart')) setTimeout(() => iv('1h'), 200);
const portal = (html) => document.body.insertAdjacentHTML('beforeend', '<div data-portal><div role="dialog" aria-modal="true" id="radix-' + gid() + '" class="dlg">' + html + '<button class="close" aria-label="Close">×</button></div></div>');
document.addEventListener('click', (e) => {
  if (e.target.closest('.edit')) portal('<h2>Edit card</h2><p id="ep">The new card is charged from the next month on.</p>');
  if (e.target.id === 'pick') portal('<h2>Pick token</h2><div id="lst">' + Array.from({ length: 40 }, (_, i) => '<p id="row' + i + '">Token number ' + i + ' of the list</p>').join('') + '</div>');
  if (e.target.closest('.close')) e.target.closest('[data-portal]').remove();
});
const DESK = '<div class="desk"><h3>Order</h3><button id="d-buy">Buy SOL</button><p id="d-hint">Prices refresh every second on this panel.</p></div>';
const MOB = '<div class="mob"><h3>Order</h3><button id="m-buy">Buy SOL</button><p id="m-hint">Swipe up for the order book and the trades.</p></div>';
if (location.pathname.includes('lay')) document.getElementById('lay').innerHTML = DESK + MOB;
if (location.pathname.includes('tw')) { const mq = matchMedia('(max-width: 767px)'); const lay = () => (document.getElementById('lay').innerHTML = (mq.matches ? MOB : DESK).replace('class="mob"', '').replace('class="desk"', '')); mq.addEventListener('change', lay); lay(); }
draw();
</script>`;
const app = http.createServer((req, res) => (req.url === '/favicon.ico' ? res.writeHead(404).end() : (res.writeHead(200, { 'content-type': 'text/html' }), res.end(APP))));
await new Promise((r) => app.listen(APP_PORT, r));
const server = startLab(DIR, labEnv(), { args: ['--proxy', String(APP_PORT)] });
await labUp(B);
const list = async (page) => (await (await fetch(`${B}/_lab/api/comments?page=${encodeURIComponent(page)}`)).json()).comments || [];

const ROOT = `const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;`;
// The pins shown now (not hidden), as their boxes.
const SHOWN = `${ROOT} const shown = () => [...r.querySelectorAll('button.pin')].filter((b) => b.style.visibility !== 'hidden' && getComputedStyle(b).visibility !== 'hidden' && getComputedStyle(b).display !== 'none' && b.getClientRects().length).map((b) => b.getBoundingClientRect());
  const on = (k, sel) => { const d = document.querySelector(sel)?.getBoundingClientRect(); return Boolean(d && d.width && Math.abs(k.bottom - d.top) < 60 && k.left >= d.left - 30 && k.left <= d.right); };`;
const PANEL = `${ROOT}
  const wait = (f, i = 60) => new Promise((res) => (function at(k) { const x = f(); x || !k ? res(x) : setTimeout(at, 50, k - 1); })(i));
  if (r.querySelector('.pinswin').hidden) r.querySelector('.edge').click();`;

try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
    const p = await ctx.newPage();
    const ready = () => p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')) && document.readyState === 'complete', null, { timeout: 8000 }).then(() => sleep(500));
    const pin = async (sel, text) => {
      await p.keyboard.press('Escape');
      await sleep(300);
      const b = await p.locator(sel).boundingBox();
      await p.mouse.click(b.x + Math.min(20, b.width / 2), b.y + b.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      await p.keyboard.insertText(text);
      await p.keyboard.press('Enter');
      await sleep(800);
      await p.keyboard.press('Escape');
      await sleep(200);
    };
    // Polls (every frame, up to `ms`) until a pin is shown on `sel`; how long it took, or -1.
    const shownOn = (sel, ms = 800) => p.evaluate(new Function('o', `${SHOWN} const { sel, ms } = o;
      const t0 = performance.now();
      return new Promise((res) => { const step = () => { if (shown().some((k) => on(k, sel))) return res(Math.round(performance.now() - t0)); performance.now() - t0 > ms ? res(-1) : requestAnimationFrame(step); }; step(); });`), { sel, ms });
    const groups = () => p.evaluate(new Function(`${PANEL}
      return wait(() => r.querySelector('.pinswin:not([hidden]) .spotnote')).then(() => [...r.querySelectorAll('.pinswin .spotnote')].map((h) => h.textContent));`));
    const shut = async () => (await p.keyboard.press('Escape'), await sleep(300));
    const base = `/rv-${eng}`;

    // 1. A pin on the default tab (no ?tab= in the address, as most apps open), then the page loaded on ?tab=billing:
    // its view is not shown, so it waits; the agent is not told it is gone and the panel does not list it as lost.
    {
      const pg = `${base}-default`;
      await p.goto(`${B}${pg}`);
      await ready();
      await pin('#ada', `${eng} default tab pin`);
      await p.goto(`${B}${pg}?tab=billing`);
      await ready();
      await sleep(3600); // (found() runs 3 s after the list loads)
      const c = (await list(pg)).find((x) => x.text === `${eng} default tab pin`);
      const g = await groups();
      await shut();
      check(eng, 'a pin made on the default tab (no ?tab=) waits on ?tab=billing: not told gone, not listed as lost', c && !c.spotChange?.gone && !g.some((h) => h.startsWith('lost')), JSON.stringify({ view: c?.anchor?.view, spotChange: c?.spotChange, groups: g }));
    }

    // 2. A param the app writes after load (interval=1h) and changes later (the 4h button, replaceState, the chart redrawn): the same
    // view, so the pin on the card stays shown on it.
    {
      const pg = `${base}-chart`;
      await p.goto(`${B}${pg}?tab=billing`);
      await ready();
      await p.waitForFunction(() => location.search.includes('interval=1h'));
      await pin('#card', `${eng} interval pin`);
      const before = await shownOn('#card');
      await p.evaluate(() => document.getElementById('i4h').click());
      const after = await shownOn('#card', 1000);
      const c = (await list(pg)).find((x) => x.text === `${eng} interval pin`);
      check(eng, 'a param the app writes after load and then changes (interval=1h → 4h) is not another view: the pin stays on its card', before >= 0 && after >= 0, JSON.stringify({ before, after, view: c?.anchor?.view, url: await p.evaluate(() => location.search) }));
    }

    // 3. Back and forward with the app's own router: a pin on Billing goes when Team is pushed, and is on its card again
    // at once (a couple of frames) after history.back().
    {
      const pg = `${base}-back`;
      await p.goto(`${B}${pg}?tab=billing`);
      await ready();
      await pin('#card', `${eng} back pin`);
      await p.evaluate(() => document.getElementById('t-team').click());
      await sleep(500);
      const gone = await p.evaluate(new Function(`${SHOWN} return shown().length;`));
      await p.evaluate(() => history.back());
      const back = await shownOn('#card', 1000);
      check(eng, 'back to ?tab=billing: its pin is on its card again within 150 ms (hidden on Team meanwhile)', gone === 0 && back >= 0 && back <= 150, JSON.stringify({ shownOnTeam: gone, backAfterMs: back }));
    }

    // 4. A dialog only Billing has ("Edit card", generated ids): its pin, seen from Team, is listed under its view, and
    // its row goes to Billing, opens the dialog, and opens the pin on it.
    {
      const pg = `${base}-viewdlg`;
      await p.goto(`${B}${pg}?tab=billing`);
      await ready();
      await p.evaluate(() => document.querySelector('.edit').click());
      await sleep(800); // (the button that opened it is known 600 ms after the click)
      await pin('#ep', `${eng} edit card pin`);
      const c = (await list(pg)).find((x) => x.text === `${eng} edit card pin`);
      await p.goto(`${B}${pg}?tab=team`);
      await ready();
      const g = await groups();
      await p.evaluate(new Function(`${PANEL}
        return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .choice')].find((b) => b.textContent.includes('edit card pin'))).then((b) => b?.click());`));
      const t = await shownOn('#ep', 2500);
      const st = await p.evaluate(() => ({ url: location.search, dialog: Boolean(document.querySelector('[role=dialog]')) }));
      await shut();
      check(eng, 'a pin in a dialog only ?tab=billing has: its row (seen from Team) goes to Billing, opens the dialog and shows the pin on it', t >= 0, JSON.stringify({ anchor: c && [c.anchor.dialog, c.anchor.openerText, c.anchor.view], groups: g, ...st, shownAfterMs: t }));
    }

    // 5. A live price remounted every 300 ms with a new generated id (React key change): its pin stays on it on every
    // frame, and after a reload it is not told gone.
    {
      const pg = `${base}-price`;
      await p.goto(`${B}${pg}`);
      await ready();
      await pin('.px', `${eng} price pin`);
      const frames = await p.evaluate(new Function(`${SHOWN}
        const t0 = performance.now(), bad = []; let n = 0;
        return new Promise((res) => { const step = () => { n++; if (!shown().some((k) => on(k, '.px'))) bad.push(Math.round(performance.now() - t0)); performance.now() - t0 < 1500 ? requestAnimationFrame(step) : res({ n, bad: bad.length, at: bad.slice(0, 5) }); }; step(); });`));
      await p.reload();
      await ready();
      await sleep(3600);
      const c = (await list(pg)).find((x) => x.text === `${eng} price pin`);
      const again = await shownOn('.px', 1000);
      check(eng, 'a pin on a live price remounted with a new id each tick stays on it every frame, and after a reload is on it and not told gone', frames.bad <= 2 && again >= 0 && c && !c.spotChange?.gone, JSON.stringify({ frames, afterReload: again, spotChange: c?.spotChange, selector: c?.anchor?.selector }));
    }

    // 6. A list that scrolls inside a dialog: its row scrolled out of the list's box, the pin is not drawn outside the
    // box (over the dialog's title); scrolled back, it is on its row.
    {
      const pg = `${base}-scrolldlg`;
      await p.goto(`${B}${pg}`);
      await ready();
      await p.evaluate(() => document.getElementById('pick').click());
      await sleep(800);
      await pin('#row3', `${eng} row pin`);
      const first = await shownOn('#row3');
      await p.evaluate(() => (document.getElementById('lst').scrollTop = 300));
      await sleep(700);
      const out = await p.evaluate(new Function(`${SHOWN}
        const l = document.getElementById('lst').getBoundingClientRect();
        return shown().map((k) => ({ x: Math.round(k.left + k.width / 2), y: Math.round(k.top + k.height / 2), inBox: k.top + k.height / 2 >= l.top - 4 && k.top + k.height / 2 <= l.bottom + 4 })).concat([{ box: [Math.round(l.top), Math.round(l.bottom)] }]);`));
      const outside = out.filter((o) => o.inBox === false);
      await p.evaluate(() => (document.getElementById('lst').scrollTop = 0));
      const back = await shownOn('#row3', 1000);
      check(eng, 'a pin on a row of a list that scrolls in a dialog: scrolled out of the list, it is not drawn outside it; scrolled back, it is on its row', first >= 0 && outside.length === 0 && back >= 0, JSON.stringify({ first, scrolledOut: out, back }));
      // A pin on a row further down (the list scrolled to it), the dialog closed and opened again (the list at its top,
      // the row below the list's box): its pin is not drawn below the list, over the dialog or the page.
      await p.evaluate(() => (document.getElementById('lst').scrollTop = 800));
      await sleep(400);
      await pin('#row30', `${eng} low row pin`);
      const low = await shownOn('#row30');
      await p.evaluate(() => document.querySelector('[data-portal] .close').click());
      await sleep(400);
      await p.evaluate(() => document.getElementById('pick').click());
      await sleep(900);
      const reopened = await p.evaluate(new Function(`${SHOWN}
        const l = document.getElementById('lst').getBoundingClientRect();
        return { top: document.getElementById('lst').scrollTop, box: [Math.round(l.top), Math.round(l.bottom)], pins: shown().map((k) => [Math.round(k.left + k.width / 2), Math.round(k.top + k.height / 2)]) };`));
      const below = reopened.pins.filter(([, y]) => y > reopened.box[1] + 4 || y < reopened.box[0] - 4);
      await p.evaluate(() => document.getElementById('row30').scrollIntoView({ block: 'center' }));
      const there = await shownOn('#row30', 1000);
      await shut();
      check(eng, 'its dialog opened again with the list at its top: a pin on a row below the list\'s box is not drawn outside the box, and shows on its row once scrolled to', low >= 0 && below.length === 0 && there >= 0, JSON.stringify({ made: low, reopened, outside: below, scrolledTo: there }));
    }

    // 7. Both layouts in the page, one hidden by @media at 640 px: a pin made on the computer's Buy SOL, the window then
    // narrowed to a phone: the phone layout's own Buy SOL has it (as the other-layout matcher does for two trees);
    // widened again, it is back on the computer's.
    {
      const pg = `${base}-lay`;
      await p.goto(`${B}${pg}`);
      await ready();
      await pin('#d-buy', `${eng} buy pin`);
      await p.setViewportSize({ width: 400, height: 760 });
      await sleep(600); // (settled: not the frame before it is drawn again)
      const phone = await shownOn('#m-buy', 1000);
      const g = await groups();
      await shut();
      await p.setViewportSize({ width: 1000, height: 700 });
      await sleep(600);
      const desk = await shownOn('#d-buy', 1000);
      check(eng, 'a computer pin, window narrowed past 640 px (layouts swapped by @media): it shows on the phone layout\'s same button, and is back when widened', phone >= 0 && desk >= 0, JSON.stringify({ phoneMs: phone, deskMs: desk, groupsOnPhone: g }));
    }

    // 8. Two different trees switched at 768 px (Tailwind md): a pin made at 700 px on the phone tree's hint (the
    // computer tree has no such line), seen on the computer: it waits as made on the other layout; not told gone, not
    // listed as lost.
    {
      const pg = `${base}-tw`;
      await p.setViewportSize({ width: 700, height: 700 });
      await p.goto(`${B}${pg}`);
      await ready();
      await pin('#m-hint', `${eng} tablet hint pin`);
      await p.setViewportSize({ width: 1000, height: 700 });
      await p.reload();
      await ready();
      await sleep(3600);
      const c = (await list(pg)).find((x) => x.text === `${eng} tablet hint pin`);
      const g = await groups();
      await shut();
      check(eng, 'a pin on the phone tree of an app whose breakpoint is 768 px (made at 700 px), seen at 1000 px: waits, not told gone, not lost', c && !c.spotChange?.gone && !g.some((h) => h.startsWith('lost')), JSON.stringify({ width: c?.anchor?.width, spotChange: c?.spotChange, groups: g }));
    }

    await ctx.close();
    await browser.close();
  }
} finally {
  await stopLab(server);
  app.close();
  app.closeAllConnections();
}
finish();
