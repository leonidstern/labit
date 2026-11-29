// Pins on a dialog (Leo, 28 Nov: "pins on a modal get lost"): a page built like a React app with portal dialogs (Radix /
// Base UI / Headless UI: the dialog is put at the end of <body> when it opens and taken out when it closes, new generated
// ids each time), one dialog's title saying the same words as the button that opens it. Each case pins one thing in the
// open dialog, then runs the dialog's life (closed, opened again, another dialog open, the dialog deleted) and asks
// anchoring.ts where the pin is: R on it (or, closed: not on anything), W on another element with nothing said, L lost,
// H hidden (waiting for its dialog). Also what the widget would save or tell the agent (foundAt, spotChanged) meanwhile.
// Run: NODE_PATH=<node_modules with playwright> node test/browser/anchoring-dialogs.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { playwright, engines, tmp, check, finish } from './harness.mjs';

const pw = playwright({ ciFails: true });
const WIDGET = fileURLToPath(new URL('../../src/widget/', import.meta.url));
const TMP = tmp('labit-dialogs-');
const OUT = path.join(TMP, 'anchoring.js');
// (with where a pin is beyond its page, which pins.ts gives it: its dialog, its view)
const ENTRY = path.join(path.dirname(OUT), 'anchoring-entry.ts');
fs.writeFileSync(ENTRY, `export * from ${JSON.stringify(path.join(WIDGET, 'anchoring.ts'))};\nimport { usePlace, dlgKit } from ${JSON.stringify(path.join(WIDGET, 'anchoring.ts'))};\nimport { placeFor } from ${JSON.stringify(path.join(WIDGET, 'pins.ts'))};\nusePlace(placeFor(dlgKit));\n`);
execFileSync('npx', ['--yes', 'esbuild@0.25.12', ENTRY, '--bundle', '--format=iife', '--global-name=A', `--outfile=${OUT}`, '--log-level=warning']);
const BUNDLE = fs.readFileSync(OUT, 'utf8');

const PAGE = `
<header class="top"><a href="/">Acme</a><nav><a href="/team">Team</a><a href="/billing">Billing</a></nav></header>
<main><section id="team"><h1>Team</h1>
<button class="btn btn-primary" aria-haspopup="dialog" aria-expanded="false" id="open-invite">Invite member</button>
<ul class="members"><li>Ada Byron · Owner</li><li>Alan Turing · Member</li></ul>
<button class="btn" id="open-profile" aria-haspopup="dialog">Edit profile</button>
<form class="inline"><input placeholder="Search members" class="input"><button class="btn" type="button">Cancel</button><button class="btn" type="submit">Save</button></form>
</section></main>`;
// The invite dialog as a portal renders it: new generated ids each time it opens.
const INVITE = (n, title = 'Invite member') => `<div data-portal=""><div class="overlay" data-state="open"></div>
<div role="dialog" aria-modal="true" id="radix-:r${n}:" aria-labelledby="radix-:r${n + 1}:" data-state="open" class="dialog-content">
<h2 id="radix-:r${n + 1}:" class="dialog-title">${title}</h2>
<p id="radix-:r${n + 2}:" class="dialog-desc">They get an email with a link to join this team.</p>
<label for="email-${n}">Email</label><input id="email-${n}" type="email" placeholder="name@company.com" class="input">
<div class="dialog-footer"><button class="btn" type="button">Cancel</button><button class="btn btn-primary" type="submit">Send invite</button></div>
<button class="dialog-close" aria-label="Close">×</button></div></div>`;
const PROFILE = (n) => `<div data-portal=""><div class="overlay" data-state="open"></div>
<div role="dialog" aria-modal="true" id="radix-:r${n}:" data-state="open" class="dialog-content">
<h2 class="dialog-title">Edit profile</h2><p class="dialog-desc">Your name shows on every comment you leave.</p>
<label for="name-${n}">Name</label><input id="name-${n}" placeholder="Your name" class="input">
<div class="dialog-footer"><button class="btn" type="button">Cancel</button><button class="btn btn-primary" type="submit">Save</button></div>
<button class="dialog-close" aria-label="Close">×</button></div></div>`;

const TARGETS = { title: '.dialog-title', desc: '.dialog-desc', input: '.dialog-content input', cancel: '.dialog-footer .btn:not(.btn-primary)', send: '.dialog-footer .btn-primary', close: '.dialog-close' };

// The dialog's life after the pin. want: what the pin should be on (a selector in the page then), null: on nothing
// (closed: it waits; deleted: lost).
const OPEN = (n, title) => `document.body.insertAdjacentHTML('beforeend', INVITE(${n}${title ? `, '${title}'` : ''})); document.getElementById('open-invite').setAttribute('aria-controls', 'radix-:r${n}:')`;
const LIFE = {
  'closed (taken out)': { run: `document.querySelector('[data-portal]').remove()`, want: null },
  'closed (kept, hidden)': { run: `const d = document.querySelector('[data-portal]'); d.hidden = true; d.querySelector('[role=dialog]').dataset.state = 'closed'`, want: null },
  'opened again': { run: `document.querySelector('[data-portal]').remove(); ${OPEN(9)}`, want: 'same' },
  'opened again after a toast': { run: `document.querySelector('[data-portal]').remove(); document.body.insertAdjacentHTML('beforeend', '<div data-portal="" class="toasts"><p>Saved</p></div>'); ${OPEN(9)}`, want: 'same' },
  'opened again, title reworded': { run: `document.querySelector('[data-portal]').remove(); ${OPEN(9, 'Invite a teammate')}`, want: 'same' },
  'other dialog open': { run: `document.querySelector('[data-portal]').remove(); document.body.insertAdjacentHTML('beforeend', PROFILE(20))`, want: null },
  'opened again without it': { run: `document.querySelector('[data-portal]').remove(); ${OPEN(9)}; document.querySelector(SEL).remove()`, want: 'gone' },
  'deleted (dialog and button)': { run: `document.querySelector('[data-portal]').remove(); document.getElementById('open-invite').remove()`, want: 'gone' },
};
// What each life must come to: R on it, H waiting (not lost, nothing told to the agent), L lost.
const WANT = { 'closed (taken out)': 'H', 'closed (kept, hidden)': 'H', 'opened again': 'R', 'opened again after a toast': 'R', 'opened again, title reworded': 'R', 'other dialog open': 'H', 'opened again without it': 'L', 'deleted (dialog and button)': 'H' }; // (its button gone may be a phone layout or another state of the app: it waits, listed under its dialog; lost once the dialog opens without it)

const rows = [];
try {
  for (const eng of engines('chromium,webkit')) {
    const browser = await pw[eng].launch();
    const p = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
    for (const [target, sel] of Object.entries(TARGETS))
      for (const [life, { run, want }] of Object.entries(LIFE))
        for (const kind of ['person', 'agent']) {
          await p.setContent(`<!doctype html><meta charset="utf-8"><style>body{margin:20px;font:16px/1.4 sans-serif}.dialog-content{position:fixed;top:120px;left:300px;width:420px;background:#fff;border:1px solid #ccc;padding:16px}label,input,button{display:block;margin:4px 0}</style><body>${PAGE}</body>`);
          await p.addScriptTag({ content: BUNDLE + `;window.INVITE=${INVITE.toString()};window.PROFILE=${PROFILE.toString()};` });
          const r = await p.evaluate(
            async ({ sel, kind, run, want, OPEN3 }) => {
              new Function(OPEN3)(); // opened
              const host = document.createElement('div');
              document.documentElement.append(host);
              A.bindAnchoring({ host, layer: host, el: (tag) => document.createElement(tag) });
              const t = document.querySelector(sel);
              const b = t.getBoundingClientRect();
              let a;
              if (kind === 'person') {
                a = A.anchorAt(b.left + Math.min(8, b.width / 2), b.top + Math.min(b.height / 2, 10));
                a.kind = 'element';
                delete a.quote;
              } else {
                a = { kind: 'element', selector: sel, x: 0.5, y: 0.5, docX: (b.left + b.width / 2) / innerWidth, docY: b.top + scrollY + b.height / 2 };
                a = { ...a, ...A.fillAt(a) };
              }
              const before = A.findTarget(a) === t;
              window.SEL = sel;
              new Function(run)();
              await new Promise((r) => setTimeout(r, 50));
              const fresh = JSON.parse(JSON.stringify(a));
              const now = A.findTarget(fresh);
              const pos = A.position(fresh) || {};
              const wantEl = want === 'same' ? document.querySelector(sel) : null;
              const told0 = A.spotChanged(JSON.parse(JSON.stringify(a)));
              const name = (n) => (n ? n.localName + (n.className && typeof n.className === 'string' ? '.' + n.className.split(' ').join('.') : '') + ` "${(n.textContent || n.getAttribute('placeholder') || '').trim().slice(0, 20)}"` : 'none');
              const out = pos.why === 'hidden' ? 'H' : wantEl ? (now === wantEl ? 'R' : now ? (pos.why ? 'L' : 'W') : 'L') : now ? (pos.why ? 'L' : 'W') : 'L';
              const saved = A.foundAt(JSON.parse(JSON.stringify(a)));
              const told = told0;
              return { before, out, got: name(now), why: pos.why || '', saved: saved ? saved.selector : '', told: told ? JSON.stringify(told).slice(0, 90) : '', state: a.state || '' };
            },
            { sel, kind, run, want, OPEN3: OPEN(3) },
          );
          rows.push({ eng, target, life, kind, ...r });
        }
    await browser.close();
  }
} finally {
  fs.rmSync(TMP, { recursive: true, force: true });
}
for (const r of rows) {
  const want = WANT[r.life];
  check(r.eng, `${r.kind} pin on the dialog's ${r.target}, ${r.life}: ${want}`, r.before && r.out === want && (want !== 'H' || !r.told), `${r.out} on ${r.got}${r.told ? `, tells the agent ${r.told}` : ''}`);
}
const seen = new Set();
for (const r of rows) {
  const key = `${r.target}|${r.life}|${r.kind}|${r.out}|${r.got}`;
  if (seen.has(key)) continue;
  seen.add(key);
  console.log(`${r.out} ${r.eng.padEnd(8)} ${r.kind.padEnd(6)} ${r.target.padEnd(6)} ${r.life.padEnd(30)} on ${r.got}${r.why ? ` (${r.why})` : ''}${r.before ? '' : ' [NOT ON IT BEFORE]'}${r.saved ? ` · would save ${r.saved}` : ''}${r.told ? ` · tells agent ${r.told}` : ''}`);
}
const by = (o) => rows.filter((r) => r.out === o).length;
console.log(`\n${rows.length} cases: R ${by('R')} · H ${by('H')} · L ${by('L')} · W ${by('W')}`);
finish();
