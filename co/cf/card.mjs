// A shared link's picture (og:image), as vc.cv/labit's own card is drawn (readcv_profile scripts/og-labit.html): the
// labit green, the mark and "labit" at the top, the page's title in Poppins 500 and a quieter line under it.
// Drawn by resvg (scripts/co-vendor.mjs) from an SVG, with Poppins as its only face (OFL, co/cf/fonts).
import { initWasm, Resvg } from './vendor/resvg.mjs';
import WASM from './vendor/resvg.wasm';
import POPPINS from './fonts/Poppins-Medium.ttf';

let ready = null;
const font = new Uint8Array(POPPINS);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// Poppins carries Latin and Devanagari: a title in anything else (Cyrillic, CJK) would come out blank.
const DRAWN = [[0x20, 0x24f], [0x900, 0x97f], [0x2010, 0x2027], [0x2030, 0x205e], [0x20a0, 0x20c0], [0x2122, 0x2122]];
export const drawable = (s) => [...s].every((c) => DRAWN.some(([a, b]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b));

// Widths in em, near enough to break lines (Poppins 500): narrow letters, wide ones, capitals, the rest.
const width = (s) => [...s].reduce((w, c) => w + (/[ilj.,:;'|!]/.test(c) ? 0.28 : c === ' ' ? 0.27 : /[ftr()[\]]/.test(c) ? 0.38 : /[mwMW]/.test(c) ? 0.9 : /[A-Z]/.test(c) ? 0.7 : 0.6), 0);
/** The words in lines no wider than max em; at most n lines, the last cut with an ellipsis. */
function lines(text, max, n) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (width(next) <= max || !line) line = next;
    else {
      out.push(line);
      line = word;
    }
  }
  if (line) out.push(line);
  if (out.length > n) {
    out.length = n;
    out[n - 1] += '…';
  }
  return out.map((l) => (width(l) > max ? `${[...l].slice(0, Math.floor(max / 0.6) - 1).join('')}…` : l));
}

const MARK = 'M18.07 27.97L24.4 3h11L30.22 23.41A20.6 20.6 0 0 0 18.07 27.97ZM36.53 24.16L41.9 3h11L46.06 29.95A20.6 20.6 0 0 0 36.53 24.16ZM31 26a18 18 0 0 1 18 18 18 18 0 0 1-18 18H15.57a2.57 2.57 0 0 1-2.57-2.57V44A18 18 0 0 1 31 26ZM26 45a5 5 0 1 0 10 0a5 5 0 1 0-10 0Z';

/** The card as SVG: 1200 × 630, the title in up to three lines, under it the quieter line. */
function cardSvg(title, quiet) {
  const big = lines(title, 1024 / 60, 3);
  const lh = 72; // 60px at 1.2
  const block = (big.length + 1) * lh;
  const top = Math.max(200, (630 - block) / 2 + 30); // centred, clear of the mark
  const m = 46.5; // the mark, as on the site's card (S5): its left edge on the margin, its bowl on the word's baseline
  const text = (s, i, fill) => `<text x="88" y="${top + i * lh + 60 * 0.8}" fill="${fill}" font-family="Poppins" font-size="60" letter-spacing="-1.2">${esc(s)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="#24a046"/>
<g transform="translate(${88 - (m * 12) / 64} 84) scale(${m / 64})"><path transform="translate(-1 -.5)" fill="#fff" fill-rule="evenodd" d="${MARK}"/></g>
<text x="${88 - (m * 12) / 64 + m + 16 - (m * 11) / 64}" y="${84 + m - (m * 2.5) / 64}" fill="#fff" font-family="Poppins" font-size="41" letter-spacing="-0.82">labit</text>
${big.map((l, i) => text(l, i, '#fff')).join('\n')}
${text(quiet, big.length, 'rgba(255,255,255,.62)')}
</svg>`;
}

/** The card as PNG. */
export async function cardPng(title, quiet) {
  ready ??= initWasm(WASM);
  await ready;
  const r = new Resvg(cardSvg(title, quiet), { font: { fontBuffers: [font], defaultFontFamily: 'Poppins' } });
  const png = r.render().asPng();
  r.free();
  return png;
}
