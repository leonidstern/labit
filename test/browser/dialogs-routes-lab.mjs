// Pins on a dialog and on another view, in a real lab (Leo, 28 Nov: "if user comments on modals or different pages pins get
// lost"): the page loaded with the dialog closed, or on another tab of the same address (?tab=, #/route), tells the agent
// nothing is gone, lists no pin as moved, and the ⋯ menu has a row for each place that opens it and its pin.
// Run: NODE_PATH=<node_modules with playwright> node test/browser/dialogs-routes-lab.mjs
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { claimPort } from './port.mjs';
import { playwright, engines, tmp, labEnv, startLab, stopLab, labUp, sleep, settle, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const DIR = fs.realpathSync(tmp('labit-dlgroutes-'));
const PORT = claimPort(11400, 40);
const APP_PORT = PORT + 40;
const B = `http://localhost:${PORT}`;
fs.writeFileSync(`${DIR}/labit.json`, JSON.stringify({ port: PORT }));
// An app with a client-side router: tabs by ?tab=, routes by #/, and a dialog that is put in <body> when opened and taken
// out when closed (as Radix and Headless UI do).
const APP = `<!doctype html><meta charset="utf-8"><title>app</title><style>body{margin:20px;font:16px/1.4 sans-serif}.dlg{position:fixed;top:100px;left:200px;width:380px;background:#fff;border:1px solid #999;padding:16px}</style>
<body><nav><a href="?tab=team" id="t-team">Team</a> <a href="?tab=billing" id="t-billing">Billing</a> <a href="#/a" id="h-a">A</a> <a href="#/b" id="h-b">B</a> <button id="open">Invite member</button> <button id="ind">Indicators</button> <span id="volw">Vol <span id="vol">$90.4K</span></span> <button id="risk" aria-label="High risk, show the checks">Risk High</button> <button id="fee">10%</button> <button id="drawer">Sheet</button></nav><main id="view"></main><div id="sb" style="height:120px;overflow:auto;margin-top:220px;width:300px"><p id="sp" style="margin-top:20px">Words in a box that scrolls.</p><div style="height:600px"></div></div>
<script>
const views = { team: '<h1>Team</h1><p id="ada">Ada Byron owns this workspace and pays for it.</p>', billing: '<h1>Billing</h1><p id="card">Card ending 4242 is charged on the first of every month.</p>', a: '<h2>Route A</h2><p id="ra">Words that only route A shows on its page.</p>', b: '<h2>Route B</h2><p id="rb">Words that only route B shows on its page.</p>' };
const draw = () => { const h = location.hash.slice(2), t = new URLSearchParams(location.search).get('tab') || 'team'; document.getElementById('view').innerHTML = views[h] || views[t]; };
document.addEventListener('click', (e) => { const a = e.target.closest('nav a'); if (!a) return; e.preventDefault(); history.pushState({}, '', a.getAttribute('href')); draw(); });
addEventListener('popstate', draw); addEventListener('hashchange', draw);
document.getElementById('open').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div data-portal><div role="dialog" aria-modal="true" id="radix-:r' + Math.random().toString(36).slice(2, 5) + ':" class="dlg"><h2>Invite member</h2><p id="dp">They get an email with a link to join this team.</p><button id="close">Cancel</button></div></div>');
document.addEventListener('click', (e) => e.target.id === 'close' && document.querySelector('[data-portal]').remove());
// A popover as Floating UI places it: put in at the window's corner, moved to its button a frame later; kept in the page
// once closed (data-closed, faded out), as Cooking's priority fee one is.
document.getElementById('fee').onclick = () => {
  let pos = document.querySelector('[data-pos]');
  if (pos && !pos.firstChild.hasAttribute('data-closed')) return void (pos.firstChild.setAttribute('data-closed', ''), (pos.firstChild.style.opacity = '0'), Object.assign(pos.style, { left: '0px', top: '0px' })); // (real Safari: the closing popup goes back to the corner)
  pos?.remove();
  document.body.insertAdjacentHTML('beforeend', '<div data-pos style="position:fixed;left:0;top:0;z-index:50"><div role="dialog" aria-label="Priority fee" style="width:240px;background:#fff;border:1px solid #999;padding:12px"><p id="fee-p">Priority fee goes to the validator.</p><p>Max fee 0.01 SOL.</p></div></div>');
  requestAnimationFrame(() => requestAnimationFrame(() => Object.assign(document.querySelector('[data-pos]').style, { left: '560px', top: '300px' })));
};
// A phone's sheet as Base UI's Drawer draws it: a dialog with a swipe direction, no aria-modal, the page dimmed behind.
document.getElementById('drawer').onclick = () => document.body.insertAdjacentHTML('beforeend', '<div data-sheet-portal><div role="dialog" data-swipe-direction="down" style="position:fixed;left:0;right:0;bottom:0;height:200px;background:#fff;border-top:1px solid #999"><p>Sheet words</p></div></div>');
// A modal that fades out as Base UI's do: data-closed for 300 ms, then taken out.
window.fadeShut = () => { const d = document.querySelector('[data-portal] [role=dialog]'); d.setAttribute('data-closed', ''); d.style.transition = 'opacity .3s'; d.style.opacity = '0'; setTimeout(() => document.querySelector('[data-portal]')?.remove(), 300); };
// A menu as Cooking's computer layout has it: put last in <body>, at the top z-index, with no title (the phone shows it as
// a sheet titled "Indicators").
document.getElementById('ind').onclick = () => { window.indN = (window.indN || 0) + 1; const m = document.querySelector('[data-menu]'); if (m) return m.remove(); document.body.insertAdjacentHTML('beforeend', '<div data-menu style="position:fixed;z-index:2147483647;top:60px;left:120px"><div role="dialog" aria-label="Indicators" style="width:220px;background:#222;color:#fff;padding:8px"><p>On chart</p><p id="ma">Moving Average</p><p id="ema">EMA</p><p>Bollinger Bands</p><p>Volume</p><p id=\"macd\">MACD</p><div><span>$2.84</span> <span>+2.84%</span></div><div><span>$0.05</span> <span id=\"pct\">+6.13%</span></div></div></div>'); };
draw();
</script>`;
const app = http.createServer((req, res) => (req.url === '/favicon.ico' ? res.writeHead(404).end() : (res.writeHead(200, { 'content-type': 'text/html' }), res.end(APP))));
await new Promise((r) => app.listen(APP_PORT, r));
const server = startLab(DIR, labEnv(), { args: ['--proxy', String(APP_PORT)] });
await labUp(B);
const keys = () => JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8'));
const post = (body) => fetch(`${B}/_lab/api/comments`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B, 'x-lab-admin': keys().token }, body: JSON.stringify(body) }).then((r) => r.json());
const list = async (page) => (await (await fetch(`${B}/_lab/api/comments?page=${encodeURIComponent(page)}`)).json()).comments || [];

try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 } });
    await ctx.addInitScript(() => { localStorage.setItem('lab-name', 'leo'); localStorage.setItem('lab-pins-other', '1'); /* (phone pins shown: these cases are about them) */ localStorage.setItem('lab-on', '1'); });
    const p = await ctx.newPage();
    const ready = () => p.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.shadowRoot?.querySelector('.scrim')) && document.readyState === 'complete', null, { timeout: 8000 }).then(() => sleep(500));
    const pin = async (sel, text) => {
      await p.keyboard.press('Escape');
      await settle(p, 300);
      const b = await p.locator(sel).boundingBox();
      await p.mouse.click(b.x + 20, b.y + b.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      await p.keyboard.insertText(text);
      await p.keyboard.press('Enter');
      await settle(p, 800);
      await p.keyboard.press('Escape');
    };
    const page = `/${eng}`;
    // 1. A pin on the open dialog, then the page loaded again with it closed.
    await p.goto(`${B}${page}?tab=team`);
    await ready();
    await p.evaluate(() => document.getElementById('open').click());
    await settle(p, 800); // (the button that opened it is known 600 ms after the click)
    // The new pin's box on an open modal shows and takes the click into it: its pin was hidden with the page's pins, and the
    // box tied to it went with it, so a click in it went to the dialog under it (Leo, 30 Nov, pin 37: "i cant put pin on
    // opened search").
    {
      const d = await p.locator('#dp').boundingBox();
      await p.mouse.click(d.x + 20, d.y + d.height / 2);
      await p.waitForFunction(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'), null, { timeout: 5000 }).catch(() => {});
      const at = await p.evaluate(() => { const t = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea'); const r = t?.getBoundingClientRect(); return r ? [r.x + 20, r.y + r.height / 2] : null; });
      const hit = at && (await p.evaluate(([x, y]) => { const h = document.elementFromPoint(x, y); return h?.shadowRoot ? h.shadowRoot.elementFromPoint(x, y)?.localName : h?.localName; }, at));
      check(eng, 'the new pin\'s box on an open modal is on top: a click in it lands in its box', hit === 'textarea', String(hit));
      if (at) await p.mouse.click(at[0], at[1]);
      await p.keyboard.type('typed', { delay: 20 });
      const typed = await p.evaluate(() => [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim'))?.shadowRoot.querySelector('.float textarea')?.value);
      check(eng, 'words typed after clicking the box go in it, the dialog stays open', typed === 'typed' && (await p.evaluate(() => !!document.querySelector('[data-portal] [role=dialog]'))), String(typed));
      await p.keyboard.press('Escape');
      await settle(p, 300);
      if (!(await p.evaluate(() => !!document.querySelector('[data-portal] [role=dialog]')))) await p.evaluate(() => document.getElementById('open').click()), await sleep(800);
    }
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
      if (r.querySelector('.pinswin').hidden) r.querySelector('.moved-btn').dispatchEvent(new MouseEvent('click'));`;
    const menu = () => p.evaluate(new Function(`${PANEL}
      return wait(() => r.querySelector('.pinswin:not([hidden]) .choice')).then(() => ({ moved: / lost$/.test(r.querySelector('.moved-btn').textContent) ? r.querySelector('.moved-btn').textContent : '', rows: [...r.querySelectorAll('.pinswin .choice .at')].map((h) => h.textContent) }));`));
    // The panel opens from the ⋯ menu on a computer too, with no tab on the window's edge (Leo, 28 Nov: "open from ...
    // remove ear").
    const fromMenu = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const b = r.querySelector('.moved-btn'); const row = Boolean(b && !b.hidden), edgeShown = Boolean(r.querySelector('.edge'));
      b?.click(); return new Promise((res) => setTimeout(() => { const open = !r.querySelector('.pinswin').hidden; r.querySelector('.pinswin').hidden || b.click(); res({ row, edgeShown, open, label: b?.textContent }); }, 300));`));
    // A pin shows the plain arrow, not the hand (Leo, 28 Nov: "remove hand on pins just cursor").
    const cur = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; const b = r.querySelector('button.pin'); return b ? getComputedStyle(b).cursor : 'none';`));
    check(eng, 'a pin shows the arrow cursor, not the hand', cur === 'default', cur);
    check(eng, 'the ⋯ menu has the pins row and opens the panel; no tab on the window\'s edge', fromMenu.row && !fromMenu.edgeShown && fromMenu.open, JSON.stringify(fromMenu));
    const m = await menu();
    check(eng, 'on #/a no pin from another place is listed as moved', !m.moved, m.moved);
    // (The dialog was opened on the page with no #route: on #/a that is another view.)
    check(eng, 'each row of the pins panel says the place its pin was made on', [`on ${page}`, 'on ?tab=billing', 'on #/b'].every((t) => m.rows.includes(t)), JSON.stringify(m.rows));
    // One list in the order the pins were made, wherever they are now (Leo, 28 Nov: "pins there jumping, show all there
    // sorted by time"): the rows' numbers only go up.
    const nums = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; return [...r.querySelectorAll('.pinswin .choice small > span:first-child')].map((x) => +x.textContent);`));
    check(eng, 'the pins panel lists its pins in the order they were made', nums.length >= 3 && nums.every((n, i) => !i || n > nums[i - 1]), JSON.stringify(nums));
    const text = await (await fetch(`${B}/_lab/agent${page}`)).text();
    check(eng, 'the agent is told the dialog and the view, not that they are gone', /in dialog: "Invite member", opened by "Invite member"/.test(text) && /view: .*\?tab=billing/.test(text) && !/are gone from the page/.test(text), (text.match(/(in dialog|view|spot changed).*$/gm) || []).join(' | '));
    // 4. Its row opens the dialog, and the pin is on it.
    await p.goto(`${B}${page}?tab=team`);
    await ready();
    await p.evaluate(new Function(`${PANEL}
      return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .choice')].find((b) => b.querySelector('.at')?.textContent.startsWith('in Invite member'))).then((b) => b.click());`));
    await settle(p, 1200);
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
    await settle(p, 800);
    check(eng, 'the ✓ on a row resolves its pin', (await list(page)).find((c) => c.text === `${eng} billing pin`)?.resolved === true);
    // Done ones show with the panel's switch (the same as D): off, the resolved one leaves the list.
    const sw = await p.evaluate(new Function(`${PANEL}
      const has = () => [...r.querySelectorAll('.pinswin .pr')].some((x) => x.textContent.includes('billing pin'));
      const on = has(); r.querySelector('.pinswin .btn[aria-pressed]').click();
      return new Promise((res) => setTimeout(() => { const off = has(); r.querySelector('.pinswin .btn[aria-pressed]').click(); res([on, off]); }, 300));`));
    check(eng, 'show done in the panel: on lists the resolved pin, off leaves it out', sw[0] === true && sw[1] === false, JSON.stringify(sw));
    // 6a. A pin opened from the panel: one press on the page closes its card and keeps the panel (Leo, 28 Nov: "to close pin
    // i need to click twice").
    await p.evaluate(new Function(`${PANEL} return wait(() => r.querySelector('.pinswin:not([hidden]) .choice')).then((b) => b.click());`));
    await sleep(1200);
    await p.mouse.click(500, 600);
    await sleep(600);
    const one = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; return { card: Boolean(r.querySelector('.card:not(.out)')), panel: !r.querySelector('.pinswin').hidden };`));
    check(eng, 'a pin opened from the panel: one press on the page closes its card, the panel stays', !one.card && one.panel, JSON.stringify(one));
    // 6. A press on the page closes the panel and pins nothing.
    await p.evaluate(new Function(`${PANEL} return wait(() => r.querySelector('.pinswin:not([hidden]) .pr'));`));
    await p.mouse.click(500, 600);
    await sleep(600);
    const after = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; return { closed: r.querySelector('.pinswin').hidden, draft: Boolean(r.querySelector('.float textarea')) };`));
    check(eng, 'a press on the page closes the panel and starts no pin', after.closed && !after.draft, JSON.stringify(after));
    // 7. A box that scrolls: its pin moves with it as it scrolls, shown, in the same frame (a scroll-linked animation):
    // not a step behind (iPhone: they trailed), and not faded out and back (Leo, 29 Nov, Cooking on a phone).
    await p.goto(`${B}${page}?tab=team`); // (nothing open over it: Chrome still had the invite dialog from 1)
    await ready();
    await pin('#sp', `${eng} box pin`);
    const sc = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const sp = document.getElementById('sp').getBoundingClientRect(), d = (b) => { const q = b.getBoundingClientRect(); return Math.hypot(q.left - sp.left, q.top - sp.top); };
      const pinEl = [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden').sort((a, b) => d(a) - d(b))[0];
      const gap = () => Math.round(pinEl.getBoundingClientRect().top - document.getElementById('sp').getBoundingClientRect().top);
      const before = gap();
      document.getElementById('sb').scrollTop = 10;
      return new Promise((res) => requestAnimationFrame(() => { const during = { faded: r.querySelectorAll('.pin.scrolling').length, gap: gap() }; setTimeout(() => res({ before, during, after: gap()}), 500); }));`));
    check(eng, 'a pin in a box that scrolls moves with it as it scrolls, shown, and is on its spot after', sc.during.faded === 0 && Math.abs(sc.during.gap - sc.before) <= 1 && Math.abs(sc.after - sc.before) <= 1, JSON.stringify(sc));
    // 8. A modal open covers the page: the page's pins hide, its own show; closed, they come back.
    const vis = () => p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      return [...r.querySelectorAll('button.pin')].filter((b) => b.style.visibility !== 'hidden' && getComputedStyle(b).visibility !== 'hidden').length;`));
    await p.evaluate(() => document.querySelectorAll('[data-portal]').forEach((n) => n.remove())); // (the one step 4 opened)
    await settle(p, 600);
    const before = await vis();
    await p.evaluate(() => document.getElementById('open').click());
    await settle(p, 900);
    const open8 = await vis();
    await p.evaluate(() => document.getElementById('close').click());
    await sleep(900);
    const shut8 = await vis();
    check(eng, 'a modal open hides the page\'s pins and shows its own; closed, they come back', before >= 1 && open8 === 1 && shut8 === before, JSON.stringify({ before, open8, shut8 }));
    // A modal that fades out (data-closed while it fades): its pins go and the page's come back as it starts to fade, not
    // once it is gone (Leo, 28 Nov: "when modal disappears hiding pins are laggy", ~280 ms on Cooking).
    await p.evaluate(() => document.getElementById('open').click());
    await settle(p, 900);
    await p.evaluate(() => { for (let i = 0; i < 20; i++) document.body.append(Object.assign(document.createElement('i'), { hidden: true })); }); // (a live page: changes just before)
    const fade = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const d = document.querySelector('[data-portal] [role=dialog]').getBoundingClientRect();
      const shown = () => [...r.querySelectorAll('button.pin')].filter((b) => b.style.visibility !== 'hidden' && getComputedStyle(b).visibility !== 'hidden').map((b) => b.getBoundingClientRect());
      const onDlg = (l) => l.filter((k) => k.left + k.width / 2 > d.left && k.left + k.width / 2 < d.right && k.top + k.height / 2 > d.top - 30 && k.top + k.height / 2 < d.bottom).length;
      const was = onDlg(shown());
      window.fadeShut();
      return new Promise((res) => setTimeout(() => { const l = shown(); res({ was, onDlg: onDlg(l), all: l.length }); }, 80));`));
    check(eng, 'a modal fading out: its pin goes and the page\'s come back within 80 ms, not once it is gone', fade.was === 1 && fade.onDlg === 0 && fade.all === before, JSON.stringify({ before, ...fade }));
    await sleep(500);
    // 9-12. Leo, 28 Nov ("opens wrong place", "or pin not visible"): a pin made on a phone in the Indicators sheet, on its
    // title, seen on a computer where Indicators is a menu with no title, at the top z-index, put last in <body>.
    const mp = `${page}-menu`;
    await p.goto(`${B}${mp}`);
    await ready();
    await p.evaluate(() => document.getElementById('ind').click());
    await settle(p, 900);
    await pin('#ma', `${eng} menu pin`);
    await post({ page: mp, name: 'mia', text: `${eng} phone title pin`, anchor: { kind: 'element', selector: '#nope', x: 0.03, y: 0.5, width: 393, height: 852, element: '<h2 id="nope" class="title">', text: 'Indicators', dialog: 'Indicators', dlgText: 'On chart Moving Average EMA Bollinger Bands Volume MACD', opener: '#base-ui-_r_81_', openerText: 'Indicators', state: 'inside open dialog "Indicators"' } });
    // A phone pin on a row that is another element there: a <button role=menuitemcheckbox> on the phone, a <p> here.
    await post({ page: mp, name: 'leo', text: `${eng} phone row pin`, anchor: { kind: 'element', selector: '#nope2', x: 0.5, y: 0.5, width: 393, height: 852, element: '<button class="row" role="menuitemcheckbox">', text: 'MACD', dialog: 'Indicators', dlgText: 'On chart Moving Average EMA Bollinger Bands Volume MACD', opener: '#base-ui-_r_81_', openerText: 'Indicators', state: 'inside open dialog "Indicators"' } });
    await p.reload();
    await ready();
    await p.evaluate(() => document.getElementById('ind').click());
    await settle(p, 1200);
    const row = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const e = document.getElementById('macd').getBoundingClientRect();
      const k = [...r.querySelectorAll('button.pin')].map((b) => b.getBoundingClientRect()).find((k) => Math.abs(k.bottom - (e.top + e.height / 2)) < 30 && k.left > e.left - 30 && k.left < e.right);
      return { on: Boolean(k), e: [e.left, e.top], pins: [...r.querySelectorAll('button.pin')].map((b) => { const q = b.getBoundingClientRect(); return [Math.round(q.left), Math.round(q.bottom)]; }) };`));
    check(eng, 'a phone pin on a menu row that is another element on a computer lands on that row, by its words', row.on, JSON.stringify(row));
    // A phone pin on a live number in a list (+7.50% then, +6.13% now): the one of its shape after the same price.
    await post({ page: mp, name: 'leo', text: `${eng} phone number pin`, anchor: { kind: 'element', selector: '#nope3', x: 0.5, y: 0.5, width: 393, height: 852, element: '<span class="pct">', text: '+7.50%', fp: { h: 'a1', t: '+7.50%', u: 1, k: 0, x: 'b2', l: 1, o: [0, 1], b: '$0.05\u0001' }, dialog: 'Indicators', dlgText: 'On chart Moving Average EMA Bollinger Bands Volume MACD', opener: '#base-ui-_r_81_', openerText: 'Indicators', state: 'inside open dialog "Indicators"' } });
    await p.reload();
    await ready();
    await p.evaluate(() => document.getElementById('ind').click());
    await settle(p, 1200);
    const num = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const e = document.getElementById('pct').getBoundingClientRect();
      const k = [...r.querySelectorAll('button.pin')].map((b) => b.getBoundingClientRect()).find((k) => Math.abs(k.bottom - (e.top + e.height / 2)) < 20 && k.left > e.left - 30 && k.left < e.right);
      return { on: Boolean(k), e: [e.left, e.top] };`));
    check(eng, 'a phone pin on a live number in a dialog\'s list lands on that row\'s number, now another value', num.on, JSON.stringify(num));
    // A computer pin on a dialog's group label whose rows beside it changed (its company gone: Cooking's search "Trending"
    // after its list moved on): inside its own open dialog, the one element saying its words.
    await post({ page: mp, name: 'leo', text: `${eng} group label pin`, anchor: { kind: 'element', selector: '#nope7', x: 0.5, y: 0.5, width: 1000, height: 700, element: '<p class="group">', text: 'On chart', fp: { h: 'a7', t: 'On chart', u: 2, k: 1, x: '', l: 1, o: [0, 1], b: '\u0001Rows that are gone now' }, dialog: 'Indicators', dlgText: 'On chart Moving Average EMA Bollinger Bands Volume MACD', opener: '#base-ui-_r_81_', openerText: 'Indicators', state: 'inside open dialog "Indicators"' } });
    // A pin that can't show here (made in a phone-only sheet): its row opens its card beside the row, not wherever its
    // spot was saved (real Safari, Leo, 28 Nov: "pins opened not in their place", cards at the window's corner).
    // Phone pins on a computer (Leo, 28 Nov: "still some points missing"): a live value after its label ("$90.8K" after
    // "Vol" then, "$90.4K" now, in another element) and a control by its name (the phone's "High", the computer's "Risk High").
    await post({ page: mp, name: 'leo', text: `${eng} phone vol pin`, anchor: { kind: 'element', selector: '#nope5', x: 0.5, y: 0.5, width: 393, height: 852, element: '<p class="stat">', text: '$90.8K', fp: { h: 'a3', t: '$90.8K', u: 1, k: 0, x: 'b3', l: 1, o: [0, 1], b: 'Vol\u0001' } } });
    await post({ page: mp, name: 'leo', text: `${eng} phone risk pin`, anchor: { kind: 'element', selector: '#nope6', x: 0.5, y: 0.5, width: 393, height: 852, element: '<button aria-label="High risk, show the checks" class="risk">', text: 'High', fp: { h: 'a4', t: 'High', u: 1, k: 0, x: 'b4', l: 1, o: [0, 1], b: '\u0001' } } });
    await post({ page: mp, name: 'leo', text: `${eng} phone sheet pin`, anchor: { kind: 'element', selector: '#nope4', x: 0.5, y: 0.5, docX: 0.01, docY: 5, width: 393, height: 852, element: '<h2 class="title">', text: 'More', dialog: 'More', dlgText: 'Markers Bubblemaps', opener: '#phone-more', openerText: 'More', state: 'inside open dialog "More"' } });
    await p.reload();
    await ready();
    await settle(p, 1500);
    const onIt = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const near = (sel) => { const e = document.querySelector(sel).getBoundingClientRect(); return [...r.querySelectorAll('button.pin')].some((b) => { const k = b.getBoundingClientRect(); return getComputedStyle(b).visibility !== 'hidden' && Math.abs(k.bottom - (e.top + e.height / 2)) < 24 && k.left > e.left - 30 && k.left < e.right; }); };
      return { vol: near('#vol'), risk: near('#risk'), at: [...r.querySelectorAll('.pinswin .choice')].filter((b) => /phone (vol|risk) pin/.test(b.textContent)).map((b) => b.textContent.slice(0, 90)), pins: [...r.querySelectorAll('button.pin')].map((b) => { const k = b.getBoundingClientRect(); return Math.round(k.left) + ',' + Math.round(k.bottom) + getComputedStyle(b).visibility[0]; }), vr: (() => { const e = document.querySelector('#vol').getBoundingClientRect(); return [e.left, e.top, e.height]; })() };`));
    check(eng, 'a phone pin on a live value shows on the same label\'s value here, and one on a control on the control of that name', onIt.vol && onIt.risk, JSON.stringify(onIt));
    await p.evaluate(() => { document.querySelector('[data-menu]')?.remove(); document.getElementById('ind').click(); });
    await settle(p, 1200);
    const grp = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const e = [...document.querySelectorAll('[data-menu] p')].find((x) => x.textContent === 'On chart').getBoundingClientRect();
      return { on: [...r.querySelectorAll('button.pin')].some((b) => { const k = b.getBoundingClientRect(); return getComputedStyle(b).visibility !== 'hidden' && Math.abs(k.bottom - (e.top + e.height / 2)) < 24 && k.left > e.left - 30 && k.left < e.right; }) };`));
    check(eng, 'a pin on a dialog\'s group label whose rows changed: on the one label saying its words in its open dialog', grp.on, JSON.stringify(grp));
    await p.evaluate(() => document.querySelector('[data-menu]')?.remove());
    // Kept apart (Leo, 28 Nov: "maybe dont mix with phone maded pins"): "phone · N" off, they are neither drawn nor listed.
    const apart = await p.evaluate(new Function(`${PANEL}
      const sw = () => [...r.querySelectorAll('.pinswin .tabs .btn')].find((b) => /^phone · /.test(b.textContent));
      return wait(() => sw()).then((b) => { const label = b.textContent; b.click();
        return new Promise((res) => setTimeout(() => { const rows = [...r.querySelectorAll('.pinswin .choice')].filter((x) => /phone (vol|risk) pin/.test(x.textContent)).length;
          const drawn = [...r.querySelectorAll('button.pin.apart')].length; const shown = [...r.querySelectorAll('button.pin')].filter((x) => getComputedStyle(x).visibility !== 'hidden').length;
          sw()?.click(); setTimeout(() => res({ label, rows, apart: drawn, shown }), 300); }, 400)); });`));
    check(eng, 'phone pins kept apart: "phone · N" off, none of them listed or drawn', /^phone · \d+$/.test(apart.label) && apart.rows === 0 && apart.apart >= 2, JSON.stringify(apart));
    const beside = await p.evaluate(new Function(`${PANEL}
      return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .choice')].find((b) => b.textContent.includes('phone sheet pin'))).then((b) => { const row = b.closest('.pr').getBoundingClientRect(); b.click();
        return new Promise((res) => setTimeout(() => { const c = r.querySelector('.card:not(.out)')?.getBoundingClientRect(), w = r.querySelector('.pinswin').getBoundingClientRect();
          res({ card: c && [Math.round(c.left), Math.round(c.top), Math.round(c.right), Math.round(c.bottom)], panel: Math.round(w.left), row: Math.round(row.top) }); }, 1500)); });`));
    check(eng, 'a pin that cannot show here opens its card beside its row in the panel', Boolean(beside.card) && beside.card[2] <= beside.panel + 1 && beside.card[0] >= 0 && beside.card[1] <= beside.row + 40 && beside.card[3] >= beside.row /* (level with its row, kept inside the window) */, JSON.stringify(beside));
    // 6b. Going through pins from the panel (Leo, 28 Nov: "panel glitching weird when surfing pins"): the row picked is
    // green at once and stays so while its pin opens, and the panel stays there to pick the next.
    const surf = await p.evaluate(new Function(`${PANEL}
      return wait(() => r.querySelector('.pinswin:not([hidden]) .choice')).then(async () => {
        const out = [];
        for (let i = 0; i < 3; i++) {
          const mine = () => [...r.querySelectorAll('.pinswin .pr')].filter((x) => !/\\bmia\\b/.test(x.textContent)); // (mia's stays unread for the new filter below)
          const rows = mine(); if (!rows[i]) break;
          rows[i].querySelector('.choice').click();
          const at = () => mine().findIndex((x) => x.classList.contains('cur'));
          const now = at(); const seen = new Set(); const t0 = performance.now();
          await new Promise((res) => { const step = () => { seen.add(at()); performance.now() - t0 < 900 ? requestAnimationFrame(step) : res(); }; step(); });
          const w = r.querySelector('.pinswin'); out.push({ i, now, seen: [...seen], usable: !w.hidden && getComputedStyle(w).visibility !== 'hidden' });
        }
        return out;
      });`));
    check(eng, 'going through pins from the panel: the row picked is green at once and stays so, the panel stays usable', surf.length >= 2 && surf.every((x) => x.now === x.i && x.seen.length === 1 && x.seen[0] === x.i && x.usable), JSON.stringify(surf));
    await p.keyboard.press('Escape');
    await settle(p, 300);
    await p.keyboard.press('Escape');
    await settle(p, 300);
    await p.keyboard.press('Escape'); // (the panel)
    await settle(p, 300);
    await p.evaluate(() => { document.querySelector('[data-menu]')?.remove(); document.getElementById('ind').click(); }); // (the menu again, for the checks below)
    await settle(p, 1200);
    const TOP = `const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot, host = r.host;
      const m = document.querySelector('[data-menu] [role=dialog]')?.getBoundingClientRect();
      const at = (who) => { const b = [...r.querySelectorAll('button.pin')].find((x) => x.getAttribute('aria-label')?.includes(who)); if (!b || getComputedStyle(b).visibility === 'hidden') return { shown: false }; const k = b.getBoundingClientRect(), x = k.left + k.width / 2, y = k.top + k.height / 2; return { shown: true, top: document.elementFromPoint(x, y) === host, inMenu: Boolean(m) && x >= m.left - 20 && x <= m.right + 20 && y >= m.top - 20 && y <= m.bottom + 20, x, y }; };`;
    const mine = await p.evaluate(new Function(`${TOP} return at('leo');`));
    check(eng, 'a pin in a menu at the top z-index, last in <body>, is drawn above it', mine.shown && mine.top && mine.inMenu, JSON.stringify(mine));
    const phone = await p.evaluate(new Function(`${TOP} return at('mia');`));
    check(eng, 'a phone pin on its sheet\'s title shows on the computer\'s menu (no title there), above it', phone.shown && phone.top && phone.inMenu, JSON.stringify(phone));
    await p.evaluate(() => document.getElementById('ind').click()); // (closed: the row below opens it)
    await sleep(600);
    // 11. "new" in the panel's header lists only unread pins; "all" lists them all again. 12. The header stays one line.
    const nw = await p.evaluate(new Function(`${PANEL}
      const rows = () => [...r.querySelectorAll('.pinswin .choice')].map((b) => b.textContent.includes('phone title pin') ? 'mia' : b.textContent.includes('menu pin') ? 'leo' : '?');
      return wait(() => r.querySelector('.pinswin:not([hidden]) .tabs .btn.new')).then(async (btn) => {
        const tabs = r.querySelector('.pinswin .tabs'), b = tabs.querySelector('b'), all = rows(), label = btn.textContent;
        const oneLine = tabs.getBoundingClientRect().height < 40 && b.getBoundingClientRect().height < 24;
        btn.click(); await new Promise((res) => setTimeout(res, 300));
        const only = rows(), back = r.querySelector('.pinswin .tabs .btn.new'), backLabel = back?.textContent;
        back?.click(); await new Promise((res) => setTimeout(res, 300));
        return { label, all, only, backLabel, again: rows(), oneLine };
      });`));
    check(eng, 'the panel\'s "new" lists only unread pins and "all" brings the rest back', nw.label === 'new · 1' && nw.all.includes('leo') && nw.all.includes('mia') && nw.only.join() === 'mia' && /^all · /.test(nw.backLabel) && nw.again.length === nw.all.length, JSON.stringify(nw));
    check(eng, 'the panel\'s header stays on one line', nw.oneLine, JSON.stringify(nw));
    // 13. The panel's list is as wide as it, the scrollbar on its edge,
    // as on the right and in the chat (Leo, 28 Nov: "scroll same as in chat"; .left was the corner pill's flex class).
    const sides = await p.evaluate(new Function(`${PANEL}
      const w = r.querySelector('.pinswin'), m = w.querySelector('.msgs'), at = () => { const a = w.getBoundingClientRect(), b = m.getBoundingClientRect(); return [Math.round(a.left - b.left), Math.round(a.right - b.right)]; };
      return wait(() => !w.hidden).then(() => { const right = at(); return { right, left: right }; });`));
    check(eng, 'the pins list fills the panel on either side (scrollbar on its edge)', sides.right.join() === '0,0' && sides.left.join() === '0,0', JSON.stringify(sides));
    // Its row in the panel, with the menu closed: opens the menu, and the card opens beside the pin, not elsewhere.
    await p.keyboard.press('Escape');
    await sleep(300);
    await p.evaluate(new Function(`${PANEL}
      return wait(() => [...r.querySelectorAll('.pinswin:not([hidden]) .choice')].find((b) => b.textContent.includes('phone title pin'))).then((b) => b.click());`));
    await sleep(1500);
    const near = await p.evaluate(new Function(`${TOP} const pin = r.querySelector('.pin.open')?.getBoundingClientRect(), c = r.querySelector('.card:not(.out), .float:not(.out)')?.getBoundingClientRect();
      const gap = pin && c ? Math.max(c.left - pin.right, pin.left - c.right, c.top - pin.bottom, pin.top - c.bottom, 0) : -1;
      return { menu: Boolean(m), pin: at('mia'), gap, clicks: window.indN, open: r.querySelector('.pin.open')?.getAttribute('aria-label'), groups: [...r.querySelectorAll('.pinswin .choice .at')].map((h) => h.textContent) };`));
    check(eng, 'its panel row opens the menu and its card beside the pin', near.menu && near.pin.shown && near.pin.inMenu && near.gap >= 0 && near.gap < 40, JSON.stringify(near));
    await p.keyboard.press('Escape');
    await sleep(400);
    // 17. A phone's sheet (a drawer) over the page: the page's pins go in the same moment it is put in, not once the pins
    // are drawn again (Leo, 29 Nov: "dialog moves pins on page when closed opened ... on mobile").
    await p.goto(`${B}${page}?tab=team`);
    await ready();
    const sheet = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const shown = () => [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden').length;
      const before = shown(); document.getElementById('drawer').click();
      return new Promise((res) => requestAnimationFrame(() => { const during = shown(), modal = r.host.hasAttribute('data-modal'); document.querySelector('[data-sheet-portal]').remove(); requestAnimationFrame(() => requestAnimationFrame(() => res({ before, during, modal, after: shown() }))); }));`));
    check(eng, 'a phone sheet (drawer) over the page hides the page\'s pins in its first frame, and they are back when it goes', sheet.before >= 1 && sheet.modal && sheet.during === 0 && sheet.after === sheet.before, JSON.stringify(sheet));
    // 15. Leo, 28 Nov ("text select on pin is back?"): a click, a double-click, a triple-click or a hold on a placed pin
    // selects none of the page's words (text is selected only with Shift).
    await p.goto(`${B}${page}-sel?tab=team`);
    await ready();
    await pin('#ada', `${eng} select pin`);
    await p.keyboard.press('Escape');
    await sleep(400);
    const pc = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot; const k = r.querySelector('button.pin').getBoundingClientRect(); return [k.left + k.width / 2, k.top + k.height / 2];`));
    const sels = {};
    for (const [how, go] of [['click', () => p.mouse.click(pc[0], pc[1])], ['double', () => p.mouse.dblclick(pc[0], pc[1])], ['triple', () => p.mouse.click(pc[0], pc[1], { clickCount: 3 })], ['hold', async () => { await p.mouse.move(pc[0], pc[1]); await p.mouse.down(); await sleep(700); await p.mouse.up(); }]]) {
      await p.evaluate(() => getSelection().removeAllRanges());
      await go();
      await settle(p, 300);
      sels[how] = await p.evaluate(() => String(getSelection()));
      await p.keyboard.press('Escape');
      await sleep(300);
    }
    check(eng, 'a click, double-click, triple-click or hold on a pin selects none of the page\'s words', Object.values(sels).every((t) => t === ''), JSON.stringify(sels));
    // 14. Leo, 28 Nov ("opening priority fee modal glitching these pins: they show once then they don't disappear"): its pins
    // never show at the window's corner as it opens, sit on it once placed, and go when it closes though it stays in the page.
    await p.goto(`${B}${page}-fee`);
    await ready();
    await p.evaluate(() => document.getElementById('fee').click());
    await settle(p, 900);
    await pin('#fee-p', `${eng} fee pin`);
    await p.evaluate(() => document.getElementById('fee').click()); // closed (kept in the page)
    await settle(p, 600);
    const fee = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      const shown = () => [...r.querySelectorAll('button.pin')].filter((b) => getComputedStyle(b).visibility !== 'hidden').map((b) => b.getBoundingClientRect()).map((k) => [Math.round(k.left + k.width / 2), Math.round(k.top + k.height / 2)]);
      const closedShown = shown().length;
      window.dbg = { card: Boolean(r.querySelector('.card:not(.out), .float:not(.out)')), draft: Boolean(r.querySelector('.float textarea')), open: r.querySelector('.pin.open')?.getAttribute('aria-label') };
      document.getElementById('fee').click();
      const frames = [], t0 = performance.now();
      return new Promise((res) => { const step = () => { const d = document.querySelector('[data-pos] [role=dialog]').getBoundingClientRect(); frames.push({ t: Math.round(performance.now() - t0), d: [Math.round(d.left), Math.round(d.top)], pins: shown() }); performance.now() - t0 < 400 ? requestAnimationFrame(step) : (document.getElementById('fee').click(), setTimeout(() => res({ closedShown, dbg: window.dbg, frames, after: shown().length }), 400)); }; requestAnimationFrame(step); });`));
    const corner = fee.frames.filter((f) => f.pins.some(([x, y]) => x < 300 && y < 260));
    const last = fee.frames.at(-1);
    check(eng, 'a popover opening: its pin never shows at the window\'s corner before it is placed', corner.length === 0, JSON.stringify(corner.slice(0, 3)));
    check(eng, 'a popover opened: its pin is on it', last.pins.length === 1 && last.pins[0][0] > last.d[0] && last.pins[0][1] > last.d[1] - 30, JSON.stringify(last));
    check(eng, 'a popover closed but kept in the page: its pin is not shown', fee.closedShown === 0 && fee.after === 0, JSON.stringify({ closedShown: fee.closedShown, after: fee.after, dbg: fee.dbg }));
    // Closing, the popup is put back at the window's corner (real Safari, Leo's Mac, 28 Nov): its pin is never seen there,
    // not even fading out.
    await p.evaluate(() => document.getElementById('fee').click());
    await settle(p, 900);
    const shut = await p.evaluate(new Function(`const r = [...document.querySelectorAll('*')].find((n) => n.shadowRoot?.querySelector('.scrim')).shadowRoot;
      document.getElementById('fee').click();
      const seen = [], t0 = performance.now();
      return new Promise((res) => { const step = () => { for (const b of r.querySelectorAll('button.pin')) { const k = b.getBoundingClientRect(); if (getComputedStyle(b).visibility !== 'hidden' && k.left < 300 && k.top < 260) seen.push([Math.round(performance.now() - t0), Math.round(k.left), Math.round(k.top), getComputedStyle(b).opacity]); } performance.now() - t0 < 400 ? requestAnimationFrame(step) : res(seen.slice(0, 3)); }; requestAnimationFrame(step); });`));
    check(eng, 'a popover closing back at the window\'s corner: its pin is never seen there, not even fading', shut.length === 0, JSON.stringify(shut));
    await ctx.close();
    await browser.close();
  }
} finally {
  await stopLab(server);
  app.close();
  app.closeAllConnections();
}
finish();
