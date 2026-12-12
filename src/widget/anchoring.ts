// Where a pin points: the element, words, picture pixel, code line or video second under it, and how to find
// that spot again when the page changes. Part of the comment widget (src/comments.js bundles it).
import { GENERATED } from '../../lib/ids.ts';

/** Words a pin quotes, with what comes before and after so they can be found again. */
type Quote = {
  exact: string;
  prefix: string;
  suffix: string;
  /** In code: the whole line, its number in the block and on the page, and the block's label. */
  line?: string;
  lineNo?: number;
  pageLineNo?: number;
  lines?: number;
  label?: string;
};

/** Everything a pin remembers about its spot. Saved with the comment and read by agents. */
type Anchor = {
  selector: string;
  /** The nearest element with an id around the spot, so an agent knows the block a pin is on. */
  block?: string;
  /** A plain click on words: the word under it, for the agent text only (the pin stays on the element, nothing is
   *  highlighted). "Say archive instead of this word" needs to say which word. */
  word?: { exact: string; prefix: string; suffix: string };
  /** Where in the element, as shares of its width and height. */
  x: number;
  y: number;
  /** Where on the page, and the window it was seen in. */
  docX: number;
  docY: number;
  width: number;
  height: number;
  dpr: number;
  /** The element's opening tag, and its height then. */
  element: string;
  eh: number;
  /** A pin in the empty margin beside the page's content sits on the content level with it: this many px beyond the spot x says (minus: left of it). */
  sx?: number;
  /** A pin between look-alike blocks: its gap was the nth of that many such gaps, this many px below the block above. */
  gapN?: number;
  gapOf?: number;
  gapDy?: number;
  kind?: string;
  text?: string;
  inside?: string;
  section?: string;
  shadow?: string;
  component?: string;
  source?: string;
  looks?: string;
  rules?: string;
  box?: string;
  chosen?: string;
  state?: string;
  /** In an open dialog, sheet, popover or menu (Leo, 28 Nov: pins on modals got lost): its name, its words, and the button
   *  that opened it (its path and words). While it is closed the pin waits; only an open one without it makes it lost. */
  dialog?: string;
  dlgText?: string;
  opener?: string;
  openerText?: string;
  /** The button that opened the menu its opener is in (More, then Rename): pressed first. */
  via?: string;
  viaText?: string;
  /** The address it was made on, beyond the page's name: ?tab=, #/route, a path the page pushed itself. */
  view?: string;
  cssText?: string;
  quote?: Quote;
  /** What proves its element is the one pinned (see fingerprint). */
  fp?: Fp;
  /** Pictures and video: the file, the pixel in its natural size, the second. */
  src?: string;
  alt?: string;
  file?: string;
  nw?: number;
  nh?: number;
  imgX?: number;
  imgY?: number;
  imgX2?: number;
  imgY2?: number;
  fx?: number;
  fy?: number;
  fw?: number;
  fh?: number;
  zw?: number;
  zh?: number;
  docW?: number;
  docH?: number;
  pinX?: number;
  pinY?: number;
  /** On a board: the frame a pin is on, in px from its top left. */
  frame?: string;
  /** On a board: its name, and the point in the board's own px (a drawing not within one frame: its corner). */
  board?: string;
  bx?: number;
  by?: number;
  time?: number;
  /** The page's videos and animations were paused when this was written. */
  paused?: boolean;
  /** Then: the moment showing, in ms. */
  atMs?: number;
  /** The page's motion, or the thing pinned, ran slowed (¼ or ½ speed). */
  slow?: boolean;
  /** A data-lab-action button's words, and whether the agent confirms before doing it. */
  act?: string;
  confirm?: boolean;
  duration?: number;
  transform?: string;
  /** An area dragged out, and what was inside it. */
  zoneItems?: string[];
  zoneText?: string;
  /** A drawing (hold D and drag, draw.ts): what its lines read as, and the lines in 0–1000 of the area. */
  ink?: { mark: string; from?: string; to?: string; pts: number[][]; w?: number[][]; marks?: string[]; cut?: number; head?: number; whole?: boolean };
  shownFor?: number;
  build?: string;
};

/** A rectangle on the page, in document pixels. */
type Box = { left: number; top: number; width: number; height: number };

/** Where a pin shows: its point, the area it marks (if any), and whether its spot changed. */
/** Where a pin that is not shown now waits to be shown: in its dialog (closed now), or on another view of the address. */
type Wait = { label: string; dialog?: string; view?: string };
type Spot = { left: number; top: number; zone: Box | null; moved?: boolean; clipped?: boolean; hidden?: boolean; guess?: boolean; wait?: Wait };

type Deps = {
  host: HTMLElement;
  layer: HTMLElement;
  el: (tag: string, attrs?: Record<string, string>, text?: string) => HTMLElement;
};

// Set once by the widget at startup (bindAnchoring), so importing this module touches nothing.
let host: Deps['host'], layer: Deps['layer'], el: Deps['el'];
export function bindAnchoring(deps: Deps) {
  ({ host, layer, el } = deps);
  // The button that opened a dialog, for a pin made in it later: what was pressed just before it showed (the last such
  // press: More, then its Rename), as the pointer goes down too (Radix opens a menu then, before the click). One in a menu
  // keeps the button that opened the menu, pressed first to get to it (Leo, 28 Nov: a menu item's dialog).
  for (const ev of ['pointerdown', 'click']) document.addEventListener(ev, (e) => {
    const t = (e.target as Element | null)?.closest?.('button, a, summary, [role="button"], [role="menuitem"], [aria-haspopup]');
    if (!t || host.contains(t)) return;
    const was = new Set(dlgsIn()), m = dlgOf(t), o: Op = { n: t, opener: selectorFor(t), openerText: openerWords(t) };
    const v = m && (openerOf(m) || last); // (pressed before it is known: the last press outside a popup)
    if (v) Object.assign(o, { via: v.opener, viaText: v.openerText });
    if (!m) last = o;
    setTimeout(() => dlgsIn().forEach((d) => was.has(d) || openers.set(d, o)), 600);
  }, true);
  // Astro's dev toolbar takes data-astro-source-file and -loc off every element once the page is up: what they said is kept
  // here, from each removal as it happens (the old value comes with it). Until then (or with the toolbar off) they are read live.
  new MutationObserver((list) => {
    for (const m of list) if (m.oldValue !== null) astro.set(m.target, { ...astro.get(m.target), [m.attributeName]: m.oldValue });
  }).observe(document.documentElement, { attributes: true, subtree: true, attributeOldValue: true, attributeFilter: ASTRO });
}
const ASTRO = ['data-astro-source-file', 'data-astro-source-loc'];
const astro = new WeakMap<Node, Record<string, string | null>>();
// The nearest element up from `n` that Astro wrote its file and line on: "src/pages/index.astro:12:5".
const astroSource = (n: Element | null) => {
  for (; n; n = n.parentElement) {
    const [file, loc] = ASTRO.map((a) => n.getAttribute(a) ?? astro.get(n)?.[a]);
    if (file) return `${file.replace(/^.*\/src\//, 'src/')}:${loc || ''}`;
  }
  return '';
};

// A motion token (--_t-quick, -base, -slow, -loop, -hold, styles.css) in milliseconds, times `times`: for a timer or a
// Web Animation, which can't read a var(). It is 0 under reduced motion, as the CSS durations are (hold excepted).
export function ms(token: 'quick' | 'base' | 'slow' | 'loop' | 'hold' | 'calm', times = 1): number {
  const v = /^\s*(-?[\d.]+)(m?s)\s*$/.exec(getComputedStyle(host).getPropertyValue(`--_t-${token}`));
  return v ? parseFloat(v[1]) * (v[2] === 's' ? 1000 : 1) * times : 0;
}

// A motion curve (--_ease, -out, -in, -settle, -pop) for a Web Animation's `easing`, which can't read a var() either.
export const ease = (curve: '' | 'out' | 'in' | 'settle' | 'pop' = ''): string =>
  getComputedStyle(host).getPropertyValue(`--_ease${curve && `-${curve}`}`).trim() || 'linear';

// Ids and classes a framework or build makes up (lib/ids.ts) say nothing about which element it is.
const generated = (v) => GENERATED.test(v || '');
// Names a page gives an element for tests or for comments: the most lasting way to find it again.
const NAMED = ['data-testid', 'data-lab', 'data-comment-target'];

// A path to an element inside an open web component goes through its host: "host path >>> path inside its shadow root"
// (not CSS: query() below follows it).
const SHADOW = ' >>> ';
export function selectorFor(node) {
  const root = node.getRootNode?.();
  const scope: ParentNode = root instanceof ShadowRoot ? root : document;
  const parts = [];
  while (node && node.nodeType === 1 && node !== document.body && node !== document.documentElement) {
    const name = NAMED.find((a) => node.getAttribute(a));
    const named = name && `[${name}="${CSS.escape(node.getAttribute(name))}"]`;
    if (named && scope.querySelectorAll(named).length === 1) {
      parts.unshift(named);
      break;
    }
    if (node.id && !generated(node.id) && scope.querySelectorAll(`#${CSS.escape(node.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(node.id)}`);
      break;
    }
    const tag = node.localName;
    let index = 1;
    for (let sib = node.previousElementSibling; sib; sib = sib.previousElementSibling) if (sib.localName === tag) index++;
    parts.unshift(`${tag}:nth-of-type(${index})`);
    node = node.parentElement;
  }
  if (scope !== document) return `${selectorFor((scope as ShadowRoot).host)}${SHADOW}${parts.join(' > ')}`;
  return parts.length ? (/^[#[]/.test(parts[0]) ? '' : 'body > ') + parts.join(' > ') : 'body';
}
// The element a selector leads to (the first), through the shadow roots it names. None for a selector that is not valid.
const query = (selector: string): Element | null => {
  let node: Element | null = null;
  try {
    for (const [i, part] of selector.split(SHADOW).entries()) if (!(node = (i ? node?.shadowRoot : document)?.querySelector(part) ?? null)) break;
  } catch {}
  return node;
};

const docWidth = () => Math.max(document.documentElement.scrollWidth, 1);

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
// Text cut to n characters (from the end when n is negative) without splitting an emoji: a half of a surrogate pair, or a
// joiner with nothing after it, is dropped (it reached the agent as U+FFFD).
export const cut = (v: string, n: number): string =>
  v.length <= Math.abs(n) ? v : n < 0 ? v.slice(n).replace(/^(?:[\udc00-\udfff]|\u200d)+/, '') : v.slice(0, n).replace(/(?:[\ud800-\udbff]|\u200d)+$/, '');
export const short = (v, n) => cut((v || '').replace(/\s+/g, ' ').trim(), n);

// A source-file hint from a (possibly proxied, hashed or optimised) image URL: "hero-1" from
// /_astro/hero-1.Bx3kd9_Z.webp, /_image?href=..., /_vercel/image?url=..., /media/<id>/w800.webp.
function fileHint(url) {
  if (!url || url.startsWith('data:')) return '';
  try {
    const u = new URL(url, location.href);
    const inner = u.searchParams.get('href') || u.searchParams.get('url');
    if (inner && /\/_(image|vercel\/image|next\/image)/.test(u.pathname)) return fileHint(inner);
    const parts = u.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    let name = parts.pop() || '';
    if (/^w?\d+(x\d+)?\.\w+$/i.test(name) && parts.length) name = parts.pop();
    return name.replace(/\.(avif|webp|jpe?g|png|gif|svg|mp4|webm|mov)$/i, '').replace(/[._-][A-Za-z0-9_-]{8}$/, '');
  } catch {
    return '';
  }
}

const mediaSrc = (m) => {
  const src = m.currentSrc || m.getAttribute('src') || '';
  if (src && !src.startsWith('data:')) return new URL(src, location.href).href;
  const lazy = m.dataset?.src || (m.getAttribute('srcset') || m.dataset?.srcset || '').split(/\s+/)[0];
  return lazy ? new URL(lazy, location.href).href : '';
};

// Where the click is inside the original image/video, taking object-fit and object-position into account.
function naturalSpot(m, rect, cx, cy, nw, nh) {
  if (!nw || !nh || !rect.width || !rect.height) return null;
  const cs = getComputedStyle(m);
  const fit = cs.objectFit || 'fill';
  const pos = (cs.objectPosition || '50% 50%').split(/\s+/).map((v) =>
    v.endsWith('%') ? parseFloat(v) / 100 : { left: 0, top: 0, right: 1, bottom: 1 }[v] ?? 0.5,
  );
  const sx = rect.width / nw;
  const sy = rect.height / nh;
  const scale = { cover: Math.max(sx, sy), contain: Math.min(sx, sy), none: 1, 'scale-down': Math.min(1, sx, sy) }[fit];
  const dw = nw * (scale ?? sx);
  const dh = nh * (scale ?? sy);
  const ox = (rect.width - dw) * (pos[0] ?? 0.5);
  const oy = (rect.height - dh) * (pos[1] ?? pos[0] ?? 0.5);
  return { fit, nw, nh, imgX: clamp01((cx - rect.left - ox) / dw), imgY: clamp01((cy - rect.top - oy) / dh) };
}

// The picture file's own size. With srcset, naturalWidth is the size in CSS pixels, not the file's: read the width
// descriptor of the candidate the browser picked ("photo-1600.jpg 1600w"), or scale by its density ("2x").
function fileSize(img) {
  let nw = img.naturalWidth;
  let nh = img.naturalHeight;
  const sets = [img.srcset, ...[...(img.closest('picture')?.querySelectorAll('source') || [])].map((s) => s.srcset)].filter(Boolean);
  for (const set of sets) {
    for (const part of set.split(/,\s+/)) {
      const [url, d = '1x'] = part.trim().split(/\s+/);
      let abs = '';
      try {
        abs = new URL(url, location.href).href;
      } catch {}
      if (!url || abs !== img.currentSrc || !nw) continue;
      const v = parseFloat(d);
      if (d.endsWith('w') && v) return { nw: Math.round(v), nh: Math.round((v * nh) / nw) };
      if (d.endsWith('x') && v) return { nw: Math.round(nw * v), nh: Math.round(nh * v) };
    }
  }
  return { nw, nh };
}
// A picture's file size, or a video's own.
const mediaSize = (m) => (m.localName === 'img' ? fileSize(m) : { nw: m.videoWidth, nh: m.videoHeight });

// Which component drew an element and where (React, Vue 3, Svelte dev builds): components.ts, its own file, which
// src/comments.js loads only on a page made with one of them and hands over here. Until then (and on any other page)
// nothing is read.
type Component = { component?: string; source?: string; usedAt?: string };
let componentAt: (el: any) => Component = () => ({});
export const readComponents = (read: typeof componentAt) => {
  componentAt = read;
};

// How the element looks: fill, text colour, size and weight, corners. A colour that a CSS variable on :root
// holds is named by it (the page's own tokens).
function looksOf(el) {
  const cs = getComputedStyle(el);
  const names = new Map();
  // A variable that isn't a colour (a radius, a gap) leaves the probe with its parent's colour, one no page uses:
  // those are skipped, so "--radius-sm" never names a text colour.
  const NONE = 'rgb(1, 2, 3)';
  const wrap = document.createElement('i');
  wrap.style.cssText = `display:none;color:${NONE}`;
  const probe = wrap.appendChild(document.createElement('i'));
  document.body.append(wrap);
  for (const prop of [...getComputedStyle(document.documentElement)].filter((p) => p.startsWith('--')).slice(0, 400)) {
    probe.style.color = '';
    probe.style.color = `var(${prop})`;
    const v = getComputedStyle(probe).color;
    if (v && v !== NONE && !names.has(v)) names.set(v, prop);
  }
  wrap.remove();
  const say = (v) => (names.has(v) ? `${names.get(v)} ${v}` : v);
  const out = [];
  if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor)) out.push(`fill ${say(cs.backgroundColor)}`);
  out.push(`text ${say(cs.color)} ${cs.fontSize}/${cs.fontWeight}`);
  if (parseFloat(cs.borderTopLeftRadius)) out.push(`radius ${cs.borderTopLeftRadius}`);
  return short(out.join(', '), 200);
}

// The style rules that reach the element (the last few, so the ones that win), each with the file and the media query
// it sits under: "bigger on phones" then goes to the right @media, not just the right class.
function rulesOf(el) {
  const out: string[] = [];
  const walk = (rules, file, media) => {
    for (const r of rules) {
      try {
        if (r.selectorText !== undefined) {
          if (!/lab-|data-lab/.test(r.selectorText) && el.matches(r.selectorText)) out.push(`${short(r.selectorText, 60)}${media} (${file})`);
        } else if (r.cssRules && !(r.media && !matchMedia(r.media.mediaText).matches)) walk(r.cssRules, file, r.media ? `${media} @media ${short(r.media.mediaText, 60)}` : media);
      } catch {}
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      const own = sheet.ownerNode as Element | null;
      const file = sheet.href ? sheet.href.replace(/[?#].*$/, '').replace(/^.*\//, '') : own?.getAttribute?.('data-vite-dev-id')?.replace(/^.*\//, '') || 'inline style';
      walk(sheet.cssRules, file, '');
    } catch {} // a stylesheet from another origin can't be read
  }
  return short(out.slice(-4).join('; '), 400);
}

// How big the element is and what is around it, in the words a fix is written in.
function boxOf(el) {
  const cs = getComputedStyle(el);
  const out = [`${Math.round(el.offsetWidth)}×${Math.round(el.offsetHeight)}`];
  const sides = (p) => [0, 1, 2, 3].map((i) => parseFloat(cs[`${p}${['Top', 'Right', 'Bottom', 'Left'][i]}`]) || 0);
  for (const p of ['padding', 'margin']) if (sides(p).some(Boolean)) out.push(`${p} ${sides(p).join(' ')}`);
  out.push(cs.display + (/flex|grid/.test(cs.display) && cs.gap !== 'normal' ? ` gap ${cs.gap}` : ''));
  if (cs.position !== 'static') out.push(cs.position);
  if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth) out.push(`content wider than it (${el.scrollWidth}px)`);
  return short(out.join(', '), 200);
}

// A point on an element turned, scaled or skewed by its own CSS transform, in the element's untransformed box.
function untransform(el, cx, cy) {
  const t = getComputedStyle(el).transform;
  if (!t || t === 'none') return null;
  const m = new DOMMatrix(t);
  if (m.isIdentity) return null;
  const w = el.offsetWidth || el.getBoundingClientRect().width;
  const h = el.offsetHeight || el.getBoundingClientRect().height;
  const [ox, oy] = getComputedStyle(el).transformOrigin.split(' ').map(parseFloat);
  const at = (x, y) => m.transformPoint(new DOMPoint(x - ox, y - oy));
  const corners = [at(0, 0), at(w, 0), at(0, h), at(w, h)];
  const r = el.getBoundingClientRect();
  // Where the transform origin is on screen: the drawn box's top left, minus how far the corners reach.
  const origin = { x: r.left - Math.min(...corners.map((p) => p.x)), y: r.top - Math.min(...corners.map((p) => p.y)) };
  const q = m.inverse().transformPoint(new DOMPoint(cx - origin.x, cy - origin.y));
  return { rect: { left: 0, top: 0, width: w, height: h }, x: q.x + ox, y: q.y + oy };
}

// A picture file's size, given to fill now when it is loaded already (the cache), else once it is.
function whenLoaded(src, fill) {
  const probe = new Image();
  probe.onload = () => fill(probe.naturalWidth, probe.naturalHeight);
  probe.src = src;
  if (probe.complete) fill(probe.naturalWidth, probe.naturalHeight);
}

// A picture inside an SVG (<image>): its file size, and preserveAspectRatio (default: fit inside, centred).
function svgImageSpot(el, anchor, cx, cy) {
  const r = el.getBoundingClientRect();
  const keep = (el.getAttribute('preserveAspectRatio') || 'xMidYMid meet').split(/\s+/);
  const fill = (iw, ih) => {
    if (!iw || !ih || !r.width || !r.height) return;
    let [dw, dh] = [r.width, r.height];
    if (keep[0] !== 'none') {
      const k = (keep[1] === 'slice' ? Math.max : Math.min)(r.width / iw, r.height / ih);
      [dw, dh] = [iw * k, ih * k];
    }
    const align = (v, room) => (v === 'Min' ? 0 : v === 'Max' ? room : room / 2);
    const ox = keep[0] === 'none' ? 0 : align(keep[0].slice(1, 4), r.width - dw);
    const oy = keep[0] === 'none' ? 0 : align(keep[0].slice(5, 8), r.height - dh);
    Object.assign(anchor, { nw: iw, nh: ih, imgX: clamp01((cx - r.left - ox) / dw), imgY: clamp01((cy - r.top - oy) / dh) });
  };
  whenLoaded(anchor.src, fill);
}

// Where the click is inside a CSS background picture: its file size (loaded once, usually from the cache),
// background-size (cover, contain, auto, lengths) and background-position. Fills the anchor when known.
function backgroundSpot(n, url, anchor, cx, cy) {
  const r = n.getBoundingClientRect();
  const cs = getComputedStyle(n);
  // Layers are comma lists (a gradient on top of the photo is common): use the photo's own layer.
  const layers = (v) => v.split(/,(?![^(]*\))/).map((x) => x.trim());
  const at = Math.max(0, layers(cs.backgroundImage).findIndex((l) => l.includes(url)));
  const pick = (v) => {
    const l = layers(v);
    return l[at % l.length];
  };
  const fill = (iw, ih) => {
    if (!iw || !ih || !r.width || !r.height) return;
    const size = pick(cs.backgroundSize);
    let dw = iw;
    let dh = ih;
    if (size === 'cover' || size === 'contain') {
      const k = (size === 'cover' ? Math.max : Math.min)(r.width / iw, r.height / ih);
      dw = iw * k;
      dh = ih * k;
    } else if (size !== 'auto' && size !== 'auto auto') {
      const [w, h = 'auto'] = size.split(/\s+/);
      const len = (v, of) => (v.endsWith('%') ? (parseFloat(v) / 100) * of : parseFloat(v));
      dw = w === 'auto' ? NaN : len(w, r.width);
      dh = h === 'auto' ? NaN : len(h, r.height);
      if (Number.isNaN(dw) && Number.isNaN(dh)) [dw, dh] = [iw, ih];
      else if (Number.isNaN(dw)) dw = (dh * iw) / ih;
      else if (Number.isNaN(dh)) dh = (dw * ih) / iw;
    }
    const [px = '50%', py = '50%'] = pick(cs.backgroundPosition).split(/\s+/);
    const off = (v, room) => (v.endsWith('%') ? (parseFloat(v) / 100) * room : parseFloat(v) || 0);
    const ox = off(px, r.width - dw);
    const oy = off(py, r.height - dh);
    Object.assign(anchor, { nw: iw, nh: ih, fit: `background ${size}`, imgX: clamp01((cx - r.left - ox) / dw), imgY: clamp01((cy - r.top - oy) / dh) });
  };
  whenLoaded(url, fill);
}

// A click on empty space: the blocks just above and below it inside the element, by heading or first words.
function between(target, cy) {
  const kids = [...target.children].filter((k) => k !== host && k.getBoundingClientRect().height > 0);
  let above = null;
  let below = null;
  for (const k of kids) {
    const kr = k.getBoundingClientRect();
    if (kr.bottom <= cy) above = k;
    else if (kr.top >= cy && !below) below = k;
    else if (kr.top < cy && kr.bottom > cy) return null; // inside a block, not between two
  }
  const say = (k) => (k ? short(`${openingTag(k)} "${blockWords(k)}"`, 160) : undefined);
  return above || below ? { above: say(above), below: say(below) } : null;
}
// What a block is called there: its heading, else its first words.
const blockWords = (k) => short((k.matches('h1, h2, h3, h4, h5, h6') ? k : k.querySelector('h1, h2, h3, h4, h5, h6') || k).textContent, 60);
// The gaps of a box that have a block a pin named next to them, top to bottom (both: it has both of them).
function gapsOf(anchor, node, rect) {
  const kids = [...node.children].filter((k) => k !== host && k.getBoundingClientRect().height > 0);
  const is = (k, said) => (said ? k && sameKind(k, said) && blockWords(k).startsWith((said.split('> "')[1] || '').replace(/"$/, '')) : !k);
  const out: { lo: number; hi: number; both: boolean }[] = [];
  for (let i = 0; i <= kids.length; i++) {
    const [above, below] = [is(kids[i - 1], anchor.gapAbove), is(kids[i], anchor.gapBelow)];
    if (!above && !below) continue;
    // Past the last block (its neighbour above is gone, none below): the box's end, not a block that isn't there.
    const lo = above ? (kids[i - 1]?.getBoundingClientRect().bottom ?? rect.top) : (kids[i]?.getBoundingClientRect().top ?? rect.bottom) - 16;
    const hi = below ? (kids[i]?.getBoundingClientRect().top ?? rect.bottom) : lo + 16;
    out.push({ lo, hi: Math.max(lo, hi), both: above && below });
  }
  return out;
}
// A pin in the space between two blocks (gapAbove / gapBelow name them; none: the box's own top or end) stays between
// them: where it was put while that is still between them, else the nearest point that is. Among look-alikes (gapN:
// its gap was the nth of gapOf such gaps) the nth again while there are as many, gapDy px below the block above it: its
// share of the box drifts when the box grows above it, and pointed at the gap before. Else the pair nearest to where it
// was put; next to the one that is left when the other is gone; null when both are.
function gapTop(anchor, node, rect) {
  const gaps = gapsOf(anchor, node, rect);
  const both = gaps.filter((g) => g.both);
  const g = anchor.gapN && both.length === anchor.gapOf ? both[anchor.gapN - 1] : null;
  if (g) return Math.min(Math.max(g.lo + (anchor.gapDy || 0), g.lo), g.hi);
  const put = rect.top + anchor.y * rect.height;
  let best = null;
  let near = Infinity;
  for (const { lo, hi, both } of gaps) {
    const top = Math.min(Math.max(put, lo), hi);
    const far = Math.abs(top - put) + (both ? 0 : 1e6); // both neighbours beat one
    if (far < near) [best, near] = [top, far];
  }
  return best;
}

// Light or dark where the pin is: the first background colour behind it that isn't transparent.
function schemeAt(target) {
  for (let n = target; n; n = n.parentElement) {
    const m = getComputedStyle(n).backgroundColor.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
    if (!m || (m[4] !== undefined && parseFloat(m[4]) < 0.5)) continue;
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    const hex = '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    return { scheme: 0.2126 * r + 0.7152 * g + 0.0722 * b < 128 ? 'dark' : 'light', background: hex };
  }
  return { scheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' };
}

// The word under the click plus ~40 characters either side, so an agent can grep the source.
function quoteAt(cx, cy, shadowRoots = []) {
  let node = null;
  let offset = 0;
  if (document.caretPositionFromPoint) {
    // Open shadow roots under the click are passed in, so text inside a web component is found too.
    const p = shadowRoots.length ? document.caretPositionFromPoint(cx, cy, { shadowRoots }) : document.caretPositionFromPoint(cx, cy);
    if (p) {
      node = p.offsetNode;
      offset = p.offset;
    }
  } else if (document.caretRangeFromPoint) {
    const r = document.caretRangeFromPoint(cx, cy);
    if (r) {
      node = r.startContainer;
      offset = r.startOffset;
    }
  }
  if (!node || node.nodeType !== 3 || !node.data.trim()) return null;
  // Only when the click is really on the text, not in empty space next to it.
  const range = document.createRange();
  range.selectNodeContents(node);
  const hit = [...range.getClientRects()].some((r) => cx >= r.left - 4 && cx <= r.right + 4 && cy >= r.top - 4 && cy <= r.bottom + 4);
  if (!hit) return null;
  const text = node.data;
  let a = offset;
  let b = offset;
  // Chinese, Japanese, Korean and Thai don't put spaces between words: ask the browser where the word is.
  const seg = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/.test(text) && typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter(node.parentElement?.closest('[lang]')?.lang || undefined, { granularity: 'word' })
    : null;
  if (seg) {
    for (const w of seg.segment(text)) {
      if (offset >= w.index && offset <= w.index + w.segment.length && w.segment.trim()) {
        a = w.index;
        b = w.index + w.segment.length;
        if (offset < b) break;
      }
    }
  } else {
    while (a > 0 && /\S/.test(text[a - 1])) a--;
    while (b < text.length && /\S/.test(text[b])) b++;
  }
  const block = node.parentElement?.closest('p, li, h1, h2, h3, h4, h5, h6, td, th, figcaption, blockquote, a, button, label, span, div') || node.parentElement;
  const full = block?.textContent || text;
  const before = full.slice(0, full.indexOf(text) + a);
  const after = full.slice(full.indexOf(text) + b);
  const squash = (v) => v.replace(/\s+/g, ' ');
  const quote: Quote = {
    exact: short(text.slice(a, b), 80),
    prefix: cut(squash(before.slice(-80)).replace(/^\s+/, ''), -40),
    suffix: cut(squash(after.slice(0, 80)).replace(/\s+$/, ''), 40),
  };
  // Code (or any preformatted text): the whole line, its number in the block, and the block's label
  // (a figcaption, data-file, title or aria-label nearby), so an agent can open the file at that line.
  const pre = node.parentElement?.closest('pre, [data-file]') ||
    (getComputedStyle(node.parentElement).whiteSpace.startsWith('pre') ? node.parentElement : null);
  // A table of code with its own line numbers (one row per line) counts as a block too.
  const codeTable = !pre && node.parentElement?.closest('table[data-file], table[class*="code" i]');
  if (pre || codeTable) {
    const box = pre || codeTable;
    const r = document.createRange();
    r.setStart(box, 0);
    r.setEnd(node, offset);
    let upto = r.toString();
    let all = box.textContent;
    // Lines drawn as elements (a <br> or a row per line, no newline characters): count those instead.
    const breaks = [...box.querySelectorAll('br, tr')];
    // A code table counts its rows, whatever line breaks its markup has.
    if ((box.localName === 'table' || !all.includes('\n')) && breaks.length) {
      const brs = [...box.querySelectorAll('br')];
      const ends = brs.length ? brs : [...box.querySelectorAll('tr')].slice(0, -1);
      const before = ends.filter((e) => e.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING && !e.contains(node)).length;
      const lineRange = document.createRange();
      if (before) lineRange.setStartAfter(ends[before - 1]);
      else lineRange.setStart(box, 0);
      if (ends[before]) lineRange.setEndBefore(ends[before]);
      else lineRange.setEnd(box, box.childNodes.length);
      // Rows are the lines themselves; with <br> a line is what lies between two of them.
      const row = brs.length ? null : node.parentElement?.closest('tr');
      quote.line = short((row ? row.textContent : lineRange.toString()).trim(), 200);
      quote.lineNo = before + 1;
      quote.lines = ends.length + (brs.length ? 0 : 1);
    } else {
      const from = upto.lastIndexOf('\n') + 1;
      const to = all.indexOf('\n', upto.length);
      quote.line = short(all.slice(from, to < 0 ? undefined : to).trim(), 200);
      quote.lineNo = upto.split('\n').length;
      quote.lines = all.replace(/\n$/, '').split('\n').length;
    }
    // The page's own line number, when it shows one (a number cell, or data-line on the row or cell).
    const row = node.parentElement?.closest('tr, [data-line], [data-line-number]');
    if (row) {
      const cell = row.matches('[data-line], [data-line-number]') ? row : row.querySelector('[data-line], [data-line-number]');
      const n = cell?.getAttribute('data-line') || cell?.getAttribute('data-line-number') || [...row.children].map((c) => c.textContent.trim()).find((t) => /^\d+$/.test(t));
      if (n && /^\d+$/.test(n)) quote.pageLineNo = Number(n);
    }
    // The block's label: data-file, a caption, or a title bar next to the block (Docusaurus, Expressive Code).
    let label = box.closest('[data-file]')?.getAttribute('data-file') || box.getAttribute('title') || box.getAttribute('aria-label') || '';
    for (let el = box.parentElement, i = 0; !label.trim() && el && el !== document.body && i < 3; el = el.parentElement, i++) {
      label = el.querySelector(':scope > figcaption, :scope > [class*="title" i]')?.textContent || '';
    }
    if (label.trim()) quote.label = short(label.trim(), 120);
  }
  return quote;
}

// The state the person saw the control in (#433): the element and the few around it that are open, picked, pressed, ticked,
// current or off, and the open dialog it is in. Never what a field holds.
const FLAGS = [['expanded', 'open', 'closed'], ['selected', 'selected'], ['pressed', 'pressed', 'not pressed'], ['checked', 'checked', 'not checked'], ['current', 'current']];
function stateOf(el) {
  const out = [];
  for (let e = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) {
    const says = FLAGS.map(([a, yes, no]) => {
      const v = e.getAttribute(`aria-${a}`) ?? (a === 'checked' && /^(checkbox|radio)$/.test(e.type) ? `${e.checked}` : null);
      return v === 'false' ? no : v === 'mixed' ? `partly ${yes}` : v != null ? yes : '';
    });
    if (e.localName === 'details') says.push(e.open ? 'open' : 'closed');
    if (e.matches(':disabled, [aria-disabled="true"]')) says.push('disabled');
    const on = says.filter(Boolean);
    if (on.length) out.push(`${e.getAttribute('role') || e.localName} "${short(e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.textContent, 30)}" ${on.join(', ')}`);
  }
  const dialog = el.closest('dialog[open], [role="dialog"], [role="alertdialog"]');
  if (dialog) out.push(`inside open dialog "${short(dialog.getAttribute('aria-label') || dialog.querySelector('h1, h2, h3, [id]')?.textContent, 40)}"`);
  return short(out.join('; '), 200);
}

// Dialogs, sheets, popovers and menus: a pin in one waits while it is closed (portal dialogs leave the page when they
// close, and a closed one read as deleted: the agent was told to re-pin, Leo 28 Nov), and is looked for only in its own.
// (not a board's view: the board hides the page's pins itself, at once both ways; boardhidepins)
const DLG = 'dialog, [role="dialog"]:not([data-lab-board-view]), [role="alertdialog"], [role="menu"], [role="listbox"], [popover]';
const dlgOf = (n: Element): Element | null => n.closest(DLG);
// Read once per read of the page (it changes: read again), not once per pin: a live page redraws its pins often.
// One closing (Base UI's data-closed while it fades) is closed: its pins go as it starts to fade,
// not after (Leo, 28 Nov: "when modal disappears hiding pins are laggy", ~280 ms on Cooking's Create alert).
// (dlgsIn reads them now: pins.ts asks on each change of the page, as nothing read() watches says a popover or a hidden menu opened.)
const dlgsIn = () => [...document.querySelectorAll(DLG)].filter((d) => !host.contains(d) && !d.hasAttribute('data-closed') && d.checkVisibility?.() !== false && d.getClientRects().length > 0);
const openDlgs = () => (read().dlgs ||= dlgsIn());
type Op = { n: Element; opener: string; openerText: string; via?: string; viaText?: string };
const openers = new WeakMap<Element, Op>();
let last: Op | undefined;
const dlgName = (d: Element) => (read().names ||= new Map()).get(d) ?? read().names!.set(d, nameOfDlg(d)).get(d)!;
const nameOfDlg = (d: Element) => short(d.getAttribute('aria-label') || (d.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || '').join(' ') || d.querySelector('h1, h2, h3, h4, [class*="title" i]')?.textContent || firstWords(d), 60);
const firstWords = (d: Element) => {
  const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t; t = w.nextNode()) if (/\p{L}{2}/u.test((t as Text).data)) return (t as Text).data;
  return '';
};
// The button that opened it: the one that says it controls it, else the one pressed just before it showed.
const openerOf = (d: Element): Op | undefined => {
  const o = d.id && document.querySelector(`[aria-controls~="${CSS.escape(d.id)}"]`);
  return o && !dlgOf(o) && !host.contains(o) ? { n: o, opener: selectorFor(o), openerText: openerWords(o) } : openers.get(d);
};
// The dialog a pin was made in (a pin from before 28 Nov says it in its state): its name, '' for one without; undefined: none.
const dialogOf = (a): string | undefined => a.dialog ?? /inside open dialog "([^"]*)"/.exec(a.state || '')?.[1]?.replace(/…$/, '');
// Is this the pin's dialog? Its name, or opened by its button, or half its other words still in it (its title reworded).
// Opened by the pin's button: the one clicked just before it showed, or the one that says it controls it.
const openedBy = (a, d: Element) => {
  const op = a.opener && openerNow(a);
  return Boolean(op && (op === openers.get(d)?.n || (d.id && (op.getAttribute('aria-controls') || '').split(/\s+/).includes(d.id))));
};
const mineDlg = (a, d: Element) => {
  const name = dialogOf(a)!;
  // (A dialog that says nothing besides the pin's own words can't be told from another: its name is those words.)
  if (!a.dlgText || (name && alike(dlgName(d), name) >= 0.8)) return true;
  if (openedBy(a, d)) return true;
  const want = tokensOf(a.dlgText);
  const have = new Set(tokensOf(spaced(d)));
  return want.length > 0 && want.filter((t) => have.has(t)).length * 2 >= want.length;
};
// A box's words with a space between each piece (textContent runs "Rename" and "Duplicate" together), but those in `but`.
const spaced = (d: Element, but?: Element) => {
  const out: string[] = [];
  const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  for (let t = w.nextNode(); t && out.length < 400; t = w.nextNode()) if (!but?.contains(t)) out.push((t as Text).data);
  return short(out.join(' '), 1000);
};
/** Where an element is beyond its page: the dialog it is in and the view of the address: pins.ts (its own file, loaded as
 *  soon as comments are on), through usePlace. (Moved there, 28 Nov: the page script's size.) */
let placer: ((n: Element) => Partial<Anchor>) | null = null;
const usePlace = (f: (n: Element) => Partial<Anchor>) => void (placer = f);
const placeIn = (n: Element): Partial<Anchor> => placer?.(n) || {};
// The address as a pin keeps it: the path, ?query and a #route (not a #heading the page has, which only scrolls).
const viewNow = () => {
  const h = location.hash.length > 1 && !document.getElementById(decodeURIComponent(location.hash.slice(1))) ? location.hash : '';
  return route(location.pathname) + location.search + h;
};
const openerWords = (n: Element) => short(words(n), 60); // (anchorAt's own `words` is a flag)
// How a pin's view differs from the address now, as a short label ('' when it is this view): another path or #route, or a
// ?param both have with another value (tab=billing, mint=…). A param only one of them has is state an app adds or drops
// (Cooking's trade page writes interval=, orderSide=, coin= after it loads): it does not make another view, but `any`: a pin
// not found while the address has one it had not (?tab=billing, the pin made on the default tab with none) waits on its own.
// The app's own state (keys: params it changes with replaceState, pins.ts) is never a view.
const keys = new Set<string>();
const viewApart = (view: string, any?: boolean) => {
  const was = new URL(view, location.href), now = new URL(viewNow(), location.href);
  for (const k of keys) {
    was.searchParams.delete(k);
    now.searchParams.delete(k);
  }
  if (was.pathname !== now.pathname) return was.pathname + was.search;
  const q = [...was.searchParams].filter(([k, v]) => (any || now.searchParams.has(k)) && now.searchParams.get(k) !== v).map(([k, v]) => `${k}=${short(v, 14)}`);
  return (q.length ? '?' + q.join('&') : '') + (was.hash !== now.hash ? was.hash || (q.length ? '' : was.pathname) : '') || (any && [...now.searchParams.keys()].some((k) => !was.searchParams.has(k)) ? was.pathname + was.search : ''); // (a #route: viewNow keeps no #heading)
};
const openerNow = (a) => {
  const at = query(a.opener);
  const says = (n: Element | null) => n && !host.contains(n) && openerWords(n) === (a.openerText || '');
  // One that is shown first: a phone layout hides the computer's button and has its own (a click on a hidden one opens nothing).
  const all = [at, ...(read().btns ||= [...document.querySelectorAll('button, a, summary, [role="button"], [aria-haspopup]')])].filter(says) as Element[]; // (the page's buttons once a read)
  return all.find((n) => n.getClientRects().length) || all[0] || null; // (one not shown: pins.ts reach looks wider)
};
/** Where a pin not on the page now waits: its dialog is closed (and the button that opens it is still there), or it was
 *  made on another view. Null: it is not waiting, so it is lost (its dialog is open without it: deleted, Leo's rule). */
// A pin made on a phone seen on a computer, or the other way round: the page is laid out another way (Cooking's phone and
// computer pages are two different trees), so a guess there is a wrong spot; it waits under "made on a phone" instead.
const PHONE = 640;
const otherLayout = (a, at = [PHONE]) => a.width > 0 && at.some((w) => (a.width < w) !== (innerWidth < w));
// The same thing on the page's other layout (a phone's pin on a computer): pins.ts finds it (useAcross), once loaded.
let across: ((a) => Element | null) | null = null;
const useAcross = (f: (a) => Element | null) => void ((across = f), (misses = new WeakMap()), (seen = null)); // (a miss before it came is looked again, on a page that does not change too)
function waitFor(a): Wait | null {
  const name = dialogOf(a);
  const view = a.view || route(location.pathname), away = (a.view || location.search) && viewApart(view, true);
  if (away) return { label: `on ${away}`, view };
  // Lost only when its own dialog is open without it: the same name (or no name, an old pin), and half its other words.
  // A look-alike open, or its button not on the page (a phone layout hides it, the app is in another state): it waits.
  // Made on the other layout and not found there: it waits under that (never lost: that layout may simply not show it).
  const open = name !== undefined && openDlgs().some((d) => (!name || alike(dlgName(d), name) >= 0.8 || openedBy(a, d)) && mineDlg(a, d));
  // (Not found across Tailwind's md breakpoint too: an app's phone tree may go up to 768 px.) A dialog of the other layout
  // whose button this one has not (the phone's More sheet): said so, or the card asks where its pin is (Leo, 28 Nov).
  const lay = otherLayout(a, [PHONE, 768]) ? `made on a ${a.width < innerWidth ? 'phone' : 'computer'}` : '';
  if (name !== undefined && !open) return { label: `in ${short(name || a.openerText || 'a dialog', 28)}${lay && ' · ' + lay}`, dialog: name };
  return lay ? { label: lay } : null;
}
/** What the pins panel (pins.ts, its own file) needs to open a pin's dialog or view, and to close a dialog in the way. */
export const dlgKit = () => ({ useAcross, usePlace, findTarget, keys, covering: openDlgs().length, openDlgs, dlgsIn, dlgOf, openerOf, spaced, viewNow, route, DLG, short, reread: () => void (seen = null), dialogOf, dlgName, mineDlg, openerNow, waitFor, words, inSection, alike });

export function openingTag(node) {
  const attrs = [...node.attributes]
    .filter((a) => /^(id|class|alt|role|aria-label|href|data-(?!lab-(?!action))[\w-]+)$/.test(a.name))
    .map((a) => [a.name, a.name === 'class' ? a.value.split(/\s+/).filter((c) => c && !generated(c)).join(' ') : a.name === 'id' && generated(a.value) ? '' : a.value])
    .filter(([n, v]) => v || !/^(id|class)$/.test(n))
    .map(([n, v]) => `${n}="${short(v, 60)}"`);
  return cut(`<${node.localName}${attrs.length ? ` ${attrs.join(' ')}` : ''}>`, 200);
}
// Is this element the kind a pin was put on? Same tag and id, and at least one of its classes still there: pages
// add and drop state classes (offscreen, is-active, open), and an exact match of the tag moved those pins away.
function sameKind(node, tag) {
  if (!tag) return true;
  const want = /^<([\w-]+)/.exec(tag)?.[1];
  if (node.localName !== want) return false;
  // Made-up ids and classes don't count (a pin saved before they were left out of the tag still has them).
  const ownId = (v) => (generated(v) ? '' : v || '');
  const id = / id="([^"]*)"/.exec(tag)?.[1];
  if (ownId(id) !== ownId(short(node.id || '', 60))) return false;
  const classes = (/ class="([^"]*)"/.exec(tag)?.[1] || '').split(/\s+/).filter((c) => c && c !== '…' && !c.endsWith('…') && !generated(c));
  return !classes.length || classes.some((c) => node.classList.contains(c));
}

// words: the point is on the word under it (kind text, its quote: the words a Shift-drag quotes). A click or an area is
// only a point, never a quote, so nothing is highlighted (Leo 18 Nov: "pin pointing on word highlighting word").
// onto: the element the caller knows is there (selected words' own). Chrome now and then finds nothing but <html>
// under a point for the moment after a double-click selects a word, and the pin went on <body>, its words not found.
// later: the element's looks (its colours, named by the page's variables) are left for send to read (lookedUp): reading them
// takes ~30 ms on a phone, inside the hold that shows the new comment's box (iOS 27 simulator, 27 Nov).
export function anchorAt(clickX, clickY, words = false, onto = null, later = false) {
  let [clientX, clientY] = [clickX, clickY];
  const board = (window as unknown as { __labBoard?: { anchor?: (x: number, y: number, page?: boolean) => Anchor; contains?: (x: number, y: number) => boolean } }).__labBoard;
  if (board?.anchor && (!board.contains || board.contains(clientX, clientY))) return board.anchor(clientX, clientY, true); // on a board (its page, or a page's board view): the board says what is there, and on a page's frame what it is on in the page
  let stack = document.elementsFromPoint(clientX, clientY).filter((n) => n !== host && n !== document.documentElement);
  // ...and when the point is on something else (scrolled away, under the bar), the element the caller names wins.
  if (onto && !(stack[0] && (stack[0] === onto || onto.contains(stack[0])))) stack = [onto];
  // A click in the empty margin beside the content (a centred column's left or right): on the content level with it,
  // that many px out, so it follows that line when the page changes or the window is resized.
  let aside = 0;
  if (!onto && (!stack[0] || stack[0] === document.body)) {
    const side = sideOf(clientX, clientY);
    if (side) [aside, clientX, stack] = [clientX - side.x, side.x, side.stack];
  }
  // Inside open web components: follow the click into each shadow root.
  const shadowRoots = [];
  let shadowHost = null;
  for (let top = stack[0]; top?.shadowRoot && !host.contains(top) && shadowRoots.length < 5; top = stack[0]) {
    shadowHost ||= top;
    shadowRoots.push(top.shadowRoot);
    const inner = top.shadowRoot.elementsFromPoint(clientX, clientY).filter((n) => n !== top);
    if (!inner.length) break;
    stack = [...inner, ...stack];
  }
  // data-comment-target: a click anywhere inside snaps to that element (same attribute as Claude artifacts).
  const target = stack[0]?.closest('[data-comment-target]') || stack[0] || document.body;
  const rect = target.getBoundingClientRect();
  const anchor: Anchor = {
    selector: selectorFor(target),
    x: rect.width ? (clientX - rect.left) / rect.width : 0,
    y: rect.height ? (clientY - rect.top) / rect.height : 0,
    docX: (clickX + scrollX) / docWidth(),
    docY: clientY + scrollY,
    width: innerWidth,
    height: innerHeight,
    dpr: Math.round((devicePixelRatio || 1) * 100) / 100,
    element: openingTag(target),
    eh: Math.round(rect.height), // its height then: a pin on a big container can tell if the page grew under it
  };
  const own = short(target.textContent, 200);
  if (own && target !== document.body && (target.textContent || '').length < 400) anchor.text = short(own, 80);
  Object.assign(anchor, around(target));
  if (shadowHost) anchor.shadow = openingTag(shadowHost);
  for (const [k, v] of Object.entries(componentAt(target))) if (v) anchor[k] = short(v, 200);
  if (target !== document.body) {
    if (!later) anchor.looks = looksOf(target);
    anchor.rules = rulesOf(target);
    anchor.box = boxOf(target);
    if (!anchor.source && astroSource(target)) anchor.source = short(astroSource(target), 200);
  }
  // A <select>: which option is chosen (its text is every option in a row).
  const select = target.closest?.('select');
  if (select && select.selectedIndex >= 0) {
    anchor.chosen = short(`${select.selectedIndex + 1} of ${select.options.length}: "${select.options[select.selectedIndex].text}"`, 120);
  }
  const state = stateOf(target);
  if (state) anchor.state = state;
  Object.assign(anchor, placeIn(target));
  // Text that CSS adds with ::before / ::after content (a badge, a label): it isn't in the HTML.
  for (const el of [target, target.parentElement]) {
    if (!el || el === document.body) continue;
    for (const which of ['::before', '::after']) {
      const c = getComputedStyle(el, which).content;
      const m = c && c.match(/^"(.+)"$/);
      if (m && m[1].trim()) {
        anchor.cssText = short(`"${m[1]}" from ${which} of ${openingTag(el)}`, 160);
        break;
      }
    }
    if (anchor.cssText) break;
  }
  const build = document.querySelector<HTMLMetaElement>('meta[name="lab-build"]')?.content;
  if (build) anchor.build = short(build, 40);

  // What the pin sits on: media first (even under a transparent overlay), then text, then a background image.
  const media = stack.slice(0, 5).find((n) => /^(img|video|canvas|svg|image)$/.test(n.localName) && !host.contains(n));
  if (media?.localName === 'image' && media.namespaceURI === 'http://www.w3.org/2000/svg') {
    // A picture placed inside an SVG with <image href>: a picture file, not a drawing.
    anchor.kind = 'image';
    anchor.src = new URL(media.getAttribute('href') || media.getAttribute('xlink:href') || '', location.href).href;
    anchor.file = fileHint(anchor.src);
    svgImageSpot(media, anchor, clientX, clientY);
  } else if (media) {
    const r = media.getBoundingClientRect();
    anchor.kind = media.localName === 'img' ? 'image' : media.localName;
    if (media.localName === 'img' || media.localName === 'video') {
      const img = media as HTMLImageElement, video = media as HTMLVideoElement; // the same element, by kind
      anchor.src = mediaSrc(media);
      anchor.file = fileHint(anchor.src);
      if (img.alt) anchor.alt = short(img.alt, 120);
      // Turned or skewed by a CSS transform: undo it, so the spot is measured on the picture itself.
      const local = untransform(media, clientX, clientY);
      const [box, px, py] = local ? [local.rect, local.x, local.y] : [r, clientX, clientY];
      const { nw, nh } = mediaSize(media);
      const spot = naturalSpot(media, box, px, py, nw, nh);
      if (spot) Object.assign(anchor, spot);
      if (local) anchor.transform = short(getComputedStyle(media).transform, 80);
      // An animated picture (GIF, WebP, APNG): how long it had been showing, to find the frame.
      if (media.localName === 'img' && /\.(gif|webp|apng)(\?|#|$)/i.test(img.currentSrc || img.src)) {
        const entry = performance.getEntriesByName(img.currentSrc || img.src)[0] as PerformanceResourceTiming | undefined;
        const since = entry ? (performance.now() - entry.responseEnd) / 1000 : performance.now() / 1000;
        anchor.shownFor = Math.round(since * 10) / 10;
      }
      if (media.localName === 'video') {
        anchor.time = Math.round(video.currentTime * 10) / 10;
        if (Number.isFinite(video.duration)) anchor.duration = Math.round(video.duration * 10) / 10;
        if (!anchor.file && video.poster) anchor.file = fileHint(video.poster);
      }
    } else {
      // canvas / svg animation: when it was, and where inside it.
      anchor.time = Math.round(performance.now() / 100) / 10;
      anchor.imgX = clamp01((clientX - r.left) / (r.width || 1));
      anchor.imgY = clamp01((clientY - r.top) / (r.height || 1));
      anchor.nw = Math.round(r.width);
      anchor.nh = Math.round(r.height);
    }
  } else {
    // Code keeps its quote on a plain click: the line and its number are what an agent opens the file at.
    const inCode = target.closest('pre, [data-file], table[class*="code" i]') || getComputedStyle(target).whiteSpace.startsWith('pre');
    const quote = (words || inCode) && !aside ? quoteAt(clientX, clientY, shadowRoots) : null; // beside the content there are no words under the click
    if (quote) {
      anchor.kind = 'text';
      anchor.quote = quote;
    } else {
      for (let n = target, i = 0; n && n !== document.documentElement && i < 4; n = n.parentElement, i++) {
        const bg = getComputedStyle(n).backgroundImage.match(/url\(["']?(.+?)["']?\)/);
        if (bg) {
          anchor.kind = 'background';
          anchor.src = new URL(bg[1], location.href).href;
          anchor.file = fileHint(anchor.src);
          backgroundSpot(n, anchor.src, anchor, clientX, clientY);
          break;
        }
      }
      anchor.kind ||= 'element';
      if (anchor.kind === 'element') {
        const gap = between(target, clientY);
        if (gap) {
          Object.assign(anchor, { gapAbove: gap.above, gapBelow: gap.below });
          // Between look-alikes (cards with no words of their own): which of those gaps it is, counted from the top.
          const both = gapsOf(anchor, target, rect).filter((g) => g.both);
          const n = both.findIndex((g) => clientY >= g.lo && clientY <= g.hi);
          if (both.length > 1 && n >= 0) Object.assign(anchor, { gapN: n + 1, gapOf: both.length, gapDy: Math.round(clientY - both[n].lo) });
        }
        const w = !aside ? quoteAt(clientX, clientY, shadowRoots) : null;
        if (w) anchor.word = { exact: w.exact, prefix: w.prefix, suffix: w.suffix };
      }
    }
  }
  Object.assign(anchor, schemeAt(target));
  if (target !== document.body) anchor.fp = fingerprint(target);
  if (aside) anchor.sx = Math.round(aside);
  return anchor;
}

// The content a click in the page's side margin is level with: the nearest box of the page (a child of body) whose top
// and bottom hold the click's height and that the click is beside, and what stands at its edge there (past its padding),
// as a block (not a word of it). Null when none is (the click is above or below the page's content).
function sideOf(x: number, y: number): { x: number; stack: Element[] } | null {
  let best: { d: number; r: DOMRect; c: Element; left: boolean } | null = null;
  for (const c of document.body.children) {
    if (c === host || host.contains(c)) continue;
    const r = c.getBoundingClientRect();
    const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
    if (d && r.width && r.height && y >= r.top && y <= r.bottom && (!best || d < best.d)) best = { d, r, c, left: x < r.left };
  }
  if (!best) return null;
  const pad = parseFloat(getComputedStyle(best.c)[best.left ? 'paddingLeft' : 'paddingRight']) || 0;
  const px = best.left ? best.r.left + pad + 1 : best.r.right - pad - 1;
  const stack = document.elementsFromPoint(px, y).filter((n) => n !== host && n !== document.documentElement);
  if (!best.c.contains(stack[0])) return null;
  // Not on a word of the line (an inline element, a link or a bold word): on the block holding it.
  while (stack.length > 1 && stack[0] !== best.c && getComputedStyle(stack[0]).display === 'inline' && !/^(img|video|canvas|svg|image|iframe)$/.test(stack[0].localName)) stack.shift();
  return { x: px, stack };
}

// What a pin keeps of the page around its element: the box with an id or data-lab it sits in, the heading above it, and
// the nearest element with an id (its block).
function around(target: Element): Pick<Anchor, 'inside' | 'section' | 'block'> {
  const out: Pick<Anchor, 'inside' | 'section' | 'block'> = {};
  const inside = target.parentElement?.closest<HTMLElement>('[id], [data-lab]');
  if (inside) out.inside = inside.dataset.lab ? `[data-lab="${inside.dataset.lab}"]` : `#${inside.id}`;
  const section = sectionIn(target);
  if (section) out.section = section;
  for (let b: Element | null = target; b && b !== document.body && b !== document.documentElement; b = b.parentElement) {
    if (b.id) {
      out.block = b.id;
      break;
    }
  }
  return out;
}

// An agent's pin (labit pin) is made from a selector alone. Drawn in a browser and found, it learns what a person's pin
// carries (the element's tag, its words, its heading and box), so it is found again after the agent edits the page.
// Null when its element is not found.
export function fillAt(anchor) {
  const node = findTarget(anchor);
  if (!node) return null;
  const out: Partial<Anchor> = { ...placeOf(node, anchor), element: openingTag(node), ...around(node), fp: fingerprint(node), ...placeIn(node) };
  if (node !== document.body && (node.textContent || '').length < 400 && !anchor.quote) out.text = short(node.textContent, 80);
  return out;
}

// The heading of the section an element sits in: the nearest heading before it or before a box around it (a heading
// rules the blocks that follow it in its parent, not whatever comes after it in the page).
const lead = (e: Element | null): string => {
  const m = read().lead;
  if (e && !m.has(e)) m.set(e, e.matches('h1, h2, h3, h4, h5, h6') ? short(e.textContent, 100) : lead(e.previousElementSibling));
  return (e && m.get(e)) || '';
};
function sectionIn(n: Element) {
  for (let e: Element | null = n; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    const s = lead(e.previousElementSibling);
    if (s) return s;
  }
  return '';
}
// Is the element in the section a pin saved? Pins made before sections were read by scope saved the last h1–h3 before it.
// The headings and their words are read once a pass, and the last one before it found by halves (each candidate walked them
// all: 26-30% of placing pins; reword/move/delete of 200 pins 30% sooner).
const inSection = (n: Element, section: string) => {
  const r = read();
  const heads = (r.heads ||= [...document.querySelectorAll('h1, h2, h3')]);
  const words = (r.headWords ||= heads.map((h) => short(h.textContent, 100)));
  let [lo, hi] = [0, heads.length];
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (heads[m].compareDocumentPosition(n) & 4) lo = m + 1;
    else hi = m;
  }
  return sectionIn(n) === section || (lo ? words[lo - 1] : '') === section;
};

// What proves an element is the one a pin was put on. Saved with the pin: a hash of its words (h) and their first 80
// letters (t), how many elements of its tag said exactly the same (u) and which of them it was (k), and its company: what
// the box around it says besides it, as a hash (x) read l boxes up, and which it was among the look-alikes in that
// company (o: its place and their number). What stands beside it (b: the first words of the element before and after it),
// and whether that tells identical twins apart (a); r: what the look-alikes around it say, s: how many say nearly the same;
// w: which it was among those look-alikes in its own section, and their number there (when its section has fewer).
type Fp = { h: string; t: string; u: number; k: number; x: string; l: number; o: [number, number]; b?: string; a?: 1; r?: string[]; s?: number; w?: [number, number] };
/** What was found for a pin: the element (null: lost), whether it is proven (sure), or a guess of look-alikes (alike). */
type Proof = { node: Element | null; sure?: boolean; alike?: boolean };
// One read of the page, shared by every pin until the page changes (a MutationObserver says so; takeRecords makes it
// true at once too, in the same task): each element's words, the elements by tag and by words, and each pin's proof.
type Read = { words: Map<Element, string>; tags: Map<string, Element[]>; said: Map<string, Map<string, Element[]>>; got: WeakMap<object, Proof>; lead: Map<Element, string>; nth: WeakMap<Element, number>; heads?: Element[]; headWords?: string[]; roots?: ShadowRoot[]; dlgs?: Element[]; names?: Map<Element, string>; btns?: Element[] };
let seen: Read | null = null;
let watch: MutationObserver | null = null;
// What names an element that has no words (a field, an icon button, a picture: with its file's name).
const NAMING = ['alt', 'aria-label', 'placeholder', 'name', 'title', 'for', 'href', 'type'];
const WATCH: MutationObserverInit = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...NAMING, 'data-closed'] }; // (a dialog starting to close: its pins go at once)
// The widget's own stylesheets in the page's head (data-lab-own: the held pins' rules, the page style, the pointer) say
// nothing about the page's words: their changes keep what was read. The held pins' sheet is written as pins are drawn, and
// each write threw the whole read away (every pin's words and proof read again: ~20 ms a drawing on a phone, 27 Nov).
const ownNode = (n: Node | null) => (n instanceof Element ? n : n?.parentElement)?.hasAttribute('data-lab-own') === true;
// Where it changed is kept too (marks): a pin whose element is outside every part changed since it was proven keeps it
// (proof). Only re-checking the pins in the part that changed, as annotation anchoring tracks each anchor through edits
// (Hypothesis, W3C robust anchoring), not every pin at every change (Leo, 29 Nov: "research ... to find smart solution").
let marks: Node[] = [];
const pageChanged = (l: MutationRecord[]) => {
  let changed = false;
  for (const m of l)
    if (!ownNode(m.target)) {
      changed = true;
      marks.push(m.target);
    }
  if (marks.length > 500) {
    // (too many to look through: all proven again)
    marks = [];
    held = new WeakMap();
  }
  return changed;
};
const read = (): Read => {
  watch ||= new MutationObserver((l) => {
    if (pageChanged(l)) seen = null;
  });
  if (!seen) watch.observe(document, WATCH);
  else if (pageChanged(watch.takeRecords())) seen = null;
  return (seen ||= { words: new Map(), tags: new Map(), said: new Map(), got: new WeakMap(), lead: new Map(), nth: new WeakMap() });
};
const words = (n: Element): string => {
  const w = read().words;
  let t = w.get(n);
  if (t === undefined) w.set(n, (t = short(n.textContent, Infinity) || [...NAMING.map((a) => n.getAttribute(a)), /^(img|video)$/.test(n.localName) && fileHint(mediaSrc(n))].filter(Boolean).join('|')));
  return t;
};
const hash = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
};
// The page's open web components' shadow roots (nested ones too), watched for changes like the page.
const shadows = (): ShadowRoot[] => {
  const r = read();
  if (!r.roots) {
    const out: ShadowRoot[] = [];
    const scan = (n: ParentNode) => {
      for (const e of n.querySelectorAll('*')) {
        if (!e.shadowRoot || e === host) continue;
        out.push(e.shadowRoot);
        watch!.observe(e.shadowRoot, WATCH);
        scan(e.shadowRoot);
      }
    };
    scan(document.body);
    r.roots = out;
  }
  return r.roots;
};
const kin = (tag: string): Element[] => {
  const t = read().tags;
  // (no tag, as a board pin's anchor has: none, not a selector a shadow root refuses with an error)
  if (!t.has(tag)) t.set(tag, !tag ? [] : [...document.body.getElementsByTagName(tag), ...shadows().flatMap((r) => [...r.querySelectorAll(tag)])].filter((n) => !host.contains(n)));
  return t.get(tag)!;
};
// An element's parent, a web component's host for the first element inside its shadow root.
const up = (e: Element): Element | null => e.parentElement || (e.getRootNode() as ShadowRoot).host || null;
// The elements of a tag that say exactly these words (by hash), in page order.
const saying = (tag: string, h: string): Element[] => {
  const s = read().said;
  if (!s.has(tag)) {
    const m = new Map<string, Element[]>();
    for (const n of kin(tag)) {
      const k = hash(words(n));
      (m.get(k) || m.set(k, []).get(k)!).push(n);
    }
    s.set(tag, m);
  }
  return s.get(tag)!.get(h) || [];
};
// What the box around an element says besides it, as a hash: the level-th ancestor (up to 6 up) that says more.
// Nothing ('') when there is none or it says too much to tell one thing from another.
const company = (n: Element, level = 1) => {
  const own = words(n);
  for (let e = n.parentElement, i = 0; e && e !== document.body && i < 6; e = e.parentElement, i++) {
    const t = words(e);
    if (t !== own && t.length > own.length && !--level) return t.length > 600 ? '' : hash(t.replace(own, '').trim());
  }
  return '';
};
// The first words of the elements before and after one (an only child asks its parent's, up to 3 up).
const beside = (n: Element) => {
  for (let e: Element | null = n, i = 0; e && e !== document.body && i < 3; e = e.parentElement, i++)
    if (e.previousElementSibling || e.nextElementSibling) return [e.previousElementSibling, e.nextElementSibling].map((x) => (x ? words(x).slice(0, 40) : '')).join('\u0001');
  return '';
};
/** What a pin saves about its element so it can be proven again. */
function fingerprint(n: Element): Fp {
  const t = words(n);
  const same = saying(n.localName, hash(t));
  let l = 1, x = company(n), eq = same.filter((m) => company(m) === x);
  for (let i = 2; i < 4 && eq.length > 1; i++) {
    const c = company(n, i), e = same.filter((m) => company(m, i) === c);
    if (c && e.length < eq.length) [l, x, eq] = [i, c, e];
  }
  const b = beside(n), near = kin(n.localName), i = near.indexOf(n);
  // r: what the look-alikes around it say (the few before and after it in the page): they are not it.
  const r = [...new Set(near.slice(Math.max(0, i - 4), i + 5).filter((m) => m !== n && words(m) !== t && words(m)).map((m) => hash(words(m)).slice(0, 4)))];
  const s = near.slice(0, 400).filter((m) => m !== n && words(m) !== t && alike(t.slice(0, 80), words(m).slice(0, 80)) >= 0.8).length; // others that say nearly the same: edited words can't be told from those
  // Twins whose box says nothing apart (a row of "Choose" buttons in every plan's section) were told apart by their place
  // among all of them on the page: a section moved, and that place was another one's. Their place in their section too.
  const sec = eq.length > 1 ? sectionIn(n) : '', mates = sec ? eq.filter((m) => sectionIn(m) === sec) : [];
  const w: [number, number] | null = mates.length > 0 && mates.length < eq.length ? [mates.indexOf(n), mates.length] : null;
  return { h: hash(t), t: t.slice(0, 80), u: same.length, k: same.indexOf(n), x, l, o: [eq.indexOf(n), eq.length], ...(b ? { b } : {}), ...(eq.length > 1 && eq.filter((m) => beside(m) === b).length === 1 ? { a: 1 } : {}), ...(r.length ? { r } : {}), ...(s ? { s } : {}), ...(w ? { w } : {}) };
}
// How alike two texts are, 0 to 1: the same; one starts with the other; the old words inside the new; else the share of
// their letter pairs they have in common (a typo costs little).
// The letter pairs of the last words compared (a search compares one pin's words with every candidate's): counted once.
let pairsOf = '';
let pairs = new Map<number, number>();
const used = new Map<number, number>();
const alike = (a: string, b: string) => {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  let k = 0, e = 0, hit = 0;
  while (k < a.length && a[k] === b[k]) k++;
  while (e < Math.min(a.length, b.length) - k && a[a.length - 1 - e] === b[b.length - 1 - e]) e++; // one edit in between: a typo, a swapped word
  if (a !== pairsOf) {
    pairsOf = a;
    pairs = new Map();
    for (let i = 1; i < a.length; i++) {
      const g = (a.charCodeAt(i - 1) << 16) | a.charCodeAt(i);
      pairs.set(g, (pairs.get(g) || 0) + 1);
    }
  }
  used.clear();
  for (let i = 1; i < b.length; i++) {
    const g = (b.charCodeAt(i - 1) << 16) | b.charCodeAt(i), c = pairs.get(g);
    if (c) {
      const u = used.get(g) || 0;
      if (u < c) {
        used.set(g, u + 1);
        hit++;
      }
    }
  }
  return Math.max((1.8 * hit) / (a.length + b.length - 2), k >= Math.min(a.length, 40) ? 0.85 : (0.9 * (k + e)) / Math.max(a.length, b.length), a.length > 3 && b.includes(a) ? 0.8 : 0);
};
// A pin from before fingerprints stands in with what it saved: its words (all of them when short), its tag and path.
const standIn = (a): Fp => {
  const t = a.text || (a.file ? [a.alt, a.file].filter(Boolean).join('|') : '');
  return { h: t && t.length < 80 ? hash(t) : '', t, u: 1, k: 0, x: '', l: 1, o: [0, 1] };
};
// The elements a pin might be on, scored by what they say, who stands beside them, the box around them, their kind, their
// path and their section. Sure only when the best is clearly ahead and says what it said (in its company, when others
// said it too); a guess (told to the agent) when it stands in its old place with other words; else lost.
const SURE = 0.78, LOW = 0.5, GAP = 0.06;
type Scored = { c: Element; s: number; T: number | null; X: number | null; N: number | null; Q: number; veto: boolean };
function search(a, fp: Fp, at: Element | null, tag: string, co: (n: Element) => boolean): Proof {
  const u = fp.u || 1;
  const sq = (s: string) => s.replace(/\s+/g, '');
  const want = (/ class="([^"]*)"/.exec(a.element || '')?.[1] || '').split(/\s+/).filter(Boolean);
  const wantId = / id="([^"]*)"/.exec(a.element || '')?.[1] || '';
  const steps = String(a.selector || '').split(/ >{1,3} /).filter((s) => s !== 'body').reverse();
  const [was0, was1] = (fp.b || '').split('\u0001');
  const side = (was: string, now: string) => (was ? alike(was, now) : Number(!now));
  // Its place among its parent's children of its tag, counted for all of them at once (2,000 paragraphs under one parent: each
  // was counted again for every candidate).
  const nth = (e: Element) => {
    const known = read().nth;
    let n = known.get(e);
    if (n === undefined) {
      const by = new Map<string, number>();
      for (const x of (e.parentNode as ParentNode | null)?.children || []) {
        by.set(x.localName, (by.get(x.localName) || 0) + 1);
        known.set(x, by.get(x.localName)!);
      }
      n = known.get(e) ?? 0;
    }
    return n;
  };
  const score = (c: Element): Scored => {
    let sum = 0, tot = 0;
    const add = (w: number, v: number) => ((sum += w * v), (tot += w), v);
    const t = words(c);
    const T = fp.t ? add(4 / u, fp.h === hash(t) ? 1 : Math.min(0.97, alike(fp.t, t.slice(0, Math.max(80, fp.t.length))))) : null;
    const q = a.quote?.exact && sq(a.quote.exact).slice(0, 24);
    let Q = 0;
    if (q) {
      const all = sq(c.textContent || ''), pr = sq(a.quote.prefix || '').slice(-12), su = sq(a.quote.suffix || '').slice(0, 12);
      Q = add(8 / u, all.includes(pr + q + su) ? 1 : (all.includes(pr + q) || all.includes(q + su)) && (pr || su) ? 0.75 : pr.length > 5 && su.length > 5 && all.includes(pr) && all.indexOf(su, all.indexOf(pr)) > 0 ? 0.6 : all.includes(q) ? (q.length > 15 ? 0.7 : 0.35) : 0);
    }
    const [now0, now1] = beside(c).split('\u0001');
    const N = fp.b ? add(2.5, (side(was0, now0 || '') + side(was1 ?? '', now1 || '')) / 2) : null;
    const X = fp.x ? add(1.5 + 4 * (1 - 1 / u), Number(co(c))) : null;
    const cl = [...c.classList].filter((x) => !generated(x)), both = want.filter((x) => cl.includes(x)).length;
    add(1.5, (c.localName === tag ? 0.5 : 0) + 0.3 * (want.length + cl.length - both ? both / (want.length + cl.length - both) : 1) + 0.2 * Number((c.id || '') === wantId));
    let hit = 0, n = 0;
    for (let e: Element | null = c; n < steps.length && n < 6; e = e && up(e), n++) {
      const m = /^([\w-]+):nth-of-type\((\d+)\)/.exec(steps[n]);
      hit += !e ? 0 : m ? (e.localName === m[1] ? (nth(e) === +m[2] ? 1 : 0.6) : 0) : Number(e.matches(steps[n]));
    }
    add(1.5, c === at ? 1 : n ? (0.9 * hit) / n : 0);
    if (a.section) add(0.5, Number(inSection(c, a.section)));
    // It says what an element beside the pin said: it is that one.
    const veto = T !== 1 && Boolean(t) && (Boolean(fp.r?.includes(hash(t).slice(0, 4))) || (was0 !== was1 && (t.slice(0, 40) === was0 || t.slice(0, 40) === was1)));
    return { c, s: (tot ? sum / tot : 0) * (veto ? 0.5 : 1), T, X, N, Q, veto };
  };
  const rank = (l: Iterable<Element>) => [...l].filter((c) => !host.contains(c) && c !== document.body).map(score).sort((x, y) => y.s - x.s);
  // No words to go by (a long element's pin from before fingerprints) and the page named it (its path is just its id): it.
  if (!fp.t && at && !a.selector.includes(' ')) return { node: at, sure: true };
  let list = kin(tag);
  if (list.length > 400) {
    const i = at ? list.indexOf(at) : Math.round((a.docY / Math.max(1, document.documentElement.scrollHeight)) * list.length);
    list = list.slice(Math.max(0, i - 200), i + 200);
  }
  let ranked = rank(new Set(at ? [...list, at] : list));
  // Nothing of its kind says its words (its tag was changed, or it was wrapped): any element that does, the innermost.
  if (fp.t.length > 3 && !ranked.some((r) => (r.T ?? 0) >= 0.9 && !r.veto && (u < 2 || r.X === 1))) {
    const bound = fp.t.length < 80 ? 2 * fp.t.length + 24 : Infinity;
    let more = [...document.body.querySelectorAll('*')].filter((c) => c.localName !== tag && !host.contains(c) && words(c).length < bound && alike(fp.t, words(c).slice(0, Math.max(80, fp.t.length))) >= 0.8);
    // The innermost, unless one has all its classes (a callout made an article: not the paragraph in it).
    const own = want.length ? more.filter((c) => want.every((x) => c.classList.contains(x))) : [];
    more = own.length ? own : more.filter((c) => !more.some((d) => d !== c && c.contains(d)));
    if (more.length && more.length < 40) ranked = [...ranked, ...rank(more)].sort((x, y) => y.s - x.s);
  }
  const cls = (c: Element) => want.filter((x) => c.classList.contains(x)).length;
  const secOk = (r: Scored) => !a.section || inSection(r.c, a.section);
  const ok = ranked.filter((r) => !r.veto && (fp.t || secOk(r)) && !ranked.some((d) => d !== r && !d.veto && d.T === r.T && words(d.c) === words(r.c) && (r.c.contains(d.c) ? cls(d.c) >= cls(r.c) : d.c.contains(r.c) && cls(d.c) > cls(r.c))));
  const top = ok[0];
  if (!top) return { node: null };
  const isAt = (r: Scored) => r.c === at;
  // Its company: the box around it says what it said, or it stands at its path between the same neighbours.
  const mine = (r: Scored) => (r.X ?? 0) >= 0.9 || (isAt(r) && (r.N ?? 0) >= 0.9) || (r.X === null && r.N === null && isAt(r));
  const clear = top.s - (ok[1]?.s ?? 0) >= GAP;
  const near = (r: Scored) => (r.T ?? 0) >= 0.9 || (fp.t.length > 3 && words(r.c).includes(fp.t));
  if (top.s >= SURE && clear && !(u > 1 && top.T === 1 && top.c.localName === tag) && (top.c.localName === tag || mine(top) || fp.t.length >= 20) && (fp.t ? (near(top) && (u < 2 || mine(top))) || ((top.T ?? 0) >= 0.5 && isAt(top) && mine(top)) : mine(top))) return { node: top.c, sure: true };
  // The same place with other words (rewritten where it stood): the element at its path in its company, or the only one between its two neighbours.
  const old = fp.t.match(/\w{3,}/g) || [];
  const kept = (r: Scored) => (r.T ?? 0) >= 0.5 || !old.length || old.filter((w) => words(r.c).includes(w)).length * 3 >= old.length || r.Q >= 0.35 || (!a.fp && !a.file && secOk(r)); // a third of its old words (a new element in its place says none)
  const inPlace = ok.filter((r) => kept(r) && ((isAt(r) && (mine(r) || (r.T ?? 0) >= 0.6)) || ((r.N ?? 0) >= 1 && was0 && was1) || (u > 1 && (r.X ?? 0) >= 0.9 && r.c.localName === tag)));
  const own = inPlace.filter(secOk); // a twin in another section is not it
  if (own.length && (own.length === 1 || isAt(own[0])) && own[0].s >= LOW) return { node: (own.find(isAt) || own[0]).c };
  // Its own words (nobody else's), partly, somewhere else in its section.
  return top.s >= LOW && (top.T ?? 0) >= 0.75 && u < 2 && !fp.s && clear && kept(top) && (!a.section || inSection(top.c, a.section)) ? { node: top.c } : { node: null };
}

// The element a pin is on, but only when its fingerprint proves it: sure (the same words, the same company, as many
// look-alikes as before: wherever it went), or shown where its words or its place say it is and told to the agent (a
// guess). Never an element only because it came to sit at the old path.
function prove(a): Proof {
  let at = query(a.selector);
  const tag = /^<([\w-]+)/.exec(a.element || '')?.[1] || at?.localName || '';
  if (at && (at === document.body || at.localName !== tag || host.contains(at))) at = null;
  const fp: Fp = a.fp || standIn(a);
  const co = (n: Element) => Boolean(fp.x) && company(n, fp.l) === fp.x;
  const sure = (node: Element | null): Proof => ({ node, sure: true });
  const guess = (node: Element | null | undefined, alike = false): Proof => ({ node: node || null, alike });
  // Of a few look-alikes, the one nearest to where the pin was (told as unsure: nothing else tells them apart).
  const near = (l: Element[]) => (l.length < 9 ? l.map((n) => [Math.abs(n.getBoundingClientRect().top + scrollY - (a.docY || 0)), n] as const).sort((x, y) => x[0] - y[0])[0]?.[1] : null);
  // A pin from before fingerprints, its element at its path still says its words: as before (it gets a fingerprint then).
  if (!a.fp && at && fp.t && words(at).startsWith(fp.t.slice(0, 40))) return sure(at);
  // A pin placed from a selector alone (labit pin move): the element its selector names (a path with a space in it was
  // searched for by words it never had, and lost: "#motion .sv-vid", Leo 27 Nov). An id on its path renamed (#video to
  // #motion): the rest of its path after that id, when it names one element only. Not an old pin that saved its words.
  if (!a.fp && !a.text && !a.file) {
    if (at) return sure(at);
    const rest = String(a.selector).replace(/^.*#[^\s>+~]+\s*[>+~]?\s*/, '');
    try {
      const l = rest !== a.selector && rest ? document.querySelectorAll(rest) : [];
      if (l.length === 1 && !host.contains(l[0])) return sure(l[0]);
    } catch {}
  }
  let ex = fp.h ? saying(tag, fp.h) : [];
  const cls = / class="([^"]+)"/.exec(a.element || '')?.[1].trim().split(/\s+/) || [];
  // A box of its kind around it or in it says its words too (a card put in a new div, a label put in the card): the
  // one with its classes, else the one inside.
  if (fp.u < 2 && ex.some((n) => ex.some((d) => d !== n && n.contains(d)))) {
    const mine = ex.filter((n) => cls.every((c) => n.classList.contains(c)));
    ex = mine.length === 1 ? mine : ex.filter((n) => !ex.some((d) => d !== n && n.contains(d)));
  }
  const set = fp.x ? ex.filter(co) : ex;
  const apart = set.filter((n) => beside(n) === fp.b);
  // Its look-alikes in its own section, as many as there were there: its place among them, wherever the section went.
  const mates = fp.w && a.section && set.length > 1 ? set.filter((n) => sectionIn(n) === a.section) : [];
  // Its exact words. Only it said them, and one element says them now: that one, wherever it went. Several say them (it
  // said them too, or a copy came): the one in its company (and, among twins, the one between the same neighbours);
  // twins nothing tells apart, as many as there were: its place among them.
  const byWords: Proof | false =
    fp.u < 2 && ex.length < 2 ? sure(ex[0])
    : fp.o[1] < 2 && set.length === 1 ? { node: set[0], sure: fp.u > 1, alike: fp.u < 2 }
    : fp.a && fp.o[1] > 1 && apart.length === 1 ? sure(apart[0])
    : fp.w && mates.length === fp.w[1] ? { node: mates[fp.w[0]], sure: !fp.a || mates[fp.w[0]] === at, alike: Boolean(fp.a) && mates[fp.w[0]] !== at }
    : set.length === fp.o[1] && fp.o[1] > 1 ? { node: set[fp.o[0]], sure: !fp.a || set[fp.o[0]] === at, alike: Boolean(fp.a) && set[fp.o[0]] !== at }
    : set.length ? guess(set.find((n) => n === at), true)
    : guess(ex.length === fp.u ? ex[fp.k] : ex.find((n) => n === at), true);
  if (byWords && byWords.node) return byWords;
  // A live number (a price, a count, a time) changed where it stood: the element at its path, of its kind, with its classes,
  // saying the same apart from its digits, shown as changed. Its box and neighbours change with it (a trade page ticks
  // every second), so neither its company nor its neighbours can prove it (Cooking, 28 Nov: "spots gone a lot").
  const skel = (t: string) => t.replace(/[\d.,:]+/g, '#');
  // (Its saved tag is cut at 60 letters: its last class may be a piece of one, so all but one have to be there.)
  // Only what reads as a live value (money, a percent, a decimal, 2.5M): "Row 12" or "Step 3" names one thing, not a value.
  const live = /[$€£¥%]|\d[.,:]\d|\d[KMB]\b/.test(fp.t) && skel(fp.t).length < 40 && ((n: Element) => n.localName === tag && cls.filter((c) => n.classList.contains(c)).length >= cls.length - 1 && skel(words(n)) === skel(fp.t));
  if (live && at && live(at)) return guess(at);
  // Its path gone too (a portal put elsewhere, rows sorted again): of its kind in its own dialog, the one nearest its place.
  const own = live && dialogOf(a) !== undefined && openDlgs().find((d) => mineDlg(a, d));
  if (live && own) {
    const l = [...own.getElementsByTagName(tag)].filter(live);
    if (l.length) return guess(near(l) || l[0], l.length > 1);
  }
  const found = tag && tag !== 'body' && tag !== 'html' ? search(a, fp, at, tag, co) : { node: at };
  if (found.node || fp.u > 1) return found;
  // Its words rewritten where it stood (a status, a button's label): the element at its path, of its kind, with its
  // classes, between the same neighbours, shown as changed: it follows the change (Leo, 27 Nov).
  if (at && cls.every((c) => at.classList.contains(c)) && co(at) && beside(at) === (fp.b || '')) return guess(at);
  // Its tag changed (a div made an article, a p a div) with too few words to tell: the one element of another tag with
  // all its classes (in its company, among several), shown as changed, so the pin follows it (Leo, 27 Nov).
  const like = cls.length ? [...document.querySelectorAll(cls.map((c) => '.' + CSS.escape(c)).join(''))].filter((n) => n.localName !== tag && !host.contains(n)) : [];
  const there = like.filter(co); // in its company: never only because its classes are rare, or share its section
  if (there.length === 1) return guess(there[0]);
  // Nothing else, and its words came to stand on several elements (a copy): the one nearest to where it was, told as unsure.
  return guess(near(set.length ? set : ex), true);
}
let misses = new WeakMap<object, { t: number; dlgs: number }>();
let held = new WeakMap<object, { p: Proof; i: number; z: Element[] }>(); // each pin's proven element, and the marks there were then (proof)
const proof = (a): Proof => {
  const got = read().got;
  if (!got.has(a)) {
    // Its dialog is not open, or it is on another view: not looked for at all (it waits). Searching the page for each
    // such pin, on a live page that changes every moment, took ~2 ms a pin a drawing (Leo, 28 Nov: "it lags on mobile
    // safari", 15 waiting pins on Cooking's trade page).
    if ((a.view && viewApart(a.view)) || (dialogOf(a) !== undefined && !openDlgs().some((d) => mineDlg(a, d)))) return got.set(a, { node: null }).get(a)!;
    // Not found a moment ago, and no dialog opened or closed since: not searched for again yet (a pin in an open dialog is:
    // the dialog fills in after it opens, and its pins came 400 ms late; Leo, 28 Nov: "could be faster"). A live page changes every
    // moment and each change read the page again, so each lost pin was searched for on every drawing (~1 ms each).
    const was = misses.get(a), dlgs = openDlgs().length * 1e6 + document.all.length; // (more or fewer elements: a view or rows drawn, looked for again; a ticking price is not)
    if (was && performance.now() - was.t < 400 && was.dlgs === dlgs && !a.dialog) return got.set(a, { node: null }).get(a)!;
    // Its element still in the page saying what it said when it was proven: the same, without searching the page again
    // (a live page reads again at every change: the searches were a third of the widget's time scrolling Cooking's trade
    // page; Leo, 28 Nov: "optimize speed").
    const h = held.get(a), n = h?.p.node;
    if (n?.isConnected && !marks.slice(h!.i).some((t) => h!.z.some((z) => t.contains(z) || z.contains(t))) && n.checkVisibility?.() !== false) return got.set(a, h!.p).get(a)!;
    let p = prove(a);
    // Not proven while the address has a param its view had not (a tab, its default without one): another view's look-alike
    // (Billing's heading where Team's was; Leo, 28 Nov). It waits for its view.
    if (!p.sure && (a.view || location.search) && viewApart(a.view || route(location.pathname), true)) p = { node: null };
    // On the other layout (a phone's pin on a computer): only what that layout clearly has too (see across).
    // Its element not shown at this width (both layouts in the page, @media hides one): the one that is, on the other.
    // Or not found in its own open dialog: the one element there saying its words (a list's group label whose rows, its
    // company, changed: Cooking's search "Trending"; Leo, 29 Nov: "test more").
    if (otherLayout(a) || (!p.node && a.dialog)) p = { node: across?.(a) || (p.sure ? p.node : null), sure: true };
    // In a dialog that is not its own (another one is open: they share Cancel, Save and ×): not it, it waits for its own.
    const d = p.node && dialogOf(a) !== undefined && dlgOf(p.node);
    got.set(a, d && !mineDlg(a, d) ? { node: null } : p);
    const q = got.get(a)!;
    if (!q.node) {
      misses.set(a, { t: performance.now(), dlgs });
      held.delete(a);
    }
    // (Where a change matters: its element, and for twins (its words on several elements) each one's card, two boxes up:
    // a change in the other's card can make it the one.)
    else if (q.sure) held.set(a, { p: q, i: marks.length, z: a.fp?.u > 1 ? [...document.getElementsByTagName(q.node.localName)].filter((x) => words(x) === words(q.node!)).map((x) => x.parentElement?.parentElement || x) : [q.node] });
  }
  return got.get(a)!;
};

export const findTarget = (anchor) => proof(anchor).node;
/** The anchor with its element's looks, when anchorAt left them for later. */
export const lookedUp = (anchor) => {
  const n = !anchor.looks && anchor.selector && !anchor.kind && findTarget(anchor);
  return n && n !== document.body ? { ...anchor, looks: looksOf(n) } : anchor;
};

// A pin kept at its old spot never sits below the page's end (the page got shorter, say after a cleanup): it moves up
// to just above the end, so it doesn't make the page longer. The end is the page's own content, not the pins' layer.
export let pageEnd = { at: -Infinity, y: 0 }; // never fresh at first: a pin drawn in the page's first 300 ms sat at the top
export const inPage = (y, h = 0) => {
  if (performance.now() - pageEnd.at > 300) {
    const bottoms = [...document.body.children].filter((c) => c !== host && !host.contains(c)).map((c) => c.getBoundingClientRect().bottom + scrollY);
    pageEnd = { at: performance.now(), y: Math.max(innerHeight, ...bottoms) };
  }
  return Math.max(0, Math.min(y, pageEnd.y - h - 40));
};
// An area's pin sits at the corner where the drag ended (where you let go), not where it started.
const pinOf = (zone, anchor) => ({ left: zone.left + (anchor.pinX ? zone.width : 0), top: zone.top + (anchor.pinY ? zone.height : 0) });
// A pin whose spot changed waits beside the content at the height it had, small and faded, out of the content's way
// (it pointed at something that's gone, so its old x means nothing now). Opening it still shows its old area.
// "Beside the content" is the gutter just left of what it sat in: the nearest box in its selector that is still on the
// page, else the page's own content. It used to be the window's left edge, which on a wide window with a centred
// column is hundreds of px from anything people look at: such pins read as lost. EDGE is the least it can be, so on a
// phone, or a page that fills the window, it is where it was.
const EDGE = 10;
const GUTTER = 30; // a moved pin is 22 px wide: its right side stops 8 px short of the content
// The nearest box of a pin's path that is still on the page and passes `keep`.
function holder(anchor, keep: (n: Element) => boolean): Element | null {
  const parts = String(anchor?.selector || '').split(' > ');
  while (parts.length > 1) {
    parts.pop();
    const node = query(parts.join(' > '));
    if (node && !/^(html|body)$/.test(node.localName) && !host.contains(node) && keep(node)) return node;
  }
  return null;
}
function edgeFor(anchor) {
  const beside = (rect) => Math.max(EDGE, Math.round(rect.left + scrollX - GUTTER));
  const box = holder(anchor, (n) => n.getBoundingClientRect().width > 0);
  if (box) return beside(box.getBoundingClientRect());
  const boxes = [...document.body.children]
    .filter((c) => c !== host && !host.contains(c))
    .map((c) => c.getBoundingClientRect())
    .filter((r) => r.width && r.height);
  return boxes.length ? beside({ left: Math.min(...boxes.map((r) => r.left)) }) : EDGE;
}
export function position(anchor) {
  const at = spotOf(anchor);
  // Why a pin is not plainly on its spot, for its look and its card: lost (a ghost stays where it stood), hidden (not shown
  // right now: it is not lost), or a guess (unsure: look-alikes; changed: its words).
  const doubt = (): 'unsure' | 'changed' | undefined => {
    const { node, sure, alike } = anchor.element && anchor.selector ? proof(anchor) : ({} as Proof);
    return node && !sure ? (alike ? 'unsure' : 'changed') : undefined;
  };
  if (at.moved) return { ...at, from: at.left, left: anchor.kind === 'board' || drawnOnFrame(anchor) ? at.left : edgeFor(anchor), why: 'lost' }; // (on a board, or a page's pin drawn on its frame: on its frame, where it stood)
  if (anchor.kind === 'board' || drawnOnFrame(anchor)) return at; // (a page's pin drawn on its frame is a board's: never held to the window's edge)
  if (!at.zone) at.left = reachable(at.left);
  // (A board's view over the page hides the page's pins by one attribute, styles.css .onp, not pin by pin.)
  const node = findTarget(anchor);
  // Under an open modal (it covers the page): not shown until it closes, only the modal's own pins are (Leo, 28 Nov:
  // "show and hide pins only with affected screens/modals"). They stood over the modal as ghosts of the page behind it.
  // Modal ones cover the whole page (aria-modal, which Radix and Headless UI set; Base UI's modal; a showModal dialog is above the pins anyway
  // popups); a popup open over its spot (a popover, a menu, a non-modal dialog) covers it too, while it is open.
  const x = at.left - scrollX, y = at.top - scrollY;
  // Only one after its own popup in the page covers it (a confirm over a modal, a sub-menu), never the modal under its confirm.
  const o = openDlgs(), i = o.indexOf(node && dlgOf(node));
  const under = Boolean(node) && o.some((d, j) => j > i && !d.contains(node) && (((r) => x > r.left && x < r.right && y > r.top && y < r.bottom)(d.getBoundingClientRect())));
  return { ...at, under, why: at.hidden ? 'hidden' : at.guess ? 'changed' : doubt(), clipped: at.hidden || under || clippedAt(node, at.left - scrollX - (anchor.sx || 0), at.top - scrollY) }; // a pin beside its line: its line's spot is what a scroll box hides
}
// A pin is never left where the page can't be scrolled to (Leo, 23 Nov: "be sure board pin wont became stray out of
// viewport"): its element past the window's right edge on a page that cuts off sideways scrolling (overflow-x hidden), or
// left of the page, puts the pin at that edge instead. A page that scrolls sideways keeps it where its element is.
function reachable(left: number) {
  const h = document.documentElement;
  if (left >= 4 && left <= winW() - 4) return left;
  const cut = [h, document.body].some((n) => n && /hidden|clip/.test(getComputedStyle(n).overflowX));
  return Math.min(Math.max(left, 4), (cut ? winW() : Math.max(h.scrollWidth, winW())) - 4);
}
/** The window's size without its scrollbars. A page with no doctype (quirks mode) reports the whole page's height as
 * html's clientHeight and the window's as body's (Leo, 26 Nov: next new from a doctype-less page stopped 8,600 px short of
 * its pin, so the card opened off screen). */
const view = () => (document.compatMode === 'BackCompat' && document.body) || document.documentElement;
export const winW = () => view().clientWidth;
export const winH = () => view().clientHeight;
/** Where the page ends on the screen for a card: the top of a half board view over it, else the window's bottom (Leo, 21 Nov:
 * "pin outside board should not go to board when opened": a page pin's card stays in what the view leaves free). */
export function pageBottom() {
  const r = document.querySelector('[data-lab-board-view]')?.getBoundingClientRect();
  const vh = winH();
  return r && r.top > 40 && r.top < vh - 1 ? r.top : vh;
}
// A pin whose spot a box with overflow cut off (panned or scrolled out of a canvas, a carousel, a scroll box) hides
// until its spot is back in view, instead of floating over the page outside that box.
function clippedAt(node, x, y) {
  for (let el = node?.parentElement; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    if (s.overflow !== 'visible' && (x < r.left - 1 || x > r.right + 1 || y < r.top - 1 || y > r.bottom + 1)) return true;
    if (s.position === 'fixed') break; // (nothing around a fixed box cuts it: a sub-menu popover outside its menu)
  }
  return false;
}
// Where a pin on quoted words sits: on the piece of them (one per line) nearest to where it was in its element, at
// that spot when it's still on the words, else at the nearest point of them. So an unchanged page keeps the pin
// exactly where it was put, and words that moved inside the element take the pin with them.
function onWords(range, anchor, rect) {
  const rects = [...range.getClientRects()].filter((r) => r.width || r.height);
  if (!rects.length) return null;
  const gx = rect.left + (anchor.x || 0) * rect.width;
  const gy = rect.top + (anchor.y || 0) * rect.height;
  const pull = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  const far = (r) => Math.hypot(gx - pull(gx, r.left, r.right), gy - pull(gy, r.top, r.bottom));
  let at = rects[rects.length - 1]; // the last piece (where a selection ended) wins a tie
  for (const r of rects) if (far(r) < far(at)) at = r;
  // A click on a line of code, in the leading of the line (the space the line-height leaves above and below the
  // letters): there it stays, as clicked; the nearest point of the words moved it up or down by a few px. (Selected
  // words keep to the words: a pin made by selecting them follows them.)
  if (anchor.quote?.line && far(at) <= 6) return { left: gx + scrollX, top: gy + scrollY };
  return { left: pull(gx, at.left, at.right) + scrollX, top: pull(gy, at.top, at.bottom) + scrollY };
}
// Pin point (the zone's top-left corner for area comments) and, for areas, the zone box, in page coordinates.
// A pin in the margin beside its element's line: that many px out from it, kept on the page (a window too narrow for a
// margin puts it at the page's edge instead of off it).
const sideLeft = (left: number, anchor): number => (anchor.sx ? Math.min(Math.max(left + anchor.sx, 4), winW() - 4) : left);
// mock/page-board-zoom: one set of pins for a page and its board. The page's path as the lab names it (no .html, no /index).
const pagePath = (p: string) => String(p || '').replace(/\.html?$/i, '').replace(/\/index$/, '') || '/';
const thisPage = () => pagePath(document.querySelector<HTMLScriptElement>('script[data-live]')?.dataset.page || location.pathname);
/** mock/page-board-zoom: where a page pin is on its page's frame, with the board open over the page (null: no such frame). */
function onPageFrame(anchor): { frame: string; fx: number; fy: number; selector?: string } | Spot | null {
  const B = (window as unknown as { __labBoard?: { pageFrame?: (p: string) => { id: string; w: number } | null } }).__labBoard;
  // Another page's pin (its thread kept there, shown with the board open: comments.js homed): that page isn't here to look
  // in, so where it was on it (docX: across its width; docY: px down), on the frame that shows it.
  if (anchor.home && pagePath(anchor.home) !== thisPage()) {
    const of = B?.pageFrame?.(pagePath(anchor.home));
    return of ? { frame: of.id, fx: Math.round((anchor.docX || 0) * of.w), fy: Math.round(anchor.docY || 0), selector: anchor.selector } : { left: 0, top: 0, zone: null, hidden: true }; // (selector: its element as the page's last picture found it, api.ts inFrame)
  }
  const pf = B?.pageFrame?.(thisPage());
  if (!pf) return null;
  const s = spotOnPage(anchor);
  if (s.hidden) return s; // (one cut off by a box on the page is not on the frame's picture either: still drawn where it is, never left on the screen)
  const W = Math.max(1, document.documentElement.clientWidth);
  const sc = Math.min(1, W / pf.w); // the frame drawn as the page is: 1:1, centred (api.ts one)
  return { frame: pf.id, fx: Math.round((s.left - (W - pf.w * sc) / 2) / sc), fy: Math.round(s.top / sc) };
}
if (typeof window !== 'undefined') Object.assign(window, { __labOnPageFrame: (a) => { const at = onPageFrame(a); return at && 'frame' in at ? at : null; } });
const drawnOnFrame = (anchor) => anchor.kind !== 'board' && anchor.kind !== 'page' && Boolean(document.querySelector('[data-lab-comments]')?.hasAttribute('data-board')) && Boolean((window as unknown as { __labBoard?: { pageFrame?: unknown } }).__labBoard?.pageFrame) && !(window as unknown as { __labZoomOut?: boolean }).__labZoomOut;
function spotOf(anchor): Spot {
  const B = (window as unknown as { __labBoard?: { name?: string; spot: (a: unknown) => Spot; pageFrame?: (p: string) => { id: string; w: number } | null } }).__labBoard;
  // A pin made on the page, with its board open over it: drawn on the page's frame, where its element is on the page
  // (the page is laid out under the board at the window's width; the frame nearest that width shows it).
  if (B?.pageFrame && drawnOnFrame(anchor)) { // (not while the board waits, unseen, to start where the page is)
    const at = onPageFrame(anchor);
    if (!at) return { left: 0, top: 0, zone: null, clipped: true };
    if ('hidden' in at) return { left: 0, top: 0, zone: null, clipped: true }; // (not on the frame: shown nowhere, never at the page's place on the screen)
    return B.spot({ kind: 'board', ...at });
  }
  // A pin made on a frame of this page, with no board open: on the page, on what it was put on in the frame.
  if (anchor.kind === 'board' && !B && anchor.page && anchor.selector && pagePath(anchor.page) === thisPage())
    return spotOnPage({ ...anchor, kind: anchor.quote?.exact ? 'text' : 'element' });
  // One put on the frame on nothing the page could find again (a drawing, a pin on its picture: no selector): where it was on
  // the frame, the frame's px as the page's, the frame drawn centred at the page's width as api.ts draws it (one view: Leo,
  // 11 Dec, "drawings ... not inside canvas").
  // A drawing (or an area) keeps its box: its shares of the frame, at the same scale, its pin at the corner its drag ended
  // (as the board draws it: api.ts spot), so its lines are drawn on the page, not a pin in their corner (Leo, 11 Dec: "still no
  // drawings on enter and some stray pins inside").
  if (anchor.kind === 'board' && !B && anchor.page && anchor.frame && pagePath(anchor.page) === thisPage() && typeof anchor.fx === 'number') {
    const W = Math.max(1, document.documentElement.clientWidth);
    const fw = anchor.fw || W;
    const sc = Math.min(1, W / fw); // (the inverse of onPageFrame: the frame drawn as the page is, 1:1, centred)
    const [x, y] = [anchor.fx * sc + (W - fw * sc) / 2, (anchor.fy || 0) * sc];
    const zone = anchor.zw ? { left: x, top: y, width: anchor.zw * fw * sc, height: (anchor.zh || 0) * (anchor.fh || 0) * sc } : null;
    return { left: x + (zone && anchor.pinX ? zone.width : 0), top: y + (zone && anchor.pinY ? zone.height : 0), zone };
  }
  return spotOnPage(anchor);
}
function spotOnPage(anchor): Spot {
  if (anchor.kind === 'board') {
    // A board pin on a page shows only while that board is open in it (overlay.ts); the list still has it.
    const board = (window as unknown as { __labBoard?: { name?: string; spot: (a: unknown) => Spot } }).__labBoard;
    return board && (!anchor.board || !board.name || board.name === anchor.board) ? board.spot(anchor) : { left: 0, top: 0, zone: null, clipped: true };
  }
  if (anchor.gone) return { left: anchor.docX * docWidth(), top: inPage(anchor.docY, anchor.docH || 0), zone: null, moved: true }; // the agent said its spot was removed (labit pin gone)
  const node = findTarget(anchor);
  // On the page but not shown (a closed details or tab, display:none): hidden, not lost. It comes back with its element.
  // (A pin not shown has no place to be laid out for: the page's width was read for it, a layout after the pins were
  // written, once a pass: 283 ms of 840 in the widget scrolling Cooking's trade page; Leo, 28 Nov: "optimize speed".)
  if (node && node.checkVisibility?.() === false) return { left: 0, top: 0, zone: null, hidden: true, wait: waitFor(anchor) || undefined }; // (made on a phone, its element hidden here by @media: waits under that)
  // Not on the page because its dialog is closed, or it is on another view: it waits there (not lost, the agent is not told).
  const wait = !node && anchor.kind !== 'page' && waitFor(anchor);
  if (wait) return { left: 0, top: 0, zone: null, hidden: true, wait };
  const hasWords = anchor.quote?.exact;
  // Words straight in the page (findTarget never returns the page itself): looked for in the whole page.
  const box = node || (hasWords && /^<(body|html)[\s>]/.test(anchor.element || '') ? document.body : null);
  const big = box && !anchor.zw && !anchor.docW && /^(html|body|main)$/.test(box.localName);
  // A pin on a big container (the page's body or main) is placed by a share of its size, which drifts when content is
  // added above. If it was on words, find them again and sit on them; if they're gone, say so (the pin shows faded as
  // moved) instead of pointing at whatever is there now.
  if (big && hasWords) {
    const range = quoteRange(anchor, box, true);
    const spot = range && onWords(range, anchor, box.getBoundingClientRect());
    return spot ? { ...spot, zone: null } : { left: anchor.docX * docWidth(), top: inPage(anchor.docY), zone: null, moved: true };
  }
  if (node && !anchor.zw && (anchor.gapAbove || anchor.gapBelow)) {
    const rect = node.getBoundingClientRect();
    const top = gapTop(anchor, node, rect);
    if (top !== null) return { left: sideLeft(rect.left + scrollX + anchor.x * rect.width, anchor), top: top + scrollY, zone: null };
  }
  // On a big container with no word to find: if the container's height changed since, the share of it no longer points
  // at the same thing, so the pin keeps its old place and shows faded as moved rather than pointing at something else.
  if (big && anchor.eh && !hasWords) {
    if (Math.abs(node.getBoundingClientRect().height - anchor.eh) > 40) return { left: anchor.docX * docWidth(), top: inPage(anchor.docY), zone: null, moved: true };
  }
  if (node) {
    const rect = node.getBoundingClientRect();
    // A pin on words sits on those words, wherever they went inside the element; its share of the element only
    // when they can't be found.
    const range = anchor.kind === 'text' && !anchor.zw && anchor.quote?.exact ? quoteRange(anchor, node) : null;
    const words = range && onWords(range, anchor, rect);
    if (words) return { ...words, zone: null };
    if (rect.width || rect.height) {
      const left = sideLeft(rect.left + scrollX + anchor.x * rect.width, anchor);
      // An area on a box much taller than itself (a section, the page) keeps its px offset and size: as a share of the
      // box it jumped onto other text when pictures above it loaded or the page grew.
      const tall = anchor.zw && Number.isFinite(anchor.oy) && anchor.docH && rect.height > 2 * anchor.docH;
      const top = rect.top + scrollY + (tall ? anchor.oy : anchor.y * rect.height);
      const zone = anchor.zw ? { left, top, width: anchor.zw * rect.width, height: tall ? anchor.docH : anchor.zh * rect.height } : null;
      if (!zone) return { left, top, zone };
      // An area that held words is on those words, not on its share of the box: rows shortened or removed above them
      // moved them, and the share pointed at other rows, or past the box onto the next block (Leo, 23 Nov: "u moved this
      // pin wrong"). Words gone: lost, as a pin whose element is gone.
      const found = followZone(anchor, node, zone); // an area with no words (a picture) keeps its share
      if (!found) {
        const was = { left: anchor.docX * docWidth(), top: inPage(anchor.docY, anchor.docH || 0), width: anchor.docW || zone.width, height: anchor.docH || zone.height };
        return { ...pinOf(was, anchor), zone: was, moved: true };
      }
      return { ...pinOf(found.zone, anchor), zone: found.zone, ...(found.guess ? { guess: true } : {}) };
    }
  }
  // Its element is gone: its words may still be on the page.
  const words = !box && hasWords && !anchor.docW && wordsOnPage(anchor);
  if (words) return { ...words, zone: null };
  const left = anchor.docX * docWidth();
  const top = inPage(anchor.docY, anchor.docH || 0);
  // Not built at the moment (a long scroll box builds only the rows in view): not here now is not gone.
  const tag = /^<([\w-]+)/.exec(anchor.element || '')?.[1] || '';
  if (!node && tag && holder(anchor, (n) => /auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > 1.5 * n.clientHeight && n.getElementsByTagName(tag).length > 4)) return { left, top, zone: null, hidden: true };
  const zone = anchor.docW ? { left, top, width: anchor.docW, height: anchor.docH } : null;
  if (zone) return { ...pinOf(zone, anchor), zone, moved: Boolean(anchor.selector) && anchor.selector !== 'body' };
  // Anchored to the page itself (a margin, or an area wider than any element): nothing has moved.
  return { left, top, zone, moved: Boolean(anchor.selector) && anchor.selector !== 'body' };
}

// Where an area's words are now in its box. Still in the area where its share puts it (80% of them): there. Else the
// band of the area's height that holds the most of them, the rarer in the box the more each counts (FERN, not "won 8
// of 11", which every row says): sure when it holds 80% of them, a guess (shown unsure) when it holds a third and a word
// that stands once in the box, and beats the next band by half. Else null: the words are gone. Kept for a moment, as
// the letters are (a redraw asks every pin again).
const tokensOf = (s: string) => [...new Set(String(s || '').toLowerCase().split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t)))];
let followed = new WeakMap<object, { when: number; seen: Read; node: Element; key: string; got: { zone: Box; guess?: boolean } | null }>();
function followZone(anchor, node: Element, zone: Box): { zone: Box; guess?: boolean } | null {
  const want = tokensOf(anchor.zoneText);
  // A drawing marks a place by its lines, and an area on a box that scrolls is on the box's window: words scroll under both.
  if (want.length < 2 || anchor.ink || (/auto|scroll/.test(getComputedStyle(node).overflowY + getComputedStyle(node).overflowX) && node.scrollHeight + node.scrollWidth > node.clientHeight + node.clientWidth)) return { zone };
  const key = [zone.left, zone.top, zone.width, zone.height, node.getBoundingClientRect().height].map(Math.round).join();
  const had = followed.get(anchor);
  const now = read(); // its words changed (the page did): looked for again, as the letters are
  if (had && had.node === node && had.key === key && had.seen === now && performance.now() - had.when < 400) return had.got;
  const [l, t] = [zone.left - scrollX, zone.top - scrollY];
  const r = l + zone.width;
  type Word = ReturnType<typeof wordBoxes>[number];
  const inX = (w: Word) => w.x >= l - 4 && w.x <= r + 4;
  const held = (ws: Word[], top: number, bottom: number) => new Set(ws.filter((w) => inX(w) && w.y >= top && w.y <= bottom && want.includes(w.t)).map((w) => w.t));
  let got: { zone: Box; guess?: boolean } | null = { zone };
  const low = (ws: Word[]) => ws.map((w) => ({ ...w, t: w.t.toLowerCase() }));
  if (held(low(wordBoxes(node, { left: l, top: t, right: r, bottom: t + zone.height })), t, t + zone.height).size < 0.8 * want.length) {
    const all = low(wordBoxes(node, null));
    const df = new Map<string, number>();
    for (const w of all) df.set(w.t, (df.get(w.t) || 0) + 1);
    const cols = all.filter(inX);
    const bands = [...new Set(cols.filter((w) => want.includes(w.t)).map((w) => Math.round(w.y)))].map((y) => {
      const has = held(cols, y - zone.height / 2, y + zone.height / 2);
      return { y, has, score: [...has].reduce((s, k) => s + 1 / (df.get(k) || 1), 0) };
    });
    const mid = t + zone.height / 2; // a tie goes to the band nearer where the area was
    const best = bands.reduce((a, b) => (b.score > a.score || (b.score === a.score && Math.abs(b.y - mid) < Math.abs(a.y - mid)) ? b : a), { y: 0, has: new Set<string>(), score: 0 });
    const next = Math.max(0, ...bands.filter((b) => Math.abs(b.y - best.y) >= zone.height).map((b) => b.score));
    const sure = best.has.size >= 0.8 * want.length;
    const fair = best.has.size >= want.length / 3 && [...best.has].some((k) => df.get(k) === 1) && best.score >= 2 * next;
    got = sure || fair ? { zone: { ...zone, top: best.y - zone.height / 2 + scrollY }, ...(sure ? {} : { guess: true }) } : null;
  }
  followed.set(anchor, { when: performance.now(), seen: now, node, key, got });
  return got;
}
// The words of a box, each with its middle in the window's px; with `within`, only those of text whose element meets it.
function wordBoxes(box: Element, within: { left: number; top: number; right: number; bottom: number } | null, max = 5000) {
  const out: { t: string; x: number; y: number }[] = [];
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode() as Text | null; n && out.length < max; n = walker.nextNode() as Text | null) {
    if (host.contains(n)) continue;
    const pr = n.parentElement?.getBoundingClientRect();
    if (!pr || (within && (pr.bottom < within.top || pr.top > within.bottom || pr.right < within.left || pr.left > within.right))) continue;
    for (const m of n.data.matchAll(/\S+/g)) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const w = range.getBoundingClientRect();
      if (w.width) out.push({ t: m[0], x: (w.left + w.right) / 2, y: (w.top + w.bottom) / 2 });
    }
  }
  return out;
}

// A pin whose element is gone, by its words. Sure when they stand once on the page between the same words as before
// (or are long, and stand once). Else the nearest look-alike within two screens of where the pin was (the same words in
// other company, or other words in the same company) is a guess: the pin waits beside it, shown as moved.
function wordsOnPage(anchor, fresh = false) {
  const squash = (t) => (t || '').replace(/\s+/g, '');
  const [pre, want, post] = [squash(anchor.quote.prefix).slice(-12), squash(anchor.quote.exact), squash(anchor.quote.suffix).slice(0, 12)];
  const { text, at } = lettersOf(document.body, fresh);
  const all = (s, out = []) => {
    for (let i = text.indexOf(s); s && i !== -1 && out.length < 50; i = text.indexOf(s, i + 1)) out.push(i);
    return out;
  };
  let stale = false; // the page's text changed since it was read (less than a moment ago): read it again
  const spot = (i, n) => {
    try {
      const range = document.createRange();
      range.setStart(...at[i]);
      range.setEnd(at[i + n - 1][0], at[i + n - 1][1] + 1);
      const r = range.getClientRects()[0];
      stale ||= !at[i][0].isConnected;
      return r && { left: r.left + scrollX + Math.min(6, r.width / 2), top: r.top + scrollY + r.height / 2 };
    } catch {
      stale = true;
    }
  };
  const sure = (anchor.fp ? pre.length + post.length > 19 : pre || post) || want.length > 15 ? all(pre + want + post) : []; // a pin with a fingerprint needs words around them to be sure
  let best: { left: number; top: number; moved?: boolean } | null | undefined = sure.length === 1 ? spot(sure[0] + pre.length, want.length) : null;
  const company = pre.length > 5 && post.length > 5 ? all(pre).map((i) => [i + pre.length, text.indexOf(post, i + pre.length) - i - pre.length]).filter(([, n]) => n > 0 && n < want.length * 2 + 20) : [];
  let near = 2 * innerHeight;
  for (const [i, n] of best ? [] : [...all(want).map((i) => [i, want.length]), ...company]) {
    const s = spot(i, n);
    if (s && Math.abs(s.top - anchor.docY) < near) [best, near] = [{ ...s, moved: true }, Math.abs(s.top - anchor.docY)];
  }
  return stale && !fresh ? wordsOnPage(anchor, true) : best;
}

// A pin found again: what the widget saves, so the next look and the agent's text start from there. Where it is now (its
// path and place) when it is on another element than its path leads to, and, when it is proven (sure), what it is now:
// its fingerprint, tag, words, heading and box, so the next edit is measured from this one. A pin from before
// fingerprints gets its own the first time its path and words agree. Null when nothing differs, or when the find is in
// another section than the pin's own and not proven (never saved silently).
export function foundAt(anchor) {
  if (otherLayout(anchor)) return null; // made on the other layout: its spot there is never saved over it
  const { node, sure } = proof(anchor);
  const at = query(anchor.selector);
  if (!node || (anchor.section && !sure && !inSection(node, anchor.section))) return null;
  const now: Partial<Anchor> = sure || (!anchor.fp && node === at && words(node).startsWith(short(anchor.text, 40))) ? { ...around(node), element: openingTag(node), fp: fingerprint(node), ...(node.textContent!.length < 400 && !anchor.quote ? { text: short(node.textContent, 80) } : {}) } : {};
  return node === at && !Object.entries(now).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(anchor[k])) ? null : { ...placeOf(node, anchor), ...now };
}
// Where a pin sits on its element, as the lab keeps it: the element's path, its place on the page, its height.
function placeOf(node, anchor) {
  const rect = node.getBoundingClientRect();
  return { selector: selectorFor(node), docX: clamp01(sideLeft(rect.left + scrollX + anchor.x * rect.width, anchor) / docWidth()), docY: Math.round(rect.top + scrollY + anchor.y * rect.height), eh: Math.round(rect.height) };
}

// A pin whose words or element were changed or removed on the page (the agent edited the file; a hot patch): what it said
// and where it sits now, for the widget to tell the lab, so the agent's next wait says it ("check it still fits, or
// re-pin"). Null when its words are still there. The pin itself stays open and where findTarget puts it.
export function spotChanged(anchor) {
  if (!anchor.selector || anchor.kind === 'board' || anchor.kind === 'page') return null;
  const was = short(anchor.quote?.exact || (anchor.zw && anchor.zoneText) || anchor.text || anchor.zoneText || anchor.fp?.t || '', 80);
  const { node, sure, alike } = proof(anchor);
  if (!node || (anchor.zw && anchor.zoneText)) {
    if (position(anchor).moved && was) return { was, gone: true }; // an area whose words are gone from its box: gone too
    if (!node) return null;
  }
  if (sure && (!anchor.quote?.exact || quoteRange(anchor, node, true))) return null; // its quoted words are still there too
  // A live number that ticked ($850.3K now $897.5K): the same value, nothing for the agent to check (Leo, 29 Nov: each
  // price tick told the agent "your edit changed the spot", and woke it).
  const shape = (t: string) => t.replace(/[+\-−]/g, '').replace(/\d/g, '0');
  // (Only a number that changed: the same words on a look-alike, a twin, are told as they were: anchoring-proof.)
  const said = short(node.textContent, 80);
  if (!anchor.quote && !alike && /\d/.test(was) && said !== was && shape(was) === shape(said)) return null;
  const now = sectionIn(node);
  return { was, now: short(node.textContent, 80), element: openingTag(node), ...(alike ? { alike: true } : {}), ...(anchor.section && !inSection(node, anchor.section) ? { away: true, in: now } : {}) };
}

// An element's letters without spaces, each with its text piece and place in it; read once per moment and shared by
// the pins in it (pins on the page itself each read the whole page). A change to the page reads them again (`seen` is
// thrown away): a live patch writes new words into the same text pieces, and a word of the same length kept the old
// letters' places right, so the old words around a quote found the twin the new page no longer says.
let letters = new WeakMap<Node, { when: number; seen: Read; text: string; at: [Text, number][] }>();
/** The page's words were changed by the widget itself (a question's choice tried in place, thread.ts): read them again. */
export const forgetLetters = () => void ((letters = new WeakMap()), (followed = new WeakMap()), (misses = new WeakMap()), (held = new WeakMap()), (seen = null));
function lettersOf(node, fresh = false) {
  const had = letters.get(node);
  const now = read();
  if (had && !fresh && had.seen === now && performance.now() - had.when < 400) return had;
  let text = '';
  const at: [Text, number][] = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (host.contains(t.parentNode) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let t = walker.nextNode() as Text | null; t; t = walker.nextNode() as Text | null)
    for (let i = 0; i < t.data.length; i++) {
      if (/\s/.test(t.data[i])) continue;
      text += t.data[i];
      at.push([t, i]);
    }
  const got = { when: performance.now(), seen: now, text, at };
  letters.set(node, got);
  return got;
}
// The quoted words of a text comment, found again in the page, for the pin and the highlight (CSS Custom Highlight API:
// nothing in the page's DOM is touched).
// The words are matched with spaces left out, across text pieces, so a quote that runs over several items (Shift +
// select) is found too; the search widens from the pinned element to the few boxes around it.
// strict: only where the words before them match too (a pin on the page itself: the same word elsewhere is not it).
function quoteRange(anchor, node = null, strict = false, fresh = false) {
  const q = anchor?.quote;
  const from = q?.exact ? node || findTarget(anchor) : null;
  if (!from) return null;
  const want = q.exact.replace(/\s+/g, '');
  if (!want) return null;
  const tail = (q.prefix || '').replace(/\s+/g, '').slice(-12);
  let stale = false;
  for (let n = from, up = 0; n && up < 4; n = n.parentElement, up++) {
    const { text, at } = lettersOf(n, fresh);
    let first = null;
    for (let i = text.indexOf(want); i !== -1; i = text.indexOf(want, i + 1)) {
      const range = document.createRange();
      try {
        range.setStart(...at[i]);
        const [end, k] = at[i + want.length - 1];
        range.setEnd(end, k + 1);
      } catch {}
      // The page's text changed since it was read (less than a moment ago): read it again.
      if (range.toString().replace(/\s+/g, '') !== want) {
        stale = true;
        continue;
      }
      if (!tail || text.slice(0, i).endsWith(tail)) return range;
      first ||= range;
    }
    if (first && !strict) return first;
  }
  return stale && !fresh ? quoteRange(anchor, from, strict, true) : null;
}
// The quoted words of a text comment as a Range in the page now, or null (a question's choices are tried in their place:
// src/widget/thread.ts). Found as the pin and the highlight find them.
export const quoteRangeOf = (anchor) =>
  quoteRange(anchor) || (anchor?.quote?.exact && /^<(body|html)[\s>]/.test(anchor.element || '') ? quoteRange(anchor, document.body, true) : null);
// A message's name. An agent's session id ("Claude · session 8a296ba1") is left off.
export const nameLine = (name) => el('b', {}, String(name || '').replace(/\s*·\s*session\s+\S+$/i, ''));
// Messages show web addresses as links that open in a new tab, and #some-id, when the page has an element with that
// id, as a link that goes to it there (an agent names the block it placed: "#speed-deeper").
// The widget listens for lab-goto and scrolls (src/comments.js, goto.ts).
// An address of this lab (localhost, 127.0.0.1, [::1] or this page's own host, on this page's own port) opens on the
// reader's own origin, whatever the writer's machine called it: "http://localhost:4401/x" works on a phone. One with the
// page's own path and a #id is that same shortcut: no reload, no address.
const onPage = (id) => {
  const e = document.getElementById(id);
  return Boolean(e) && !e.closest('[data-lab-comments]');
};
const route = (p) => p.replace(/(\/index)?(\.html)?\/?$/, '');
const linked = (text) => {
  const out = [];
  let at = 0;
  // A lab address written without http:// ("localhost:4403/page/", as agents often write it) is a link too (Leo, 23 Nov).
  for (const m of text.matchAll(/\bhttps?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]|(?<![\w/:.@-])(?:localhost|127\.0\.0\.1):\d{2,5}(?:\/(?:[^\s<>"']*[^\s<>"'.,;:!?)\]])?)?(?!\w)|(?<![\w&/#])#([A-Za-z][\w:.-]*[\w])/g)) {
    let to = m[1];
    let href = /^https?:/.test(m[0]) || m[1] ? m[0] : `http://${m[0]}`;
    let words = m[0];
    let u: URL | null = null;
    try {
      if (!to) u = new URL(href);
    } catch {}
    if (u && u.port === location.port && (u.hostname === location.hostname || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname))) {
      if (u.hash.length > 1 && route(u.pathname) === route(location.pathname)) {
        try {
          to = decodeURIComponent(u.hash.slice(1));
        } catch {
          to = u.hash.slice(1);
        }
        words = u.hash;
      } else href = words = location.origin + u.pathname + u.search + u.hash;
    }
    // This very page, with a board open over it: the link takes the board away (overlay.ts), not a new tab of the page.
    const here = !to && u && href.startsWith(location.origin) && route(u.pathname) === route(location.pathname) && !u.hash;
    if (to && !onPage(to)) continue;
    if (m.index > at) out.push(document.createTextNode(text.slice(at, m.index)));
    const a = to
      ? el('a', { href: `#${to}`, class: 'link' }, words)
      : el('a', { href, target: '_blank', rel: 'noopener noreferrer', class: 'link' }, words);
    a.addEventListener('click', (e) => {
      e.stopPropagation();
      if (here && (window as unknown as { __labBoard?: unknown }).__labBoard && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        dispatchEvent(new CustomEvent('lab-board-leave'));
        return;
      }
      if (!to) return;
      e.preventDefault();
      dispatchEvent(new CustomEvent('lab-goto', { detail: to }));
    });
    out.push(a);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(document.createTextNode(text.slice(at)));
  return out;
};
// Messages read in short blocks: a blank line starts a new paragraph, "- " or "1. " lines are a list, and one long
// paragraph (as agents tend to write) is broken after every second sentence, so a small window isn't a wall of text.
const sentences = (t) => t.split(/(?<=[.!?])\s+(?=["'([]?[A-Z0-9])/);
export const readable = (text) => {
  const blocks = [];
  for (const [n, para] of String(text || '').trim().split(/\n\s*\n/).entries()) {
    const lines = para.split('\n');
    if (lines.length === 1 && para.length > 240) { // one long paragraph: two sentences a block
      const ss = sentences(para);
      for (let i = 0; i < ss.length; i += 2) blocks.push({ text: ss.slice(i, i + 2).join(' '), gap: n > 0 || i > 0 });
      continue;
    }
    lines.forEach((line, i) => {
      const item = /^\s*(?:[-•*]|\d+[.)])\s+/.exec(line);
      const prev = i > 0 ? blocks.at(-1) : null;
      if (item) blocks.push({ li: /\d/.test(item[0]) ? item[0].trim() : '•', text: line.slice(item[0].length), gap: n > 0 && i === 0 });
      else if (prev && !prev.li) prev.text += `\n${line}`;
      else blocks.push({ text: line, gap: (n > 0 && i === 0) || Boolean(prev) });
    });
  }
  return blocks.map((b) => {
    const node = el('span', { class: `p${b.li ? ' li' : ''}${b.gap ? ' gap' : ''}` });
    if (b.li) node.append(el('span', { class: 'mk' }, b.li));
    node.append(...linked(b.text));
    return node;
  });
};
// A drag that starts or ends inside a word takes the whole word (as most editors do; Leo, 18 Nov), so a note is on
// "Send … carry", not "nd … ca". A drag that stays inside one word keeps exactly its letters. Letters, digits, marks,
// apostrophes and _ are a word's. The quote (comments.js) uses it.
const grow = (node: Node, i: number, step: number) => {
  const d = node.nodeType === 3 ? (node as Text).data : '';
  while (/[\p{L}\p{N}\p{M}'’_]/u.test(d[step < 0 ? i - 1 : i] ?? ' ')) i += step;
  return i;
};
export const wholeWords = (range: Range) => {
  if (/\s/.test(String(range).trim())) {
    range.setStart(range.startContainer, grow(range.startContainer, range.startOffset, -1));
    range.setEnd(range.endContainer, grow(range.endContainer, range.endOffset, 1));
  }
  return range;
};
const canMark = typeof Highlight === 'function' && Boolean(CSS.highlights);
/** Whether a highlight holds just this range (same start and end, in the page as it is now). */
export const sameLit = (lit: { size: number; values(): IterableIterator<AbstractRange> } | undefined, range: AbstractRange): boolean => {
  if (!lit || lit.size !== 1) return false;
  const [r] = lit.values();
  return r.startContainer === range.startContainer && r.startOffset === range.startOffset && r.endContainer === range.endContainer && r.endOffset === range.endOffset && r.startContainer.isConnected;
};
export const markQuote = (anchor) => {
  if (!canMark) return;
  const range = anchor && quoteRange(anchor);
  if (!range) return CSS.highlights.delete('lab-quote');
  // The same words lit already (each drawing of an open thread sets them again): nothing to do. lab-lit on <html> makes
  // the page's text selectable for two frames, and each flip restyled the whole page (~10 ms, iOS 27 simulator, 27 Nov).
  if (sameLit(CSS.highlights.get('lab-quote'), range)) return;
  // WebKit paints no highlight set while the text can't be selected (comments on, Shift up: data-lab-pinning in
  // comments.js), and keeps one set while it can: the page's text is selectable for the frame the words are lit in.
  document.documentElement.classList.add('lab-lit');
  CSS.highlights.set('lab-quote', new Highlight(range));
  requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('lab-lit')));
};

// The area's outline: round dots with room between them (CSS dotted borders can't space their dots).
export const zoneEl = (cls) => {
  const z = el('div', { class: `zone ${cls}` });
  z.innerHTML = '<svg aria-hidden="true"><rect class="dots" width="100%" height="100%"/></svg>';
  return z;
};
/** An outline set on a box (page px). */
export const boxTo = (z: HTMLElement | null, box: { left: number; top: number; width: number; height: number }) =>
  z && Object.assign(z.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
export const drawZone = (box, cls) => {
  if (!box) return;
  const z = zoneEl(cls);
  boxTo(z, box);
  layer.append(z);
  return z;
};

// An area comment: facts come from the middle of the zone; the anchor element is the smallest one that
// contains the whole zone, so the zone is stored as fractions of it and follows it like a pin.
export function zoneAnchor({ x0, y0, x1, y1 }) {
  const left = Math.min(x0, x1);
  const top = Math.min(y0, y1);
  const right = Math.max(x0, x1);
  const bottom = Math.max(y0, y1);
  const anchor = anchorAt((left + right) / 2, (top + bottom) / 2);
  // An area on a board's frame: kept in the frame's own px (its corner, its size as shares of the frame), never measured on the
  // board's own boxes; on a picture, its two corners on the file too. Not within one frame: a point at its middle.
  if (anchor.kind === 'board') {
    const B = (window as unknown as { __labBoard?: { anchor: (x: number, y: number) => Anchor; size?: (id: string) => { w: number; h: number } | null } }).__labBoard;
    const [p, q] = [B?.anchor(left, top), B?.anchor(right, bottom)];
    const size = p?.frame && p.frame === q?.frame ? B?.size?.(p.frame) : null;
    if (!p || !q) return anchor;
    // Not within one frame (an arrow from one frame to another, a ring on the canvas): on the board itself, its corner and its
    // size in the board's px, so it keeps its lines and goes with the board's camera. It was a point, and its lines were lost (issue 423).
    if (!size) {
      const { kind, board, selector, x, y, docX, docY, width, height, dpr, element, eh } = p;
      const world: Anchor = { kind, board, selector, x, y, docX, docY, width, height, dpr, element, eh, bx: p.bx, by: p.by, zw: 1, zh: 1, docW: Math.max(1, Math.round(q.bx - p.bx)), docH: Math.max(1, Math.round(q.by - p.by)), pinX: x1 >= x0 ? 1 : 0, pinY: y1 >= y0 ? 1 : 0 };
      return world;
    }
    const [w, h] = [Math.round(q.fx - p.fx), Math.round(q.fy - p.fy)];
    return Object.assign(p, { zw: w / size.w, zh: h / size.h, fw: size.w, fh: size.h, docW: w, docH: h, pinX: x1 >= x0 ? 1 : 0, pinY: y1 >= y0 ? 1 : 0, ...(p.nw && { imgX2: q.imgX, imgY2: q.imgY }) });
  }
  delete anchor.sx; // an area is stored on its box, as shares of it
  let box = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).find((n) => n !== host && !host.contains(n));
  // The area is on the smallest element that holds most of it (80%): a narrow strip drawn a little past a picture's
  // edge stays on the picture, instead of climbing to the page itself.
  const area = Math.max(1, (right - left) * (bottom - top));
  const contains = (r) => (Math.max(0, Math.min(r.right, right) - Math.max(r.left, left)) * Math.max(0, Math.min(r.bottom, bottom) - Math.max(r.top, top))) / area >= 0.8;
  while (box && box !== document.body && !contains(box.getBoundingClientRect())) box = box.parentElement;
  box ||= document.body;
  const r = box.getBoundingClientRect();
  Object.assign(anchor, {
    selector: box === document.body ? 'body' : selectorFor(box),
    element: openingTag(box),
    x: r.width ? (left - r.left) / r.width : 0,
    y: r.height ? (top - r.top) / r.height : 0,
    zw: r.width ? (right - left) / r.width : 0, // may pass 1 a little: the area can reach past its element's edge
    zh: r.height ? (bottom - top) / r.height : 0,
    oy: Math.round(top - r.top), // px below the element's top: a share of a tall box drifts when it grows (pictures load)
    docX: (left + scrollX) / docWidth(),
    docY: top + scrollY,
    docW: Math.round(right - left),
    docH: Math.round(bottom - top),
    pinX: x1 >= x0 ? 1 : 0, // the drag ended on the right / at the bottom: the pin goes there
    pinY: y1 >= y0 ? 1 : 0,
  });
  Object.assign(anchor, schemeAt(box), { eh: Math.round(r.height) });
  // The area is on the box: its heading, the box it sits in, its component are the box's, not those of the element under the middle.
  for (const k of ['inside', 'section', 'block', 'component', 'source', 'usedAt', 'chosen', 'state', 'cssText', 'shadow']) delete (anchor as Record<string, unknown>)[k];
  Object.assign(anchor, box === document.body ? {} : around(box));
  if (box !== document.body) for (const [k, v] of Object.entries(componentAt(box))) if (v) anchor[k] = short(v, 200);
  anchor.fp = box === document.body ? undefined : fingerprint(box); // the box's, not the element under the middle
  // The middle of an area often lands on one word (a caption under a picture): that word is not what the area is
  // on, so no quote (it lit up green as if it alone was picked); the area's words are in zoneText below.
  if (anchor.kind === 'text') {
    delete anchor.quote;
    anchor.kind = 'element';
  }
  const boxText = box === document.body ? '' : short(box.textContent, 200);
  if (boxText && (box.textContent || '').length < 400) anchor.text = short(boxText, 80);
  else delete anchor.text;
  if (box !== document.body) {
    anchor.looks = looksOf(box);
    anchor.rules = rulesOf(box);
    anchor.box = boxOf(box);
  }
  // Text inside the zone: the words whose middle falls inside it, in reading order. (Reading it like a selection
  // between the zone's corners took the whole paragraph whenever a corner sat above or below a line of text.)
  const words = wordBoxes(box, { left, top, right, bottom })
    .filter((w) => w.x >= left && w.x <= right && w.y >= top && w.y <= bottom)
    .slice(0, 80)
    .map((w) => w.t);
  const text = short(words.join(' '), 300);
  if (text) anchor.zoneText = text;
  // What the area holds: the outermost elements that sit wholly inside it (two cards, not the page around them),
  // each with its text and, on a dev build, the component and line that wrote it.
  const inArea = [];
  const all = box.querySelectorAll('*');
  for (let i = 0; i < all.length && i < 3000; i++) {
    const el = all[i];
    if (host.contains(el) || inArea.some((x) => x.contains(el))) continue;
    const er = el.getBoundingClientRect();
    if (er.width < 8 || er.height < 8 || er.left < left - 4 || er.right > right + 4 || er.top < top - 4 || er.bottom > bottom + 4) continue;
    inArea.push(el);
  }
  if (inArea.length) {
    anchor.zoneItems = inArea.slice(0, 5).map((el) => {
      const c = componentAt(el);
      const t = short(el.textContent, 50);
      return short([openingTag(el), t && `"${t}"`, c.component, c.source && `written at ${c.source}`, c.usedAt && `used at ${c.usedAt}`].filter(Boolean).join(' · '), 500);
    });
    if (inArea.length > 5) anchor.zoneItems.push(`and ${inArea.length - 5} more`);
  }
  // The same area inside the original image or video file, when the zone is on one.
  if (/^(img|video)$/.test(box.localName)) {
    const { nw, nh } = mediaSize(box);
    const a = naturalSpot(box, r, left, top, nw, nh);
    const b = naturalSpot(box, r, right, bottom, nw, nh);
    if (a && b) Object.assign(anchor, { imgX: a.imgX, imgY: a.imgY, imgX2: b.imgX, imgY2: b.imgY });
  } else if (anchor.kind === 'image' || anchor.kind === 'video') {
    // Zone is bigger than the media it is centred on: drop the single-point spot, keep the file as a hint. It's on
    // the box, not the picture: as an 'image' it was placed on the picture by its file, with the box's shares, and
    // jumped somewhere else on the page.
    delete anchor.imgX;
    delete anchor.imgY;
    anchor.kind = 'element';
  }
  return anchor;
}
