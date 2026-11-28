// Red team, round 1: pins in popups as real UI kits open and close them (Radix's data-state exit animation, Headless UI's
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
.hm{position:absolute;top:60px;left:300px;width:220px;background:#fff;border:1px solid #999;padding:8px}
</style>
<body><nav><button id="rx-open">Rename project</button> <button id="nd-open">Share file</button> <button id="po-open" popovertarget="po">Filters</button> <button id="hm-open">Account</button> <button id="ne-open">Edit team</button> <button id="st-open">Create alert</button></nav>
<main><p id="page-p">Words that sit on the page itself, under every popup.</p></main>
<dialog id="nd" aria-label="Share file"><h2>Share file</h2><p id="nd-p">Anyone with the link can view this file.</p><button id="nd-close">Done</button></dialog>
<div id="po" popover="auto" role="dialog" aria-label="Filters"><p id="po-p">Show only orders that were filled today.</p><p>Hide small balances.</p></div>
<div class="hm" id="hm" role="menu" aria-label="Account" hidden style="display:none"><p id="hm-p">Signed in as ada at example dot com.</p><p>Settings</p><p>Sign out</p></div>
<script>
const $ = (s) => document.querySelector(s);
// Radix: portalled into <body> on open with data-state=open; on close data-state=closed and it stays till its exit
// animation ends, then leaves. Each open is a new node with a new id.
let rxN = 0;
window.rxOpen = () => document.body.insertAdjacentHTML('beforeend', '<div data-rx-portal><div role="dialog" aria-modal="true" aria-labelledby="rx-t' + (++rxN) + '" id="radix-:r' + rxN + ':" data-state="open" class="dlg rx"><h2 id="rx-t' + rxN + '">Rename project</h2><p id="rx-p">The new name shows to everyone on the team.</p><button id="rx-close">Cancel</button></div></div>');
window.rxClose = () => { const d = $('[data-rx-portal] [role=dialog]'); d.setAttribute('data-state', 'closed'); d.addEventListener('animationend', () => d.parentElement.remove(), { once: true }); };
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

    await ctx.close();
    await browser.close();
  }
} finally {
  await stopLab(server);
  app.close();
  app.closeAllConnections();
}
finish();
