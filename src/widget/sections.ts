// Part of the comment widget (src/comments.js bundles it). A page's sections get what a board's frames have (Leo, 10 Dec:
// "what from boards can be on pages as well"):
//
// - Claude on it: a section with a pin Claude said it is on (on it, a progress line), not answered yet and not a question,
//   glows faintly (opacity only), as a board frame being changed does.
// - Earlier versions: a section the lab saw rewritten keeps what it said before (lib/sections.ts); ‹ › at its top right
//   shows them in place, view only, and "now" puts the page's own back.
//
// A section is a <section> or <article> that holds no other one, named by its id or its first heading's. Everything drawn here sits in a layer of its
// own over the page: nothing in the page moves or is restyled.
// A part of its own (sections.js, loaded once the page has sections): the widget's own functions come through W.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;

const css = `:host{all:initial}
.m{position:absolute;pointer-events:none}
.glow{border-radius:var(--_radius);background:color-mix(in srgb,var(--_green) 7%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--_green) 35%,transparent)}
.ver{pointer-events:auto;display:flex;align-items:center;gap:2px;font:500 12px/1 system-ui,-apple-system,sans-serif;font-variant-numeric:tabular-nums;color:var(--_fg);background:var(--_bg);box-shadow:var(--_shadow-low);border-radius:var(--_radius);padding:2px}
.ver button{font:inherit;color:inherit;background:none;border:0;border-radius:var(--_r-s);padding:4px 7px;cursor:pointer}
.ver button:hover{background:var(--_hover)}
.ver button:disabled{opacity:.3;cursor:default;background:none}
.ver span{padding:0 4px;white-space:nowrap;color:var(--_muted)}`;

// A section's name: its own id, or the id of the heading it starts with (lab pages put the id on the <h2>: SKILL.md).
const HEAD = ':scope > h1[id], :scope > h2[id], :scope > h3[id], :scope > h4[id], :scope > header > h1[id], :scope > header > h2[id], :scope > header > h3[id]';
const keyOf = (s: HTMLElement) => s.id || s.querySelector<HTMLElement>(HEAD)?.id || '';
const ID = /^[A-Za-z][\w:.-]{0,99}$/; // (as lib/sections.ts)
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
  let versions: Record<string, string[]> = {};
  const showing = new Map<string, { n: number; copy: HTMLElement; display: string }>(); // a section showing an earlier version: the copy shown in its place, and its own display to give back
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
      const r = (showing.get(id)?.copy || s).getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const [x, y] = [r.left - o.left, r.top - o.top];
      if (working.has(s)) {
        keep.add(`w:${id}`);
        place(mark(`w:${id}`, 'glow'), x - 8, y - 8, r.width + 16, r.height + 16);
      }
      const vs = versions[id];
      if (vs?.length) {
        keep.add(`v:${id}`);
        const m = marks.get(`v:${id}`) || verChip(id);
        place(m, x + r.width - m.offsetWidth, y - m.offsetHeight - 4);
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

  // ‹ › over a section with earlier versions: the oldest first, "now" its own.
  const verChip = (id: string) => {
    const m = mark(`v:${id}`, 'ver');
    const at = Object.assign(document.createElement('span'));
    const prev = Object.assign(document.createElement('button'), { type: 'button', textContent: '‹', title: 'earlier' });
    const next = Object.assign(document.createElement('button'), { type: 'button', textContent: '›', title: 'later' });
    m.append(prev, at, next);
    const say = () => {
      const all = versions[id] || [];
      const v = showing.get(id);
      at.textContent = v ? `earlier ${v.n + 1} of ${all.length}` : `${all.length} earlier`;
      prev.disabled = v ? v.n === 0 : !all.length;
      next.disabled = !v;
      m.classList.toggle('on', Boolean(v));
    };
    const go = async (n: number | null) => {
      const s = sectionsIn().find((x) => keyOf(x) === id);
      if (!s) return;
      // The page's own section is only hidden, never rewritten: its nodes, listeners and pins stay as they are, and come back
      // as they were. The earlier version is a copy beside it (same tag and classes, no id), view only.
      const v = showing.get(id);
      if (n === null) {
        if (v) {
          v.copy.remove();
          s.style.display = v.display;
        }
        showing.delete(id);
      } else {
        const res = await fetch(`/_lab/api/versions?${new URLSearchParams({ page: S.page, id, n: String(n) })}`, { cache: 'no-store' }).catch(() => null);
        const html = res?.ok ? (await res.json()).html : null;
        if (typeof html !== 'string') return;
        const copy = v?.copy || (document.createElement(s.tagName) as HTMLElement);
        if (!v) {
          copy.className = s.className;
          copy.setAttribute('data-lab-off', '');
          copy.setAttribute('aria-label', 'an earlier version');
          s.after(copy);
        }
        copy.innerHTML = html;
        showing.set(id, { n, copy, display: v?.display ?? s.style.display });
        s.style.display = 'none';
      }
      say();
      soon();
    };
    prev.addEventListener('click', () => {
      const all = versions[id] || [];
      const v = showing.get(id);
      void go(v ? Math.max(v.n - 1, 0) : all.length - 1);
    });
    next.addEventListener('click', () => {
      const all = versions[id] || [];
      const v = showing.get(id);
      void go(v && v.n < all.length - 1 ? v.n + 1 : null);
    });
    say();
    return m;
  };

  const loadVersions = async () => {
    if (globalThis.__LAB_CO__) return; // (a shared copy has no lab to keep them)
    const res = await fetch(`/_lab/api/versions?${new URLSearchParams({ page: S.page })}`, { cache: 'no-store' }).catch(() => null);
    const got = res?.ok ? (await res.json()).sections : null;
    if (got && typeof got === 'object') versions = got;
    soon();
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
  // The page changed (a save swapped its words in live): placed again, and its sections' earlier versions asked again, as the
  // lab has just kept the ones it replaced.
  let asked: ReturnType<typeof setTimeout> | undefined;
  const changed = () => {
    soon();
    clearTimeout(asked);
    asked = setTimeout(() => void loadVersions(), 400);
  };
  new MutationObserver((rs) => rs.some((r) => !host.contains(r.target) && !(r.target as Element).closest?.('[data-lab-comments]')) && changed()).observe(document.body, { subtree: true, childList: true, characterData: true }); // (the widget's own changes are in its shadow root, unseen here)
  void loadVersions();
  W.pageWorking();
  soon();
}
