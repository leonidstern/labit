// Red team, rounds 1 and 2: pins in popups as real UI kits open and close them (Radix's data-state exit animation, Headless UI's
// unmount={false}, the native <dialog> showModal and the popover attribute, both in the top layer, a confirm on a modal,
// a dialog whose step is swapped). Leo's rules: a
// pin whose popup is closed waits hidden, swaps at once when it opens or closes (no ~250 ms lag), sits on its spot, never
// flashes at a wrong place and is never covered by the popup.
// Run: NODE_PATH=<node_modules with playwright> node test/browser/redteam-popups.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const DIR = fs.realpathSync(tmp('labit-redpop-'));
const PORT = claimPort(12100, 40);
const APP_PORT = PORT + 40;
const B = `http://localhost:${PORT}`;
fs.writeFileSync(`${DIR}/labit.json`, JSON.stringify({ port: PORT }));
const APP = `<!doctype html><meta charset="utf-8"><title>app</title><style>
body{margin:20px;font:16px/1.4 sans-serif}
.dlg{position:fixed;top:120px;left:220px;width:380px;background:#fff;border:1px solid #999;padding:16px}
.rx[data-state=open]{animation:rin .15s ease-out}.rx[data-state=closed]{animation:rout .4s ease-in forwards}
@keyframes rin{from{opacity:0;transform:scale(.96)}}@keyframes rout{to{opacity:0;transform:scale(.96)}}
dialog{width:380px;padding:16px;border:1px solid #999}dialog::backdrop{background:rgba(0,0,0,.4)}
[popover]{width:260px;padding:12px;border:1px solid #999;margin:0;position:fixed;inset:auto;top:200px;left:500px}
.bu{transition:opacity .2s,transform .2s}.bu[data-starting-style],.bu[data-ending-style]{opacity:0;transform:scale(.9)}
.card{background:#fff;border:1px solid #999;padding:12px}
.hm{position:absolute;top:60px;left:300px;width:220px;background:#fff;border:1px solid #999;padding:8px}
</style>
<body><nav><button id="rx-open">Rename project</button> <button id="nd-open">Share file</button> <button id="po-open" popovertarget="po">Filters</button> <button id="hm-open">Account</button> <button id="ne-open">Edit team</button> <button id="st-open">Create alert</button> <button id="bu-open">Withdraw</button> <button id="fu-open">Price alert</button> <button id="na-open">Edit wallet</button> <button id="iv-open">Invite people</button> <button id="pa-open" popovertarget="pa">Sort</button></nav>
<main><p id="page-p">Words that sit on the page itself, under every popup.</p></main>
<dialog id="nd" aria-label="Share file"><h2>Share file</h2><p id="nd-p">Anyone with the link can view this file.</p><button id="nd-close">Done</button></dialog>
<div id="po" popover="auto" role="dialog" aria-label="Filters"><p id="po-p">Show only orders that were filled today.</p><p>Hide small balances.</p></div>
<dialog id="na" aria-label="Edit wallet"><h2>Edit wallet</h2><p id="na-p">This wallet pays the fees for every trade.</p><button id="na-del">Remove wallet</button></dialog>
<dialog id="nb" aria-label="Remove wallet?" style="top:120px;width:300px"><p id="nb-p">Remove this wallet from your account for good?</p><button id="nb-no">Keep it</button></dialog>
<div id="pa" popover="auto" role="menu" aria-label="Sort" style="top:120px;left:80px"><p id="pa-p">Sort the list by the newest order first.</p><button id="pb-open" popovertarget="pb">More ways</button><div id="pb" popover="auto" role="menu" aria-label="More ways" style="top:300px;left:400px"><p id="pb-p">Sort by the size of each order.</p></div></div>
<div data-bu-portal><div role="dialog" aria-modal="true" aria-label="Withdraw" id="bu" class="dlg bu" hidden data-closed><h2>Withdraw</h2><p id="bu-p">Funds reach your bank in one to three days.</p></div></div>
<div class="hm" id="hm" role="menu" aria-label="Account" hidden style="display:none"><p id="hm-p">Signed in as ada at example dot com.</p><p>Settings</p><p>Sign out</p></div>
<script>
const $ = (s) => document.querySelector(s);
// Radix: portalled into <body> on open with data-state=open; on close data-state=closed and it stays till its exit
// animation ends, then leaves. Each open is a new node with a new id.
let rxN = 0;
window.rxOpen = () => document.body.insertAdjacentHTML('beforeend', '<div data-rx-portal><div role="dialog" aria-modal="true" aria-labelledby="rx-t' + (++rxN) + '" id="radix-:r' + rxN + ':" data-state="open" class="dlg rx"><h2 id="rx-t' + rxN + '">Rename project</h2><p id="rx-p">The new name shows to everyone on the team.</p><button id="rx-close">Cancel</button></div></div>');
window.rxClose = () => { const d = $('[data-rx-portal] [role=dialog]'); d.setAttribute('data-state', 'closed'); d.addEventListener('animationend', (d._end = () => d.parentElement.remove()), { once: true }); };
// Radix Presence: opened again while its exit animation runs, the same node is kept and set open again.
window.rxReopen = () => { const d = $('[data-rx-portal] [role=dialog]'); d.removeEventListener('animationend', d._end); d.setAttribute('data-state', 'open'); };
$('#rx-open').onclick = rxOpen;
// Native <dialog>, showModal: the top layer.
$('#nd-open').onclick = () => $('#nd').showModal();
$('#nd-close').onclick = () => $('#nd').close();
// Headless UI with unmount={false}: closed it stays in the page, hidden.
window.hmToggle = () => { const m = $('#hm'), open = m.hidden; m.hidden = !open; m.style.display = open ? '' : 'none'; };
$('#hm-open').onclick = hmToggle;
// A modal with a confirm on top of it (Radix: both portalled to <body>, both aria-modal).
$('#ne-open').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div data-ne><div role="dialog" aria-modal="true" aria-label="Edit team" class="dlg"><h2>Edit team</h2><p id="ne-p">Members of this team can edit every board.</p><button id="ne-del">Delete team</button></div></div>');
window.confirmOpen = () => document.body.insertAdjacentHTML('beforeend', '<div data-cf><div role="alertdialog" aria-modal="true" aria-label="Delete team?" class="dlg" style="top:180px;left:260px;width:300px;z-index:10"><p id="cf-p">This cannot be undone.</p><button id="cf-no">Keep it</button></div></div>');
window.confirmClose = () => $('[data-cf]').remove();
document.addEventListener('click', (e) => { if (e.target.id === 'ne-del') confirmOpen(); if (e.target.id === 'cf-no') confirmClose(); });
// A dialog with steps: the same dialog node, its body swapped.
const steps = ['<p id="s1">Pick the market the alert watches for you.</p><button id="st-next">Next</button>', '<p id="s2">Set the price that sends the alert to your phone.</p><button id="st-back">Back</button>'];
$('#st-open').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div data-st><div role="dialog" aria-modal="true" aria-label="Create alert" class="dlg"><h2>Create alert</h2><div id="st-body">' + steps[0] + '</div></div></div>');
window.step = (i) => ($('#st-body').innerHTML = steps[i]);
document.addEventListener('click', (e) => { if (e.target.id === 'st-next') step(1); if (e.target.id === 'st-back') step(0); });
// Base UI Dialog with keepMounted: data-open + data-starting-style for a frame on open; data-closed + data-ending-style
// while its 200 ms transition runs, then hidden (it stays in the page).
let buT = 0;
window.buOpen = () => { const d = $('#bu'); clearTimeout(buT); d.hidden = false; d.removeAttribute('data-closed'); d.removeAttribute('data-ending-style'); d.setAttribute('data-open', ''); d.setAttribute('data-starting-style', ''); requestAnimationFrame(() => requestAnimationFrame(() => d.removeAttribute('data-starting-style'))); };
window.buClose = () => { const d = $('#bu'); d.removeAttribute('data-open'); d.setAttribute('data-closed', ''); d.setAttribute('data-ending-style', ''); buT = setTimeout(() => { d.hidden = true; d.removeAttribute('data-ending-style'); }, 220); };
$('#bu-open').onclick = buOpen;
// Floating UI (useFloating + FloatingPortal): put last in <body> at left:0 top:0 with transform translate(0px, 0px), moved
// to its button by the transform two frames later; autoUpdate moves it again (the same way) when the page changes.
window.fuOpen = () => { document.body.insertAdjacentHTML('beforeend', '<div id="fu-float" style="position:fixed;left:0;top:0;width:260px;transform:translate(0px, 0px)"><div role="dialog" aria-label="Price alert" class="card"><p id="fu-p">Alert me when the price crosses this line.</p><p>Once only.</p></div></div>'); requestAnimationFrame(() => requestAnimationFrame(() => fuMove(420, 260))); };
window.fuMove = (x, y) => ($('#fu-float').style.transform = 'translate(' + x + 'px, ' + y + 'px)');
window.fuClose = () => $('#fu-float').remove();
$('#fu-open').onclick = fuOpen;
// Two native modals, a confirm opened with showModal on top of a showModal dialog.
$('#na-open').onclick = () => $('#na').showModal();
document.addEventListener('click', (e) => { if (e.target.id === 'na-del') $('#nb').showModal(); if (e.target.id === 'nb-no') $('#nb').close(); });
// A React dialog rendered again on each open: a new node, a new useId id, its words in plain paragraphs (no ids).
let ivN = 0;
window.ivOpen = () => document.body.insertAdjacentHTML('beforeend', '<div data-iv><div role="dialog" aria-modal="true" aria-labelledby=":r' + (++ivN) + ':" id=":r' + ivN + 'x:" class="dlg"><h2 id=":r' + ivN + ':">Invite people</h2><p>People you invite can see every board.</p><p>They get an email with a link.</p></div></div>');
window.ivClose = () => $('[data-iv]').remove();
$('#iv-open').onclick = ivOpen;
</script>`;
const app = http.createServer((req, res) => (req.url === '/favicon.ico' ? res.writeHead(404).end() : (res.writeHead(200, { 'content-type': 'text/html' }), res.end(APP))));
await new Promise((r) => app.listen(APP_PORT, r));
const server = startLab(DIR, labEnv(), { args: ['--proxy', String(APP_PORT)] });
await labUp(B);
const keys = () => JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8'));
const post = (body) => fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'x-lab-admin': keys().token }, body: JSON.stringify(body) }).then((r) => r.json());
const list = async (page) => (await (await fetch(`${B}/_lab/api/comments?page=${encodeURIComponent(page)}`)).json()).comments || [];

// In the page: the widget's root, and each pin as it shows now (by its author, in its label: each page has one pin).
const KIT = `const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot, host = r.host;
  const pinOf = (who) => [...r.querySelectorAll('button.pin')].find((x) => (x.getAttribute('aria-label') || '').includes(who));
  const at = (who) => { const b = pinOf(who); if (!b) return { shown: false, why: 'none' }; const s = getComputedStyle(b), k = b.getBoundingClientRect();
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) < 0.1 || !k.width || k.right < 0 || k.bottom < 0 || k.left > innerWidth || k.top > innerHeight) return { shown: false };
    const x = k.left + k.width / 2, y = k.top + k.height / 2; return { shown: true, x: Math.round(x), y: Math.round(y), top: document.elementFromPoint(x, y) === host }; };
  const box = (sel) => { const n = document.querySelector(sel); if (!n || !n.getClientRects().length) return null; const k = n.getBoundingClientRect(); return { left: k.left, top: k.top, right: k.right, bottom: k.bottom }; };
  const near = (p, b) => Boolean(p.shown && b && Math.abs(p.y - b.top) < 40 && p.x >= b.left - 30 && p.x <= b.right + 10);
  const frames = (n) => new Promise((res) => { let i = 0; const f = () => (++i >= n ? res() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  // Polls each frame for up to ms; the time it took, or -1 with what was seen last.
  const until = (f, ms) => new Promise((res) => { const t0 = performance.now(); const step = () => { const v = f(); if (v) return res({ ms: Math.round(performance.now() - t0) }); performance.now() - t0 > ms ? res({ ms: -1 }) : requestAnimationFrame(step); }; step(); });`;
const AsyncFunction = (async () => {}).constructor;
const inPage = (p, body, arg) => p.evaluate(new AsyncFunction('arg', `${KIT}\n${body}`), arg);

try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-on', '1'); });
    const p = await ctx.newPage();
    const ready = () => p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')) && document.readyState === 'complete', null, { timeout: 8000 }).then(() => sleep(500));
    // A pin made by a click, as a person makes one (Escape before and after: no card stays open).
    const pin = async (sel, text, { esc = true } = {}) => {
      if (esc) await p.keyboard.press('Escape');
      await sleep(300);
      const b = await p.locator(sel).boundingBox();
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      await p.keyboard.insertText(text);
      await p.keyboard.press('Enter');
      await sleep(800);
      if (esc) await p.keyboard.press('Escape');
      await sleep(300);
    };
    const page = `/${eng}`;

    // 1. Radix: closed, the dialog keeps data-state=closed while its 400 ms exit animation runs, then leaves.
    await p.goto(`${B}${page}-radix`);
    await ready();
    await p.evaluate(() => window.rxOpen());
    await sleep(900);
    await pin('#rx-p', `${eng} radix pin`);
    const rx = await inPage(p, `const was = at('by leo'), on = near(was, box('#rx-p'));
      window.rxClose(); const gone = await until(() => !at('by leo').shown, 400);
      return { was, on, gone, still: document.querySelector('[data-rx-portal]') ? 'dialog still fading' : 'dialog gone' };`);
    check(eng, 'a Radix dialog closing (data-state=closed, 400 ms exit animation): its pin goes within 100 ms, not once it leaves', rx.on && rx.gone.ms >= 0 && rx.gone.ms <= 100, JSON.stringify(rx));
    await sleep(500);

    // 2. Native <dialog> opened with showModal (the top layer, above every z-index).
    await p.goto(`${B}${page}-native`);
    await ready();
    await p.evaluate(() => document.getElementById('nd-open').click());
    await sleep(900);
    await pin('#nd-p', `${eng} native pin`, { esc: false }); // (Escape would close the dialog)
    const made = (await list(`${page}-native`)).find((c) => c.text === `${eng} native pin`);
    const draft = await inPage(p, `return { draft: Boolean(r.querySelector('.float textarea')), open: document.getElementById('nd').open };`);
    check(eng, 'a click on a showModal <dialog> makes a pin there', Boolean(made), JSON.stringify({ made: made?.anchor && [made.anchor.selector, made.anchor.dialog], ...draft }));
    await p.evaluate(() => document.getElementById('nd').open && document.getElementById('nd').close());
    // The drawing of one, posted as the widget would have made it.
    await post({ page: `${page}-native`, name: 'mia', text: `${eng} native posted`, anchor: { kind: 'element', selector: '#nd-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="nd-p">', text: 'Anyone with the link can view this file.', dialog: 'Share file', dlgText: 'Share file Done', opener: '#nd-open', openerText: 'Share file' } });
    await p.reload();
    await ready();
    const nd = await inPage(p, `const d = document.getElementById('nd');
      const before = at('by mia');
      d.showModal(); const shows = await until(() => { const s = at('by mia'); return near(s, box('#nd-p')) && s.top; }, 400); const open = at('by mia');
      d.close(); const gone = await until(() => !at('by mia').shown, 400);
      const later = await new Promise((res) => setTimeout(() => res(at('by mia')), 600));
      return { before, shows, open, b: box('#nd-p') || 'closed', gone, later };`);
    check(eng, 'a showModal <dialog>: its waiting pin shows on it, above it, within 100 ms; close(): it goes within 100 ms and stays gone', !nd.before.shown && nd.shows.ms >= 0 && nd.shows.ms <= 100 && nd.gone.ms >= 0 && nd.gone.ms <= 100 && !nd.later.shown, JSON.stringify(nd));

    // 3. The popover attribute (top layer; showPopover / hidePopover change no attribute).
    await post({ page: `${page}-popover`, name: 'mia', text: `${eng} popover pin`, anchor: { kind: 'element', selector: '#po-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="po-p">', text: 'Show only orders that were filled today.', dialog: 'Filters', dlgText: 'Hide small balances.', opener: '#po-open', openerText: 'Filters' } });
    await p.goto(`${B}${page}-popover`);
    await ready();
    const po = await inPage(p, `const d = document.getElementById('po');
      const before = at('by mia');
      d.showPopover(); const shows = await until(() => near(at('by mia'), box('#po-p')), 400); const open = at('by mia');
      await new Promise((res) => setTimeout(res, 600)); document.body.append(document.createElement('i')); await new Promise((res) => setTimeout(res, 600)); // (any change of the page: drawn by then)
      const settled = at('by mia');
      d.hidePopover(); const gone = await until(() => !at('by mia').shown, 400);
      const later = await new Promise((res) => setTimeout(() => res(at('by mia')), 600));
      return { before, shows, open, settled, b: box('#po-p'), gone, later };`);
    check(eng, 'a [popover] shown with showPopover(): its waiting pin shows on it within 100 ms, drawn above the popover', !po.before.shown && po.shows.ms >= 0 && po.shows.ms <= 100 && po.settled.shown && po.settled.top, JSON.stringify({ before: po.before, shows: po.shows, open: po.open, settled: po.settled }));
    check(eng, 'a [popover] hidden with hidePopover(): its pin goes within 100 ms and stays gone', po.gone.ms >= 0 && po.gone.ms <= 100 && !po.later.shown, JSON.stringify({ was: po.settled, gone: po.gone, later: po.later }));

    // 4. Headless UI with unmount={false}: closed is hidden + display:none, the node stays.
    await p.goto(`${B}${page}-headless`);
    await ready();
    await p.evaluate(() => window.hmToggle());
    await sleep(600);
    await pin('#hm-p', `${eng} headless pin`);
    const hm = await inPage(p, `if (document.getElementById('hm').hidden) window.hmToggle();
      const was = await until(() => near(at('by leo'), box('#hm-p')), 400);
      window.hmToggle(); const gone = await until(() => !at('by leo').shown, 400);
      const later = await new Promise((res) => setTimeout(() => res(at('by leo')), 600));
      window.hmToggle(); const back = await until(() => near(at('by leo'), box('#hm-p')), 400);
      return { was, gone, later, back, now: at('by leo') };`);
    check(eng, 'a Headless UI menu kept mounted (hidden + display:none): its pin shows on it while open, goes within 100 ms when closed, is back within 100 ms when opened', hm.was.ms >= 0 && hm.was.ms <= 100 && hm.gone.ms >= 0 && hm.gone.ms <= 100 && !hm.later.shown && hm.back.ms >= 0 && hm.back.ms <= 100, JSON.stringify(hm));

    // 5. A confirm on top of a modal: the modal's pin hides under it at once and comes back at once.
    await p.goto(`${B}${page}-nested`);
    await ready();
    await p.evaluate(() => document.getElementById('ne-open').click());
    await sleep(900);
    await pin('#ne-p', `${eng} modal pin`);
    const ne = await inPage(p, `const was = at('by leo'), on = near(was, box('#ne-p'));
      window.confirmOpen(); const hides = await until(() => !at('by leo').shown, 400);
      await frames(5); window.confirmClose(); const back = await until(() => near(at('by leo'), box('#ne-p')), 400);
      window.confirmOpen(); await new Promise((res) => setTimeout(res, 1000)); const late = { ...at('by leo'), confirm: box('[data-cf] [role=alertdialog]') }; window.confirmClose(); // (a second later: still drawn on the confirm?)
      return { was, on, hides, back, late };`);
    check(eng, 'a confirm opened on top of a modal hides the modal\'s pin within 100 ms; closed, it is back within 100 ms', ne.on && ne.hides.ms >= 0 && ne.hides.ms <= 100 && ne.back.ms >= 0 && ne.back.ms <= 100, JSON.stringify(ne));

    // 6. A dialog whose step is swapped (same node, new body): the step 1 pin is not drawn on step 2, and is back on step 1.
    await p.goto(`${B}${page}-steps`);
    await ready();
    await p.evaluate(() => document.getElementById('st-open').click());
    await sleep(900);
    await pin('#s1', `${eng} step pin`);
    const st = await inPage(p, `const was = at('by leo'), on = near(was, box('#s1'));
      window.step(1); const off = await until(() => !at('by leo').shown, 400);
      await new Promise((res) => setTimeout(res, 400)); const on2 = at('by leo');
      window.step(0); const back = await until(() => near(at('by leo'), box('#s1')), 400);
      return { was, on, off, on2, back };`);
    check(eng, 'a dialog swapped to step 2: the step 1 pin is not drawn on it; back on step 1 it returns within 100 ms', st.on && st.off.ms >= 0 && st.off.ms <= 100 && !st.on2.shown && st.back.ms >= 0 && st.back.ms <= 100, JSON.stringify(st));

    // Round 2.
    // 7. Radix: closed, then opened again while its exit animation still runs (Presence keeps the node, data-state=open).
    await p.goto(`${B}${page}-rxagain`);
    await ready();
    await p.evaluate(() => window.rxOpen());
    await sleep(900);
    await pin('#rx-p', `${eng} radix again`);
    const ra = await inPage(p, `const was = at('by leo');
      window.rxClose(); const gone = await until(() => !at('by leo').shown, 300);
      await new Promise((res) => setTimeout(res, 120)); window.rxReopen();
      const back = await until(() => near(at('by leo'), box('#rx-p')), 400);
      await new Promise((res) => setTimeout(res, 600)); const settled = at('by leo');
      return { was, gone, back, settled, off: settled.shown ? [settled.x - was.x, settled.y - was.y] : null, open: document.querySelector('[data-rx-portal] [role=dialog]')?.getAttribute('data-state') };`);
    check(eng, 'a Radix dialog opened again during its exit animation (same node, data-state=open again): its pin is back within 100 ms, on its spot', ra.gone.ms >= 0 && ra.back.ms >= 0 && ra.back.ms <= 100 && ra.settled.shown && Math.abs(ra.off[0]) <= 2 && Math.abs(ra.off[1]) <= 2, JSON.stringify(ra));
    await p.evaluate(() => window.rxClose());
    await sleep(600);

    // 8. Base UI Dialog kept mounted: data-closed + data-ending-style, then hidden; opened: data-open + data-starting-style.
    await p.goto(`${B}${page}-baseui`);
    await ready();
    await p.evaluate(() => window.buOpen());
    await sleep(900);
    await pin('#bu-p', `${eng} base ui pin`);
    const bu = await inPage(p, `const was = at('by leo'), on = near(was, box('#bu-p'));
      window.buClose(); const gone = await until(() => !at('by leo').shown, 300);
      await new Promise((res) => setTimeout(res, 600)); const shut = at('by leo');
      window.buOpen(); const back = await until(() => near(at('by leo'), box('#bu-p')), 400);
      await new Promise((res) => setTimeout(res, 600)); const settled = at('by leo');
      // closed and opened again before its transition ends (a double click on its button)
      window.buClose(); await frames(4); window.buOpen(); const quick = await until(() => near(at('by leo'), box('#bu-p')), 400);
      await new Promise((res) => setTimeout(res, 600)); const after = { ...at('by leo'), hidden: document.getElementById('bu').hidden };
      return { was, on, gone, shut, back, settled, quick, after, off: settled.shown ? [settled.x - was.x, settled.y - was.y] : null };`);
    check(eng, 'a Base UI dialog kept mounted: its pin goes within 100 ms of data-closed, stays hidden while it is hidden, and is back on its spot within 100 ms of opening, also when reopened mid-close', bu.on && bu.gone.ms >= 0 && bu.gone.ms <= 100 && !bu.shut.shown && bu.back.ms >= 0 && bu.back.ms <= 100 && bu.settled.shown && Math.abs(bu.off[0]) <= 2 && Math.abs(bu.off[1]) <= 2 && bu.quick.ms >= 0 && bu.quick.ms <= 100 && bu.after.shown, JSON.stringify(bu));

    // 9. Floating UI: put in at the corner with translate(0px, 0px), placed by its transform two frames later.
    await post({ page: `${page}-floating`, name: 'mia', text: `${eng} floating pin`, anchor: { kind: 'element', selector: '#fu-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="fu-p">', text: 'Alert me when the price crosses this line.', dialog: 'Price alert', dlgText: 'Once only.', opener: '#fu-open', openerText: 'Price alert' } });
    await p.goto(`${B}${page}-floating`);
    await ready();
    const fu = await inPage(p, `const seen = [];
      window.fuOpen(); const t0 = performance.now();
      await until(() => { const s = at('by mia'), b = box('#fu-p'); if (s.shown) seen.push({ t: Math.round(performance.now() - t0), x: s.x, y: s.y, on: near(s, b) }); return false; }, 500);
      const flash = seen.filter((s) => !s.on), first = seen.find((s) => s.on);
      return { flash: flash.slice(0, 3), first, last: seen.at(-1), b: box('#fu-p') };`);
    check(eng, 'a Floating UI popup placed by its transform two frames after it is put in: its pin never shows at the corner and is on its spot within 100 ms', !fu.flash.length && fu.first && fu.first.t <= 100 && fu.last?.on, JSON.stringify(fu));
    // autoUpdate moves it (a flip, the page scrolled): the pin follows within 100 ms.
    const fm = await inPage(p, `const was = at('by mia');
      window.fuMove(120, 380); const moved = await until(() => near(at('by mia'), box('#fu-p')), 400);
      return { was, moved, now: at('by mia'), b: box('#fu-p') };`);
    check(eng, 'a Floating UI popup moved again by its transform (autoUpdate): its pin follows it within 100 ms', fm.was.shown && fm.moved.ms >= 0 && fm.moved.ms <= 100, JSON.stringify(fm));
    await p.evaluate(() => window.fuClose());

    // 10. A confirm opened with showModal over a showModal dialog (both native, the top layer).
    await post({ page: `${page}-twomodals`, name: 'mia', text: `${eng} wallet pin`, anchor: { kind: 'element', selector: '#na-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="na-p">', text: 'This wallet pays the fees for every trade.', dialog: 'Edit wallet', dlgText: 'Edit wallet Remove wallet', opener: '#na-open', openerText: 'Edit wallet' } });
    await post({ page: `${page}-twomodals`, name: 'zoe', text: `${eng} confirm pin`, anchor: { kind: 'element', selector: '#nb-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="nb-p">', text: 'Remove this wallet from your account for good?', dialog: 'Remove wallet?', dlgText: 'Keep it', opener: '#na-del', openerText: 'Remove wallet' } });
    await p.goto(`${B}${page}-twomodals`);
    await ready();
    const tm = await inPage(p, `const a = document.getElementById('na'), b = document.getElementById('nb');
      a.showModal(); const first = await until(() => near(at('by mia'), box('#na-p')) && at('by mia').top, 400);
      b.showModal(); const hides = await until(() => !at('by mia').shown && near(at('by zoe'), box('#nb-p')) && at('by zoe').top, 400); const onB = { mia: at('by mia'), zoe: at('by zoe') };
      await new Promise((res) => setTimeout(res, 1500)); const lateB = { mia: at('by mia'), zoe: at('by zoe'), nb: box('#nb-p') };
      b.close(); const back = await until(() => near(at('by mia'), box('#na-p')) && at('by mia').top && !at('by zoe').shown, 400); const onA = { mia: at('by mia'), zoe: at('by zoe') };
      a.close(); const gone = await until(() => !at('by mia').shown && !at('by zoe').shown, 400);
      return { first, hides, onB, lateB, back, onA, gone };`);
    check(eng, "a native confirm (showModal) over a native modal: the modal's pin hides and the confirm's shows above it within 100 ms; closed, the modal's pin is back above it within 100 ms", tm.first.ms >= 0 && tm.hides.ms >= 0 && tm.hides.ms <= 100 && tm.back.ms >= 0 && tm.back.ms <= 100 && tm.gone.ms >= 0, JSON.stringify(tm));

    // 11. A popover menu with a sub-menu popover in it (auto popovers nest): the menu's pin stays while the sub-menu is open.
    await post({ page: `${page}-submenu`, name: 'mia', text: `${eng} sort pin`, anchor: { kind: 'element', selector: '#pa-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="pa-p">', text: 'Sort the list by the newest order first.', dialog: 'Sort', dlgText: 'More ways', opener: '#pa-open', openerText: 'Sort' } });
    await post({ page: `${page}-submenu`, name: 'zoe', text: `${eng} size pin`, anchor: { kind: 'element', selector: '#pb-p', x: 0.05, y: 0.5, width: 1000, height: 700, element: '<p id="pb-p">', text: 'Sort by the size of each order.', dialog: 'More ways', dlgText: 'Sort by the size of each order.', opener: '#pb-open', openerText: 'More ways' } });
    await p.goto(`${B}${page}-submenu`);
    await ready();
    const sm = await inPage(p, `const a = document.getElementById('pa'), b = document.getElementById('pb');
      a.showPopover(); const first = await until(() => near(at('by mia'), box('#pa-p')) && at('by mia').top, 400);
      b.showPopover(); const both = await until(() => near(at('by mia'), box('#pa-p')) && at('by mia').top && near(at('by zoe'), box('#pb-p')) && at('by zoe').top, 400);
      const open = { a: a.matches(':popover-open'), b: b.matches(':popover-open'), mia: at('by mia'), zoe: at('by zoe') };
      await new Promise((res) => setTimeout(res, 1500)); const late = { mia: at('by mia'), zoe: at('by zoe'), pb: box('#pb-p'), host: host.parentElement?.id || host.parentElement?.localName };
      b.hidePopover(); const one = await until(() => near(at('by mia'), box('#pa-p')) && at('by mia').top && !at('by zoe').shown, 400); const shut = { a: a.matches(':popover-open'), mia: at('by mia'), zoe: at('by zoe') };
      a.hidePopover(); const none = await until(() => !at('by mia').shown && !at('by zoe').shown, 400);
      return { first, both, open, late, one, shut, none };`);
    check(eng, "a sub-menu popover opened inside a popover menu: both pins show above them within 100 ms; the sub-menu closed, the menu's pin stays, then both go", sm.first.ms >= 0 && sm.both.ms >= 0 && sm.both.ms <= 100 && sm.one.ms >= 0 && sm.one.ms <= 100 && sm.none.ms >= 0 && sm.none.ms <= 100, JSON.stringify(sm));

    // 12. A React dialog rendered anew on each open (new node, new useId ids), a pin on a paragraph with no id.
    await p.goto(`${B}${page}-rerender`);
    await ready();
    await p.evaluate(() => window.ivOpen());
    await sleep(900);
    await pin('[data-iv] p >> nth=0', `${eng} invite pin`);
    const iv = await inPage(p, `const was = at('by leo'), on = near(was, box('[data-iv] p'));
      window.ivClose(); const gone = await until(() => !at('by leo').shown, 300);
      await new Promise((res) => setTimeout(res, 300));
      window.ivOpen(); const back = await until(() => near(at('by leo'), box('[data-iv] p')), 400);
      window.ivClose(); await frames(2); window.ivOpen(); const again = await until(() => near(at('by leo'), box('[data-iv] p')), 400);
      return { was, on, gone, back, again, now: at('by leo') };`);
    const ivRow = (await list(`${page}-rerender`)).find((c) => c.text === `${eng} invite pin`);
    check(eng, 'a dialog rendered anew on each open (new node, new ids): its pin is back on the same words within 100 ms, also when closed and reopened at once', iv.on && iv.gone.ms >= 0 && iv.back.ms >= 0 && iv.back.ms <= 100 && iv.again.ms >= 0 && iv.again.ms <= 100, JSON.stringify({ ...iv, selector: ivRow?.anchor?.selector }));

    // 13. Escape in a pin's box inside a showModal dialog drops the draft, not the page's dialog.
    await p.goto(`${B}${page}-escape`);
    await ready();
    await p.evaluate(() => document.getElementById('nd-open').click());
    await sleep(900);
    {
      const b = await p.locator('#nd-p').boundingBox();
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      await p.keyboard.insertText('half a thought');
      const typed = await inPage(p, `return { draft: Boolean(r.querySelector('.float textarea')), focus: r.activeElement?.localName || null };`);
      await p.keyboard.press('Escape');
      await sleep(400);
      const es = await inPage(p, `return { draft: Boolean(r.querySelector('.float textarea')), open: document.getElementById('nd').open };`);
      check(eng, 'Escape in a pin box on a showModal <dialog> closes the box and leaves the page\'s dialog open', typed.draft && !es.draft && es.open, JSON.stringify({ typed, after: es }));
      await p.evaluate(() => document.getElementById('nd').open && document.getElementById('nd').close());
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
