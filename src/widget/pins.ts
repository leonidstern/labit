// The pins panel, its own file (public/_lab/pins.js), loaded the first time it opens (Leo, 28 Nov: "side panel … rows
// don't look good with tons of pages or comments", "instead of moved"): every pin of the page in one list, by where it
// is: on the page, in a dialog that is closed now, on another view of the address (?tab=, #/route), hidden, or lost. A
// row goes to its pin (goTo opens its dialog or view first); hovering one lights its pin. The ⋯ menu's
// "pins · N" opens it; on a phone it is a sheet, as the chat is.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;
const ago = (at: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};

// Its looks come with it, made of the widget's own parts: the question rows (button.choice) for its rows, the card's text
// buttons (button.btn) for resolve, show done and hide, the spot note's line (.spotnote) for its group names, the chat's
// list box (.list) for the panel. Only where it sits and how a row's lines stack are its own.
const CSS = `.pinswin { animation: lab-fade var(--_fade); } .pinswin.aside { opacity: .14; transition: opacity var(--_t-quick) var(--_ease-out); } .pinswin.aside:hover, .pinswin.aside:focus-within { opacity: 1; } @media (pointer: coarse) and (max-width: 560px), (pointer: coarse) and (max-height: 500px) { .pinswin { top: auto; height: var(--_sheet-max); } } :is(.pinswin .new, .more-menu b.new) { color: var(--_green-fg); } .pin.scrolling { opacity: 0 !important; } .pin.apart { visibility: hidden !important; } .card.byrow { position: fixed !important; left: var(--lab-rx) !important; top: var(--lab-ry) !important; } .pin.shut { visibility: hidden !important; transition: none !important; } :host([data-modal]) .pin:not(.inm, .draft), :host(:not([data-modal])) .pin.inm { visibility: hidden !important; } button.pin:is(.lit, .open) { box-shadow: var(--_on); } button.pin.found::before { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; --_halo: color-mix(in srgb, var(--_green) 75%, transparent); animation: lab-halo calc(var(--_t-slow) * 2.5) var(--_ease-out) both; } .pinswin .tabs { flex-wrap: nowrap; align-items: baseline; gap: 10px; padding: 10px 14px 2px; } .pinswin .tabs > * { white-space: nowrap; } .pinswin .tabs > b { flex: 1; font-weight: 600; } .pinswin .msgs { padding: 0 4px 4px; gap: 0; } .pinswin .msgs > :first-child { margin-top: 0; } .pinswin .spotnote { padding-left: 10px; } .pinswin .pr { position: relative; } .pinswin .choice { flex-direction: column; align-items: stretch; gap: 2px; min-width: 0; } .pinswin .lost { opacity: .6; } .pinswin small { font-size: 12px; letter-spacing: 0; color: var(--_muted); } .pinswin :is(small, .spotnote) :is(b, span) { font-size: inherit; color: inherit; } .pinswin .done .t { opacity: .5; } .pinswin .t { max-width: 70%; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; } .pinswin .pr > .btn { position: absolute; top: 7px; right: 10px; opacity: 0; } .pinswin .pr:has(> .btn) small { padding-right: 64px; } .pinswin .pr:is(:hover, :focus-within, .cur) > .btn { opacity: 1; } @media (pointer: coarse) { .pinswin .pr > .btn { opacity: 1; } }`;

let styled = false;
let opened = '';
let flipped = '';
let going = '', goingUntil = 0; // the row just picked, until its pin is open
/** Draws, on every drawing: the ⋯ menu's pins row, with the page's pin count,
 *  green when some are new, and the panel while it is open (places: where each pin is now, comments.js render's). */
export function drawPins(w: unknown, places: Map<string, any>) {
  W = w;
  if (!styled) {
    styled = true;
    W.root.append(W.el('style', {}, CSS));
  }
  // A pin just opened ("new", the list, this panel, a tap): its green outline while open, as a computer shows it on hover
  // (no bigger: Leo, 28 Nov), and the sent pin's green ring leaves it
  // once, so it is found among the others on the page (Leo, 28 Nov: "when clicking new, pins on screen").
  if (W.S.openId !== opened && (opened = W.S.openId || '')) {
    const pin = W.pinsById.get(opened);
    if (pin) {
      pin.classList.remove('found');
      void pin.offsetWidth;
      pin.classList.add('found');
      setTimeout(() => pin.classList.remove('found'), 800);
    }
  }
  if (!W.S.openId && roomStyle) lessRoom();
  const every = W.threads().filter((c) => !W.isPage(c));
  // Pins made on the other layout (a phone's, seen on a computer) are kept apart: not drawn, not counted, not listed,
  // until "phone · N" shows them (Leo, 28 Nov: "maybe dont mix with phone maded pins and it would help a lot?").
  const showOther = W.store.get('lab-pins-other') === '1';
  // (Not one that is on its own element here: a page whose phone and computer are one tree, laid out by its CSS alone, a
  // breakpoint, a flex order, a grid; Leo, 29 Nov: "phone computer can be also different breakpoints/flexboxes etc?")
  const apart = new Set(every.filter((c) => otherLayout(c) && !ownHere(c)));
  const others = [...apart];
  const all = (showOther ? every : every.filter((c) => !apart.has(c))).filter((c) => !c.anchor?.ink); // (a drawing is no pin: not listed)
  // Which pins are on the modal on top: they show only while it is open, the page's only while none is (CSS on the host's
  // data-modal, below), and a modal's own not while a confirm is open over it (Leo, 28 Nov: drawn on the confirm).
  // A new pin being written (.draft) always shows: it is where the click just was, and its box is tied to it, so the
  // browser hid the box with it (Leo, 30 Nov, pin 37: "i cant put pin on opened search", a click in the box went to the
  // search under it).
  // (once this drawing is over: the pins are made after this part is drawn)
  queueMicrotask(() => {
    nodes.clear();
    const top = topModal();
    for (const c of every) {
      const pin = W.pinsById.get(c.id), node = pin && c.anchor?.kind !== 'board' ? W.dlgKit().findTarget(c.anchor || {}) : null;
      if (!pin) continue;
      // (a board's pin has no element here, so not on a modal: only whether it is apart can change, and 10,000 drawings
      // were toggled each render)
      const away = !showOther && apart.has(c);
      const onBoard = c.anchor?.kind === 'board';
      if (onBoard && boardWas.get(pin) === away) continue;
      if (onBoard) boardWas.set(pin, away);
      pin.classList.toggle('apart', away);
      pin.classList.toggle('inm', inm(node, top));
      if (node) { // (one waiting keeps it: not drawn anyway)
        pin.classList.toggle('shut', shutIn(node));
        nodes.set(pin, node);
      }
    }
    link([...nodes.keys()].filter((p) => !linked.has(p))); // a new pin: placed before its element was known here
  });
  const done = (c) => c.resolved || W.workState(c)[0] === 'done';
  // What the panel lists: done ones only while they are shown (or have something new). The tab's number is that, so it
  // says the rows the panel opens with (Leo, 28 Nov: "pins · 3" over one row, two of them done and hidden).
  const listed = all.filter((c) => W.S.showDone || !done(c) || W.unread(c).length || W.needsReply(c));
  const fresh = all.filter((c) => W.unread(c).length).length;
  const asks = all.filter(W.needsReply).length; // waiting on the person (list.ts needsReply)
  const gone = all.filter((c) => !W.elsewhere(c) && (!c.resolved || W.S.showDone || W.unread(c).length) && (places.get(c.id) || W.placeOf(c)).moved).length;
  const shown = !W.pinsEl.hidden;
  // (No tab on the window's edge: the panel opens from the ⋯ menu, as on a phone; Leo, 28 Nov: "open from ... remove ear".)
  W.movedBtn.hidden = !W.S.on || !all.length;
  const label = W.el('span'); // one piece: the menu's rows put a second one at their far end (a key)
  label.append(`${shown ? 'hide pins' : 'pins'} · ${listed.length}`, ...(fresh ? [W.el('b', { class: 'new' }, ` · ${fresh} new`)] : []), asks ? ` · ${asks} need reply` : '', gone ? ` · ${gone} lost` : '');
  W.movedBtn.replaceChildren(label);
  if (!W.S.openId) W.pinsEl.classList.remove('aside');
  if (!shown) return;
  // An open pin, or its card, under the panel (a popup at the window's right edge, as Cooking's priority fee): the panel
  // steps aside while that pin is open and is back once its card closes. It never moves to the other side (Leo, 28 Nov:
  // "panel jumping sides was bad idea").
  if (W.S.openId && flipped !== W.S.openId) requestAnimationFrame(() => {
    const c = W.threads().find((t) => t.id === W.S.openId), b = W.pinsEl.getBoundingClientRect();
    const card = W.S.openCard?.isConnected && W.S.openCard.getBoundingClientRect(), x = c && W.position(c.anchor || {}).left - scrollX;
    if (!c || W.pinsEl.hidden) return;
    flipped = c.id;
    W.pinsEl.classList.toggle('aside', Boolean((card && card.right > b.left && card.left < b.right) || (x > b.left - 40 && x < b.right + 40)));
  });
  if (!W.S.openId) flipped = '';
  const box: HTMLElement = W.pinsEl;
  // One list, open ones; a small switch shows the done ones too (the same as D, and as the ⋯ menu's show done).
  const shut = all.filter(done).length;
  // As the ⋯ menu says it: "show done · 1", "hide done · 1".
  const sw = W.el('button', { type: 'button', class: 'btn', 'aria-pressed': String(Boolean(W.S.showDone)) }, `${W.S.showDone ? 'hide' : 'show'} done · ${shut}`);
  sw.addEventListener('click', () => W.toggleDone());
  // Its way to close on a computer, pointing to the edge it goes to (phones swipe the sheet down).
  const x = W.el('button', { type: 'button', class: 'btn', title: 'hide (Esc)' }, 'hide');
  x.addEventListener('click', () => ((W.S.pinsOpen = false), W.render()));
  // Lost ones the same way, kept for next time (Leo, 28 Nov: "also add hide lost"); only while there are some.
  const hideLost = W.store.get('lab-hide-lost') === '1';
  const lw = W.el('button', { type: 'button', class: 'btn', 'aria-pressed': String(!hideLost) }, `${hideLost ? 'show' : 'hide'} lost · ${gone}`);
  lw.addEventListener('click', () => (W.store.set('lab-hide-lost', hideLost ? '' : '1'), W.render()));
  // Only the new ones, to read them through (Leo, 28 Nov); shown while there are some, green as new is everywhere.
  const onlyNew = fresh > 0 && W.store.get('lab-pins-new') === '1';
  // Only the ones waiting on you, the same way (one of the two at a time).
  const onlyAsks = !onlyNew && asks > 0 && W.store.get('lab-pins-asks') === '1';
  const nw = W.el('button', { type: 'button', class: 'btn new', 'aria-pressed': String(onlyNew) }, onlyNew ? `all · ${all.length}` : `new · ${fresh}`);
  nw.addEventListener('click', () => (W.store.set('lab-pins-new', onlyNew ? '' : '1'), W.store.set('lab-pins-asks', ''), W.render()));
  const aw = W.el('button', { type: 'button', class: 'btn', 'aria-pressed': String(onlyAsks) }, onlyAsks ? `all · ${all.length}` : `need reply · ${asks}`);
  aw.addEventListener('click', () => (W.store.set('lab-pins-asks', onlyAsks ? '' : '1'), W.store.set('lab-pins-new', ''), W.render()));
  const ow = W.el('button', { type: 'button', class: 'btn', 'aria-pressed': String(showOther) }, `phone · ${others.length}`);
  ow.addEventListener('click', () => (W.store.set('lab-pins-other', showOther ? '' : '1'), W.render()));
  W.patchKids(W.$('.tabs', box), [W.el('b', {}, onlyNew ? `new · ${fresh}` : onlyAsks ? `need reply · ${asks}` : `pins · ${all.length}`), ...(fresh && !onlyAsks ? [nw] : []), ...(asks && !onlyNew ? [aw] : []), sw, ...(gone ? [lw] : []), ...(others.length ? [ow] : []), ...(W.coarse ? [] : [x])]);
  // One list in the order they were made, each row saying where its pin is (in a dialog, on another view, hidden now,
  // lost): grouped by place and sorted by where on the page, rows jumped as the page moved and pins came and went
  // (Leo, 28 Nov: "panel glitching pins there jumping, show all there sorted by time").
  const rows: HTMLElement[] = [];
  // (A done one with something new in it is listed, as the page draws it and "new · N" counts it: Leo, 28 Nov.)
  for (const c of listed.filter((c) => (!onlyNew || W.unread(c).length) && (!onlyAsks || W.needsReply(c))).sort((a, b) => W.numberOf(a) - W.numberOf(b))) {
    const at = places.get(c.id) || W.placeOf(c);
    if (at.moved && hideLost) continue;
    rows.push(row(c, at.moved, at.moved ? 'lost' : at.wait ? at.wait.label : at.why === 'hidden' ? 'hidden now' : ''));
  }
  if (!rows.length) rows.push(W.el('div', { class: 'none', 'data-id': 'none' }, 'No open pins on this page.'));
  W.patchKids(W.$('.msgs', box), rows);
  // An open pin that is not on the screen (in a closed dialog, made on a phone, lost): its card beside its row in the
  // panel, not wherever its spot was saved (real Safari, Leo, 28 Nov: "pins opened not in their place"; cards opened at
  // the window's corner and mid-page with nothing under them).
  // (A class with its own place: the card's inline place is written again as it follows its pin.)
  if (W.S.openId && !W.coarse) requestAnimationFrame(() => {
    const card: HTMLElement | null = W.S.openCard?.isConnected ? W.S.openCard : null, pin = W.pinsById.get(W.S.openId);
    if (!card) return;
    const ps = pin && getComputedStyle(pin);
    const off = !W.pinsEl.hidden && !W.pinsEl.classList.contains('aside') && !(ps && pin.getClientRects().length && ps.visibility !== 'hidden' && ps.opacity !== '0');
    card.classList.toggle('byrow', off);
    if (!off) return;
    const row = W.pinsEl.querySelector(`.pr[data-id="${W.S.openId}"]`), p = W.pinsEl.getBoundingClientRect(), c = card.getBoundingClientRect();
    card.style.setProperty('--lab-rx', `${Math.max(12, p.left - c.width - 12)}px`);
    card.style.setProperty('--lab-ry', `${Math.max(8, Math.min((row || W.pinsEl).getBoundingClientRect().top, innerHeight - c.height - 8))}px`);
  });
}

function row(c, lost: boolean, where: string) {
  const n = W.unread(c).length;
  const replies = W.repliesOf(c.id).length;
  const state = W.lineUp().get(c.id)?.s;
  // The row picked stays picked while its dialog or view opens (the last pin's closed first: the green left it for a
  // moment and came back, a flicker as you go through them; Leo, 28 Nov: "panel glitching weird when surfing pins").
  if (going && (W.S.openId === going || performance.now() > goingUntil)) going = '';
  const on = going ? going === c.id : W.S.openId === c.id;
  const r = W.el('div', { class: `pr${lost ? ' lost' : ''}${on ? ' cur' : ''}${c.resolved || state === 'done' ? ' done' : ''}`, 'data-id': c.id });
  // A question's row (button.choice): its number, who and when, its words, then its replies and where it stands.
  const go = W.el('button', { type: 'button', class: `choice${on ? ' on' : ''}` }); // the open one: a picked question row's green
  // Two lines (4c): the number (green when there is something new) · who · when · replies, then the words, narrower
  // than the row; a done one's words faded, as a done pin on the page.
  const who = W.el('small');
  who.append(W.el('span', { class: n ? 'new' : '' }, String(W.numberOf(c))), ' · ', W.nameLine(c.name), ` · ${ago(c.createdAt)}${replies ? ` · ${replies} repl${replies > 1 ? 'ies' : 'y'}` : ''}${state === 'now' ? ' · agent on it' : W.needsReply(c) ? ' · needs your reply' : ''}`, ...(where ? [' · ', W.el('span', { class: 'at' }, where)] : []));
  go.append(who, W.el('span', { class: 't' }, String(c.text || '').replace(/\s+/g, ' ').slice(0, 140)));
  r.append(go);
  // Resolve (or open again) when you may, as the card's text button says it; replies are written in the card.
  if (W.mayResolve(c)) {
    const b = W.el('button', { type: 'button', class: 'btn' }, c.resolved ? 'reopen' : 'resolve');
    b.addEventListener('click', () => W.toggleResolved(c));
    r.append(b);
  }
  const pin = () => W.pinsById.get(c.id);
  r.addEventListener('pointerenter', () => pin()?.classList.add('lit'));
  r.addEventListener('pointerleave', () => pin()?.classList.remove('lit'));
  // A phone has room for one sheet: the panel goes and the pin's thread comes. A computer keeps the panel open beside it,
  // unless the pin is under it (a popup at the window's right edge, as Cooking's fee settings).
  go.addEventListener('click', () => {
    pin()?.classList.remove('lit');
    going = c.id;
    goingUntil = performance.now() + 3000;
    for (const x of W.pinsEl.querySelectorAll('.pr.cur, .choice.on')) x.classList.remove('cur', 'on');
    r.classList.add('cur'); // (at once, not on the next drawing)
    go.classList.add('on');
    if (W.coarse) W.S.pinsOpen = false;
    W.goTo(c);
  });
  return r;
}

// Going to a pin: its thread opens and its pin comes into view (here since 29 Nov, out of the page script: list.ts had it).
// Before this part has loaded, comments.js opens the thread as it is.
let stepAt = 0; // the latest goTo: a board that opens late opens its pin only if nothing else was picked meanwhile
export const goTo = (w: unknown, c, keys = false, step = 0) => {
  W = w;
  const mine = ++stepAt;
  // A pin on a board this page links (overlay.ts): the board opens over the page and the pin opens on it; the page stays.
  const a = c.anchor || {};
  // Another page's thread, its board closed (comments.js elsewhere): out to the board, as ⌘− goes, and to it on its frame.
  if (W.elsewhere?.(c)) {
    const out = (window as unknown as { __labZoomOutMine?: () => void }).__labZoomOutMine;
    if (!out || step > 1) return;
    const on = (e: Event) => { if ((e as CustomEvent).detail) return; removeEventListener('lab-board-glide', on); if (mine === stepAt) goTo(W, c, keys, 2); };
    addEventListener('lab-board-glide', on);
    setTimeout(() => removeEventListener('lab-board-glide', on), 4000);
    return void out();
  }
  // A dialog in the way closes, and its own dialog or view opens first (pins.ts reach), then the pin, once it is drawn.
  // On a phone its thread shows at once, in the sheet, and its dialog opens after: the app's own work opening it (~0.2 s on
  // Cooking) comes after the new thread is drawn, not before (Leo, 29 Nov: "can be better?"; web.dev, optimize INP).
  if (!step && a.kind !== 'board' && reach(W, a, () => mine === stepAt && goTo(W, c, keys, 1))) return void (W.coarse && ((W.S.openId = c.id), (W.S.draft = null), W.render()));
  const view = (window as unknown as { __labBoard?: { name?: string; look?: (a: unknown) => void }; __labBoardView?: { show: (n: string) => Promise<unknown> } });
  // On its board, open: the camera goes to it (a frame is drawn whole: the board moves, no frame scrolls).
  const open = () => (view.__labBoard?.look?.(a), (W.S.openId = c.id), (W.S.draft = null), W.render());
  if (a.kind === 'board' && view.__labBoard && (W.S.board || view.__labBoard.name === a.board)) return void open();
  // mock/page-board-zoom: a page pin with the board open is drawn on the page's frame: the camera goes there, as to a board pin.
  const onFrame = view.__labBoard && a.kind !== 'board' && a.kind !== 'page' && (window as unknown as { __labOnPageFrame?: (a: unknown) => unknown }).__labOnPageFrame?.(a);
  if (onFrame) return void (view.__labBoard?.look?.(onFrame), (W.S.openId = c.id), (W.S.draft = null), W.render());
  if (a.kind === 'board' && !W.S.board) {
    const was = W.S.openId;
    return void view.__labBoardView?.show(a.board).then(() => setTimeout(() => mine === stepAt && W.S.openId === was && open(), 300));
  }
  W.S.stepping = Boolean(W.S.openId);
  W.S.keepKeys = W.S.stepping && (keys || W.root.activeElement?.localName === 'textarea');
  W.S.openId = c.id;
  W.S.draft = null;
  W.render();
  // The pin comes into view: on phones in the middle of what the sheet leaves free above it; on a computer the pin
  // and its open card together, in the middle of the window when they fit, else from the pin down.
  const pinTop = W.position(c.anchor || {}).top;
  const room = W.pageBottom(); // what a half board view leaves of the window
  let top = pinTop - Math.max(40, W.coarse && W.S.openCard?.isConnected ? (innerHeight - W.S.openCard.offsetHeight) / 2 : room / 3);
  if (!W.coarse && W.S.openCard?.isConnected) {
    const bottom = W.S.openCard.getBoundingClientRect().bottom + scrollY;
    const tall = bottom - pinTop + 28;
    top = tall <= room - 80 ? pinTop - 28 - (room - tall) / 2 : pinTop - 40;
  }
  // The card was placed before the page moved: with its pin off screen it was kept on screen where the page then was, and
  // the glide left it there, far from its pin (Leo, 23 Nov: "new" from the page's end opened a card down there). Once
  // the page is where it goes, the card goes back by its pin.
  // A pin in a box that scrolls (Cooking's phone page scrolls in its <main>): that box scrolls, not the page (boxTo).
  if (!boxTo(W, c, top)) W.scrollPageTo(top, () => W.S.openId === c.id && W.followOpen?.()); // with room below the page's end on phones, for a pin near it
};


// Going to a pin (goTo): a dialog open over the page that it is not in closes first (Escape, as a person would, then
// its close button if it is still there), then its own dialog or view opens, then the pin. True when it started that.
export function reach(w: unknown, a, then: () => void): boolean {
  W = w;
  const k = W.dlgKit();
  const name = k.dialogOf(a);
  // Not the one its pin is on now, whatever it is called: a pin made on a computer in the "Priority fee" popover is on the
  // phone's "Fee settings" drawer, which was closed and opened again around it, its page's pins showing in between (Leo,
  // 29 Nov: "blinking pins on opening one").
  const on = k.findTarget(a);
  const other = k.openDlgs().filter((d: Element) => d.matches('dialog, [role="dialog"], [role="alertdialog"]') && !(on && d.contains(on)) && !(name !== undefined && (!name || k.alike(k.dlgName(d), name) >= 0.8) && k.mineDlg(a, d)));
  // (Shown already, though it is said to wait: a pin made on the other layout, found here by what it says.)
  if (!other.length && (!W.position(a).wait || on?.getClientRects().length)) return false;
  // On a phone the thread is drawn first (goTo) and painted; the page's own work closing and opening its dialogs
  // comes after that frame, not inside it (web.dev, optimize INP: a frame, then a task; Leo, 29 Nov: "can be better?").
  const go = () => {
    if (other.length) {
      const esc = Object.assign(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true, composed: true }), { labOwn: 1 }); // (the widget's own keys leave it)
      (document.activeElement || document.body).dispatchEvent(esc);
      // A native <dialog> or a popover takes no Escape sent by a script, and its buttons may say nothing of closing ("Keep
      // editing"): it is closed by its own call (Leo, 28 Nov: a showModal confirm stayed open over the pin's dialog).
      setTimeout(() => other.forEach((d: Element) => d.isConnected && d.checkVisibility() && (d instanceof HTMLDialogElement ? d.close() : d.matches(':popover-open') ? (d as HTMLElement).hidePopover() : (d.querySelector('[aria-label*="close" i], button[class*="close" i]') as HTMLElement | null)?.click())), 150);
    }
    // A press as a person's: the pointer goes down and up, then a click, unless the pointer going down opened it (Radix's
    // menus open then, and a click alone opens nothing; Leo, 28 Nov).
    const press = (n: Element | null) => {
      if (!n) return false;
      const was = k.dlgsIn().length;
      for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) n.dispatchEvent(new PointerEvent(t, { bubbles: true, cancelable: true, composed: true, button: 0, isPrimary: true, pointerType: 'mouse' }));
      // (its click marked as the widget's own: a phone's thread, shown already, stays open; comments.js onPageClick)
      setTimeout(() => k.dlgsIn().length === was && n.dispatchEvent(Object.assign(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }), { labOwn: 1 })), 50);
      return true;
    };
    // Its button, shown. None shown with its very words: a popup button shown that starts with its first word (a phone's
    // icon button says "Search" where the computer's said "Search /"); else the one not shown.
    const first = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).find(Boolean);
    const find = (opener: string, openerText = ''): Element | null => {
      const op: Element | null = k.openerNow({ opener, openerText });
      return op?.getClientRects().length ? op : [...document.querySelectorAll('[aria-haspopup]')].find((n) => n.getClientRects().length > 0 && !W.host.contains(n) && first(k.words(n)) === first(openerText)) || op;
    };
    // Step by step, each once, as what it waits for says: its view (?tab=, #/route), then the menu its button is in (More,
    // then Rename), then its dialog's button (Leo, 28 Nov: a dialog on another tab, or opened from a menu's item, never
    // opened: one step was taken, then the pin's thread opened beside nothing).
    const did = new Set<string>();
    const step = () => {
      const w = k.waitFor(a);
      let went = false;
      if (w?.view && !did.has('v')) {
        did.add('v');
        const u = new URL(w.view, location.href);
        if (u.pathname === location.pathname && u.search === location.search) location.hash = u.hash;
        else {
          history.pushState(null, '', u);
          dispatchEvent(new PopStateEvent('popstate'));
        }
        went = true;
      } else if (w?.dialog !== undefined && a.opener && !did.has('o')) {
        const op = find(a.opener, a.openerText);
        if (!op?.getClientRects().length && a.via && !did.has('m')) went = (did.add('m'), press(find(a.via, a.viaText)));
        else went = (did.add('o'), press(op));
      }
      // The next step as soon as this one shows (what it waits for changed: its view came, its dialog opened), 300 ms at most
      // (Leo, 29 Nov: "surfing new lagging super hard while switching", 0.75 s a dialog's pin on a phone, fixed waits).
      const was = JSON.stringify(w);
      if (went) return void until(() => JSON.stringify(k.waitFor(a)) !== was, 300, step);
      // Its pin, once it is drawn: a dialog fills in a moment after it opens (a search's results), so it is looked for a
      // few times before its thread opens (iPhone: it opened at once, on a dialog not filled yet, and said "spot is gone").
      // On a phone the dialog's own field lets go of the cursor, so its keyboard does not come up under the thread.
      let tries = 0, still = 0, last = '';
      const ready = () => {
        const at = W.position(a);
        if ((at.wait || at.moved) && ++tries < 4) return void setTimeout(ready, 100); // (then the thread opens anyway, and its pin joins it once found: comments.js lookAgain)
        // And once it stands still: a drawer slides in (0.3 s), and a pin drawn on its way stayed where it was then.
        const r = k.findTarget(a)?.getBoundingClientRect(), now = r ? `${Math.round(r.left)} ${Math.round(r.top)}` : '';
        if ((!r || now !== last) && ++still < 30) return void ((last = now), requestAnimationFrame(ready));
        if (W.coarse) (document.activeElement as HTMLElement | null)?.blur?.();
        then();
      };
      setTimeout(ready, 120); // (a popup is put in, then moved or slid in a frame or two later: Floating UI, a drawer)
    };
    // Once the dialog in the way is gone, or going (its closing fade runs on: Base UI's data-ending-style).
    until(() => other.every((d: Element) => !d.isConnected || d.matches('[data-ending-style], [data-closed], [data-state="closed"]') || !d.checkVisibility()), 300, step);
  };
  if (W.coarse) requestAnimationFrame(() => setTimeout(go));
  else go();
  return true;
}
// fn once ok() says so (looked at each frame), or after ms.
const until = (ok: () => boolean, ms: number, fn: () => void) => {
  const end = performance.now() + ms;
  const look = () => (ok() || performance.now() > end ? fn() : requestAnimationFrame(look));
  look();
};

// A pin whose spot isn't on the page when the pins are drawn (its element not built yet, words being written again, a
// closed tab) is left off, and only a scroll, a resize or new comments drew the pins again: a page that rewrites its
// words in place without changing size (a live subtitle) kept such a pin off for good, so hiding and showing the
// comments at the wrong moment lost it (Leo, 25 Nov: "some pins don't come back"). While one is lost, each change of
// the page (at most every 100 ms) looks for its spot again, and the pins are drawn once one is back. Only finding
// counts: a pin on words that come and go isn't taken off again at each change. With every pin on its spot, nothing is
// watched. (Moved here from comments.js, 28 Nov: the page script's size.)
let lostIds = new Set<string>();
let lostWatch: MutationObserver | null = null;
let lostAt = 0;
let lostTimer: ReturnType<typeof setTimeout> | undefined;
let coverWas = 0;
const lookAgain = () => {
  clearTimeout(lostTimer);
  const S = W.S;
  // A modal opened or closed: the page's pins under it hide, or come back, at once (not up to 250 ms later: Leo, 28 Nov,
  // "when modal disappears hiding pins are laggy").
  const cover = S.openId ? coverWas : W.dlgKit().covering;
  const wait = cover === coverWas && lostAt + 100 - Date.now();
  if (wait > 0) return void (lostTimer = setTimeout(lookAgain, wait));
  lostAt = Date.now();
  if (!S.on || S.draft || S.grabbing || W.isTrying()) return;
  // With a thread open, only its own pin is looked for (its dialog filled in after it opened): the card follows it.
  const back = W.threads().filter((c) => {
    if (!lostIds.has(c.id) || (S.openId && c.id !== S.openId)) return false;
    const at = W.placeOf(c);
    return !at.moved && at.why !== 'hidden' && !at.under;
  });
  if (!back.length && cover === coverWas) return;
  // A popup is placed a frame after it is put in (Floating UI): its pins are drawn then, not at the window's corner
  // before it moved (Leo, 28 Nov: "opening priority fee modal glitching these pins").
  if (cover === coverWas) W.render();
  else {
    coverWas = cover;
    requestAnimationFrame(() => requestAnimationFrame(W.render));
  }
  if (back.some((c) => c.spotChange || c.anchor?.dialog !== undefined || c.anchor?.view)) W.relook(); // a dialog opened: its pins say where they are now
};
export function watchLost(w: unknown, ids: Set<string>) {
  W = w;
  lostIds = ids;
  coverWas = W.dlgKit().covering; // (what these pins were drawn with: a popup opened before the page had pins, then closed, is a change)
  // Watched while one is off its spot, and while the page has pins at all: a modal opening covers them.
  if ((!ids.size && !W.threads().some((c) => !W.isPage(c))) || !document.body) {
    clearTimeout(lostTimer);
    lostWatch?.disconnect();
    lostWatch = null;
    return;
  }
  if (lostWatch) return;
  lostWatch = new MutationObserver((list) => list.some((m) => m.target !== W.host) && lookAgain());
  lostWatch.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open', 'data-closed'] });
}

// A box of the page that scrolls (a trade page's panels and lists): its pins are placed by the script, a step behind the
// box on a phone, so they trailed after the words (Leo, 28 Nov, iPhone: "still lagging and ghosting pins behind"). While
// it scrolls they fade out, and come back on their spots once it stands still (comments.js sends each scroll here).
const scrolling = new Set<HTMLElement>();
let scrollEnd: ReturnType<typeof setTimeout> | 0 = 0;
export function scrolled(w: unknown, box: Node) {
  W = w;
  // Which pins are in it is read once, as it starts to move: not on each of its scroll steps (the page changes meanwhile).
  if (!scrollEnd) for (const c of W.threads()) {
    const pin = W.pinsById.get(c.id), at = pin && c.anchor?.kind !== 'board' && W.dlgKit().findTarget(c.anchor || {});
    if (at && at !== box && box.contains(at) && !linked.get(pin)?.length && !pin.hasAttribute('part')) {
      scrolling.add(pin);
      pin.classList.add('scrolling');
    }
  }
  clearTimeout(scrollEnd);
  scrollEnd = setTimeout(() => {
    scrollEnd = 0;
    W.reflow(true);
    requestAnimationFrame(() => requestAnimationFrame(() => (scrolling.forEach((p) => p.classList.remove('scrolling')), scrolling.clear())));
  }, 120);
}

// The same thing on the page's other layout (anchoring.ts useAcross): an element of its kind (and role) that is shown
// and says its words, in its section when several do. One only, or none: a pin is never put on one of several
// look-alikes (a phone's Buy button is not the computer's Buy in the trades list). Cooking's phone and computer pages are
// two different trees, so a pin made on one is matched by what it says and what it is on the other (Leo, 28 Nov:
// "should be cross compatible").
const nodes = new Map<HTMLElement, Element>(); // each drawn pin's element, for a popup closing (start)
const SHUT = '[data-closed], [data-state="closed"], [hidden]';
// In a popup that is closing: only a dialog's or a popup's own (a tab panel the router hides is no popup: its pins wait for
// their view as usual; redteam-views, a router drawing the tab late).
const shutIn = (node: Element) => Boolean(node.closest(SHUT)?.closest(DLG));
// Made on the other layout: a phone's pin (narrower than 640 px) on a computer, or the other way round (anchoring.ts PHONE).
// Only a phone's on a computer: a computer's pins stay on a window made narrow (its layout's pins are followed there, as
// a page resized while you look; anchoring-torture width-390/600).
// (Under 500 px: a phone held upright, 360-430 px. A computer window made narrow, 600 px, is not one: its pins stay.)
// (Its window's height kept too, and taller than wide: an upright phone. A spot saved with a width alone, as an agent or an
// old pin gives it, is no phone's.)
// (A board's pin is on a frame of its width, not made on a phone: boardclose, frame a is 390 × 600.)
// Its own element is here and shown: the one its saved path names, and the one it is found on.
const ownHere = (c) => {
  const a = c.anchor || {};
  let n: Element | null = null;
  try {
    n = a.selector ? document.querySelector(a.selector) : null;
  } catch {
    /* a path this page can't read */
  }
  return Boolean(n && n.getClientRects().length && W.dlgKit().findTarget(a) === n);
};
const otherLayout = (c) => { const w = c.anchor?.width || 0; return w > 0 && c.anchor.kind !== 'board' && w < 500 && w < (c.anchor?.height || 0) && innerWidth >= 640; };
// (A drawer, Base UI's swipe sheet a phone opens instead of a menu, dims the page as a modal does: its pins go with it; Leo,
// 29 Nov: "dialog moves pins on page when closed opened", page pins showed over the sliding sheet for 0.4 s.)
const MODAL = '[aria-modal="true"], [data-modal-popup], dialog:modal, [role="dialog"][data-swipe-direction]';
const DLG = 'dialog, [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [popover]';
const all = (sel: string) => {
  try {
    return [...document.querySelectorAll(sel)].filter((d) => d !== W.host && !W.host.contains(d));
  } catch {
    return []; // (a browser with no popovers: no :popover-open)
  }
};
// The top layer (a showModal <dialog>, a popover, full screen) in the order its elements opened: a later one is above.
let order: Element[] = [];
const tops = () => {
  const now = all(':modal, :popover-open').filter((d) => !d.matches('video, iframe, img, canvas, embed, object')); // (nothing is drawn inside those)
  order = order.filter((d) => now.includes(d));
  for (const d of now) if (!order.includes(d)) order.push(d);
  return order;
};
// The modal on top: the last one opened in the top layer, else the last open one in the page (a confirm portalled after its modal).
const topModal = () => tops().filter((d) => d.matches(MODAL)).at(-1) || all(MODAL).filter((d) => !d.matches('[data-closed], [data-state="closed"]') && d.getClientRects().length > 0).at(-1) || null;
// On a modal (one closing too: hidden with the page's own, CSS below), and on the one on top while several are open.
const boardWas = new WeakMap<HTMLElement, boolean>(); // a board pin's apart as last set (drawPins)
const inm = (n: Element | null | undefined, top: Element | null) => Boolean(n?.closest(MODAL) && (!top || top.contains(n)));
export const placeFor = (kit: () => any) => (n: Element) => {
    const k = kit(), out: Record<string, string> = {};
    const backdrop = () => getComputedStyle(n).position === 'fixed' && [...(n.parentElement?.children || [])].map((c) => (c.matches(k.DLG) ? c : c.querySelector(k.DLG))).find((d) => d && k.openDlgs().includes(d));
    const d = n !== document.body && (k.dlgOf(n) || backdrop());
    if (d) {
      out.dialog = k.dlgName(d);
      out.dlgText = k.short(k.spaced(d, n), 300); // without its own words: it may go
      const op = k.openerOf(d);
      if (op) Object.assign(out, { opener: op.opener, openerText: op.openerText, ...(op.via ? { via: op.via, viaText: op.viaText } : {}) });
    }
    const view = k.viewNow();
    if (view !== k.route(location.pathname)) out.view = view;
    return out;
};
// A pin in a box that scrolls moves with the box in the browser's own scrolling, not a step behind it: a scroll-linked
// animation carries it by what the box has scrolled since the pin was placed, and hides it once its middle leaves the
// box (Leo, 29 Nov, Cooking on a phone, where the whole trade page scrolls in its <main>: the pins faded out and back on
// every scroll). Set again each time the script places the pin (its left and top written); the pins it hides stay hidden
// until the box stands still and they are placed again. Without scroll-linked animations: the fade above.
const linked = new WeakMap<HTMLElement, Animation[]>();
const FAR = 100000;
const timelines = new WeakMap<Element, unknown>();
// (Not one that sticks in it, Cooking's tabs at the top of its <main>: the box does not carry that one.)
const scroller = (node: Element) => {
  for (let el: Element | null = node; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const s = getComputedStyle(el);
    if (s.position === 'sticky' || s.position === 'fixed') return null;
    if (el !== node && el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(s.overflowY)) return el;
  }
  return null;
};
function link(pins: HTMLElement[]) {
  const ST = (window as unknown as { ScrollTimeline?: new (o: object) => unknown }).ScrollTimeline;
  if (!ST) return;
  const todo: [HTMLElement, Element, number][] = [];
  for (const pin of pins) {
    linked.get(pin)?.forEach((a) => a.cancel());
    linked.delete(pin);
    // (One held to the screen, on a board over the page (comments.js onBoard): in no box of the page. Looked for, it read the
    // style of every element up from its own, for each of a board's pins each time it was placed: 600 pins, 200 ms.)
    const node = nodes.get(pin), box = node?.isConnected && pin.style.position !== 'fixed' && scroller(node);
    const max = box ? box.scrollHeight - box.clientHeight : 0;
    if (node) linked.set(pin, []); // (looked at: in no box that scrolls)
    if (box && max > 0) todo.push([pin, box, box.scrollTop]);
  }
  // All read, then all written: one layout for the lot.
  const read = todo.map(([pin, box]) => [pin.getBoundingClientRect(), box.getBoundingClientRect(), pin.style.visibility !== 'hidden'] as const);
  todo.forEach(([pin, box, s0], i) => {
    const [r, b, shown] = read[i];
    let timeline = timelines.get(box);
    if (!timeline) timelines.set(box, (timeline = new ST({ source: box, axis: 'y' })));
    // Over a range longer than any scroll (not the box's scroll range now: a box whose content grows after the pin was
    // placed, Cooking's chart coming in, moved it 25 px for 40), so each pixel the box scrolls moves it one.
    const go = { timeline, fill: 'both', rangeStart: '0px', rangeEnd: `${FAR}px` } as KeyframeAnimationOptions;
    const anims = [pin.animate([{ translate: `0 ${s0}px` }, { translate: `0 ${s0 - FAR}px` }], go)];
    if (shown) {
      // Shown while its middle is in the box: the box scrolled by s, the middle is at r.top + h/2 + s0 - s.
      const mid = r.top + r.height / 2 + s0;
      const a = Math.min(1, Math.max(0, (mid - b.bottom) / FAR)), z = Math.min(1, Math.max(0, (mid - b.top) / FAR));
      // (No hidden stretch of no length at either end: Chrome showed a pin by the wrong one of three keyframes at 0.)
      const k = [...(a > 0 ? [[0, 'hidden'], [a, 'hidden']] : []), [a, 'visible'], [z, 'visible'], ...(z < 1 ? [[z, 'hidden'], [1, 'hidden']] : [])];
      anims.push(pin.animate(k.map(([offset, visibility]) => ({ offset, visibility }) as Keyframe), go));
    }
    linked.set(pin, anims);
  });
}

// "new ›" and the panel on a pin in a box that scrolls: the box scrolls to bring it up, the page stays (Leo, 29 Nov,
// Cooking on a phone: "surfing new lagging super hard"; its page scrolls in its <main>, so the page itself was glided
// into room added below its end, up to 0.9 s a step, and the pin was not brought up at all).
let roomStyle: HTMLStyleElement | null = null;
// No thread open: a box keeps only the room it is scrolled into, none once it is back above its own end.
const lessRoom = () => {
  for (const box of document.querySelectorAll<HTMLElement>('[data-lab-room]')) {
    const had = parseFloat(box.style.getPropertyValue('--lab-box-room')) || 0;
    const room = Math.max(0, Math.ceil(box.scrollTop - (box.scrollHeight - had - box.clientHeight)));
    if (room) box.style.setProperty('--lab-box-room', `${room}px`);
    else {
      box.style.removeProperty('--lab-box-room');
      box.removeAttribute('data-lab-room');
      if (!box.getAttribute('style')) box.removeAttribute('style');
    }
  }
};
// On a phone, the pin is in what its sheet leaves free above it: below the status bar, above the sheet.
const inSight = (c) => {
  const card: HTMLElement | null = W.S.openCard;
  if (!W.coarse || !card?.isConnected) return false;
  const at = W.position(c.anchor || {}).top - scrollY;
  return at >= 56 && at + 28 <= innerHeight - card.offsetHeight - 24;
};
// Turning the phone (or resizing the window) with a thread's sheet open: the page has reflowed under it, and the pin may
// now be off screen or under the sheet. If so it is brought into the middle of what the sheet leaves free, as goTo does;
// the page (or its box) only scrolls, so the words in the reply box and the caret stay.
export function revealOpen(w: unknown) {
  W = w;
  const card: HTMLElement | null = W.S.openCard;
  const c = W.S.openId && !W.S.draft && W.threads().find((t) => t.id === W.S.openId);
  if (!W.coarse || !c || !card?.isConnected || c.anchor?.kind === 'board' || inSight(c)) return;
  const top = W.position(c.anchor || {}).top - Math.max(40, (innerHeight - card.offsetHeight) / 2);
  if (!boxTo(W, c, top)) W.scrollPageTo(top);
}
export function boxTo(w: unknown, c, to: number) {
  const by = to - scrollY; // (where the page would have gone: the box goes that far instead)
  W = w;
  const a = c.anchor || {}, done = () => W.S.openId === c.id && W.followOpen?.();
  // Not under a modal (a phone's drawer, a dialog): it stays where it is, and the page under it would only carry the pins
  // on it away from their spots (Leo, 29 Nov, a pin in Cooking's More drawer: "its moving pins like this").
  if (W.host.hasAttribute('data-modal')) return done(), true;
  // Already in sight above the sheet: nothing moves (each step that scrolls only to center it again costs a glide).
  if (inSight(c)) return done(), true;
  const node = a.kind !== 'board' && W.dlgKit().findTarget(a), box = node && scroller(node);
  if (!box) return false;
  // A pin near the box's end can't come up above the sheet: the box gets room below its end, as the page does (sheets.ts
  // roomFor), and gives it back once no thread is open (drawPins, lessRoom). (Its own property: --lab-room is registered as
// not inherited, comments.js, so the box's ::after would not see it.)
  const had = parseFloat((box as HTMLElement).style.getPropertyValue('--lab-box-room')) || 0;
  const need = Math.ceil(box.scrollTop + by - (box.scrollHeight - had - box.clientHeight));
  if (need > had) {
    if (!roomStyle) document.head.append((roomStyle = W.el('style', {}, '[data-lab-room]::after { content: ""; display: block; height: var(--lab-box-room); }')));
    (box as HTMLElement).style.setProperty('--lab-box-room', `${need}px`);
    box.setAttribute('data-lab-room', '');
  }
  const top = Math.max(0, Math.min(box.scrollHeight - box.clientHeight, box.scrollTop + by));
  if (Math.abs(top - box.scrollTop) < 2) return void done(), true;
  // Its card follows once the box stands still: the scroll's own promise where it has one (Chrome 150), else scrollend,
  // else (Safari before 26.2: no scrollend) once no scroll has come for 100 ms (modern-web-guidance, scroll-completion-effects).
  let idle: ReturnType<typeof setTimeout> | undefined;
  const end = () => (clearTimeout(idle), box.removeEventListener('scroll', step), box.removeEventListener('scrollend', end), done());
  const step = () => (clearTimeout(idle), (idle = setTimeout(end, 100)));
  const p = box.scrollTo({ top, behavior: W.still.matches ? 'auto' : 'smooth' }) as unknown;
  if (p instanceof Promise) void p.then(done);
  else {
    box.addEventListener('scrollend', end, { once: true });
    box.addEventListener('scroll', step, { passive: true });
    step();
  }
  return true;
}

export function start(w: unknown) {
  W = w;
  // The window crossing the phone's width (made wide, a tablet turned): which pins are the other layout's is read again,
  // as the page is laid out the other way (layouts.mjs: a phone's pin on its nav stayed drawn on the computer's twin).
  let wide = innerWidth >= 640;
  // (These pins only, not a whole drawing: a card being written in keeps its words as typed; cardfollows.)
  addEventListener('resize', () => wide !== innerWidth >= 640 && ((wide = !wide), drawPins(W, new Map())));
  // Each pin the script places (its left and top written): its scroll link is set again (link, above).
  if ('ScrollTimeline' in window) new MutationObserver((ms) => link([...new Set(ms.map((m) => m.target as HTMLElement))].filter((p) => p.matches('button.pin')))).observe(W.root, { subtree: true, attributes: true, attributeFilter: ['style'] });
  // A modal opening or closing hides the page's pins, or its own, all at once with one attribute on the widget's host,
  // set in the same frame as the page's change, as a board over the page does (#582): each pin found under the modal by
  // its own check flickered as the modal faded and scaled in and out (Leo, 28 Nov: "glitching appearing/disappearing on
  // safari", "maybe u need to borrow how we fixed it for boards"). The pins are drawn again a moment later as usual.
  // A popup starting to close (data-closed, data-state=closed, hidden): its pins go in the same frame, not once the pins
  // are drawn again (~130 ms on Cooking's priority fee popover; Leo, 28 Nov: "now fast but feels could be faster").
  // Which popups are open is read again on each change that may open or close one (a popover's showPopover and a menu
  // kept in the page, hidden or display:none, change nothing read() in anchoring.ts watches: their pins stayed as they
  // were until something else changed; Leo, 28 Nov). One opened or closed: the page is read again and its pins drawn
  // again in the next frame. A drawn pin's element taken out (a dialog's step 2 put in its place): drawn again too.
  const host: HTMLElement = W.host;
  let was: Element[] = [];
  let topWas: Element | null = null;
  const look = (l: MutationRecord[] = []) => {
    // Opened again before it left (Radix keeps the node through its exit animation and sets data-state=open again): its
    // pins are back in the same frame, as they went (Leo, 28 Nov: the pin never came back).
    for (const m of l) if (m.type === 'attributes' && /^(data-state|data-closed|hidden)$/.test(m.attributeName || '')) for (const [pin, node] of nodes) if ((m.target as Element).contains(node)) pin.classList.toggle('shut', shutIn(node));
    const el = (n: Node) => n instanceof Element && n !== host;
    const dlg = (n: Node) => el(n) && ((n as Element).matches(DLG) || Boolean((n as Element).querySelector(DLG)));
    if (l.length && !l.some((m) => (m.type === 'childList' ? [...m.addedNodes, ...m.removedNodes].some(el) : dlg(m.target)))) return;
    // A popup moved by its style (Floating UI's transform as autoUpdate places it again): its pins follow it in the next
    // frame, where the browser does not hold them (pinhold.ts).
    const shifted = l.some((m) => m.type === 'attributes' && /^(style|class)$/.test(m.attributeName || '') && dlg(m.target) && [...nodes.values()].some((n) => (m.target as Element).contains(n)));
    const k = W.dlgKit(), now: Element[] = k.dlgsIn();
    const moved = now.length !== was.length || now.some((d, i) => d !== was[i]);
    if (moved) {
      was = now;
      k.reread();
    }
    const added = l.some((m) => [...m.addedNodes].some(dlg));
    lift(added);
    const top = topModal();
    host.toggleAttribute('data-modal', Boolean(top));
    if (top !== topWas) for (const [pin, n] of nodes) pin.classList.toggle('inm', inm(n, top));
    topWas = top;
    let out = false;
    for (const [pin, n] of nodes)
      if (!n.isConnected) {
        out = true;
        nodes.delete(pin);
      }
    // A popup just put in is placed a frame or two later (Floating UI puts it at the window's corner, then moves it by its
    // transform): its pins are drawn after that, never at the corner first (Leo, 28 Nov: "opening priority fee modal
    // glitching these pins"; seen in Safari, where such a pin is placed by the script).
    if (added) requestAnimationFrame(() => requestAnimationFrame(() => W.reflow()));
    else if (moved || out || shifted) W.reflow();
  };
  // The widget sits in the top layer's last element, shown as a popover over it, while one is open: outside it a modal
  // <dialog> makes the widget inert (no pin could be written on it) and the top layer covers its pins (Leo, 28 Nov: a pin
  // under a popover). Else, a popup put in <body> after the widget: the widget goes last again, at once (before the pins
  // are drawn), not while typing in it (a move blurs it). After it, a popup at the top z-index covered its pins (Leo,
  // 28 Nov: "opens wrong place", pin #8 under Cooking's Indicators menu), and its pins were not held by the browser
  // (pinhold.ts fixedAfter): placed by the script where the popup was before it was positioned, at the window's corner
  // ("opening priority fee modal glitching these pins").
  let liftedTo: Element | null = null;
  const lift = (dlg = false, gone?: EventTarget | null) => {
    const top = tops().filter((d) => d !== gone).at(-1) || null;
    // (In it but not shown: a popover shown while another one was closing stays closed, and the widget sat inside its menu,
    // placed by it and under it; Leo, 28 Nov, a sub-menu.)
    if (top ? top === liftedTo && host.parentNode === top && host.matches(':popover-open') : host.parentNode === document.body && !(dlg && host.nextElementSibling)) return;
    if (!top && host.parentNode === document.body && document.activeElement === host) return;
    const f = W.root.activeElement as HTMLElement | null;
    (top || document.body).append(host); // (a popover put elsewhere closes)
    liftedTo = top;
    // (Shown while another popover closes, it throws: "during another show operation". It is shown just after, by look.)
    if (top)
      try {
        host.popover = 'manual';
        host.showPopover();
      } catch {
        /* look shows it */
      }
    f?.focus({ preventScroll: true });
  };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-closed', 'data-state', 'open', 'aria-modal', 'hidden', 'style', 'class'] });
  // A popover shows and hides with no change to the page: its toggle says so. One closing with the widget in it: the
  // widget leaves it first (in it, it would go with it).
  document.addEventListener('beforetoggle', (e) => {
    if (e.target === host) return;
    queueMicrotask(look);
    if ((e as ToggleEvent).newState === 'closed' && (e.target as Element).contains?.(host)) lift(false, e.target);
  }, true);
  look();
  // Which params of the address are the app's state, not a view: the ones it changes with replaceState (Cooking's trade
  // page writes interval=, orderSide=, coin= so; a tab is a link or pushState). A pin made at interval=1h is on the same
  // view at 4h: found there (its words may have changed with it), and lost there when its element is deleted (Leo, 28 Nov:
  // it waited "on ?interval=1h" forever). One the app pushes again is a view again. Kept for the next load too.
  const keys: Set<string> = W.dlgKit().keys;
  const keep = () => W.store.set('lab-state-keys', [...keys].join(' '));
  for (const k of String(W.store.get('lab-state-keys') || '').split(' ')) if (k) keys.add(k);
  // Heard through the Navigation API's navigate (push or replace, before the address changes): the page's own history
  // is left alone (native.mjs: never patched, as the widget's other listening is).
  const nav = (globalThis as any).navigation;
  nav?.addEventListener?.('navigate', (e: any) => {
    if (e.navigationType !== 'push' && e.navigationType !== 'replace') return;
    const from = new URL(location.href), to = new URL(e.destination.url), n = keys.size;
    if (from.pathname !== to.pathname) return; // (another page: what changed is no sign)
    const changed = [...new Set([...from.searchParams.keys(), ...to.searchParams.keys()])].filter((k) => from.searchParams.get(k) !== to.searchParams.get(k));
    for (const k of changed) {
      if (e.navigationType === 'replace') keys.add(k);
      else keys.delete(k);
    }
    if (keys.size !== n) keep();
  });
  // Where a new pin is beyond its page: the dialog it is in (its name, its other words, the button that opened it) and the
  // view of the address (?tab=, #/route). A modal's backdrop (fixed, beside its dialog in the portal: Base UI, Radix) is
  // part of it: a click outside the box lands there. (Here, not in the page script: its size.)
  W.dlgKit().usePlace(placeFor(W.dlgKit));
  W.dlgKit().useAcross((a) => {
    const tag = /^<([\w-]+)/.exec(a.element || '')?.[1], t = String(a.fp?.t || a.text || '').slice(0, 80);
    const role = / role="([^"]+)"/.exec(a.element || '')?.[1];
    if (!tag || !t.trim()) return null;
    const k = W.dlgKit();
    // (Spaces left out: the phone's "Vol$90.8K" is "Vol $90.8K" on the computer, its label and value in two pieces.)
    const flat = (x: string) => x.replace(/\s+/g, '');
    let l = [...document.getElementsByTagName(tag)].filter((n) => !W.host.contains(n) && flat(k.words(n).slice(0, 80)) === flat(t) && (!role || n.getAttribute('role') === role) && n.getClientRects().length > 0 && n.checkVisibility?.() !== false);
    if (l.length > 1 && a.section) l = l.filter((n) => k.inSection(n, a.section));
    // A live value ("$90.8K" after "Vol" on the phone, "$90.4K" after "Vol" a minute later on the computer, in another
    // element): the one of its shape right after the same words (Leo, 28 Nov: "still some points missing", pin #2).
    const shape = (x: string) => flat(x).replace(/\d/g, '9').replace(/9+/g, '9');
    const before = flat(String(a.fp?.b || '').split('\u0001')[0]);
    const byValue = (root: ParentNode) => {
      if (!/\d/.test(t) || !before) return [];
      const all = [...root.querySelectorAll('*')].filter((n) => !W.host.contains(n) && !n.children.length && shape(k.words(n)) === shape(t) && n.getClientRects().length > 0);
      const after = (n: Element) => { const w = flat(k.words(n.parentElement || n)), i = w.lastIndexOf(flat(k.words(n))); return i > 0 && w.slice(0, i).endsWith(before); };
      const next = (n: Element) => { const p = n.previousElementSibling || n.parentElement?.previousElementSibling; return Boolean(p) && flat(k.words(p)).endsWith(before); };
      const one = all.filter(after);
      return one.length === 1 ? one : all.filter(next);
    };
    if (!l.length && !k.dialogOf(a)) { const v = byValue(document); if (v.length === 1) return v[0]; }
    if (l.length === 1) return l[0];
    // The same control by its name (aria-label): the phone's "High" risk button says "High", the computer's says "Risk
    // High", both named "High risk, show the checks" (Leo, 28 Nov: "still some points missing", pin #15).
    const named = / aria-label="([^"]+)"/.exec(a.element || '')?.[1];
    const same = named ? [...document.querySelectorAll(`${tag}[aria-label="${globalThis.CSS.escape(named)}"]`)].filter((n) => !W.host.contains(n) && !n.closest('[data-closed], [data-state="closed"]') && n.getClientRects().length > 0 && n.checkVisibility?.() !== false) : [];
    if (same.length === 1) return same[0];
    const d = k.dialogOf(a) !== undefined ? k.openDlgs().findLast((d: Element) => k.mineDlg(a, d)) : null;
    if (!d) return null;
    // In its own open dialog, by its words alone: the phone's VWAP row is a <button role=menuitemcheckbox>, the computer's
    // a <div> (Leo, 28 Nov: "is it right spot?", pin #9 sat on the menu's edge). The innermost one that says them, if one.
    const m = [...d.querySelectorAll('*')].filter((n) => k.words(n).slice(0, 80) === t && n.getClientRects().length > 0);
    let inner = m.filter((n) => !m.some((o) => o !== n && n.contains(o)));
    // A live number (+7.50% then, +6.13% now): one of its shape after the same words as before it ("$0.05", the row's
    // price), as the page's own pins follow theirs (Leo, 28 Nov: pin #5 in the search's Trending list).
    if (!inner.length) inner = byValue(d);
    // None of it: on the dialog itself only for its title (the phone's sheet title, which the computer's menu has not); a
    // row's words or a number gone from it wait (it landed on the list's edge, pin #5).
    return inner.length === 1 ? inner[0] : /^h[1-6]$/.test(tag) || /title/i.test(a.element || '') ? d : null;
  });
}
