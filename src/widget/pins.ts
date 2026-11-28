// The pins panel, its own file (public/_lab/pins.js), loaded the first time it opens (Leo, 28 Nov: "side panel … rows
// don't look good with tons of pages or comments", "instead of moved"): every pin of the page in one list, by where it
// is: on the page, in a dialog that is closed now, on another view of the address (?tab=, #/route), hidden, or lost. A
// row goes to its pin (list.ts goTo opens its dialog or view first); hovering one lights its pin. The ⋯ menu's
// "pins · N" opens it; on a phone it is a sheet, as the chat is.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;
const TABS = ['open', 'done', 'all'] as const;
const ago = (at: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

// Its looks come with it (the page script carries only where the panel sits and how it comes and goes: styles.css).
const CSS = `.pinswin .msgs { padding: 0 6px 8px; display: flex; flex-direction: column; } .pinswin .msgs > :first-child { margin-top: 0; } .pinswin .tab { border: 0; background: none; font: inherit; color: var(--_muted); padding: 5px 9px; border-radius: var(--_r-s); cursor: pointer; } .pinswin .tab:hover { color: var(--_fg); } .pinswin .tab.on { background: var(--_soft); color: var(--_fg); font-weight: 600; } .pinswin .ph { padding: 12px 8px 4px; font-size: 11px; letter-spacing: 0; color: var(--_muted); } .pinswin .pr { display: flex; flex-direction: column; gap: 2px; border: 0; background: none; font: inherit; color: inherit; text-align: left; padding: 8px; border-radius: var(--_r-s); cursor: pointer; } .pinswin .pr:is(:hover, .cur) { background: var(--_soft); } .pinswin .pr.lost { opacity: .6; } .pinswin .pr.new .n, .pinswin .pr.new .meta { color: var(--_green-fg); font-weight: 600; } .pinswin .pr.new .n::before { content: ''; display: inline-block; width: 6px; height: 6px; margin: 0 4px 1px 0; border-radius: 50%; background: var(--_green); } .pinswin .top { display: flex; gap: 6px; align-items: baseline; } .pinswin .n { font-variant-numeric: tabular-nums; } .pinswin .nm { flex: 1; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .pinswin :is(.ago, .meta) { color: var(--_muted); font-size: 12px; letter-spacing: 0; } .pinswin .t { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } .pinswin .acts { display: flex; gap: 2px; opacity: 0; transition: opacity var(--_t-quick) var(--_ease-out); } .pinswin .pr:is(:hover, :focus-within, .cur) .acts { opacity: 1; } .pinswin .act { border: 0; background: none; font: inherit; color: var(--_muted); width: 24px; height: 22px; border-radius: var(--_r-s); cursor: pointer; } .pinswin .act:hover { background: var(--_hover); color: var(--_fg); } .pinswin .pa { padding: 0 4px 8px; } @media (pointer: coarse) { .pinswin .acts { opacity: 1; } .pinswin .act { width: 36px; height: 32px; } } .pinswin .ph .new { color: var(--_green-fg); font-weight: 600; font-size: inherit; }`;

/** Draws the open panel (places: where each pin is now, comments.js render's). */
export function drawPins(w: unknown, places: Map<string, any>) {
  W = w;
  if (!W.root.querySelector('style[data-pins]')) W.root.append(W.el('style', { 'data-pins': '' }, CSS));
  const box: HTMLElement = W.pinsEl;
  const all = W.threads().filter((c) => !W.isPage(c));
  const done = (c) => c.resolved || W.workState(c)[0] === 'done';
  const tab: (typeof TABS)[number] = W.S.pinsTab || 'open';
  const count = { open: all.filter((c) => !done(c)).length, done: all.filter(done).length, all: all.length };
  W.patchKids(W.$('.tabs', box), TABS.map((t) => {
    const b = W.el('button', { type: 'button', class: `tab${t === tab ? ' on' : ''}`, 'aria-pressed': String(t === tab) }, `${t} · ${count[t]}`);
    b.addEventListener('click', () => ((W.S.pinsTab = t), W.render()));
    return b;
  }));
  // Groups in this order: on the page (top to bottom), each closed dialog, each other view, hidden now, lost.
  const groups = new Map<string, { rank: number; items: [any, any][] }>();
  for (const c of all.filter((c) => tab === 'all' || (tab === 'done') === done(c))) {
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
  if (!rows.length) rows.push(W.el('div', { class: 'none', 'data-id': 'none' }, tab === 'open' ? 'No open pins on this page.' : 'No pins here.'));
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
  top.append(W.el('b', { class: 'n' }, String(W.numberOf(c))), W.el('span', { class: 'nm' }, c.name || ''), W.el('span', { class: 'ago' }, ago(c.createdAt)), acts);
  const said = W.el('span', { class: 't' }, String(c.text || '').replace(/\s+/g, ' ').slice(0, 140));
  const replies = W.repliesOf(c.id).length;
  const state = W.lineUp().get(c.id)?.s;
  const meta = [replies ? `${replies} repl${replies > 1 ? 'ies' : 'y'}` : '', n ? `${n} new` : '', state === 'now' ? 'agent on it' : state === 'asks' ? 'agent asks' : c.resolved ? 'resolved' : state === 'done' ? 'done' : ''].filter(Boolean).join(' · ');
  r.append(top, said, ...(meta ? [W.el('span', { class: 'meta' }, meta)] : []));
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
