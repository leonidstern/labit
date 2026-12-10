// Keys (after the widget's own: an Esc it used is not ours): the zoom, Tab through the frames, Enter opens, Esc, Space for
// the hand, Backspace or Delete takes the picked frames off, ⌘Z puts them back. One part of a board (state.ts).
import { fitAll, fitFrame, zoomAt } from './camera.ts';
import { coarse } from './state.ts';
import type { Ctx, Key } from './state.ts';

// A key or a paste is a text box's own (buttons: a button's, a select's too).
export const typing = (e: Event, buttons = true) => e.composedPath().some((n) => n instanceof HTMLElement && (n.isContentEditable || (buttons ? /^(INPUT|TEXTAREA|SELECT|BUTTON)$/ : /^(INPUT|TEXTAREA)$/).test(n.tagName) || n.hasAttribute('data-lab-comments')));

export function keys(b: Ctx) {
  const { on, opts } = b;
  const back = () => opts.back?.();
  // The next (1) or previous (-1) frame in board order, the camera on it.
  const step = (by: number) => {
    const { cards } = b;
    if (!cards.length) return;
    const c = cards[(cards.findIndex((o) => o.f.id === b.selected) + by + cards.length) % cards.length];
    focusOn(c.f.id);
  };
  // One frame fills the view (Tab, a phone's double tap on a picture, a swipe).
  const focusOn = (id: string) => {
    const c = b.find(id);
    if (!c) return;
    b.selected = id;
    b.go(fitFrame(c.f, b.view));
    b.focus = true;
  };
  // A swipe on a phone with a frame filling the view: sideways the next (dx 1) or previous frame in its row, up or down the
  // frame of the row below (dy 1) or above nearest it; at a row's end, or past the last row, the frame is fitted again.
  const swipe = (dx: number, dy: number) => {
    const cur = b.find(b.selected);
    const at = cur && b.rows?.findIndex((r) => r.ids.includes(cur.f.id));
    if (!cur || at === undefined || at < 0) return step(dx || dy);
    const row = b.rows![at + dy];
    const mid = cur.f.x + cur.f.w / 2;
    const near = (ids: string[]) => ids.map((id) => b.find(id)!).filter(Boolean).sort((p, q) => Math.abs(p.f.x + p.f.w / 2 - mid) - Math.abs(q.f.x + q.f.w / 2 - mid))[0];
    const next = dy ? row && near(row.ids) : b.find(b.rows![at].ids[b.rows![at].ids.indexOf(cur.f.id) + dx]);
    focusOn((next || cur).f.id);
  };
  const press = (e: Key): boolean => {
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const { cam, view, selected, picks } = b;
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    if (e.shiftKey && digit === '1') b.go(fitAll(b.boxes(), view));
    else if (e.shiftKey && digit === '2') b.go(zoomAt(cam, view.w / 2, view.h / 2, 1, b.boxes(), view));
    else if (e.shiftKey && digit === '0') b.go(b.find(selected) ? fitFrame(b.find(selected)!.f, view) : fitAll(b.boxes(), view));
    else if (!e.shiftKey && (e.key === '+' || e.key === '=' || e.key === '-')) b.go(zoomAt(cam, view.w / 2, view.h / 2, cam.z * (e.key === '-' ? 0.8 : 1.25), b.boxes(), view));
    else if (e.shiftKey && e.code === 'KeyB' && opts.back) back();
    else if (e.key === 'Enter' && !e.shiftKey && (selected || picks.size === 1)) b.open(selected || [...picks][0]);
    else if (e.key === 'Tab' && b.cards.length) step(e.shiftKey ? -1 : 1);
    else if (e.key === 'Escape') {
      // Heard in the frame, which keeps an Esc its page used (a menu closing) to itself: this one is ours.
      // Mid-drag it cancels the drag: moved frames go back unsaved, a box being drawn goes and the pick is as before it.
      // A live page that has the pointer gives it back first (live.ts).
      if (b.live.inside()) b.live.leave();
      else if (b.down?.mode) {
        const d = b.down;
        b.down = null;
        if (d.mode === 'marq') b.pickFrames([...d.base!]);
        b.drop(d, true);
        b.hand();
      } else if (picks.size) b.pickFrames([]);
      else if (opts.back && !coarse) back(); // an empty board's Esc goes back to the page, as ⇧B does
      else return false;
    } else return false;
    return true;
  };
  on('keydown', (e: KeyboardEvent) => {
    if (e.key === ' ' && !typing(e)) {
      e.preventDefault(); // the hand, not a scroll
      if (!b.space) {
        b.space = true;
        b.hand();
      }
      return;
    }
    // (⌘F with a button focused too: it is no key a button takes)
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f' && b.cards.length && !e.defaultPrevented && !typing(e, false)) {
      e.preventDefault();
      return void find();
    }
    if (e.defaultPrevented || typing(e)) return;
    if (press(e)) e.preventDefault();
  });
  // ⌘F: a frame by the words of its name, row, status or id, and Enter (⇧Enter back) flies to each in turn, picked
  // (Leo, 10 Dec: names "useful … to find" screens on a big board). Esc closes it; the board keeps the last one in view.
  let box: HTMLElement | null = null;
  // Each proposal's words that ⌘F looks for, in <mark> (the ones before taken out first).
  const markText = (q: string[]) => {
    for (const tx of b.world.querySelectorAll<HTMLElement>('.tx')) {
      for (const m of tx.querySelectorAll('mark')) m.replaceWith(...m.childNodes);
      tx.normalize();
      if (!q.length) continue;
      const walk = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push(n as Text);
      for (const n of nodes) {
        const low = (n.data || '').toLowerCase();
        const at: [number, number][] = [];
        for (const w of q) for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) at.push([i, i + w.length]);
        if (!at.length) continue;
        at.sort((p, r) => p[0] - r[0]);
        const frag = document.createDocumentFragment();
        let from = 0;
        for (const [s, e] of at) {
          if (s < from) continue;
          frag.append(n.data.slice(from, s), Object.assign(document.createElement('mark'), { textContent: n.data.slice(s, e) }));
          from = e;
        }
        frag.append(n.data.slice(from));
        n.replaceWith(frag);
      }
    }
  };
  const find = () => {
    if (box) return void box.querySelector('input')!.select();
    box = Object.assign(document.createElement('div'), { className: 'fd' });
    box.innerHTML = '<input type="search" placeholder="Find a screen" aria-label="Find a screen" autocomplete="off" spellcheck="false"><span></span>';
    const input = box.querySelector('input')!;
    const count = box.querySelector('span')!;
    let hits: string[] = [];
    let at = -1;
    const names = Array.isArray(b.latest?.rows) ? (b.latest!.rows as unknown[]).filter((r): r is string => typeof r === 'string') : [];
    const words = (id: string) => {
      const f = b.find(id)!.f;
      return `${f.id} ${f.row || names.find((r) => f.label?.startsWith(`${r} · `)) || ''} ${f.label || ''} ${f.status === 'pick' ? 'pick' : f.status === 'built' ? `built ${f.branch || ''}` : ''} ${f.text || ''}`.toLowerCase(); // (a proposal by its words too)
    };
    const go = (by: number) => {
      if (!hits.length) return;
      at = (at + by + hits.length) % hits.length;
      focusOn(hits[at]);
      b.pickFrames([hits[at]]);
      count.textContent = `${at + 1}/${hits.length}`;
    };
    const look = () => {
      const q = input.value.toLowerCase().split(/\s+/).filter(Boolean);
      hits = q.length ? b.cards.map((c) => c.f.id).filter((id) => q.every((w) => words(id).includes(w))) : [];
      at = -1;
      count.textContent = q.length ? (hits.length ? `${hits.length}` : 'none') : '';
      // The words marked where they were found: in the names over the frames (paint.ts), and in a proposal's words.
      b.marks = q.length ? { words: q, hits: new Set(hits) } : null;
      markText(q);
      b.paint();
      if (hits.length) go(1);
    };
    const close = () => {
      box?.remove();
      box = null;
      b.marks = null;
      markText([]);
      b.paint();
    };
    input.addEventListener('input', look, { signal: b.signal });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') go(e.shiftKey ? -1 : 1);
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
    }, { signal: b.signal });
    input.addEventListener('blur', () => !input.value && close(), { signal: b.signal });
    for (const t of ['pointerdown', 'wheel']) box.addEventListener(t, (e) => e.stopPropagation(), { signal: b.signal });
    b.root.append(box);
    input.focus();
  };
  on('keyup', (e: KeyboardEvent) => e.key === ' ' && b.space && ((b.space = false), b.hand()));
  on('blur', () => {
    if (!b.space) return;
    b.space = false;
    b.hand();
  });

  // Backspace or Delete with frames picked takes them all off, one ⌘Z puts them all back where they were; ⌘Z after a move puts those back.
  if (!coarse) {
    on('keydown', (e: KeyboardEvent) => {
      if (typing(e)) return;
      // Backspace on the board is never the browser's "back" (WebKit's can be): with nothing picked it does nothing at all.
      if (e.key === 'Backspace' && !e.metaKey && !e.ctrlKey && !e.altKey) e.preventDefault();
      const gone = (e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey && b.picks.size > 0;
      const undo = (e.metaKey || e.ctrlKey) && !e.shiftKey && e.code === 'KeyZ' && b.taken.length > 0 && !e.defaultPrevented; // prevented: the widget took this ⌘Z for a newer pin or drawing
      if (!gone && !undo) return;
      e.preventDefault();
      if (gone) {
        const ids = new Set(b.picks);
        const items = b.cards.filter((c) => ids.has(c.f.id)).map((c) => ({ id: c.f.id, ...(c.f.auto ? {} : { x: c.f.x, y: c.f.y }) })); // where each stood: an archived frame is listed without its place
        b.pickFrames([]);
        void b.write((f) => (ids.has(f.id) ? { state: 'archived' } : undefined), { items, archived: true });
        return;
      }
      // Taken off the list now (a second ⌘Z meanwhile is the one before), and back on it if the write fails (a 409): ⌘Z tries it again.
      const last = b.taken.pop()!;
      const keep = (ok: boolean) => ok || void b.taken.push(last);
      if (last.archived) {
        void b.write((f) => {
          const was = last.items.find((i) => i.id === f.id);
          return was && { state: 'live', x: was.x, y: was.y };
        }).then((ok) => (keep(ok), ok && b.pickFrames(last.items.map((i) => i.id)))); // …and picked again, as they were
      } else void b.write(b.placed(last.items)).then(keep);
    });
  }
  return { back, step, swipe, focusOn, press };
}
