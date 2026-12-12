// Part of the comment widget (src/comments.js bundles it). A page's sections get what a board's frames have (Leo, 10 Dec:
// "what from boards can be on pages as well"):
//
// - Claude on it: a section with a pin Claude said it is on (on it, a progress line), not answered yet and not a question,
//   glows faintly (opacity only), as a board frame being changed does.
// (Its earlier versions, ‹ › at a section's corner, were taken out on 12 Dec at Leo's word: parked on park/section-versions.)
//
// A section is a <section> or <article> that holds no other one, named by its id or its first heading's. Everything drawn here sits in a layer of its
// own over the page: nothing in the page moves or is restyled.
// A part of its own (sections.js, loaded once the page has sections): the widget's own functions come through W.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;

const css = `:host{all:initial}
.m{position:absolute;pointer-events:none}
.glow{border-radius:var(--_radius);background:color-mix(in srgb,var(--_green) 7%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--_green) 35%,transparent)}`;

// A section's name: its own id, or the id of the heading it starts with (lab pages put the id on the <h2>: SKILL.md).
const HEAD = ':scope > h1[id], :scope > h2[id], :scope > h3[id], :scope > h4[id], :scope > header > h1[id], :scope > header > h2[id], :scope > header > h3[id]';
const keyOf = (s: HTMLElement) => s.id || s.querySelector<HTMLElement>(HEAD)?.id || '';
const ID = /^[A-Za-z][\w:.-]{0,99}$/; // (a name a selector can use)
const sectionsIn = () => [...document.querySelectorAll<HTMLElement>('section, article')].filter((s) => !s.querySelector('section, article') && ID.test(keyOf(s)) && !s.closest('[data-lab-comments], [data-lab-sections], [data-lab-off]'));

export function bindSections(w: unknown) {
  W = w;
  const S = W.S;
  if (!document.body || S.board || String(S.page || '').startsWith('/_board/')) return;
  const host = document.createElement('div');
  host.setAttribute('data-lab-sections', '');
  host.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;pointer-events:none';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `<style>${css}</style>`;
  // Inside the widget's own shadow root, under its pins: nothing is added to the page itself (an element added to its body
  // moved a pin whose words CSS swaps, test/browser/layouts.mjs), and the widget's tokens reach it as they reach the pins.
  (W.root as ShadowRoot).prepend(host);

  let working = new Set<HTMLElement>();
  const marks = new Map<string, HTMLElement>();

  const mark = (k: string, cls: string) => {
    let m = marks.get(k);
    if (!m) shadow.append((m = Object.assign(document.createElement('div'), { className: `m ${cls}` })));
    marks.set(k, m);
    return m;
  };
  const place = (m: HTMLElement, x: number, y: number, w?: number, h?: number) => {
    const s = m.style;
    const [l, t] = [`${Math.round(x)}px`, `${Math.round(y)}px`];
    if (s.left !== l) s.left = l;
    if (s.top !== t) s.top = t;
    if (w !== undefined && s.width !== `${Math.round(w)}px`) [s.width, s.height] = [`${Math.round(w)}px`, `${Math.round(h!)}px`];
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const draw = () => {
    timer = undefined;
    const list = sectionsIn();
    const o = host.getBoundingClientRect();
    const keep = new Set<string>();
    for (const s of list) {
      const id = keyOf(s);
      const r = s.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const [x, y] = [r.left - o.left, r.top - o.top];
      if (working.has(s)) {
        keep.add(`w:${id}`);
        place(mark(`w:${id}`, 'glow'), x - 8, y - 8, r.width + 16, r.height + 16);
      }
    }
    for (const [k, m] of marks) if (!keep.has(k)) {
      m.remove();
      marks.delete(k);
    }
  };
  const soon = () => {
    if (!timer) timer = setTimeout(draw, 120);
  };

  // The sections Claude is on: worked out from the pins, as the board's frames are (boardcam.ts boardWorking).
  W.pageWorking = () => {
    const now = new Set<HTMLElement>();
    for (const [, e] of W.lineUp() as Map<string, { s: string; c: { id: string; text?: string; anchor?: { kind?: string } } }>) {
      if (e.s !== 'now' || e.c.anchor?.kind === 'board' || W.asks(e.c)) continue;
      const el = W.findTarget(e.c.anchor) as Element | null;
      const s = el?.closest<HTMLElement>('section, article');
      if (s && sectionsIn().includes(s)) now.add(s);
    }
    if (now.size === working.size && [...now].every((s) => working.has(s))) return;
    working = now;
    soon();
  };

  // The marks sit on the page itself (the widget's layer is in the page's own coordinates), so the page scrolling moves them
  // with it: nothing is done on its scroll. A box of the page scrolling (an app that scrolls in its <main>) moves its sections
  // under them, and the page growing or shrinking (a picture loaded, a font) moves those below: placed again then.
  addEventListener('scroll', (e) => e.target !== document && soon(), { passive: true, capture: true });
  addEventListener('resize', soon, { passive: true });
  new ResizeObserver(soon).observe(document.body);
  // The page changed (a save swapped its words in live): placed again.
  new MutationObserver((rs) => rs.some((r) => !host.contains(r.target) && !(r.target as Element).closest?.('[data-lab-comments]')) && soon()).observe(document.body, { subtree: true, childList: true, characterData: true }); // (the widget's own changes are in its shadow root, unseen here)
  W.pageWorking();
  soon();
}
