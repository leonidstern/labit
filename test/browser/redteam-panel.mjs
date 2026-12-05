// Red team, round 1: the pins panel and getting to a pin from it. A waiting pin's row (in a closed dialog, on another view,
// made on the other layout) opens what it needs and the pin opens on its spot, its card beside it; the ⋯ menu's pins row says what
// the panel lists; the panel gets out of the way of the open pin; a live page with 40 pins stays light.
// Run: NODE_PATH=<node_modules with playwright> node test/browser/redteam-panel.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const DIR = fs.realpathSync(tmp('labit-redpanel-'));
const PORT = claimPort(12300, 40);
const APP_PORT = PORT + 40;
const B = `http://localhost:${PORT}`;
fs.writeFileSync(`${DIR}/labit.json`, JSON.stringify({ port: PORT }));
// An app as UI kits build them: dialogs put in <body> when opened and taken out when closed (Radix, Headless UI), closed
// by Escape; a ⋯ menu whose item opens a dialog; tabs by ?tab=; a search button that is an icon at narrow widths; a
// settings icon button (aria-label only); a filters drawer that slides in from the right; a live ticker.
const APP = `<!doctype html><meta charset="utf-8"><title>app</title><style>body{margin:20px;font:16px/1.4 sans-serif}.dlg{position:fixed;top:100px;left:200px;width:380px;background:#fff;border:1px solid #999;padding:16px}
.drawer{position:fixed;top:0;right:0;bottom:0;width:340px;background:#fff;border-left:1px solid #999;padding:16px;transform:translateX(100%);transition:transform .3s ease-out}.drawer.in{transform:none}
@media (max-width:760px){.wide{display:none}}@media (min-width:761px){.narrow{display:none}}
[role=menu]{position:absolute;top:44px;left:20px;background:#fff;border:1px solid #999;padding:4px;display:flex;flex-direction:column}
#grid p{margin:4px 0}</style>
<body><nav><a href="?tab=team" id="t-team">Team</a> <a href="?tab=billing" id="t-billing">Billing</a>
<button id="more" aria-haspopup="menu" aria-expanded="false">More</button>
<button id="srch" class="wide">Search /</button><button id="srch-i" class="narrow" aria-label="Search"><svg width="16" height="16" viewBox="0 0 16 16"><circle cx="7" cy="7" r="5" fill="none" stroke="#000"/></svg></button>
<button id="gear" aria-label="Settings"><svg width="16" height="16" viewBox="0 0 16 16"><rect x="3" y="3" width="10" height="10" fill="#000"/></svg></button>
<button id="inv">Invite member</button> <button id="flt">Filters</button> <button id="ind" aria-haspopup="menu" aria-expanded="false">Indicators</button> <button id="disc">Discard draft</button></nav>
<main id="view"></main><p id="hint" class="narrow">Swipe up for more markets.</p><div id="grid"></div><p id="tick">0</p>
<dialog id="nd"><p id="ndp">Discard this draft? It cannot be brought back.</p><form method="dialog"><button>Keep editing</button> <button>Discard</button></form></dialog>
<script>
const views = { team: '<h1>Team</h1><p id="ada">Ada Byron owns this workspace and pays for it.</p>', billing: '<h1>Billing</h1><p id="card">Card ending 4242 is charged on the first of every month.</p><button id="chg">Change card</button>' };
const draw = () => { const t = new URLSearchParams(location.search).get('tab') || 'team'; document.getElementById('view').innerHTML = views[t] || views.team; };
document.addEventListener('click', (e) => { const a = e.target.closest('nav a'); if (!a) return; e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); draw(); });
addEventListener('popstate', draw);
const shut = () => { document.querySelectorAll('[data-portal]').forEach((n) => n.remove()); document.querySelector('[role=menu]')?.remove(); document.getElementById('more').setAttribute('aria-expanded', 'false'); };
const dlg = (title, id, words) => { shut(); document.body.insertAdjacentHTML('beforeend', '<div data-portal><div role="dialog" aria-modal="true" class="dlg"><h2>' + title + '</h2><p id="' + id + '">' + words + '</p><button class="x">Cancel</button></div></div>'); };
document.addEventListener('keydown', (e) => e.key === 'Escape' && (shut(), document.querySelector('.drawer')?.remove()));
document.addEventListener('click', (e) => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.classList.contains('x')) return shut();
  if (t.id === 'more') { if (document.querySelector('[role=menu]')) return shut(); t.setAttribute('aria-expanded', 'true'); return document.body.insertAdjacentHTML('beforeend', '<div role="menu" aria-label="More"><button role="menuitem" id="ren">Rename</button><button role="menuitem">Duplicate</button><button role="menuitem">Archive</button></div>'); }
  if (t.id === 'ren') return dlg('Rename project', 'rp', 'Pick a new name for this project; links keep working.');
  if (t.id === 'chg') return dlg('Change card', 'cc', 'The new card is charged from the next bill on.');
  if (t.id === 'srch' || t.id === 'srch-i') return dlg('Search', 'sr', 'Type to search pages, people and files.');
  if (t.id === 'gear') return dlg('Settings', 'st', 'Choose how often you get emails from this team.');
  if (t.id === 'disc') return document.getElementById('nd').showModal();
  if (t.id === 'inv') return dlg('Invite member', 'iv', 'They get an email with a link to join this team.');
  if (t.id === 'flt') { document.querySelector('.drawer')?.remove(); document.body.insertAdjacentHTML('beforeend', '<div class="drawer" role="dialog" aria-modal="true" aria-label="Filters"><h2>Filters</h2><p id="fl">Only show orders that were paid in the last week.</p></div>'); requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('.drawer').classList.add('in'))); }
});
if (location.pathname.endsWith('-perf')) {
  document.getElementById('grid').innerHTML = Array.from({ length: 40 }, (_, i) => '<p id="p' + i + '">Row ' + i + ' of the live list, its price and its size.</p>').join('');
  let n = 0; setInterval(() => { document.getElementById('tick').textContent = String(++n); document.getElementById('p' + (n % 40)).dataset.v = String(n); }, 50);
}
// A live list as a non-keyed re-render draws it: every row made again, 20 times a second.
if (location.pathname.endsWith('-rerender')) {
  let n = 0; const rows = () => Array.from({ length: 40 }, (_, i) => '<div><p id="p' + i + '">Row ' + i + ' of the live list, its price and its size.</p><span>' + (n + i) + '</span></div>').join('');
  document.getElementById('grid').innerHTML = rows(); setInterval(() => { n++; document.getElementById('grid').innerHTML = rows(); document.getElementById('tick').textContent = String(n); }, 50);
}
// A dropdown as Radix's opens it: on the pointer going down (button 0), not on click; keys Enter/Space too.
const ind = document.getElementById('ind');
const toggleInd = () => { const m = document.querySelector('[data-ind]'); if (m) return (m.remove(), ind.setAttribute('aria-expanded', 'false')); ind.setAttribute('aria-expanded', 'true'); document.body.insertAdjacentHTML('beforeend', '<div data-ind style="position:fixed;top:60px;left:420px;z-index:50"><div role="menu" aria-label="Indicators" style="position:static;width:220px"><p id="ma">Moving Average</p><p>EMA</p><p>Bollinger Bands</p><p>Volume</p></div></div>'); };
ind.addEventListener('pointerdown', (e) => e.button === 0 && !e.ctrlKey && (toggleInd(), e.preventDefault()));
ind.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (toggleInd(), e.preventDefault()));
draw();
</script>`;
const app = http.createServer((req, res) => (req.url === '/favicon.ico' ? res.writeHead(404).end() : (res.writeHead(200, { 'content-type': 'text/html' }), res.end(APP))));
await new Promise((r) => app.listen(APP_PORT, r));
const server = startLab(DIR, labEnv(), { args: ['--proxy', String(APP_PORT)] });
await labUp(B);
const keys = () => JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8'));
const api = (body) => fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'x-lab-admin': keys().token }, body: JSON.stringify(body) }).then((r) => r.json());
const list = async (page) => (await (await fetch(`${B}/_lab/api/comments?page=${encodeURIComponent(page)}`)).json()).comments || [];

// The widget's shadow root, and the panel opened (its ⋯ menu's pins row clicked) when it is closed. The click is not passed
// up to the menu: its own close hands the focus back to ⋯ a moment later, out of a dialog a row has just opened.
const R = `const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
  const wait = (f, i = 60) => new Promise((res) => (function at(k) { const x = f(); x || !k ? res(x) : setTimeout(at, 50, k - 1); })(i));`;
const PANEL = `${R} if (r.querySelector('.pinswin').hidden) r.querySelector('.moved-btn').dispatchEvent(new MouseEvent('click'));`;
// Where the open pin is against an element of the page, and its card against it.
const NEAR = `${R} const pinAt = (sel) => { const pin = r.querySelector('button.pin.open'), d = document.querySelector(sel)?.getBoundingClientRect(), b = pin?.getBoundingClientRect();
    const c = r.querySelector('.card:not(.out)')?.getBoundingClientRect();
    const shown = Boolean(pin && getComputedStyle(pin).visibility !== 'hidden');
    const on = Boolean(d && b && shown && b.left + b.width / 2 >= d.left - 30 && b.left + b.width / 2 <= d.right + 30 && b.top + b.height / 2 >= d.top - 40 && b.top + b.height / 2 <= d.bottom + 30);
    const gap = b && c ? Math.round(Math.max(c.left - b.right, b.left - c.right, c.top - b.bottom, b.top - c.bottom, 0)) : -1;
    return { el: Boolean(d), on, shown, gap, pin: b && [Math.round(b.left), Math.round(b.top)], at: d && [Math.round(d.left), Math.round(d.top), Math.round(d.right), Math.round(d.bottom)], card: c && [Math.round(c.left), Math.round(c.top)], open: pin?.getAttribute('aria-label') || null, url: location.search }; };`;

try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-pins-other', '1'); /* (phone pins shown: these cases are about them) */ if (!localStorage.getItem('lab-on')) localStorage.setItem('lab-on', '1'); });
    const p = await ctx.newPage();
    const ready = () => p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')) && document.readyState === 'complete', null, { timeout: 8000 }).then(() => sleep(500));
    const pin = async (sel, text) => {
      await sleep(200);
      const b = await p.locator(sel).boundingBox();
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      await p.keyboard.insertText(text);
      await p.keyboard.press('Enter');
      await sleep(800);
      await p.keyboard.press('Escape');
      await sleep(200);
    };
    const row = (has) => p.evaluate(new Function(`${PANEL}
      return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .choice')].find((b) => b.textContent.includes(${JSON.stringify(has)}))).then((b) => (b ? (b.click(), true) : [...r.querySelectorAll('.pinswin .choice')].map((x) => x.textContent).join(' | ')));`));
    // Polls (2.5 s) until the open pin sits on `sel`, then says where things are.
    const reached = async (sel) => {
      await p.waitForFunction(new Function(`${NEAR} return pinAt(${JSON.stringify(sel)}).on;`), null, { timeout: 2500, polling: 100 }).catch(() => {});
      await sleep(150);
      return p.evaluate(new Function(`${NEAR} return pinAt(${JSON.stringify(sel)});`));
    };

    // 1. A pin in a dialog that a ⋯ menu's item opens (More → Rename): the page loaded again, its row opens the menu and
    // then the dialog, and the pin opens on it.
    const pm = `/${eng}-menu`;
    await p.goto(`${B}${pm}`);
    await ready();
    await p.evaluate(() => document.getElementById('more').click());
    await sleep(300);
    await p.evaluate(() => document.getElementById('ren').click());
    await sleep(800);
    await pin('#rp', `${eng} rename pin`);
    await p.reload();
    await ready();
    const r1 = await row('rename pin');
    const m1 = await reached('#rp');
    const a1 = (await list(pm)).find((c) => c.text === `${eng} rename pin`)?.anchor || {};
    check(eng, 'a pin in a dialog opened from a menu item: its row opens the menu, then the dialog, and the pin opens on it', r1 === true && m1.on, JSON.stringify({ row: r1, ...m1, saved: [a1.dialog, a1.opener, a1.openerText] }));
    await p.keyboard.press('Escape');

    // 2. A pin in a dialog opened from another tab's button (?tab=billing → Change card), the page loaded on ?tab=team: its
    // row goes to the tab, opens the dialog there, and the pin opens on it.
    const pv = `/${eng}-view`;
    await p.goto(`${B}${pv}?tab=billing`);
    await ready();
    await p.evaluate(() => document.getElementById('chg').click());
    await sleep(800);
    await pin('#cc', `${eng} change card pin`);
    await p.goto(`${B}${pv}?tab=team`);
    await ready();
    const r2 = await row('change card pin');
    const m2 = await reached('#cc');
    check(eng, 'a pin in a dialog on another tab: its row goes to the tab, opens the dialog there, and the pin opens on it', r2 === true && m2.on, JSON.stringify({ row: r2, ...m2 }));
    await p.keyboard.press('Escape');

    // 3. An icon-only button (aria-label "Settings") opens the dialog; another modal (Invite member) is open over the page
    // when its row is pressed: that one closes, Settings opens, and the pin opens on it.
    const pi = `/${eng}-icon`;
    await p.goto(`${B}${pi}`);
    await ready();
    await p.evaluate(() => document.getElementById('gear').click());
    await sleep(800);
    await pin('#st', `${eng} settings pin`);
    await p.reload();
    await ready();
    await p.evaluate(() => document.getElementById('inv').click());
    await sleep(600);
    const r3 = await row('settings pin');
    const m3 = await reached('#st');
    const inv = await p.evaluate(() => Boolean(document.getElementById('iv')));
    check(eng, 'another modal open: its row closes it, the icon button (aria-label) opens the pin\'s dialog, and the pin opens on it', r3 === true && m3.on && !inv, JSON.stringify({ row: r3, inviteStillOpen: inv, ...m3 }));
    await p.keyboard.press('Escape');

    // 4. The dialog's button is hidden at this width ("Search /" on a wide window, an icon labelled "Search" on a narrower
    // one, both still computer layouts): its row opens the dialog with the button that is shown.
    const ps = `/${eng}-search`;
    await p.goto(`${B}${ps}`);
    await ready();
    await p.evaluate(() => document.getElementById('srch').click());
    await sleep(800);
    await pin('#sr', `${eng} search pin`);
    await p.setViewportSize({ width: 720, height: 700 });
    await p.reload();
    await ready();
    const r4 = await row('search pin');
    const m4 = await reached('#sr');
    check(eng, 'its dialog\'s button hidden at this width: the row opens the dialog with the icon button shown instead, and the pin opens on it', r4 === true && m4.on, JSON.stringify({ row: r4, ...m4 }));
    await p.keyboard.press('Escape');
    await p.setViewportSize({ width: 1000, height: 700 });

    // 5. A drawer that slides in from the right (Filters): its pin's row opens it; the panel, on the right too, gets out
    // of the way: neither the pin nor its card is under it once the drawer is in.
    const pd = `/${eng}-drawer`;
    await p.goto(`${B}${pd}`);
    await ready();
    await p.evaluate(() => document.getElementById('flt').click());
    await sleep(900);
    await pin('#fl', `${eng} filters pin`);
    await p.reload();
    await ready();
    const r5 = await row('filters pin');
    await reached('#fl');
    await sleep(600);
    const m5 = await p.evaluate(new Function(`${NEAR} const w = r.querySelector('.pinswin'), k = w.hidden || w.classList.contains('aside') ? null : w.getBoundingClientRect();
      const pinB = r.querySelector('button.pin.open')?.getBoundingClientRect(), c = r.querySelector('.card:not(.out)')?.getBoundingClientRect();
      const over = (a) => Boolean(k && a && a.right > k.left && a.left < k.right && a.bottom > k.top && a.top < k.bottom);
      return { ...pinAt('#fl'), panel: k && [Math.round(k.left), Math.round(k.right)], aside: w.classList.contains('aside'), pinUnder: over(pinB), cardUnder: over(c) };`));
    check(eng, 'a drawer sliding in on the right: the panel steps aside (never to the other side), its pin and card are not under it', r5 === true && m5.on && !m5.pinUnder && !m5.cardUnder, JSON.stringify({ row: r5, ...m5 }));
    await p.keyboard.press('Escape');

    // 6. The ⋯ menu's pins row's number and its green say what the panel lists: two pins from mia, one of them resolved by her
    // since, done ones hidden (the panel's switch, kept): the green tab's number of new ones is what "new · N" lists, N rows.
    const pc = `/${eng}-count`;
    const mk = (sel, text) => api({ page: pc, name: 'mia', text, anchor: { kind: 'element', selector: sel, x: 0.1, y: 0.5, width: 1000, height: 700, element: `<p id="${sel.slice(1)}">`, text: 'Ada Byron owns this workspace and pays for it.' } });
    await mk('#ada', `${eng} open one`);
    const done = await mk('#ada', `${eng} done one`);
    const res6 = await api({ page: pc, action: 'resolve', id: done.comment?.id });
    await p.evaluate(() => localStorage.setItem('lab-hide-done', '1'));
    await p.goto(`${B}${pc}`);
    await ready();
    const m6 = await p.evaluate(new Function(`${R} const e = r.querySelector('.moved-btn'), t = e.textContent; const tab = { n: (/([0-9]+) new/.exec(t) || /pins · ([0-9]+)/.exec(t))?.[1], green: Boolean(e.querySelector('b.new')), label: t };
      e.dispatchEvent(new MouseEvent('click'));
      return wait(() => r.querySelector('.pinswin:not([hidden]) .choice')).then(async () => {
        const rows = [...r.querySelectorAll('.pinswin .choice')].length, sw = r.querySelector('.pinswin .btn[aria-pressed]')?.textContent;
        const nb = r.querySelector('.pinswin .tabs .btn.new'), nlabel = nb?.textContent; nb?.click(); await new Promise((res) => setTimeout(res, 300));
        const newRows = [...r.querySelectorAll('.pinswin .choice .t')].map((t) => t.textContent);
        nb && r.querySelector('.pinswin .tabs .btn.new')?.click();
        return { tab, rows, sw, nlabel, newRows };
      });`));
    await p.evaluate(() => localStorage.removeItem('lab-hide-done'));
    const saysNew = Number(/new · (\d+)/.exec(m6.nlabel || '')?.[1]);
    check(eng, 'done hidden: the ⋯ menu\'s green new count and the panel\'s "new · N" are the N rows "new" lists', res6.comment?.resolved === true && m6.tab.green && Number(m6.tab.n) === m6.newRows.length && saysNew === m6.newRows.length, JSON.stringify(m6));
    await p.keyboard.press('Escape');

    // 7. A dropdown that opens on the pointer going down, as Radix's DropdownMenu does (a click alone opens nothing): a pin
    // in it, the page loaded again: its row opens the menu and the pin opens on it.
    const pr = `/${eng}-radix`;
    await p.goto(`${B}${pr}`);
    await ready();
    await p.evaluate(() => { const b = document.getElementById('ind'); b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })); b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0, pointerType: 'mouse' })); b.click(); });
    await sleep(800);
    await pin('#ma', `${eng} indicators pin`);
    const a9 = (await list(pr)).find((c) => c.text === `${eng} indicators pin`)?.anchor || {};
    await p.reload();
    await ready();
    const r9 = await row('indicators pin');
    const m9 = await reached('#ma');
    check(eng, 'a pin in a dropdown that opens on pointerdown (Radix): its row opens the dropdown and the pin opens on it', r9 === true && m9.on, JSON.stringify({ row: r9, ...m9, saved: [a9.dialog, a9.opener, a9.openerText] }));
    await p.keyboard.press('Escape');
    await sleep(300);
    // 8. Speed: a live page (a change every 50 ms) with 40 pins, 8 of them waiting in a closed dialog. The widget's work
    // on that page stays small: the main thread is not busier than without the pins shown by more than 15% of the time.
    const pf = `/${eng}-perf`;
    const pins = [];
    for (let i = 0; i < 32; i++) pins.push({ page: pf, name: 'mia', text: `${eng} row pin ${i}`, anchor: { kind: 'element', selector: `#p${i}`, x: 0.05 + (i % 5) * 0.1, y: 0.5, width: 1000, height: 700, element: `<p id="p${i}">`, text: `Row ${i} of the live list, its price and its size.` } });
    for (let i = 0; i < 8; i++) pins.push({ page: pf, name: 'mia', text: `${eng} dialog pin ${i}`, anchor: { kind: 'element', selector: '#iv', x: 0.1 + i * 0.1, y: 0.5, width: 1000, height: 700, element: '<p id="iv">', text: 'They get an email with a link to join this team.', dialog: 'Invite member', dlgText: 'Invite member Cancel', opener: '#inv', openerText: 'Invite member' } });
    for (const b of pins) await api(b);
    const busy = () => p.evaluate(() => new Promise((res) => {
      // A ping-pong of tasks: each gap between two is time something else (the page, the widget, drawing) held the thread.
      const ch = new MessageChannel(); let last = performance.now(), held = 0, worst = 0; const t0 = last;
      ch.port1.onmessage = () => { const now = performance.now(), g = now - last; if (g > 2) (held += g), (worst = Math.max(worst, g)); last = now; now - t0 < 3000 ? ch.port2.postMessage(0) : res({ held: Math.round(held), worst: Math.round(worst) }); };
      ch.port2.postMessage(0);
    }));
    await p.evaluate(() => localStorage.setItem('lab-on', '0'));
    await p.goto(`${B}${pf}`);
    await ready();
    await sleep(1000);
    const off = await busy();
    await p.evaluate(() => localStorage.setItem('lab-on', '1'));
    await p.goto(`${B}${pf}`);
    await ready();
    await sleep(1500);
    const shown = await p.evaluate(new Function(`${R} return [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden').length;`));
    const on = await busy();
    check(eng, 'a page that changes every 50 ms with 40 pins (8 waiting): the widget keeps the main thread busy < 15% more than without pins', shown >= 30 && on.held - off.held < 450, JSON.stringify({ shown, off, on, extraMsPer3s: on.held - off.held }));

    // ---- Round 2 ----
    const panelBox = () => p.evaluate(new Function(`${R} const w = r.querySelector('.pinswin'); const k = w.hidden || w.classList.contains('aside') ? null : w.getBoundingClientRect();
      const b = r.querySelector('button.pin.open')?.getBoundingClientRect(), c = r.querySelector('.card:not(.out)')?.getBoundingClientRect();
      const over = (a) => Boolean(k && a && a.right > k.left && a.left < k.right && a.bottom > k.top && a.top < k.bottom);
      return { panelOpen: !w.hidden, panel: k && [Math.round(k.left), Math.round(k.right)], aside: w.classList.contains('aside'), right: w.getBoundingClientRect().left > innerWidth / 2, pinUnder: over(b), cardUnder: over(c) };`));

    // 9. On a computer the panel stays open beside the pin a row went to (the row's comment: "A computer keeps the panel
    // open beside it"): a pin in a closed dialog on the window's left, the panel on the right; its row opens the dialog
    // and the pin, and the panel is still there to go to the next one.
    const pk = `/${eng}-stay`;
    await p.goto(`${B}${pk}`);
    await ready();
    await p.evaluate(() => document.getElementById('inv').click());
    await sleep(800);
    await pin('#iv', `${eng} stay pin`);
    await p.reload();
    await ready();
    const r10 = await row('stay pin');
    const m10 = await reached('#iv');
    await sleep(400);
    const k10 = await panelBox();
    check(eng, 'a computer: the row of a pin in a closed dialog opens it and the pin, and the panel stays open beside them', r10 === true && m10.on && k10.panelOpen && !k10.pinUnder && !k10.cardUnder, JSON.stringify({ row: r10, on: m10.on, ...k10 }));
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await sleep(300);

    // 10. A native modal <dialog> (showModal: "Discard this draft?") is open when the row of a pin in another dialog is
    // pressed: it closes first, as Escape closes it for a person, then the pin's dialog opens and the pin is on it, not
    // drawn over the confirm while its dialog sits underneath.
    const pn = `/${eng}-native`;
    await p.goto(`${B}${pn}`);
    await ready();
    await p.evaluate(() => document.getElementById('inv').click());
    await sleep(800);
    await pin('#iv', `${eng} native pin`);
    await p.reload();
    await ready();
    await p.evaluate(() => document.getElementById('disc').click());
    await sleep(500);
    const r11 = await row('native pin');
    const m11 = await reached('#iv');
    await sleep(300);
    const nd = await p.evaluate(() => ({ confirmOpen: document.getElementById('nd').open, inviteOpen: Boolean(document.getElementById('iv')) }));
    check(eng, 'a native modal <dialog> open: the row of a pin in another dialog closes it, opens the pin\'s dialog, and the pin opens on it', r11 === true && m11.on && !nd.confirmOpen && nd.inviteOpen, JSON.stringify({ row: r11, ...nd, on: m11.on, pin: m11.pin }));
    await p.evaluate(() => document.getElementById('nd').open && document.getElementById('nd').close());
    await p.keyboard.press('Escape');
    await sleep(300);

    // 11. A pin made on a phone, on an element only the phone layout shows (both layouts in the page, @media hides one:
    // "Swipe up for more markets."), seen on a computer: it waits, listed under "made on a phone", and is not drawn.
    const pp = `/${eng}-phone`;
    await api({ page: pp, name: 'mia', text: `${eng} phone hint pin`, anchor: { kind: 'element', selector: '#hint', x: 0.2, y: 0.5, width: 390, height: 844, element: '<p id="hint" class="narrow">', text: 'Swipe up for more markets.' } });
    await p.goto(`${B}${pp}`);
    await ready();
    const m12 = await p.evaluate(new Function(`${PANEL} return wait(() => r.querySelector('.pinswin:not([hidden]) .choice')).then(() => ({
      groups: [...r.querySelectorAll('.pinswin .choice .at')].map((h) => h.textContent),
      drawn: [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden' && getComputedStyle(b).display !== 'none' && b.getClientRects().length).length }));`));
    check(eng, 'a phone pin on a phone-only element, seen on a computer: listed under "made on a phone", not drawn', m12.groups.some((g) => g.startsWith('made on a phone')) && m12.drawn === 0, JSON.stringify(m12));
    await p.keyboard.press('Escape');

    // 12. Done ones hidden and nothing new: the ⋯ menu's pins row's number is the number of rows the panel lists (3 pins, 2 of them
    // resolved and read: "1", not "3").
    const pq = `/${eng}-count2`;
    const mk2 = (text) => api({ page: pq, name: 'leo', text, anchor: { kind: 'element', selector: '#ada', x: 0.1, y: 0.5, width: 1000, height: 700, element: '<p id="ada">', text: 'Ada Byron owns this workspace and pays for it.' } });
    await mk2(`${eng} still open`);
    for (const t of ['done a', 'done b']) { const d = await mk2(`${eng} ${t}`); await api({ page: pq, action: 'resolve', id: d.comment?.id }); }
    await p.evaluate(() => localStorage.setItem('lab-hide-done', '1'));
    await p.goto(`${B}${pq}`);
    await ready();
    const m13 = await p.evaluate(new Function(`${R} const e = r.querySelector('.moved-btn'), t = e.textContent; const tab = { n: (/([0-9]+) new/.exec(t) || /pins · ([0-9]+)/.exec(t))?.[1], green: Boolean(e.querySelector('b.new')), label: t };
      e.dispatchEvent(new MouseEvent('click'));
      return wait(() => r.querySelector('.pinswin:not([hidden]) .choice')).then(() => ({ tab, rows: [...r.querySelectorAll('.pinswin .choice .t')].map((t) => t.textContent) }));`));
    await p.evaluate(() => localStorage.removeItem('lab-hide-done'));
    check(eng, 'done hidden, nothing new: the ⋯ menu\'s pins number is the rows the panel lists', !m13.tab.green && Number(m13.tab.n) === m13.rows.length, JSON.stringify(m13));
    await p.keyboard.press('Escape');

    // 13. A page pin at the window's right edge, under the open panel: its row opens it and the panel moves to the other
    // side (neither the pin nor its card under it). A press on the page then closes the panel and makes no new pin.
    const pe = `/${eng}-flip`;
    await api({ page: pe, name: 'mia', text: `${eng} right pin`, anchor: { kind: 'element', selector: '#tick', x: 0.97, y: 0.5, width: 1000, height: 700, element: '<p id="tick">', text: '0' } });
    await p.goto(`${B}${pe}`);
    await ready();
    await p.evaluate(() => { const t = document.getElementById('tick'); t.style.cssText = 'position:absolute;top:300px;right:20px;width:200px;text-align:right'; });
    await sleep(300);
    const r14 = await row('right pin');
    await sleep(700);
    const k14 = await panelBox();
    await p.keyboard.press('Escape'); // the card
    await sleep(300);
    const wasOpen = (await panelBox()).panelOpen;
    await p.mouse.click(300, 600);
    await sleep(500);
    const after = await p.evaluate(new Function(`${R} return { panelOpen: !r.querySelector('.pinswin').hidden, draft: Boolean(r.querySelector('.float:not(.out) textarea')) };`));
    check(eng, 'a page pin under the panel: the panel never moves to the window\'s other side (Leo, 28 Nov: "panel jumping sides was bad idea")', k14.right && k14.aside, JSON.stringify(k14));
    check(eng, 'a page pin under the panel: its row moves the panel aside; a press on the page then closes it and starts no pin', r14 === true && k14.panelOpen && !k14.pinUnder && !k14.cardUnder && (!wasOpen || (!after.panelOpen && !after.draft)), JSON.stringify({ row: r14, ...k14, beforePress: wasOpen, after }));
    await p.keyboard.press('Escape');

    // 14. Speed on a page that draws its 40 rows again every 50 ms (a non-keyed re-render: every row a new element), 40
    // pins on them, 8 waiting in a closed dialog: the widget keeps the main thread busy < 15% more than without pins, and
    // the pins stay on their rows (none blinks off).
    const pr2 = `/${eng}-rerender`;
    const pins2 = [];
    for (let i = 0; i < 32; i++) pins2.push({ page: pr2, name: 'mia', text: `${eng} live pin ${i}`, anchor: { kind: 'element', selector: `#p${i}`, x: 0.05 + (i % 5) * 0.1, y: 0.5, width: 1000, height: 700, element: `<p id="p${i}">`, text: `Row ${i} of the live list, its price and its size.` } });
    for (let i = 0; i < 8; i++) pins2.push({ page: pr2, name: 'mia', text: `${eng} live dialog pin ${i}`, anchor: { kind: 'element', selector: '#iv', x: 0.1 + i * 0.1, y: 0.5, width: 1000, height: 700, element: '<p id="iv">', text: 'They get an email with a link to join this team.', dialog: 'Invite member', dlgText: 'Invite member Cancel', opener: '#inv', openerText: 'Invite member' } });
    for (const b of pins2) await api(b);
    await p.evaluate(() => localStorage.setItem('lab-on', '0'));
    await p.goto(`${B}${pr2}`);
    await ready();
    await sleep(1000);
    const off2 = await busy();
    await p.evaluate(() => localStorage.setItem('lab-on', '1'));
    await p.goto(`${B}${pr2}`);
    await ready();
    await sleep(1500);
    // Pins shown, sampled each frame for 1.5 s while the rows are drawn again: the fewest seen.
    const seen2 = await p.evaluate(new Function(`${R} return new Promise((res) => { let min = 99, max = 0; const t0 = performance.now();
      (function f() { const n = [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden' && getComputedStyle(b).opacity !== '0' && b.getClientRects().length).length; min = Math.min(min, n); max = Math.max(max, n); performance.now() - t0 < 1500 ? requestAnimationFrame(f) : res({ min, max }); })(); });`));
    const on2 = await busy();
    check(eng, 'a page that draws its 40 rows again every 50 ms, 40 pins (8 waiting): < 15% more main-thread work, pins never blink off', seen2.min >= 30 && on2.held - off2.held < 450, JSON.stringify({ seen2, off2, on2, extraMsPer3s: on2.held - off2.held }));
    await ctx.close();
    await browser.close();
  }
} finally {
  await stopLab(server);
  app.close();
  app.closeAllConnections();
}
finish();
