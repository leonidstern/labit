// Pins on a dialog and on another view, in a real lab (Leo, 28 Nov: "if user comments on modals or different pages pins get
// lost"): the page loaded with the dialog closed, or on another tab of the same address (?tab=, #/route), tells the agent
// nothing is gone, lists no pin as moved, and the ⋯ menu has a row for each place that opens it and its pin.
// Run: NODE_PATH=<node_modules with playwright> node test/browser/dialogs-routes-lab.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const DIR = fs.realpathSync(tmp('labit-dlgroutes-'));
const PORT = claimPort(11400, 40);
const APP_PORT = PORT + 40;
const B = `http://localhost:${PORT}`;
fs.writeFileSync(`${DIR}/labit.json`, JSON.stringify({ port: PORT }));
// An app with a client-side router: tabs by ?tab=, routes by #/, and a dialog that is put in <body> when opened and taken
// out when closed (as Radix and Headless UI do).
const APP = `<!doctype html><meta charset="utf-8"><title>app</title><style>body{margin:20px;font:16px/1.4 sans-serif}.dlg{position:fixed;top:100px;left:200px;width:380px;background:#fff;border:1px solid #999;padding:16px}</style>
<body><nav><a href="?tab=team" id="t-team">Team</a> <a href="?tab=billing" id="t-billing">Billing</a> <a href="#/a" id="h-a">A</a> <a href="#/b" id="h-b">B</a> <button id="open">Invite member</button></nav><main id="view"></main><div id="sb" style="height:120px;overflow:auto;margin-top:220px;width:300px"><p id="sp" style="margin-top:20px">Words in a box that scrolls.</p><div style="height:600px"></div></div>
<script>
const views = { team: '<h1>Team</h1><p id="ada">Ada Byron owns this workspace and pays for it.</p>', billing: '<h1>Billing</h1><p id="card">Card ending 4242 is charged on the first of every month.</p>', a: '<h2>Route A</h2><p id="ra">Words that only route A shows on its page.</p>', b: '<h2>Route B</h2><p id="rb">Words that only route B shows on its page.</p>' };
const draw = () => { const h = location.hash.slice(2), t = new URLSearchParams(location.search).get('tab') || 'team'; document.getElementById('view').innerHTML = views[h] || views[t]; };
document.addEventListener('click', (e) => { const a = e.target.closest('nav a'); if (!a) return; e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); draw(); });
addEventListener('popstate', draw); addEventListener('hashchange', draw);
document.getElementById('open').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div data-portal><div role="dialog" aria-modal="true" id="radix-:r' + Math.random().toString(36).slice(2, 5) + ':" class="dlg"><h2>Invite member</h2><p id="dp">They get an email with a link to join this team.</p><button id="close">Cancel</button></div></div>');
document.addEventListener('click', (e) => e.target.id === 'close' && document.querySelector('[data-portal]').remove());
draw();
</script>`;
const app = http.createServer((req, res) => (req.url === '/favicon.ico' ? res.writeHead(404).end() : (res.writeHead(200, { 'content-type': 'text/html' }), res.end(APP))));
await new Promise((r) => app.listen(APP_PORT, r));
const server = startLab(DIR, labEnv(), { args: ['--proxy', String(APP_PORT)] });
await labUp(B);
const list = async (page) => (await (await fetch(`${B}/_lab/api/comments?page=${encodeURIComponent(page)}`)).json()).comments || [];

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
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      await p.keyboard.insertText(text);
      await p.keyboard.press('Enter');
      await sleep(800);
      await p.keyboard.press('Escape');
    };
    const page = `/${eng}`;
    // 1. A pin on the open dialog, then the page loaded again with it closed.
    await p.goto(`${B}${page}?tab=team`);
    await ready();
    await p.evaluate(() => document.getElementById('open').click());
    await sleep(800); // (the button that opened it is known 600 ms after the click)
    await pin('#dp', `${eng} dialog pin`);
    const dc = (await list(page)).find((c) => c.text === `${eng} dialog pin`);
    const onDlg = await p.evaluate(() => {
      const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const b = r.querySelector('.pin')?.getBoundingClientRect(), d = document.getElementById('dp').getBoundingClientRect();
      return Boolean(b && Math.abs(b.bottom - d.top) < 60 && b.left >= d.left - 30 && b.left <= d.right) || JSON.stringify([b && [b.left, b.bottom], [d.left, d.top]]);
    });
    check(eng, 'the new pin shows on the open dialog', onDlg === true, String(onDlg));
    check(eng, 'a pin on the open dialog keeps its dialog and the button that opened it', dc?.anchor.dialog === 'Invite member' && dc.anchor.openerText === 'Invite member', JSON.stringify(dc?.anchor && [dc.anchor.dialog, dc.anchor.openerText, dc.anchor.view]));
    await p.reload();
    await ready();
    await sleep(3600); // found() runs 3 s after the list loads
    const dc2 = (await list(page)).find((c) => c.text === `${eng} dialog pin`);
    check(eng, 'dialog closed on load: the agent is NOT told its spot is gone', !dc2?.spotChange?.gone, JSON.stringify(dc2?.spotChange || {}));
    // 2. A pin on the Billing tab (?tab=billing), then the page loaded on the Team tab.
    await p.evaluate(() => document.getElementById('t-billing').click());
    await sleep(500);
    await pin('#card', `${eng} billing pin`);
    const bc = (await list(page)).find((c) => c.text === `${eng} billing pin`);
    check(eng, 'a pin on ?tab=billing keeps its view', bc?.anchor.view === `${page}?tab=billing`, String(bc?.anchor.view));
    await p.goto(`${B}${page}?tab=team`);
    await ready();
    await sleep(3600);
    const bc2 = (await list(page)).find((c) => c.text === `${eng} billing pin`);
    check(eng, 'other tab on load: the agent is NOT told its spot is gone', !bc2?.spotChange?.gone, JSON.stringify(bc2?.spotChange || {}));
    // 3. A hash route.
    await p.evaluate(() => document.getElementById('h-b').click());
    await sleep(500);
    await pin('#rb', `${eng} route b pin`);
    await p.goto(`${B}${page}?tab=team#/a`); // (an app's links keep its ?state; a param only one side has is not another view)
    await ready();
    await sleep(3600);
    const hc = (await list(page)).find((c) => c.text === `${eng} route b pin`);
    check(eng, 'hash route B pin, page loaded on #/a: the agent is NOT told its spot is gone', hc && !hc.spotChange?.gone, JSON.stringify(hc?.spotChange || {}));
    // The ⋯ menu's pins opens the pins panel: its group headings say where each pin is.
    const PANEL = `const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const wait = (f, i = 60) => new Promise((res) => (function at(k) { const x = f(); x || !k ? res(x) : setTimeout(at, 50, k - 1); })(i));
      if (r.querySelector('.pinswin').hidden) r.querySelector('.edge').click();`;
    const menu = () => p.evaluate(new Function(`${PANEL}
      return wait(() => r.querySelector('.pinswin:not([hidden]) .spotnote')).then(() => ({ moved: / lost$/.test(r.querySelector('.edge').getAttribute('aria-label')) ? r.querySelector('.edge').getAttribute('aria-label') : '', rows: [...r.querySelectorAll('.pinswin .spotnote')].map((h) => h.textContent) }));`));
    const m = await menu();
    check(eng, 'on #/a no pin from another place is listed as moved', !m.moved, m.moved);
    // (The dialog was opened on the page with no #route: on #/a that is another view.)
    check(eng, 'the pins panel has a heading for each place it was made on', [`on ${page} · 1`, 'on ?tab=billing · 1', 'on #/b · 1'].every((t) => m.rows.includes(t)), JSON.stringify(m.rows));
    const text = await (await fetch(`${B}/_lab/agent${page}`)).text();
    check(eng, 'the agent is told the dialog and the view, not that they are gone', /in dialog: "Invite member", opened by "Invite member"/.test(text) && /view: .*\?tab=billing/.test(text) && !/are gone from the page/.test(text), (text.match(/(in dialog|view|spot changed).*$/gm) || []).join(' | '));
    // 4. Its row opens the dialog, and the pin is on it.
    await p.goto(`${B}${page}?tab=team`);
    await ready();
    await p.evaluate(new Function(`${PANEL}
      return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .spotnote')].find((h) => h.textContent.startsWith('in Invite member'))).then((h) => h.nextElementSibling.querySelector('.choice').click());`));
    await sleep(1200);
    const open = await p.evaluate(() => {
      const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const pin = r.querySelector('.pin.open');
      const d = document.getElementById('dp')?.getBoundingClientRect();
      const b = pin?.getBoundingClientRect();
      return { dialog: Boolean(d), near: Boolean(d && b && Math.abs(b.bottom - d.top) < 60 && b.left >= d.left - 30 && b.left <= d.right), d: d && [d.left, d.top, d.right], b: b && [b.left, b.bottom], pins: [...r.querySelectorAll('.pin')].map((p) => p.className) };
    });
    check(eng, 'its row opens the dialog and the pin opens on it', open.dialog && open.near, JSON.stringify(open));
    // 5. Resolve from the panel: the billing pin's ✓.
    await p.keyboard.press('Escape');
    await sleep(300);
    await p.evaluate(new Function(`${PANEL}
      return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .pr')].find((x) => x.textContent.includes('billing pin'))).then((row) => [...row.querySelectorAll('.btn')].find((b) => b.textContent === 'resolve').click());`));
    await sleep(800);
    check(eng, 'the ✓ on a row resolves its pin', (await list(page)).find((c) => c.text === `${eng} billing pin`)?.resolved === true);
    // Done ones show with the panel's switch (the same as D): off, the resolved one leaves the list.
    const sw = await p.evaluate(new Function(`${PANEL}
      const has = () => [...r.querySelectorAll('.pinswin .pr')].some((x) => x.textContent.includes('billing pin'));
      const on = has(); r.querySelector('.pinswin .btn[aria-pressed]').click();
      return new Promise((res) => setTimeout(() => { const off = has(); r.querySelector('.pinswin .btn[aria-pressed]').click(); res([on, off]); }, 300));`));
    check(eng, 'show done in the panel: on lists the resolved pin, off leaves it out', sw[0] === true && sw[1] === false, JSON.stringify(sw));
    // 6. A press on the page closes the panel and pins nothing.
    await p.evaluate(new Function(`${PANEL} return wait(() => r.querySelector('.pinswin:not([hidden]) .pr'));`));
    await p.mouse.click(500, 600);
    await sleep(600);
    const after = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; return { closed: r.querySelector('.pinswin').hidden, draft: Boolean(r.querySelector('.float textarea')) };`));
    check(eng, 'a press on the page closes the panel and starts no pin', after.closed && !after.draft, JSON.stringify(after));
    // 7. A box that scrolls: its pins fade while it moves and come back on their spot once it stops (iPhone: they trailed).
    await pin('#sp', `${eng} box pin`);
    const sc = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      document.getElementById('sb').scrollTop = 10;
      return new Promise((res) => setTimeout(() => { const during = r.querySelectorAll('.pin.scrolling').length; setTimeout(() => res({ during, after: r.querySelectorAll('.pin.scrolling').length }), 500); }, 50));`));
    check(eng, 'a pin in a box that scrolls fades while it scrolls and comes back after', sc.during === 1 && sc.after === 0, JSON.stringify(sc));
    // 8. A modal open covers the page: the page's pins hide, its own show; closed, they come back.
    const vis = () => p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      return [...r.querySelectorAll('button.pin')].filter((b) => b.style.visibility !== 'hidden' && getComputedStyle(b).visibility !== 'hidden').length;`));
    await p.evaluate(() => document.querySelectorAll('[data-portal]').forEach((n) => n.remove())); // (the one step 4 opened)
    await sleep(600);
    const before = await vis();
    await p.evaluate(() => document.getElementById('open').click());
    await sleep(900);
    const open8 = await vis();
    await p.evaluate(() => document.getElementById('close').click());
    await sleep(900);
    const shut8 = await vis();
    check(eng, 'a modal open hides the page\'s pins and shows its own; closed, they come back', before >= 1 && open8 === 1 && shut8 === before, JSON.stringify({ before, open8, shut8 }));
    await ctx.close();
    await browser.close();
  }
} finally {
  await stopLab(server);
  app.close();
  app.closeAllConnections();
}
finish();
