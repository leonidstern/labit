// A page's frame live (Leo, 9 Dec: "can it be iframe?", "both"), to use it: zoomed in till its page can be read (READ: its
// 13 px text about 10 px on the screen, where an opened pin flies in to), the frames nearest the middle of the view have
// their page loaded in an iframe over the picture, CAP at most, hidden: the picture is what shows, sharp at every zoom
// (pictures.ts strips), so zooming past READ swaps nothing (Leo, 9 Dec: "why its live page why not webgpu?": the iframe was
// sharp, the picture not, and each swap jumped). Zoomed out under OFF, or off the screen, the iframe goes. It comes once the
// camera rests, never mid-zoom, and shows only while it has the pointer (below), laid out as its picture is (grow), so the
// swap shows nothing.
// The iframe takes no pointer (pointer-events: none, a shield that costs nothing): the board keeps every press over it, so
// picking, moving, panning, zooming and pins are as on a picture. A click on a live frame (no double click: that opens the
// page in the tab, as before) hands the page the pointer and the keys, Figma-prototype style: then a click, a hover, typing
// are the page's. A wheel or pinch over it is still the board's (passed out of the iframe: same origin), unless a box of the
// page scrolls that way. Esc, a press outside it, the pin or draw tool, or the frame leaving the live ones give it back.
// The page in it is told by the iframe's name (comments.js): its widget draws nothing, as in a picture's page.
// Not on a shared board (co.vc.cv: a sandboxed page, its pages another origin): there frames stay pictures.
// One part of a board (state.ts).
import { READ } from './move.ts';
import { coarse, label } from './state.ts';
import type { Card, Ctx, Pic } from './state.ts';

// The most pages live at once. A phone: one, and only to look at (a finger always pans). Else by memory, each live page
// ~50-100 MB: the browser's own word where it has one under 8 GB (Chrome's deviceMemory says no more than 8), else the lab's
// machine's (data-mem, GB: given only to a browser on that machine itself, never a laptop or phone on the same lab), 3 when
// neither says (Leo, 10 Dec: "do it" on more live frames).
const mem = (() => {
  const dm = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const lab = +(document.querySelector<HTMLScriptElement>('script[data-live]')?.dataset.mem || 0);
  return dm && dm < 8 ? dm : lab || dm || 0;
})();
const CAP = coarse ? 1 : mem >= 32 ? 8 : mem >= 16 ? 5 : 3;
const OFF = 0.6; // a live page stays live down to this scale: no swapping back and forth at READ's edge
const LIVE_NAME = 'lab-live'; // the iframe's name, which its page's widget reads (comments.js)

type Live = { live?: HTMLIFrameElement };

export function lives(b: Ctx) {
  const off = Boolean(b.opts.view || (globalThis as { __LAB_CO__?: unknown }).__LAB_CO__);
  let inside = ''; // the frame whose page has the pointer
  let soon = 0; // a click's hand-over, after the time a double click would take
  // The page's own scale: a phone draws a frame 390 wide, its page laid out at its stored width (ow).
  const k = (c: Card) => (c.f.ow ? c.f.w / c.f.ow : 1);
  // Which page it shows. A save no longer loads it again with the new picture: it is updated as the save lands (saved below).
  const ver = (c: Card) => c.f.src;
  // Its size in the page's own px: as wide as the page was laid out, and as tall as its whole page (tall: false, its device's
  // height, as the page first loads).
  const size = (c: Card, tall = true) => {
    if (!c.live) return; // (its page went meanwhile: a height that lands after it left)
    const s = k(c);
    Object.assign(c.live.style, { width: `${c.f.w / s}px`, height: `${tall ? c.f.h / s : c.s.oh || c.s.h}px`, transform: s === 1 ? '' : `scale(${s})` });
  };
  // Light, as its picture is (lib/shots.ts takes it light): the iframe's color-scheme does that in WebKit, but Chrome gives
  // the page the computer's scheme, and on a dark Mac it was dark over a light picture. Its own sheets' rules for a scheme
  // are made to match light (a script's matchMedia still sees the computer's). Rules in another origin's sheet can't be read.
  const light = (doc: Document) => {
    doc.documentElement.style.colorScheme = 'light';
    const fix = (rules: CSSRuleList) => {
      for (const r of rules) {
        const m = (r as CSSMediaRule).media;
        if (m && /prefers-color-scheme/i.test(m.mediaText)) m.mediaText = m.mediaText.replace(/prefers-color-scheme\s*:\s*dark/gi, 'max-width: 0px').replace(/prefers-color-scheme\s*:\s*light/gi, 'min-width: 0px');
        if ((r as CSSGroupingRule).cssRules) fix((r as CSSGroupingRule).cssRules);
      }
    };
    for (const sh of doc.styleSheets) {
      try {
        fix(sh.cssRules);
      } catch {}
    }
  };
  // Laid out as its picture was (lib/shots.ts): in its device's height first, then made as tall as the whole page, what grew
  // with it (sized by the window's height: 100vh) held at the height it had in the device, the page itself not scrolling.
  // Else a 100vh hero would stand as tall as the whole page.
  const grow = async (fr: HTMLIFrameElement, c: Card) => {
    let doc: Document | null = null;
    try {
      doc = fr.contentDocument;
    } catch {}
    if (doc && !c.box.classList.contains('nopic')) light(doc); // (a page with no picture, the browser's own HTML: in the system's mode, as the GPU's frames are)
    // (the board's frames, not the page's: WebKit runs none in an iframe that is not seen, and it is not seen till it has the pointer)
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    size(c, false); // (a page the person went to in it, from a link: laid out in the device's height again first)
    if (doc) doc.documentElement.style.overflow = 'hidden'; // (first, as the picture's: a scrollbar there made the page narrower as its heights were read)
    await frames();
    const was = doc?.body ? [...doc.body.querySelectorAll<HTMLElement>('*')].map((n) => [n, n.offsetHeight] as const) : [];
    size(c);
    await frames();
    for (const [n, h] of was) if (n.offsetHeight > h + 1) n.style.cssText += `;height:${h}px!important;min-height:0!important`;
  };

  const leave = () => {
    clearTimeout(soon);
    if (!inside) return;
    const c = b.find(inside);
    inside = '';
    c?.box.classList.remove('in');
    // (the keys come back to the board: the iframe let go of)
    if (c?.live && (b.scope.activeElement === c.live || document.activeElement === c.live)) c.live.blur();
    b.paint();
  };
  const enter = (id: string) => {
    const c = b.find(id);
    if (off || coarse || !c?.live?.classList.contains('on') || inside === id) return;
    leave();
    inside = id;
    c.box.classList.add('in');
    c.live.focus(); // its keys: Tab, typing, Esc
  };
  // A click on a live frame: handed over once no second click comes (a double click opens the page in the tab).
  const later = (id: string) => {
    clearTimeout(soon);
    if (!b.find(id)?.live) return;
    soon = window.setTimeout(() => b.picks.size === 1 && b.picks.has(id) && enter(id), 360);
  };

  // A double click (demo, Leo 11 Dec): the frame is zoomed to (input.ts), and its page entered once it is live there.
  const enterSoon = (id: string) => {
    clearTimeout(soon);
    const until = performance.now() + 4000;
    const tryIt = () => {
      enter(id);
      if (inside !== id && performance.now() < until) soon = window.setTimeout(tryIt, 150);
    };
    soon = window.setTimeout(tryIt, 400);
  };
  const drop = (p: Pic) => {
    const c = p as Pic & Live & { f?: { id: string } };
    if (!c.live) return;
    if (c.f && inside === c.f.id) leave();
    c.live.remove();
    c.live = undefined;
  };

  // Is there a box in the page that this wheel scrolls (the page's own then, not the board's)?
  const scrolls = (e: WheelEvent, doc: Document) => {
    const win = doc.defaultView!;
    const can = (n: Element) => {
      const s = win.getComputedStyle(n);
      const y = e.deltaY && /auto|scroll|overlay/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 1 && (e.deltaY > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0);
      const x = e.deltaX && /auto|scroll|overlay/.test(s.overflowX) && n.scrollWidth > n.clientWidth + 1 && (e.deltaX > 0 ? n.scrollLeft + n.clientWidth < n.scrollWidth - 1 : n.scrollLeft > 0);
      return Boolean(x || y);
    };
    // (not the page itself: it is drawn whole, and doesn't scroll: grow)
    for (let n = e.target as Element | null; n && n.nodeType === 1 && n !== doc.documentElement && n !== doc.body; n = n.parentElement) if (can(n)) return true;
    return false;
  };
  // The page's wheel, pinch and Esc, while it has the pointer: the board's (same origin; another origin's page keeps them).
  const hook = (fr: HTMLIFrameElement) => {
    let win: Window | null = null;
    try {
      win = fr.contentWindow;
      void win?.document.documentElement;
    } catch {
      return;
    }
    if (!win) return;
    const doc = win.document;
    const out = (e: { clientX: number; clientY: number }) => {
      const r = fr.getBoundingClientRect();
      const s = r.width / (fr.offsetWidth || 1);
      return { clientX: r.left + e.clientX * s, clientY: r.top + e.clientY * s };
    };
    const o = { capture: true, passive: false };
    win.addEventListener('wheel', (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && scrolls(e, doc)) return;
      e.preventDefault();
      const { deltaX, deltaY, deltaMode, ctrlKey, metaKey, shiftKey } = e;
      b.root.dispatchEvent(new WheelEvent('wheel', { bubbles: true, composed: true, cancelable: true, ...out(e), deltaX, deltaY, deltaMode, ctrlKey, metaKey, shiftKey }));
    }, o);
    // Safari's pinch.
    for (const t of ['gesturestart', 'gesturechange']) {
      win.addEventListener(t, (e: Event) => {
        e.preventDefault();
        const g = e as unknown as { scale: number; clientX: number; clientY: number };
        b.root.dispatchEvent(Object.assign(new Event(t, { bubbles: true, composed: true, cancelable: true }), { scale: g.scale, ...out(g) }));
      }, o);
    }
    // mock/page-board-zoom (Leo, 11 Dec: "if zoomed too close to page cant pan and surf it sticks"; text is selected only
    // with Shift, 21 Nov): a plain drag in a page that has the pointer pans the board, as on its picture. A click (no move)
    // stays the page's: its links, buttons and fields work. Shift drags select its text.
    let press: { x: number; y: number; id: number; panning: boolean } | null = null;
    win.addEventListener('pointerdown', (e: PointerEvent) => {
      const at = out(e);
      press = e.button === 0 && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey ? { x: at.clientX, y: at.clientY, id: e.pointerId, panning: false } : null;
      if (press && !(e.target as Element)?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable=true]')) doc.getSelection()?.removeAllRanges();
    }, o);
    win.addEventListener('selectstart', (e: Event) => {
      const t = e.target as Element | null;
      if (press && !(t?.closest?.('input,textarea,[contenteditable=""],[contenteditable=true]'))) e.preventDefault(); // (Shift: press is null)
    }, o);
    win.addEventListener('pointermove', (e: PointerEvent) => {
      if (press && !(e.buttons & 1)) press = null; // (the lift went elsewhere)
      if (!press || e.pointerId !== press.id) return;
      const at = out(e);
      const dx = at.clientX - press.x, dy = at.clientY - press.y;
      if (!press.panning && Math.hypot(dx, dy) < 4) return;
      press.panning = true;
      e.preventDefault();
      doc.getSelection()?.removeAllRanges();
      b.go({ ...b.cam, x: b.cam.x + dx / b.cam.z, y: b.cam.y + dy / b.cam.z }, true, true);
      press.x = at.clientX;
      press.y = at.clientY;
    }, o);
    const lift = (e: PointerEvent) => {
      if (!press || e.pointerId !== press.id) return;
      const was = press.panning;
      press = null;
      if (was) win!.addEventListener('click', (c) => (c.preventDefault(), c.stopPropagation()), { capture: true, once: true }); // (the drag's end is no click on a link)
    };
    win.addEventListener('pointerup', lift, o);
    win.addEventListener('blur', () => (press = null), o);
    // A right click in a live page is the board's menu at that point, never the browser's frame menu (Leo, 11 Dec: "sometime
    // opening browser context"), but in its fields (paste, spelling). ⇧ keeps the browser's, as on the board.
    win.addEventListener('contextmenu', (e: MouseEvent) => {
      press = null; // (a menu took the lift)
      if (e.shiftKey || (e.target as Element)?.closest?.('input,textarea,select,[contenteditable=""],[contenteditable=true]')) return;
      e.preventDefault();
      b.root.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, composed: true, cancelable: true, ...out(e), button: 2 }));
    }, o);
    win.addEventListener('pointercancel', lift, o);
    // An Esc the page didn't use (a menu of its own closing) gives the pointer back.
    win.addEventListener('keydown', (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && leave());
  };

  const start = (c: Card) => {
    const fr = (c.live = document.createElement('iframe'));
    fr.name = LIVE_NAME;
    fr.className = 'live';
    fr.title = label(c.f) || '';
    fr.tabIndex = -1;
    fr.dataset.v = ver(c);
    size(c, false);
    // Each page it loads (its own, or one a link in it went to): laid out, then shown, its wheel and keys the board's.
    fr.addEventListener('load', async () => {
      if (c.live !== fr) return;
      await grow(fr, c);
      if (c.live !== fr) return;
      // (a page with no picture, its live page in its place: the frame as tall as that page, as a picture would make it;
      // Leo, 26 Nov: "always show full thing")
      if (c.box.classList.contains('nopic')) {
        let h = 0;
        try {
          h = fr.contentDocument?.documentElement.scrollHeight || 0;
        } catch {}
        const want = Math.round(h * k(c));
        if (want > (c.liveH || c.s.h) + 1) {
          c.liveH = want;
          b.relay?.();
          size(c);
        }
      }
      fr.classList.add('on');
      hook(fr);
      b.paint();
    });
    fr.src = c.f.src;
    c.box.prepend(fr); // (under anything else put in the box)
  };

  // Which pages are live now: a page's frame on the screen and readable, nearest the middle first, CAP at most; the one with
  // the pointer first, while it is on the screen. Mid-move (load false) a live page only ever goes, never comes.
  const pick = (load = true) => {
    if (off || b.signal.aborted) return;
    const { cam, view } = b;
    const on = b.cards.filter((c) => c.f.kind !== 'image' && !c.f.video && c.f.src).flatMap((c) => {
      const f = c.f;
      const [x, y, w, h] = [(f.x + cam.x) * cam.z, (f.y + cam.y) * cam.z, f.w * cam.z, f.h * cam.z];
      const seen = x < view.w && y < view.h && x + w > 0 && y + h > 0;
      // (demo) a frame no picture can be made of (pictures.ts: nopic) is its live page at every zoom: else it is a blank card
      const np = c.box.classList.contains('nopic');
      return seen && (np || cam.z * k(c) >= (c.live ? OFF : READ)) ? [{ c, d: c.f.id === inside ? -1 : Math.hypot(Math.max(0, Math.min(x + w, view.w) + Math.max(x, 0)) / 2 - view.w / 2, Math.max(0, Math.min(y + h, view.h) + Math.max(y, 0)) / 2 - view.h / 2) }] : [];
    });
    const np = (o: { c: Card }) => o.c.box.classList.contains('nopic');
    const want = [...on.filter(np).slice(0, 24), ...on.filter((o) => !np(o)).sort((p, q) => p.d - q.d).slice(0, CAP)].map((o) => o.c);
    for (const c of b.cards) if (c.live && (!want.includes(c) || c.live.dataset.v !== ver(c))) drop(c);
    for (const c of want) {
      if (c.live) size(c);
      else if (load) start(c);
    }
  };

  // A save, as the lab says it (its state: lab-state): each live page takes it at once, as a page in a tab does, not when its
  // picture is taken again (Leo, 10 Dec: "use iframes for html"; one at a time, the last of 12 pages waited 6.5 s). A
  // stylesheet or a picture is swapped in place; its own page, a font, or a script it loaded: it loads again. Until its new
  // picture is drawn it shows over it (fresh), so what is seen is the page as saved.
  let hotAt: number | null = null;
  let filesAt: number | null = null;
  const freshFrom = new Map<string, number | undefined>(); // frame id -> its picture's version when the save came
  const show = (c: Card) => {
    freshFrom.set(c.f.id, c.f.shot?.v);
    c.box.classList.add('fresh');
    clearInterval(watching);
    watching = window.setInterval(settle, 200);
  };
  // A fresh one goes back under its picture once that is the new one (or after 20 s: a picture that never came).
  let watching = 0;
  let since = 0;
  const settle = () => {
    since ||= Date.now();
    for (const [id, v] of freshFrom) {
      const c = b.find(id);
      if (c && c.f.shot?.v === v && Date.now() - since < 20000) continue;
      c?.box.classList.remove('fresh');
      freshFrom.delete(id);
    }
    if (!freshFrom.size) {
      clearInterval(watching);
      since = 0;
    }
    b.paint();
  };
  const pathOf = (u: string, base: string) => {
    try {
      return decodeURIComponent(new URL(u, base).pathname);
    } catch {
      return '';
    }
  };
  const loadAgain = (fr: HTMLIFrameElement, c: Card) => {
    fr.classList.remove('on'); // (shown again once laid out: its load, in start)
    fr.contentWindow!.location.reload();
    show(c);
  };
  // A page's own scripts (not labit's): patching it would undo what they built, so it loads again instead (decided 21 Nov).
  const scriptsOf = (d: Document) => [...d.querySelectorAll('script:not([data-lab])')].filter((x) => !/\/_lab\/comments\.js/.test(x.getAttribute('src') || '')).map((x) => x.getAttribute('src') || x.textContent || '');
  const sheetsOf = (d: Document) => [...d.querySelectorAll('link[rel~="stylesheet"]')].map((l) => pathOf(l.getAttribute('href') || '', d.location?.href || location.href));
  const plainDoc = (d: Document) => !scriptsOf(d).length && !d.querySelector('iframe[src], object[data], embed[src], video, audio');
  const idOf = (x: Element) => (x.nodeType === 1 && x.getAttribute('id')) || '';
  const selDirty = (n: HTMLSelectElement) => (n.multiple ? [...n.options].some((o) => o.selected !== o.defaultSelected) : n.selectedIndex !== Math.max(0, [...n.options].findIndex((o) => o.defaultSelected)));
  // The morph and the font swap are the tab's own (widget/reload.ts, its own file public/_lab/reload.js): loaded from it on
  // the first save a live frame takes, so the code is shipped once.
  let morphs: Promise<typeof import('../widget/reload.ts')> | null = null;
  const morphCode = () => (morphs ??= import(new URL('reload.js', import.meta.url).href) as Promise<typeof import('../widget/reload.ts')>);
  const morphIn = async (doc: Document) => {
    try {
      const res = await fetch(doc.location.href.split('#')[0], { cache: 'no-store', headers: { accept: 'text/html', 'x-lab': '1' } });
      if (!res.ok) return false;
      const nd = new DOMParser().parseFromString(await res.text(), 'text/html');
      if (!nd.body || scriptsOf(nd).length || sheetsOf(nd).join('\n') !== sheetsOf(doc).join('\n')) return false;
      const { morpher } = await morphCode();
      const { morphKids } = morpher({ doc, hit: () => {}, idOf, selDirty, keepOut: (n) => n.nodeType === 1 && n.localName === 'script', plain: (u) => u.replace(/[?&]lab-v=\w+/g, '') });
      if (nd.title !== doc.title) doc.title = nd.title;
      const olds = [...doc.head.querySelectorAll('style:not([data-lab])')];
      const news = [...nd.head.querySelectorAll('style:not([data-lab])')];
      news.forEach((n, i) => (olds[i] ? olds[i].textContent !== n.textContent && (olds[i].textContent = n.textContent) : doc.head.append(doc.importNode(n, true))));
      for (const o of olds.slice(news.length)) o.remove();
      for (const [from, to] of [[nd.body, doc.body], [nd.documentElement, doc.documentElement]] as const) {
        for (const { name, value } of Array.from(from.attributes)) if ((name !== 'style' || from === nd.body) && to.getAttribute(name) !== value) to.setAttribute(name, value);
        for (const { name } of Array.from(to.attributes)) if (!from.hasAttribute(name) && (name !== 'style' || from === nd.body)) to.removeAttribute(name);
      }
      morphKids(doc.body, nd.body);
      return true;
    } catch {
      return false;
    }
  };
  const saved = (v: { hot?: number; hotFiles?: { path: string; kind: string }[]; files?: number; changed?: string[] | null }) => {
    const hot = v.hot ?? 0;
    const files = v.files ?? 0;
    const hotNew = hotAt !== null && hot !== hotAt ? v.hotFiles || [] : [];
    const filesNew = filesAt !== null && files !== filesAt;
    [hotAt, filesAt] = [hot, files];
    if (off || (!hotNew.length && !filesNew)) return;
    for (const c of b.cards) {
      // A frame the GPU draws from its shapes (a page that is one SVG, as lay writes): its own file saved, its shapes are
      // read again and drawn (pictures.ts: a new v is a new address), not its live page patched in the browser
      if (c.shp && hotNew.some((h) => h.kind === 'html' && h.path === c.f.src)) {
        c.shpV = undefined; // (read again: pictures.ts asks shapesOf when shpV is not its address)
        b.pictureOf(c, true);
        continue;
      }
      const fr = c.live;
      let doc: Document | null = null;
      try {
        doc = fr?.contentDocument || null;
      } catch {}
      if (!fr || !doc || !fr.classList.contains('on')) continue;
      const base = doc.location.href;
      const here = pathOf(base, base).replace(/\.html?$/i, '').replace(/\/index$/, '/') || '/';
      const used = new Set(doc.defaultView!.performance.getEntriesByType('resource').map((e) => pathOf(e.name, base)));
      const of = (kind: string) => hotNew.filter((f) => f.kind === kind).map((f) => f.path);
      const mine = (p: string) => p.replace(/\.html?$/i, '').replace(/\/index$/, '/') === here;
      // Loaded again: its own page saved, a font, a page or script it fetched, a save too big to list, or another file it uses.
      const again = of('html').some((p) => mine(p) || used.has(p)) || (filesNew && (!v.changed || v.changed.some((p) => mine(p) || used.has(p))));
      // Its own page saved, and nothing else that would load it again: a plain page (no scripts of its own) changes in place,
      // as in a tab (scroll, open things, typed text stay; reload.ts). One with scripts, or a morph that can't: it loads again.
      const ownOnly = !filesNew && of('html').every((p) => mine(p));
      if (again && ownOnly && plainDoc(doc)) {
        show(c);
        void morphIn(doc).then((ok) => (ok ? void grow(fr, c).then(() => b.paint()) : loadAgain(fr, c)));
        continue;
      }
      if (again) {
        loadAgain(fr, c);
        continue;
      }
      let touched = false;
      for (const p of of('css')) {
        for (const l of doc.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')) {
          if (pathOf(l.href, base) !== p) continue;
          const n = l.cloneNode() as HTMLLinkElement;
          const u = new URL(l.href);
          u.searchParams.set('lab-v', String(hot));
          n.href = u.href;
          // The old one goes once the new one is in: no moment without its styles. Laid out again (its height may change).
          n.addEventListener('load', () => (l.remove(), void grow(fr, c).then(() => b.paint())), { once: true });
          n.addEventListener('error', () => n.remove(), { once: true });
          l.after(n);
          touched = true;
        }
      }
      for (const p of of('img')) {
        for (const im of doc.querySelectorAll<HTMLImageElement>('img')) {
          if (pathOf(im.currentSrc || im.src, base) !== p) continue;
          const u = new URL(im.src, base);
          u.searchParams.set('lab-v', String(hot));
          im.removeAttribute('srcset');
          im.src = u.href;
          touched = true;
        }
      }
      // A font: swapped in place, as in a tab (it used to load the page again).
      const fonts = of('font').filter((p) => used.has(p));
      if (fonts.length) {
        void morphCode().then(({ refonts }) => refonts(doc, (u) => fonts.includes(pathOf(u, base)), (u) => {
          const x = new URL(u);
          x.searchParams.set('lab-v', String(hot));
          return x.href;
        }), () => loadAgain(fr, c));
        touched = true;
      }
      if (touched) show(c);
    }
  };

  return {
    saved,
    pick, drop, later, leave, enterSoon,
    inside: () => inside,
    /** The live pages (tests): each frame's id, loaded, and whether it has the pointer. */
    state: () => b.cards.flatMap((c) => (c.live ? [{ id: c.f.id, loaded: c.live.classList.contains('on'), inside: inside === c.f.id }] : [])),
  };
}
