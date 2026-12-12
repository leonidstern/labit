// node webref.cjs webref.json, in a folder with @webref/css, @webref/elements and @webref/events installed: every CSS property, HTML/SVG element and event the specs define (w3c/webref), for support.mjs
const fs = require('fs'), r = (p) => require(`./node_modules/@webref/${p}`), v = (p) => r(`${p}/package.json`).version;
const spec = (href) => { const u = new URL(href); return u.host.endsWith('.spec.whatwg.org') ? u.host.split('.')[0].toUpperCase() : u.pathname.split('/').filter((q) => q && q !== 'TR')[0]?.replace(/-\d+$/, '') || u.host; }; // (an event's spec: HTML, DOM, uievents…)
const mod = (href) => (/\/\/[^/]+\/(?:TR\/)?([^/#]+)/.exec(href) || [])[1]?.replace(/-\d+$/, '') || '';
const css = r('css/css.json').properties.filter((p) => !p.legacyAliasOf).map((p) => [p.name, mod(p.href), p.href]);
const el = (f) => r(`elements/${f}.json`).elements.map((e) => [e.name, e.href]);
// every SVG element, with its spec (the board's pictures are SVG): SVG 2, filters, masking, animation
const svgAll = []; { const had = new Set(); for (const [f, k] of [['SVG2', 'svg'], ['filter-effects-1', 'filter-effects'], ['css-masking-1', 'css-masking'], ['svg-animations', 'svg-animations'], ['SVG11', 'svg']]) for (const [n, h] of el(f)) if (!had.has(n)) { had.add(n); svgAll.push([n, h, k]); } }
const seen = new Set(), ev = [];
for (const e of r('events/events.json')) { if (seen.has(e.type)) continue; seen.add(e.type); { const h = e.href || e.src?.href; ev.push([e.type, (e.targets || []).map((t) => t.target).slice(0, 3).join(", "), h, h ? spec(h) : "other"]); } }
// each spec series, from the W3C API (api.w3.org, no key): its title, status and date; WHATWG's are living standards
const W3C = 'https://api.w3.org';
const get = async (u) => { for (let i = 0; i < 3; i++) { const r = await fetch(u.startsWith('http') ? u : W3C + u).catch(() => null); if (r?.ok) return r.json(); if (r?.status === 404) return null; await new Promise((ok) => setTimeout(ok, 500 * (i + 1))); } return null; };
const seriesOf = async (k) => {
  if (/^[A-Z]+$/.test(k)) return { title: `${k} Living Standard`, status: 'Living Standard (WHATWG)', tr: `https://${k.toLowerCase()}.spec.whatwg.org/` };
  const sr = await get(`/specification-series/${encodeURIComponent(k)}`); const cur = sr?._links?.['current-specification']?.href;
  const sp = cur && (await get(cur)); if (!sp) return null;
  const lv = sp._links?.['latest-version']; const d = /versions\/(\d{4})(\d\d)(\d\d)/.exec(lv?.href || '');
  return { title: sp.title, status: lv?.title || '', date: d ? `${d[1]}-${d[2]}-${d[3]}` : '', tr: sp.shortlink };
};
(async () => {
const keys = [...new Set([...css.map((p) => p[1]), ...ev.map((e) => e[3]), 'HTML', 'svg', 'filter-effects', 'css-masking', 'svg-animations'])].filter((k) => k && k !== 'other');
const w3c = {};
for (let i = 0; i < keys.length; i += 6) await Promise.all(keys.slice(i, i + 6).map(async (k) => { const v = await seriesOf(k); if (v) w3c[k] = v; }));
fs.writeFileSync(process.argv[2], JSON.stringify({ from: `@webref/css ${v('css')}, @webref/elements ${v('elements')}, @webref/events ${v('events')}`, css, html: el('html'), svg: el('SVG2'), events: ev, svgAll, w3c }));
console.log(Object.keys(w3c).length, 'of', keys.length, 'specs from the W3C API,', css.length, 'properties,', el('html').length, 'html,', el('SVG2').length, 'svg,', ev.length, 'events');
})();
