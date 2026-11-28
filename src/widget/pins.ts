// The pins panel, its own file (public/_lab/pins.js), loaded the first time it opens (Leo, 28 Nov: "side panel … rows
// don't look good with tons of pages or comments", "instead of moved"): every pin of the page in one list, by where it
// is: on the page, in a dialog that is closed now, on another view of the address (?tab=, #/route), hidden, or lost. A
// row goes to its pin (list.ts goTo opens its dialog or view first); hovering one lights its pin. The ⋯ menu's
// "pins · N" opens it; on a phone it is a sheet, as the chat is.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;
const ago = (at: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

// Its looks come with it (the page script carries only where the panel sits).
// The ⋯ menu's parts and measures, nothing new: 13 px words, 12 px muted lines, rows of 7 × 10 px with the soft hover, // text buttons of 6 × 9 px.
const CSS = `.pinswin { animation: lab-fade var(--_fade); } .pinswin .tabs { align-items: center; flex-wrap: nowrap; padding: 8px 4px 4px 14px; } .pinswin .hd { flex: 1; font-weight: 600; } .pinswin :is(.tb, .act) { border: 0; background: none; font: inherit; color: var(--_muted); padding: 6px 9px; border-radius: var(--_r-s); cursor: pointer; } .pinswin :is(.tb, .act):hover, .pinswin .tb.on { background: var(--_soft); color: var(--_fg); } .pinswin .msgs { padding: 0 4px 4px; gap: 0; } .pinswin .msgs > :first-child { margin-top: 0; } .pinswin .ph { padding: 8px 10px 2px; font-size: 12px; color: var(--_muted); } .pinswin .pr { padding: 7px 10px; border-radius: var(--_r-s); cursor: pointer; } .pinswin .pr:is(:hover, .cur) { background: var(--_soft); } .pinswin .pr.lost { opacity: .6; } .pinswin :is(.top, .meta, .top span) { font-size: 12px; color: var(--_muted); } .pinswin .ph .new { font-size: 12px; } .pinswin .top { display: flex; align-items: center; gap: 4px; min-height: 20px; } .pinswin .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pinswin .t { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } .pinswin .pr.new :is(.n, .meta), .pinswin .ph .new { color: var(--_green-fg); } .pinswin .acts { margin-left: auto; display: flex; opacity: 0; } .pinswin .act { padding: 0 6px; } .pinswin .pr:is(:hover, :focus-within, .cur) .acts { opacity: 1; } .pinswin .pa { padding: 0 0 4px; } @media (pointer: coarse) { .pinswin .acts { opacity: 1; } }`;

/** Draws the open panel (places: where each pin is now, comments.js render's). */
export function drawPins(w: unknown, places: Map<string, any>) {
  W = w;
  if (!W.root.querySelector('style[data-pins]')) W.root.append(W.el('style', { 'data-pins': '' }, CSS));
  const box: HTMLElement = W.pinsEl;
  const all = W.threads().filter((c) => !W.isPage(c));
  const done = (c) => c.resolved || W.workState(c)[0] === 'done';
  // One list, open ones; a small switch shows the done ones too (the same as D, and as the ⋯ menu's show done).
  const shut = all.filter(done).length;
  // As the ⋯ menu says it: "show done · 1", "hide done · 1".
  const sw = W.el('button', { type: 'button', class: 'tb', 'aria-pressed': String(Boolean(W.S.showDone)) }, `${W.S.showDone ? 'hide' : 'show'} done · ${shut}`);
  sw.addEventListener('click', () => W.toggleDone());
  // Its way to close on a computer, pointing to the edge it goes to (phones swipe the sheet down).
  const x = W.el('button', { type: 'button', class: 'tb', title: 'hide (Esc)', 'aria-label': 'hide pins' }, W.S.pinsLeft ? '‹' : '›');
  x.addEventListener('click', () => ((W.S.pinsOpen = false), W.render()));
  W.patchKids(W.$('.tabs', box), [W.el('b', { class: 'hd' }, `pins · ${all.length}`), sw, ...(W.coarse ? [] : [x])]);
  // Groups in this order: on the page (top to bottom), each closed dialog, each other view, hidden now, lost.
  const groups = new Map<string, { rank: number; items: [any, any][] }>();
  for (const c of all.filter((c) => W.S.showDone || !done(c))) {
    const at = places.get(c.id) || W.placeOf(c);
    const [rank, name] = at.moved ? [4, 'lost'] : at.wait ? [at.wait.dialog !== undefined ? 1 : 2, at.wait.label] : at.why === 'hidden' ? [3, 'hidden now'] : [0, 'on the page'];
    (groups.get(name) || groups.set(name, { rank, items: [] }).get(name)!).items.push([c, at]);
  }
  const rows: HTMLElement[] = [];
  for (const [name, g] of [...groups].sort((a, b) => a[1].rank - b[1].rank || a[0].localeCompare(b[0]))) {
    const fresh = g.items.filter(([c]) => W.unread(c).length).length;
    const h = W.el('div', { class: 'ph', 'data-id': 'h:' + name }, `${name} · ${g.items.length}`);
    if (fresh) h.append(W.el('b', { class: 'new' }, ` · ${fresh} new`));
    rows.push(h);
    if (!g.rank) g.items.sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left);
    // A reply box stays under its row while it holds unsent words (saved as typed: the page closing or reloading keeps them).
    for (const [c] of g.items) rows.push(row(c, g.rank === 4), ...(W.S.pinsReply === c.id || W.store.get(`lab-typing:${W.S.page}:${c.id}`) ? [replyBox(c)] : []));
  }
  if (!rows.length) rows.push(W.el('div', { class: 'none', 'data-id': 'none' }, 'No open pins on this page.'));
  W.patchKids(W.$('.msgs', box), rows);
  // A reply box just opened takes the cursor once it is on the page.
  if (W.S.pinsFocus) (W.$(`[data-id="r:${W.S.pinsFocus}"] textarea`, box) as HTMLElement | null)?.focus({ preventScroll: true }), (W.S.pinsFocus = null);
}

// A reply typed in the panel, under its row (Leo, 28 Nov: "resolving pins from there and maybe answering"): the thread's own
// box (composer.ts), kept across redraws so the words and the cursor stay while new messages come in.
const boxes = new Map<string, HTMLElement>();
function replyBox(c) {
  let b = boxes.get(c.id);
  if (!b) {
    b = W.el('div', { class: 'pa', 'data-id': 'r:' + c.id });
    b.append(W.composer({ placeholder: `reply to ${W.numberOf(c)}`, autofocus: W.S.pinsReply === c.id, draftKey: `lab-typing:${W.S.page}:${c.id}`, onSubmit: async (name, text) => {
      const { comment } = await W.send({ name, text, parent: c.id });
      W.addComment(comment, 1);
      if (c.resolved) c.resolved = false; // writing in a done thread opens it again (the lab does the same)
      boxes.delete(c.id);
      W.S.pinsReply = null;
      W.render();
    } }));
    boxes.set(c.id, b);
  }
  return b;
}

function row(c, lost: boolean) {
  const n = W.unread(c).length;
  const r = W.el('div', { class: `pr${lost ? ' lost' : ''}${W.S.openId === c.id ? ' cur' : ''}${n ? ' new' : ''}`, 'data-id': c.id, role: 'button', tabindex: '0' });
  const top = W.el('span', { class: 'top' });
  // Its actions, on hover (always on a phone): reply here, and resolve (or open again) when you may.
  const act = (label: string, title: string, fn: () => void) => {
    const b = W.el('button', { type: 'button', class: 'act', title, 'aria-label': title }, label);
    b.addEventListener('click', (e) => (e.stopPropagation(), fn()));
    return b;
  };
  const acts = W.el('span', { class: 'acts' });
  acts.append(act('↩', 'reply here', () => ((W.S.pinsReply = W.S.pinsFocus = W.S.pinsReply === c.id ? null : c.id), W.render())));
  if (W.mayResolve(c)) acts.append(act(c.resolved ? '↺' : '✓', c.resolved ? 'open it again' : 'resolve', () => W.toggleResolved(c)));
  top.append(W.el('span', { class: 'n' }, String(W.numberOf(c))), '·', W.el('span', { class: 'nm' }, c.name || ''), '·', W.el('span', {}, ago(c.createdAt)), acts);
  const said = W.el('div', { class: 't' }, String(c.text || '').replace(/\s+/g, ' ').slice(0, 140));
  const replies = W.repliesOf(c.id).length;
  const state = W.lineUp().get(c.id)?.s;
  const meta = [replies ? `${replies} repl${replies > 1 ? 'ies' : 'y'}` : '', n ? `${n} new` : '', state === 'now' ? 'agent on it' : state === 'asks' ? 'agent asks' : c.resolved ? 'resolved' : state === 'done' ? 'done' : ''].filter(Boolean).join(' · ');
  r.append(top, said, ...(meta ? [W.el('div', { class: 'meta' }, meta)] : []));
  const pin = () => W.pinsById.get(c.id);
  r.addEventListener('pointerenter', () => pin()?.classList.add('lit'));
  r.addEventListener('pointerleave', () => pin()?.classList.remove('lit'));
  // A phone has room for one sheet: the panel goes and the pin's thread comes. A computer keeps the panel open beside it,
  // unless the pin is under it (a popup at the window's right edge, as Cooking's fee settings).
  r.addEventListener('keydown', (e) => e.target === r && e.key === 'Enter' && r.click());
  r.addEventListener('click', () => {
    pin()?.classList.remove('lit');
    if (W.coarse) W.S.pinsOpen = false;
    W.goTo(c);
    // Under the panel: it moves to the window's other side (comments.js drawPins), and stays there.
    setTimeout(() => {
      const x = W.position(c.anchor || {}).left - scrollX, b = W.pinsEl.getBoundingClientRect();
      if (W.S.pinsOpen && W.S.openId === c.id && x > b.left - 40 && x < b.right + 40) (W.S.pinsLeft = !W.S.pinsLeft), W.render();
    }, 450);
  });
  return r;
}
