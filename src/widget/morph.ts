// Patching a page toward its file in place: old and new children paired, changed attributes and text set, what you
// typed and opened kept. Used by a page's live reload (reload.ts) and by a board's live frames (board/live.ts), each
// with its own document. hit(n): told each node it changed.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export function morpher({ doc, hit, idOf, selDirty, keepOut, plain }: { doc: Document; hit: (n: N) => void; idOf: (x: N) => string; selDirty: (n: N) => boolean; keepOut: (n: N) => boolean; plain: (u: string) => string }) {
  // Old and new children are paired in order, looking a few ahead, so an added or removed element doesn't shift
  // everything after it (an open <details> further down stays the same element, and stays open).
  const same = (o, n) => o.nodeType === n.nodeType && o.nodeName === n.nodeName && idOf(o) === idOf(n);
  const alike = (o, n) => same(o, n) && (o.nodeType === 1 ? Boolean(idOf(o)) || o.getAttribute('class') === n.getAttribute('class') : o.nodeType !== 3 || o.data === n.data);
  const morphKids = (a, b) => {
    const olds = [...a.childNodes].filter((n) => !keepOut(n));
    const news = [...b.childNodes].filter((n) => !(n.nodeType === 1 && n.localName === 'script'));
    let j = 0;
    let prev = null;
    const put = (n) => {
      const c = doc.importNode(n, true);
      a.insertBefore(c, prev ? prev.nextSibling : olds[j] || a.firstChild);
      hit(c);
      return c;
    };
    news.forEach((n, i) => {
      const o = olds[j];
      if (!o) return void (prev = put(n));
      // The same kind of node as many left on both sides: it is the same one, whatever changed on it (a row whose class changed
      // keeps what was typed in it).
      const left = (l, x) => l.filter((m) => same(m, x)).length;
      if (alike(o, n) || (same(o, n) && left(olds.slice(j), n) === left(news.slice(i), n))) return void ((prev = morphNode(o, n)), j++);
      // The old one comes back a little later: this new one was added before it.
      if (news.slice(i + 1, i + 8).some((m) => alike(o, m))) return void (prev = put(n));
      // This new one is a little further on among the old ones: the ones before it were removed.
      const k = olds.slice(j + 1, j + 8).findIndex((m) => alike(m, n));
      if (k >= 0) {
        for (const gone of olds.slice(j, j + 1 + k)) gone.remove();
        j += k + 1;
        return void (prev = morphNode(olds[j], n), j++);
      }
      prev = morphNode(o, n);
      j++;
    });
    for (const o of olds.slice(j)) o.remove();
  };
  const morphNode = (o, n) => {
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || idOf(o) !== idOf(n)) {
      const c = doc.importNode(n, true);
      o.replaceWith(c);
      hit(c);
      return c;
    }
    if (o.nodeType === 3 || o.nodeType === 8) {
      if (o.data !== n.data) {
        o.data = n.data;
        hit(o);
      }
      return o;
    }
    if (o.nodeType !== 1) return o;
    if (o.isEqualNode(n)) return o; // the same inside and out: nothing to walk (Eleventy's dev server does this)
    // An opened <details> or <dialog> stays open (you opened it; the file doesn't say so).
    for (const { name } of Array.from(o.attributes as NamedNodeMap)) if (!n.hasAttribute(name) && !(name === 'open' && /^(details|dialog)$/.test(o.localName))) {
      o.removeAttribute(name);
      hit(o);
    }
    for (const { name, value } of Array.from(n.attributes as NamedNodeMap)) if (!o.hasAttribute(name) || plain(o.getAttribute(name)) !== value) {
      o.setAttribute(name, value);
      hit(o);
    }
    // A playing video, a canvas, a field's own value, a web component's insides: left as they are. What you typed stays,
    // because only the file's text under a <textarea> and the options of a <select> follow it.
    if (o.isContentEditable || o.shadowRoot || /^(iframe|canvas|video|audio|input|noscript)$/.test(o.localName)) return o;
    const picked = o.localName === 'select' && selDirty(o) ? [...o.options].filter((x) => x.selected).map((x) => x.value) : null;
    morphKids(o, n);
    if (picked) for (const x of o.options) x.selected = picked.includes(x.value);
    return o;
  };
  return { morphKids, morphNode };
}

// A font saved: each @font-face of the page that uses it is loaded again as a new face, which takes over from the old one
// (no reload). saved(u): an address is the saved file; fresh(u): that address with a new version on it. In a frame's own
// window (its rules and FontFace are its own: instanceof from here would not match them).
export function refonts(doc: Document, saved: (u: string) => boolean, fresh: (u: string) => string) {
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  if (!win) return;
  const all = (rs: N, out: N[] = []) => {
    for (const r of rs || []) {
      out.push(r);
      try {
        all(r.styleSheet ? r.styleSheet.cssRules : r.cssRules, out);
      } catch {}
    }
    return out;
  };
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // another site's stylesheet
    }
    for (const r of all(rules)) {
      if (r.type !== 5) continue; // (CSSRule.FONT_FACE_RULE)
      const src = r.style.getPropertyValue('src');
      const base = r.parentStyleSheet.href || doc.location.href;
      if (!/url\(/.test(src) || ![...src.matchAll(/url\(["']?([^"')]+)/g)].some((m) => saved(new URL(m[1], base).href))) continue;
      const again = src.replace(/url\(["']?([^"')]+)["']?\)/g, (whole: string, u: string) => (saved(new URL(u, base).href) ? `url("${fresh(new URL(u, base).href)}")` : whole));
      const d = (k: string) => r.style.getPropertyValue(k) || undefined;
      try {
        const face = new win.FontFace(d('font-family')!.replace(/^["']|["']$/g, ''), again, { weight: d('font-weight'), style: d('font-style'), stretch: d('font-stretch'), unicodeRange: d('unicode-range'), display: d('font-display') } as N);
        face.load().then((f: FontFace) => doc.fonts.add(f)).catch(() => {});
      } catch {}
    }
  }
}
