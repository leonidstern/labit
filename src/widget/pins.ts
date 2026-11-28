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

/** Draws the open panel (places: where each pin is now, comments.js render's). */
export function drawPins(w: unknown, places: Map<string, any>) {
  W = w;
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
    rows.push(W.el('div', { class: 'ph', 'data-id': 'h:' + name }, `${name} · ${g.items.length}`));
    if (!g.rank) g.items.sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left);
    for (const [c] of g.items) rows.push(row(c, g.rank === 4));
  }
  if (!rows.length) rows.push(W.el('div', { class: 'none', 'data-id': 'none' }, tab === 'open' ? 'No open pins on this page.' : 'No pins here.'));
  W.patchKids(W.$('.msgs', box), rows);
}

function row(c, lost: boolean) {
  const n = W.unread(c).length;
  const r = W.el('button', { type: 'button', class: `pr${lost ? ' lost' : ''}${W.S.openId === c.id ? ' cur' : ''}`, 'data-id': c.id });
  const top = W.el('span', { class: 'top' });
  top.append(W.el('b', { class: 'n' }, String(W.numberOf(c))), W.el('span', { class: 'nm' }, c.name || ''), W.el('span', { class: 'ago' }, ago(c.createdAt)));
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
  r.addEventListener('click', () => {
    pin()?.classList.remove('lit');
    if (W.coarse) W.S.pinsOpen = false;
    W.goTo(c);
    setTimeout(() => W.S.pinsOpen && W.position(c.anchor || {}).left - scrollX > W.pinsEl.getBoundingClientRect().left - 40 && ((W.S.pinsOpen = false), W.render()), 900);
  });
  return r;
}
