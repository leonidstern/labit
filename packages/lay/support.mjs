// node support.mjs [page.html]: what lay can say, as Blitz's status pages show what Blitz can render. One row per line or
// option: a small screen that uses it, the HTML/CSS it becomes, and whether the board's boxes and the browser's agree
// (Chromium, 2 px, as check.mjs). Rows lay leaves out say what to use instead; known gaps say what happens today.
// Exits 1 if a supported row drifts, so it runs as a test. Internal: for us and agents, not in the package.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compile, themesDir, TRIMMED as trimmed } from './lay.mjs';
import { CSS, HTML } from './status.mjs';
const WEBREF = new URL('./webref.json', import.meta.url);
if (!fs.existsSync(WEBREF)) throw new Error('no webref.json beside support.mjs (kept local, not in the repo): make it with node webref.cjs webref.json, in a folder with @webref/css, @webref/elements and @webref/events installed');
const WEB = JSON.parse(fs.readFileSync(WEBREF)); // (all the specs define: webref.cjs makes it) // (trimmed: left out on purpose, and what to use instead)
const { chromium } = await import('playwright-core').catch(() => import('playwright')).catch(() => { throw new Error('lay: needs playwright-core or playwright (npm i -D playwright-core)'); });
const TOL = 2;

// [area, what to write, sample lines under `screen "t" 240`]; the sample's first line is the one shown in its HTML
const S = [
  ['Boxes', 'row', 'row gap=8\n  box 40x40 bg=card\n  box 40x40 bg=card'],
  ['Boxes', 'col', 'col gap=8\n  box 40x40 bg=card\n  box 40x40 bg=card'],
  ['Boxes', 'box', 'box 60x40 bg=card'],
  ['Boxes', 'grid cols=N', 'grid cols=3 gap=8 gapy=4\n  box h=30 bg=card\n  box h=30 bg=card\n  box h=40 bg=card\n  box h=30 bg=card'],
  ['Boxes', 'grid: cells stretch', 'grid cols=2 gap=8\n  box bg=card > text "a" 14\n  col bg=card\n    text "b" 14\n    text "c" 14\n  box w=40 bg=card > text "d" 14'],
  ['Boxes', 'spacer', 'row w=fill\n  text "a" 14\n  spacer\n  text "b" 14'],
  ['Space', 'gap=', 'row gap=12\n  box 20x20 bg=card\n  box 20x20 bg=card'],
  ['Space', 'p= px= py= pt= pl=', 'box p=8 px=12 pt=4 bg=card\n  box 20x20 bg=raise'],
  ['Size', 'w= h=', 'box w=120 h=30 bg=card'],
  ['Size', 'w=fill', 'row w=fill gap=8\n  box w=fill h=20 bg=card\n  box 40x20 bg=card'],
  ['Size', 'w=hug', 'col\n  box w=hug p=6 bg=card\n    text "hug" 14'],
  ['Size', 'WxH', 'box 44x44 bg=card'],
  ['Align', 'align= justify=', 'box 120x60 align=end justify=center bg=card\n  box 20x20 bg=raise'],
  ['Align', 'center', 'box 120x60 center bg=card\n  box 20x20 bg=raise'],
  ['Align', 'between', 'row between w=fill\n  box 20x20 bg=card\n  box 20x20 bg=card\n  box 20x20 bg=card'],
  ['Align', 'wrap=1 (row)', 'row wrap=1 gap=8 w=120\n  box 50x20 bg=card\n  box 50x20 bg=card\n  box 50x20 bg=card'],
  ['Place', 'at=x,y', 'box 120x60 bg=card\n  box 20x20 bg=raise at=30,10'],
  ['Place', 'z=', 'box 120x60 bg=card\n  box 40x40 bg=raise at=10,10 z=2\n  box 40x40 bg=line at=30,20 z=1'],
  ['Place', 'id= w=@name at=@name.right+8', 'box 120x60 bg=card\n  box id=a 30x30 bg=raise at=4,4\n  box w=@a h=@a.h bg=line at=@a.right+8,@a.top'],
  ['Look', 'bg=', 'box 40x40 bg=green'],
  ['Look', 'bg=name/NN', 'box 40x40 bg=green/15'],
  ['Look', 'r=', 'box 40x40 r=8 bg=card'],
  ['Look', 'r=full', 'box 80x40 r=full bg=card'],
  ['Look', 'r=a,b,c,d', 'box 60x40 r=12,0,12,0 bg=card'],
  ['Look', 'line= lw= dash=', 'box 60x40 line=green lw=2 dash=4'],
  ['Look', 'shadow=', 'box 60x40 r=8 bg=card shadow=1'],
  ['Look', 'grad=', 'box 60x40 grad=linear,90,green,blue'],
  ['Look', 'ratio=', 'box w=120 ratio=16:9 bg=card'],
  ['Look', 'backdrop=', 'box 120x60 bg=green\n  box 80x30 bg=card/50 backdrop=8 at=20,15'],
  ['Space', 'gap= under 0 (overlap)', 'row gap=-8\n  box 30x30 r=full bg=card\n  box 30x30 r=full bg=raise\n  box 30x30 r=full bg=line'],
  ['Look', 'clip=1', 'box 60x40 r=12 clip=1 bg=card\n  box 40x40 bg=green at=30,10'],
  ['Text', 'text "…" size weight colour', 'text "Order size" 14 600 dim'],
  ['Text', '"…" (a quote starts a text line)', '"Tokens" 18 700'],
  ['Text', 'ellipsis w=', 'text "A long name that will not fit" 14 ellipsis w=100'],
  ['Text', 'wrap w= lines=N', 'text "A long sentence that wraps onto more than two lines here" 14 wrap w=120 lines=2'],
  ['Text', 'style name …', 'col\n  text "Label" lbl', 'style lbl 12 dim'],
  ['Reuse', '.bundle = …', 'box .chip > text "All" 13', '.chip = h=28 px=12 r=full bg=card center'],
  ['Reuse', 'a > b > c', 'box 60x40 bg=card center > box 20x20 bg=raise > text "x" 10'],
  ['Reuse', 'def / set (component)', 'col gap=4\n  pill t="On"\n  pill t="Off" on=0', 'def pill t="x" on=1\n  box h=24 px=10 r=full bg=card center\n    text "$t" 12\n  set on=0 bg=raise'],
  ['Reuse', 'var name dark light', 'box 40x40 bg=brand', 'var brand #7cf2c4 #0a8f5a'],
  ['Reuse', 'include part.lay', 'col\n  include part.lay t="Hi"'],
  ['Data', 'each "file.json"', 'col gap=4\n  each "items.json"\n    text "$name" 14'],
  ['Data', 'for t in name', 'col gap=4\n  for t in items\n    text "$t.name" 14'],
  ['States', 'if / else', 'col\n  if loading\n    text "Loading" 14\n  else\n    text "Ready" 14'],
  ['States', 'match state', 'col\n  match state\n    empty > text "None yet" 14\n    _ > text "Tokens" 14'],
  ['States', 'if / else in a component (its props)', 'chip on=1\nchip', 'def chip on=0\n  row h=28 px=10 r=8 bg=card\n    if on\n      text "On" 13 green\n    else\n      text "Off" 13 dim'],
  ['States', 'match in a component', 'tag size=lg\ntag', 'def tag size=sm\n  box px=8 h=24 bg=card\n    match size\n      lg > text "Large" 14\n      _ > text "small" 12'],
  ['Roles', 'as=button / tab / tabs / input / link…', 'row as=tabs gap=4\n  box as=tab h=28 px=10 r=6 bg=raise > text "One" 13\n  box as=button h=28 px=10 r=6 bg=card > text "Go" 13'],
  ['Space', 'p=6,10 (as CSS padding, 1 to 4 values)', 'box p=6,10 bg=card\n  box 20x20 bg=raise'],
  ['Size', 'a too-full row (its boxes shrink, as flex)', 'row w=100 gap=8\n  box w=80 h=20 bg=card\n  box w=80 h=20 bg=card'],
  ['Size', 'a grower holds its insides (flex:1 1 0)', 'row w=120 gap=8\n  box w=90 h=20 bg=card\n  col grow=1 bg=raise\n    text "Insides" 13'],
  ['Size', 'scroll=x (a row that scrolls sideways)', 'row scroll=x w=160 h=30 gap=8\n  box w=80 h=30 bg=card\n  box w=80 h=30 bg=card\n  box w=80 h=30 bg=card'],
  ['Size', 'scroll=y (a column that scrolls down)', 'col scroll=y h=60 w=120 gap=8\n  box h=40 bg=card\n  box h=40 bg=card'],
  ['States', 'slot (lines under a component)', 'tile\n  text "Inside" 12', 'def tile t="Tile"\n  col p=8 gap=4 bg=card\n    text "$t" 13\n    slot'],
  ['Parts', 'icon name size', 'icon search 20'],
  ['Parts', 'chart candles', 'chart candles w=200 h=80 n=20'],
  ['Parts', 'spark', 'spark w=100 h=30'],
];
// known gaps: written, but not as CSS would read it (today's result shown)
const GAPS = [
];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lay-support-'));
const themes = themesDir(process.cwd()); // (the project's themes, from where it runs: their fonts and measures, as its screens)
if (themes) fs.symlinkSync(themes, path.join(dir, 'themes'));
fs.writeFileSync(path.join(dir, 'items.json'), JSON.stringify([{ name: 'One' }, { name: 'Two' }]));
fs.writeFileSync(path.join(dir, 'part.lay'), 'props t="x"\nbox h=24 px=8 bg=card center\n  text "$t" 12\n');
const page = await (await chromium.launch()).newPage();
const boxesOff = async (sc) => {
  await page.setViewportSize({ width: Math.ceil(sc.w), height: Math.ceil(sc.h) });
  await page.setContent(sc.html.replace('</style>', '*{animation:none!important}</style>'));
  await page.evaluate(() => document.fonts.ready);
  const got = await page.evaluate(() => [...document.querySelectorAll('[data-k]')].map((e) => { const r = e.localName === 'span' && e.style.whiteSpace !== 'normal' && !e.style.width ? (() => { const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(), b = e.getBoundingClientRect(); return { x: t.x, width: t.width, y: b.y, height: b.height }; })() : e.getBoundingClientRect();
    return [+e.dataset.k, r.x, r.y, r.width, r.height]; }));
  let worst = 0, off = 0;
  for (const [k, x, y, w, h] of got) { const m = sc.marks[k]; const d = Math.max(Math.abs(m.x - x), Math.abs(m.y - y), Math.abs(m.w - w), Math.abs(m.h - h)); if (!(d <= TOL)) { off++; if (process.env.DEBUG) console.log('   off', m.kind, m.s ?? '', 'lay', [m.x, m.y, m.w, m.h].map(Math.round).join(','), 'page', [x, y, w, h].map(Math.round).join(',')); } worst = Math.max(worst, d || Infinity); }
  return { n: got.length, off, worst };
};
const run = async (lines, top = '') => {
  const src = `${top}\nscreen "t" 240 bg=bg\n  col p=8\n${lines.split('\n').map((l) => `    ${l}`).join('\n')}\n`;
  const screens = compile(src, dir, { mark: true });
  const r = [];
  for (const sc of screens) { const page = sc.html.replace(/ data-k="\d+"/g, '').replace(/@media \(prefers-color-scheme: light\)/g, '@media not all'); /* (the picture dark, as the board shows screens) */ r.push({ name: sc.name, page, h: sc.h, html: page.split('\n</style>\n')[1].trim().replace(/^(<div[^>]*>){2}/, '').replace(/(<\/div>){2}$/, ''), ...(await boxesOff(sc)) }); }
  return r;
};
const rows = [];
for (const [area, what, lines, top] of S) {
  try { const r = await run(lines, top); rows.push({ area, what, lines: top ? `${top}\n…\n${lines}` : lines, html: r[0].html, page: r[0].page, h: r[0].h, ok: r.every((x) => !x.off), boxes: r.reduce((a, x) => a + x.n, 0), off: r.reduce((a, x) => a + x.off, 0), frames: r.length }); }
  catch (e) { rows.push({ area, what, lines, err: e.message, ok: false }); }
}
const gaps = [];
for (const [area, what, lines, why] of GAPS) {
  let res; try { const r = await run(lines); res = r[0].off ? `board and browser part: ${r[0].off} of ${r[0].n} boxes off` : 'board and browser agree, but not as CSS would lay it out'; } catch (e) { res = /NaN/.test(e.message) ? 'breaks: its sizes come out as NaN' : `breaks: ${e.message.split('\n')[0]}`; }
  gaps.push({ area, what, lines, why, res });
}
await page.context().browser().close();
fs.rmSync(dir, { recursive: true });

// what the board's pictures (lay's SVG) use, over the project's screens and the rows: each element and its attributes
const svgUse = new Map();
const svgScan = (svg) => { for (const m of svg.slice(svg.indexOf('<svg')).matchAll(/<([a-zA-Z][\w-]*)([^>]*)>/g)) { if (!svgUse.has(m[1])) svgUse.set(m[1], { n: 0, at: new Set() }); const u = svgUse.get(m[1]); u.n++; for (const q of m[2].matchAll(/([\w:-]+)=/g)) if (!q[1].startsWith('data-')) u.at.add(q[1]); } };
{ const walk = (d) => { for (const f of fs.readdirSync(d)) { const q = path.join(d, f); if (f.startsWith('.') || f === 'themes' || f === 'node_modules') continue; if (fs.statSync(q).isDirectory()) walk(q); else if (f.endsWith('.lay')) { try { for (const sc of compile(fs.readFileSync(q, 'utf8'), d)) svgScan(sc.svg); } catch {} } } }; walk(process.cwd()); }
const bad = rows.filter((r) => !r.ok);
const uses = (p) => rows.filter((r) => r.page && p.split(', ').some((q) => new RegExp(`(^|[;"])${q.replace(/[-]/g, '\\-')}:`).test(r.page.split('\n</style>\n')[1])));
for (const r of rows) console.log(`${r.ok ? 'yes' : 'NO '}  ${r.area.padEnd(7)} ${r.what}${r.err ? `  (${r.err})` : r.ok ? '' : `  ${r.off} of ${r.boxes} boxes off`}`);
for (const g of gaps) console.log(`gap  ${g.area.padEnd(7)} ${g.what}: ${g.res}`);
console.log(`${rows.length - bad.length} of ${rows.length} supported rows agree board/browser · ${gaps.length} known gaps · ${trimmed.length} left out`);

const out = process.argv[2];
if (out) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const areas = [...new Set(rows.map((r) => r.area))];
  const tr = (r) => `<tr><td><code>${esc(r.what)}</code></td><td><pre>${esc(r.lines)}</pre><details><summary>HTML</summary><pre class="html">${esc(r.html ?? r.err)}</pre></details></td>
<td>${r.page ? `<iframe srcdoc="${esc(r.page)}" style="height:${Math.ceil(r.h)}px" loading="lazy" tabindex="-1"></iframe>` : ''}</td>
<td>${r.ok ? `<span class="lab-pill ok">yes</span><small>${r.boxes} boxes${r.frames > 1 ? `, ${r.frames} frames` : ''}</small>` : `<span class="lab-pill no">no</span><small>${r.err ? esc(r.err) : `${r.off} of ${r.boxes} off`}</small>`}</td></tr>`;
  const groups = (list, key) => { const g = new Map(); for (const x of list) { const k = key(x); if (!g.has(k)) g.set(k, []); g.get(k).push(x); } return [...g].sort((a, b) => b[1].length - a[1].length); };
  const short = { 'Working Draft': 'WD', 'First Public Working Draft': 'FPWD', 'Candidate Recommendation Draft': 'CRD', 'Candidate Recommendation Snapshot': 'CR', 'Proposed Recommendation': 'PR', Recommendation: 'REC', 'Living Standard (WHATWG)': 'Living' };
  const spec = (k) => { const w = WEB.w3c?.[k === 'SVG' ? 'svg' : k]; return w ? `<span class="w3c"><a href="${w.tr}">${esc(w.title)}</a> <span class="lab-pill${w.status === 'Recommendation' || w.status.startsWith('Living') ? ' ok' : ''}" title="${esc(w.status)}">${short[w.status] || esc(w.status)}</span>${w.date ? ` ${w.date}` : ''}</span>` : '<span class="w3c">editor\'s draft only, not on w3.org/TR</span>'; };
  const chips = (xs) => `<p class="chips">${xs.map(([n, href]) => `<a href="${href}">${esc(n)}</a>`).join(' ')}</p>`;
  fs.writeFileSync(out, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>lay support</title>
<link rel="stylesheet" href="/_lab/lab.css">
<style>
.lab main{max-width:1000px}
table{border-collapse:collapse;width:100%}
th,td{text-align:left;vertical-align:top;padding:10px 12px 10px 0;border-bottom:1px solid var(--lab-line)}
th{font-size:12px;font-weight:500;color:var(--lab-muted)}
td:first-child{width:22%}td:nth-child(3){width:260px}td:last-child{width:110px}
table.plain td{width:auto}table.plain td:first-child{width:22%}table.plain td:nth-child(2){width:80px}
pre{margin:0;padding:8px 10px;border-radius:var(--lab-corner-s);background:var(--lab-soft);font:12px/1.5 var(--lab-mono);white-space:pre-wrap}
pre.html{background:none;padding:6px 0 0;color:var(--lab-muted);word-break:break-all}
details summary{cursor:pointer;margin-top:6px;font-size:12px;color:var(--lab-muted)}
iframe{display:block;width:240px;border:0;border-radius:var(--lab-corner-s)}
small{display:block;margin-top:4px;font-size:12px;color:var(--lab-muted)}
.tabs{display:flex;gap:8px;margin:0 0 16px;position:sticky;top:0;padding:8px 0;background:var(--lab-page);z-index:1}.tabs a{padding:4px 10px;border-radius:99px;background:var(--lab-soft);color:inherit;text-decoration:none;font-size:13px}
p.chips{display:flex;flex-wrap:wrap;gap:4px 6px;margin:4px 0 10px}p.chips a{font:12px/1.6 var(--lab-mono);padding:0 6px;border-radius:6px;background:var(--lab-soft);color:inherit;text-decoration:none}h3.sub{margin-top:28px;font-size:15px;color:inherit}h3 a{font-weight:400}.w3c{float:right;font-weight:400;font-size:12px}.w3c .lab-pill{font-size:11px}
h3{font-size:13px;margin:18px 0 4px;color:var(--lab-muted);font-weight:600}h2.big{margin:28px 0 8px}
.lab-pill.part{color:var(--lab-muted)}.lab-pill.ok{color:var(--lab-green);background:var(--lab-green-soft)}.lab-pill.no{color:var(--lab-amber)}
@media (max-width:720px){td:nth-child(3){display:none}}
</style></head><body class="lab"><main>
<h1>lay support</h1>
<p class="lede">Every line and option lay reads: a small screen that uses it, how it looks, the HTML it becomes, and whether the board and the browser put every box in the same place (Chromium, within ${TOL} px). <code>node support.mjs</code> makes this page and fails if a row drifts. ${rows.length - bad.length} of ${rows.length} agree.</p>
<nav class="tabs"><a href="#css">CSS</a><a href="#html">HTML</a><a href="#svg">SVG</a><a href="#events">Events</a><a href="#lines">lay lines</a><a href="#gaps">Gaps</a></nav>
${(() => {
  const wrote = new Set(CSS.flatMap(([, ps]) => ps.flatMap(([p]) => p.split(', '))));
  const tags = new Set(['div', 'span', 'b', 'i', 'svg', 'path', 'rect', 'circle', 'polygon', 'polyline', 'linearGradient', 'stop', 'image']);
  const notCss = WEB.css.filter(([p]) => !wrote.has(p));
  const notEl = [...WEB.html.map((e) => [...e, 'HTML']), ...WEB.svg.map((e) => [...e, 'SVG'])].filter(([n]) => !tags.has(n));
  const elWrote = WEB.html.length + WEB.svg.length - notEl.length;
  return `<section class="lab-box" id="css"><h2>CSS: lay writes ${wrote.size} of ${WEB.css.length} properties</h2>
<p class="lab-muted">Not written: ${notCss.length}, by spec, the most first; each name opens its spec, each spec's wpt its web-platform-tests. Written: the table after.</p>
${groups(notCss, ([, m]) => m).map(([m, ps]) => `<h3>${esc(m)} · ${ps.length} <a href="https://wpt.fyi/results/css/${esc(m)}">wpt</a>${spec(m)}</h3>${chips(ps.map(([n, , h]) => [n, h]))}`).join('\n')}
<h3 class="sub">Written (${wrote.size})</h3>
${CSS.map(([g, ps]) => `<h3>${esc(g)}</h3><table><tr><th>Property</th><th>From lay</th><th>Covers</th><th>Spec · WPT</th><th>Checked</th></tr>
${ps.map(([p, from, st, miss, spec, w]) => { const u = uses(p); return `<tr><td><code>${esc(p)}</code></td><td>${esc(from)}</td><td><span class="lab-pill ${st === 'full' ? 'ok' : 'part'}">${st === 'full' ? 'full' : 'part'}</span><small>${esc(miss)}</small></td><td><a href="${spec}">spec</a> · <a href="${w}">wpt</a></td><td>${u.length ? `<span class="lab-pill ${u.every((r) => r.ok) ? 'ok' : 'no'}">${u.length} rows</span><small>${u.slice(0, 3).map((r) => esc(r.what)).join(', ')}</small>` : '<small>not in a row yet</small>'}</td></tr>`; }).join('\n')}</table>`).join('\n')}
</section>
<section class="lab-box" id="html"><h2>HTML and SVG: lay writes ${elWrote} of ${WEB.html.length + WEB.svg.length} elements</h2>
<p class="lab-muted">Not written: ${notEl.length}. Everything lay draws is a box, a text or a drawing.</p>
${groups(notEl, (e) => e[2]).map(([k, es]) => `<h3>${k} · ${es.length}${spec(k)}</h3>${chips(es)}`).join('\n')}
<h3 class="sub">Written</h3><table><tr><th>Element</th><th>From lay</th><th>Note</th></tr>
${HTML.filter(([e]) => !e.startsWith('img')).map(([e, from, note]) => `<tr><td><code>${esc(e)}</code></td><td>${esc(from)}</td><td>${esc(note)}</td></tr>`).join('\n')}</table></section>
${(() => {
  const all = WEB.svgAll || [];
  const not = all.filter(([n]) => !svgUse.has(n)), wrote = all.filter(([n]) => svgUse.has(n));
  return `<section class="lab-box" id="svg"><h2>SVG (the board's pictures): lay writes ${wrote.length} of ${all.length} elements</h2>
<p class="lab-muted">The board draws each screen from lay's SVG, not its HTML. Not written: ${not.length}, by spec. Written, with the attributes lay gives them (over this project's screens): the table after.</p>
${groups(not, (e) => e[2]).map(([k, es]) => `<h3>${esc(k)} · ${es.length}${spec(k)}</h3>${chips(es)}`).join('\n')}
<h3 class="sub">Written (${wrote.length})</h3><table class="plain"><tr><th>Element</th><th>Times</th><th>Attributes lay writes</th></tr>
${wrote.sort((a, b) => svgUse.get(b[0]).n - svgUse.get(a[0]).n).map(([n, h]) => `<tr><td><a href="${h}"><code>${esc(n)}</code></a></td><td>${svgUse.get(n).n}</td><td>${[...svgUse.get(n).at].map((q) => `<code>${esc(q)}</code>`).join(' ')}</td></tr>`).join('\n')}</table></section>`;
})()}
<section class="lab-box" id="events"><h2>Events: lay handles 0 of ${WEB.events.length}</h2>
<p class="lab-muted">lay draws still screens. What a page would do on an event is a state, each its own frame (if pressed, match state).</p>
${groups(WEB.events, (e) => e[3]).map(([m, es]) => `<h3>${esc(m)} · ${es.length}${m === 'other' ? '' : spec(m)}</h3>${chips(es.map(([t, , h]) => [t, h]))}`).join('\n')}
</section>`;
})()}
<p class="lab-muted">Lists: ${esc(WEB.from)} (w3c/webref, the specs' own index). Each spec's title, status and date: the W3C API (api.w3.org). WD working draft, CRD/CR candidate recommendation, REC recommendation.</p>
<h2 id="lines" class="big">lay lines</h2>
${areas.map((a) => `<section class="lab-box"><h2>${esc(a)}</h2><table><tr><th>Write</th><th>Sample</th><th>Looks</th><th>Board = browser</th></tr>
${rows.filter((r) => r.area === a).map(tr).join('\n')}</table></section>`).join('\n')}
<section class="lab-box" id="gaps"><h2>Known gaps</h2><p class="lab-muted">Written, but not read as CSS would read it.</p><table><tr><th>Written</th><th>Sample</th><th>Today</th><th>CSS would</th></tr>
${gaps.map((g) => `<tr><td><code>${esc(g.what)}</code></td><td><pre>${esc(g.lines)}</pre></td><td>${esc(g.res)}</td><td>${esc(g.why)}</td></tr>`).join('\n')}</table></section>
<section class="lab-box"><h2>Left out on purpose</h2><p class="lab-muted">Using one is an error that says what to use instead.</p><table><tr><th>Option</th><th>Use instead</th></tr>
${trimmed.map(([k, v]) => `<tr><td><code>${esc(k)}=</code></td><td>${esc(v)}</td></tr>`).join('\n')}</table></section>
</main>
`);
  console.log(`wrote ${out}`);
}
process.exitCode = bad.length ? 1 : 0;
