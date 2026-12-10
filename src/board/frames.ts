// The board's frames: read from the lab (GET /_lab/api/board), laid out in the world, picked, opened, and written back
// (a move, a frame taken off, ⌘Z). One part of a board (state.ts).
import { fitAll, fitFrame } from './camera.ts';
import { coarse, label, text } from './state.ts';
import { phoneRows } from './rows.ts';
import { md } from './md.ts';
import { applyWorking } from './working.ts';
import type { Board, Card, Ctx, Frame, Undo } from './state.ts';

export function frames(b: Ctx) {
  // Where each frame is drawn: as stored, as tall as its page (its screenshot: a page is drawn whole, never a box that
  // scrolls inside; Leo, 26 Nov: "always show full thing"), and moved down by as much as the frames over it grew (the gap
  // between them as it was, up to 160 px: a frame already put lower is not moved again).
  const lay = (fit = true) => {
    if (b.down?.mode) return;
    const by = [...b.cards].sort((p, q) => p.s.y - q.s.y);
    // (a text frame: as tall as its words, measured as they were drawn)
    const hOf = (c: Card) => (c.th ? Math.max(200, c.th) : Math.max(c.s.h, c.s.shot ? Math.round((c.s.shot.h * c.s.w) / c.s.shot.w) : 0));
    // The board in bands, top to bottom: a band ends where no frame of it reaches further down. A frame grown taller than
    // stored moves every band under it down together, the gap kept, never just the frames in its column (Leo, 10 Dec: a long
    // proposal pushed three Alerts screens down out of their row: "this is not pretty to push like this").
    const bands: Card[][] = [];
    let bottom = -Infinity;
    for (const c of by) {
      if (!bands.length || c.s.y >= bottom) {
        bands.push([]);
        bottom = -Infinity;
      }
      bands[bands.length - 1].push(c);
      bottom = Math.max(bottom, c.s.y + c.s.h);
    }
    let offset = 0;
    const done: Card[] = [];
    for (const band of bands) {
      const top = Math.min(...band.map((c) => c.s.y));
      for (const g of done) {
        const gap = Math.max(0, Math.min(top - g.s.y - g.s.h, 160));
        offset = Math.max(offset, g.f.y + g.f.h + gap - top);
      }
      for (const [i, c] of band.entries()) {
        const s = c.s;
        const h = hOf(c);
        let y = s.y + offset;
        // In a band, a frame put by hand stays where it was dropped: only a frame grown into it moves it down (Leo, 30 Nov:
        // the board "auto-snapping" a dropped frame to 160 px under the one above was weird).
        for (const g of band.slice(0, i)) {
          const end = g.f.y + g.f.h;
          if (g.s.y < s.y && g.s.x < s.x + s.w && s.x < g.s.x + g.s.w && (s.auto || s.y + offset < end)) y = Math.max(y, end + Math.min(s.y - g.s.y - g.s.h, 160));
        }
        c.f = { ...s, y, h, ...(s.oh && { oh: Math.round((s.oh * h) / s.h) }) }; // (a phone's frame keeps its scale of the stored one)
        Object.assign(c.box.style, { left: `${c.f.x}px`, top: `${y}px`, width: `${c.f.w}px`, height: `${h}px` });
      }
      done.push(...band);
    }
    if (fit && !b.moved && !b.kept) b.cam = fitAll(b.boxes(), b.view);
    // (No move here: show() moves the camera once it knows where, the address's camera too. Moved to the fit first, the
    // board asked for the pictures of the whole board fitted, the first turns going to frames the view never showed.)
  };

  // ---------- frames in the world ----------
  // The top screen of an option's column has the option over it: its number (yellow: recommended), its title and two lines
  // of its words, all of them on hover. Each screen under it is named by its own last words ("Spot Buy"), not the whole
  // "Order form trim · 6 · Spot Buy" (Leo, 10 Dec: options right away, the description on top of them).
  function caption(c: Card, laid: Map<string, Frame>) {
    const f = c.f;
    const k = f.option && f.for ? `${f.for} ${f.option}` : '';
    let oc = c.box.querySelector<HTMLElement>(':scope > .oc');
    if (k && laid.has(k)) {
      b.renamed ??= new Map();
      b.renamed.set(f.id, (f.label || '').split(' · ').pop() || '');
    } else if (b.renamed?.has(f.id) && !inPlace) b.renamed.delete(f.id);
    if (!k || laid.get(k) !== f) return void oc?.remove();
    const part = optionParts(f.for!, f.option!);
    const key = `${f.option}|${part.title}|${part.desc}|${part.rec}`;
    if (oc?.dataset.k === key) return;
    if (!oc) c.box.append((oc = Object.assign(document.createElement('div'), { className: 'oc' })));
    oc.style.setProperty('--oz', String(1 / b.cam.z));
    oc.dataset.k = key;
    oc.classList.toggle('rec', part.rec);
    oc.replaceChildren();
    const head = document.createElement('b');
    text('i', String(f.option), head);
    head.append(part.title);
    oc.append(head);
    if (part.desc) text('p', part.desc, oc);
  }
  let opened = false; // shown once
  function show(board: Board) {
    if (b.signal.aborted) return;
    b.latest = board;
    b.of = b.of || (board.of || '').split('#')[0];
    if (typeof board.home === 'string' && board.of) b.opts.home?.(board.home, board.of);
    const shown = board.frames.filter((f) => f.state !== 'archived' && Number.isFinite(f.x)); // (an option's mock not laid out yet: on hover)
    const mocks = new Map<string, number>(); // "<proposal> <option>" → how many mocks kept off the board, shown on hover
    // An option's mocks laid out beside its proposal (lib/board.ts layOptions): a column of screens under the option's words.
    const cols = new Map<string, Frame>(); // "<proposal> <option>" → its column's top mock
    for (const f of board.frames) {
      if (!f.option || !f.for || f.state === 'archived') continue;
      const k = `${f.for} ${f.option}`;
      if (!Number.isFinite(f.x)) mocks.set(k, (mocks.get(k) || 0) + 1);
      else if (!cols.get(k) || cols.get(k)!.y! > f.y!) cols.set(k, f);
    }
    // A phone shows each frame at a phone's width, side by side in its row, the board's rows kept top to bottom (rows.ts;
    // Leo, 8 Dec: one strip of 156 was "all one row"). Only how it's drawn here. A picture can't reflow to a phone's width:
    // it keeps its own shape, never a tall phone box with the picture small in its middle (Leo, 8 Dec).
    const laid = coarse ? phoneRows(shown, Array.isArray(board.rows) ? board.rows : []) : null;
    b.rows = laid?.rows || null;
    // A computer keeps the frames where they are, and draws each of the board's rows (its areas) as a band with its name.
    const names = !laid && Array.isArray(board.rows) ? (board.rows as unknown[]).filter((r): r is string => typeof r === 'string' && Boolean(r)) : [];
    const rowOf = (f: Frame) => f.row || names.find((n) => f.label?.startsWith(`${n} · `)) || '';
    b.areas = names.length ? names.map((name) => ({ name, ids: shown.filter((f) => rowOf(f) === name).map((f) => f.id) })).filter((r) => r.ids.length) : null;
    const next = laid ? laid.frames : shown;
    const old = new Map(b.cards.map((c) => [c.f.id, c]));
    // Each frame is an empty box in the world, never painted (the canvas draws it): what its pins are held to.
    b.cards = next.map((f) => {
      const was = old.get(f.id);
      old.delete(f.id);
      const c = was && was.s.src === f.src ? Object.assign(was, { s: f, f }) : { s: f, f, box: document.createElement('div') };
      if (c !== was && was) {
        was.box.remove();
        b.release(was);
      }
      c.box.className = f.kind === 'image' ? 'f i' : f.kind === 'text' ? 'f t' : 'f';
      // A text frame's words are text in its box, over the canvas's white page: sharp at any zoom (Leo, 10 Dec: proposals
      // with lots of text). Written again only when they change.
      if (f.kind === 'text' && c.words !== f.text) {
        c.words = f.text;
        let tx = c.box.querySelector<HTMLElement>('.tx');
        if (!tx) c.box.prepend((tx = Object.assign(document.createElement('div'), { className: 'tx' })));
        tx.innerHTML = md(f.text || '');
        c.th = 0;
        c.ticks = undefined;
        // Far out, the words are a summary in its place: the gist and how many options, ticked or not (Leo, 10 Dec).
        let sum = c.box.querySelector<HTMLElement>('.sum');
        if (!sum) c.box.append((sum = Object.assign(document.createElement('div'), { className: 'sum' })));
        const paras = (f.text || '').split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !/^(#|\d+[.)]\s|[-*+]\s|>|```)/.test(p));
        sum.replaceChildren();
        text('b', (f.label || label(f) || '').trim(), sum);
        text('span', (paras[0] || '').replace(/[*_`]/g, '').slice(0, 140), sum);
      }
      if (f.kind === 'text') {
        const lis = [...c.box.querySelectorAll<HTMLElement>('.tx li[data-o]')];
        const ticks = `${lis.map((li) => `${mocks.get(`${f.id} ${li.dataset.o}`) || 0}${cols.has(`${f.id} ${li.dataset.o}`) ? 'L' : ''}`).join(',')}`;
        const n = c.box.querySelectorAll('.tx li[data-o]').length;
        if (c.ticks !== ticks) {
          c.ticks = ticks;
          for (const li of lis) {
            const m = mocks.get(`${f.id} ${li.dataset.o}`) || 0;
            li.classList.toggle('mk', m > 0); // (a phone mark and how many: hover shows its mocks)
            li.dataset.m = m ? String(m) : '';
            // (an option laid out as screens beside it is said there, over its column: the proposal keeps its question)
            li.hidden = cols.has(`${f.id} ${li.dataset.o}`);
          }
          const sum = c.box.querySelector('.sum')!;
          sum.querySelector('i')?.remove();
          const recs = lis.filter((li) => li.classList.contains('rec')).map((li) => li.dataset.o);
          if (n) text('i', `${n} options${recs.length ? ` · rec ${recs.join(', ')}` : ''}`, sum);
        }
      }
      caption(c as Card, cols);
      c.box.dataset.id = f.id;
      c.box.setAttribute('role', 'img');
      c.box.setAttribute('aria-label', label(f) || '');
      if (!c.box.isConnected) b.world.append(c.box);
      return c;
    });
    for (const c of old.values()) {
      c.box.remove();
      b.release(c);
    }
    for (const c of b.cards) flips(c);
    applyWorking(b);
    // (each text frame's height, read once its words are in: one layout for all of them)
    for (const c of b.cards) if (c.words !== undefined && !c.th) c.box.style.width = `${c.s.w}px`; // (at its width: a new box has none yet)
    for (const c of b.cards) if (c.words !== undefined && !c.th) c.th = Math.ceil(c.box.querySelector<HTMLElement>('.tx')?.offsetHeight || 0);
    // A frame's first picture may make it taller: the board fits again (until the camera is moved). After that the camera
    // stays where it is, a page saved or a frame added (a pasted picture lands under the pointer and stays there).
    const first = b.cards.some((c) => c.s.shot && !c.tall);
    for (const c of b.cards) c.tall ||= Boolean(c.s.shot);
    const refit = !opened || first;
    lay(refit);
    if (b.selected && !find(b.selected)) b.selected = '';
    pickFrames(b.picks);
    b.world.querySelector('.none')?.remove();
    b.measure(); // the box as it is now, for the fit
    // The camera in the address is read once, as the board opens: later its own fit wrote it there (a board read again as its
    // pages' pictures come in, taller than their frames were, is fitted anew).
    const m = b.opts.hash && !opened ? /^#(-?\d+),(-?\d+),([\d.]+)$/.exec(location.hash) : null;
    opened = true;
    // (a zoom of "." or 0 is none, and so is one that shows no frame: the camera is fitted instead)
    const sees = (x: number, y: number, z: number) => b.boxes().some((f) => (f.x + x) * z < b.view.w && (f.x + f.w + x) * z > 0 && (f.y + y) * z < b.view.h && (f.y + f.h + y) * z > 0);
    const hash = m && +m[3] > 0 && (!b.cards.length || sees(+m[1], +m[2], +m[3])) ? m : null;
    const was = !b.moved && !hash ? b.keptCam() : null; // where it was when last closed here
    if (hash && !b.moved) b.cam = { x: +hash[1], y: +hash[2], z: +hash[3] };
    else if (was) [b.cam, b.moved] = [was, true];
    else if (!b.moved && refit) {
      // Every frame in view, as on a computer, phones too (Leo, 19 Nov: one frame at a time read as a slider, "dont like
      // this view at all"): drag pans, pinch zooms, Tab or a frame's label still fits one.
      b.focus = false;
      b.cam = fitAll(b.boxes(), b.view);
    }
    b.moved = b.moved || Boolean(hash);
    b.go(b.cam, false);
    b.flush(); // now, not in the next frame's callback: the first frame drawn with its frames in it is a fitted one
    b.wake();
  }
  const url = (more = '') => `/_lab/api/board?name=${b.name}${b.of ? `&page=${encodeURIComponent(b.of)}` : ''}${more}`;
  // Reads can cross (a save's read and the lab's "it changed"): only the newest one started is shown, so an older board never
  // replaces a newer one (its rev would be written back next).
  let reads = 0;
  const load = async () => {
    const n = ++reads;
    // Where the view is, once there is one: the lab takes the shots near it first (local.mjs).
    const at = b.cam && b.view.w ? `&at=${Math.round(b.view.w / 2 / b.cam.z - b.cam.x)},${Math.round(b.view.h / 2 / b.cam.z - b.cam.y)}` : '';
    const res = await fetch(url(at)).catch(() => null);
    const got = res?.ok ? await res.json().catch(() => null) : null;
    if (b.signal.aborted || n !== reads) return;
    if (!got) {
      if (res?.ok && b.latest) return note('The board could not be read again.'); // (its answer cut off) the board as last read stays
      text('div', res?.status === 404 ? `There is no board called ${b.name}.` : 'The board could not be read.', b.world).className = 'none';
      return b.reveal();
    }
    show(got);
    // Shown once drawn with the pictures in view, all at once: picture by picture, one frame stood there blank beside another
    // that already had its page (Leo, 21 Nov: "one thing not flicker second thing there flickering"). WebGPU takes a moment
    // to start; a picture that takes longer than that moment comes in after.
    const t0 = performance.now();
    let t1 = 0;
    const ready = () => {
      if (b.signal.aborted) return;
      const now = performance.now();
      if (!b.gl && now - t0 < 1600) return void setTimeout(ready, 16);
      t1 ||= now;
      if (b.cards.some((c) => c.near && c.job && !c.tex) && now - t1 < 450) return void setTimeout(ready, 16);
      b.reveal();
    };
    ready();
  };
  // When each page was saved, for "edited 5m ago" on its title card (a variant's file has no such time here: the card says none).
  fetch('/_lab/pages').then((r) => r.json()).then((d) => {
    b.edited = Object.fromEntries((d.pages || []).map((p: { path: string; edited: string }) => [p.path, p.edited]));
    b.paint();
  }).catch(() => {});

  // ---------- the frame the camera is on, and opening ----------
  // `selected` is the frame Tab last moved to; the picked ones wear the ring.
  // (By id, kept per set of cards: each pin's spot finds its frame in every frame of a move, 69 pins × 400 frames on Leo's
  // board, 9 Dec.)
  let ids = new Map<string, Card>();
  let idsOf: Card[] | null = null;
  const find = (id: string) => {
    if (idsOf !== b.cards) [idsOf, ids] = [b.cards, new Map(b.cards.map((c) => [c.f.id, c]))];
    return ids.get(id);
  };
  // A click on a frame picks it, a click on the canvas lets go, a box drawn on the canvas picks the frames it touches, Shift
  // adds or takes one off; Backspace or Delete then takes them off the board, a drag moves them (Leo, 21 Nov: "Plain drag
  // selects, Space pans", "also moving stuff on board", "deleting them with delete").
  function pickFrames(ids: Iterable<string>) {
    b.picks = new Set([...ids].filter((id) => find(id)));
    for (const c of b.cards) c.box.classList.toggle('pick', b.picks.has(c.f.id));
    b.paint();
  }
  // A frame with pictures before (versions, lib/board.ts replaceImage) has ‹ › under it: they show an earlier picture in
  // the frame itself, over its own, and back. Nothing opens over the board (Leo, 10 Dec: "idk about overlays", "1 maybe").
  const flipped = new Map<string, number>(); // frame id -> how many back it shows (0: the picture it has now)
  function flips(c: Card) {
    const vs = c.f.kind === 'image' ? c.f.versions || [] : [];
    let bar = c.box.querySelector<HTMLElement>('.vf');
    let pic = c.box.querySelector<HTMLImageElement>('.vo');
    if (!vs.length) {
      bar?.remove();
      pic?.remove();
      flipped.delete(c.f.id);
      return;
    }
    const n = Math.min(flipped.get(c.f.id) || 0, vs.length);
    if (!bar) {
      bar = Object.assign(document.createElement('div'), { className: 'vf' });
      bar.innerHTML = '<button type="button" class="b" aria-label="Earlier picture">‹</button><button type="button" class="m"></button><button type="button" class="f" aria-label="Later picture">›</button>';
      const [back, mid, on] = bar.querySelectorAll('button');
      const step = (d: number) => () => {
        const all = c.f.versions?.length || 0;
        flipped.set(c.f.id, Math.max(0, Math.min(all, (flipped.get(c.f.id) || 0) + d)));
        flips(c);
      };
      back.addEventListener('click', step(1), { signal: b.signal });
      on.addEventListener('click', step(-1), { signal: b.signal });
      // One picture before: the name itself toggles between it and now (Leo, 10 Dec: "if just one version flip is toggle").
      mid.addEventListener('click', () => {
        if (c.f.versions?.length !== 1) return;
        flipped.set(c.f.id, flipped.get(c.f.id) ? 0 : 1);
        flips(c);
      }, { signal: b.signal });
      c.box.append(bar);
    }
    const v = n ? vs[vs.length - n] : null;
    const one = vs.length === 1;
    bar.classList.toggle('one', one);
    const [back, mid, on] = bar.querySelectorAll('button');
    mid.textContent = one ? `${v ? v.at : 'now'} ⇄` : v ? `${v.at} · ${vs.length - n + 1}/${vs.length + 1}` : `now · ${vs.length + 1}/${vs.length + 1}`;
    mid.tabIndex = one ? 0 : -1;
    mid.setAttribute('aria-label', one ? (v ? 'Show now' : 'Show the picture before') : '');
    back.disabled = n >= vs.length;
    on.disabled = n === 0;
    if (!v) return void pic?.remove();
    if (!pic) c.box.append((pic = Object.assign(document.createElement('img'), { className: 'vo', alt: '', decoding: 'async' })));
    pic.src = `${c.f.src}?version=${vs.length - n + 1}`;
  }
  // A double click on a page's frame opens the page itself, in this tab (Leo, 5 Dec: "i dont like iframes"; 9 Dec: live when
  // zoomed in, live.ts, and this still opens it); the board keeps its camera for the way back. A picture is only looked at.
  function open(id: string) {
    const c = find(id);
    if (!c || c.f.kind === 'image' || c.f.kind === 'text') return; // (a text frame is read where it is)
    b.moved = true;
    b.keepCam();
    if (b.opts.hash) b.writeHash();
    location.assign(c.f.src);
  }

  // A phone has no hover: a tap on an option does what hovering it does on a computer (Leo, 10 Dec: "can be similar to
  // desktop"): the view goes to its screen, its mocks shown there in turn under its name. A tap on the screen shows the
  // next; any other tap puts the screen back and the view where it was. Options are not ticked: a pin on one says what
  // to do with it (Leo, 10 Dec: "dont need to pick on choices i can do pin there better"), so a click or a hold on an
  // option is the board's, as anywhere on a frame (input.ts), and this runs from its tap (tapOver, below).
  const optionTap = (li: HTMLElement): boolean => {
    const id = li.closest<HTMLElement>('.f')?.dataset.id;
    if (!id) return false;
    const o = +li.dataset.o!;
    const ms = mocksOf(id, o);
    if (!ms.length) return false;
    const forId = b.latest?.frames.find((f) => f.id === id)?.for;
    const scr = forId ? find(forId) : undefined;
    if (!scr || scr.f.kind !== 'image') return drawer(id, o, ms), true;
    const goBack = phoneBack; // (from one option to the next: back, after, to where the first tap was)
    phoneBack = null;
    hidePop();
    const was = { ...b.cam };
    showInPlace(scr, ms, o, true);
    phoneBack = goBack || (() => b.go(was, true));
    b.go(fitFrame(scr.s, b.view), true); // (where it is laid: a phone lays the board out its own way)
    return true;
  };
  // An option hovered: its mocks (pictures kept off the board, board set --option) shown beside the proposal, over the board,
  // gone as the pointer leaves the option (Leo, 10 Dec: "can they be on hover?").
  let pop: HTMLElement | null = null;
  let popKey = '';
  // A proposal joined to its screen (--for) shows them in that screen's place instead, one after another while the option
  // stays hovered, and the screen as it is again after (Leo, 10 Dec: "can hover be instead of old/current screen?").
  let inPlace: { box: HTMLElement; timer: number } | null = null;
  let nextMock: (() => void) | null = null;
  let phoneBack: (() => void) | null = null; // (the view before a phone's tap went to a screen)
  const hidePop = () => {
    const back = phoneBack;
    phoneBack = null;
    if (back) setTimeout(back, 0);
    pop?.remove();
    pop = null;
    popKey = '';
    if (inPlace) {
      clearInterval(inPlace.timer);
      for (const el of inPlace.box.querySelectorAll('.mo')) el.remove();
      b.renamed?.delete(inPlace.box.dataset.id || '');
      inPlace = null;
      nextMock = null;
      b.paint();
    }
  };
  const showInPlace = (scr: Card, ms: Frame[], o: number, tapped = false) => {
    const img = Object.assign(document.createElement('img'), { className: 'mo', alt: '', decoding: 'async' });
    // (its name says what is shown, in the option's own words, not a tag over the picture: Leo, 10 Dec)
    const opt = optionWords(ms[0].for || '', o);
    b.renamed ??= new Map();
    let i = 0;
    const step = () => {
      const m = ms[i % ms.length];
      img.src = `${m.src}${m.v ? `?v=${m.v}` : ''}`;
      b.renamed!.set(scr.f.id, `${o} · ${opt}${ms.length > 1 ? ` · ${(m.label || '').split(' · ').pop() || ''} ${(i % ms.length) + 1}/${ms.length}` : ''}`);
      b.paint();
      i++;
    };
    step();
    scr.box.append(img);
    // (on a phone they go on at a tap, not a clock: time to look at each)
    inPlace = { box: scr.box, timer: ms.length > 1 && !tapped ? window.setInterval(step, 1400) : 0 };
    if (tapped) nextMock = step;
  };
  const mocksOf = (id: string, o: number) => (b.latest?.frames || []).filter((f) => f.for === id && f.option === o && f.state !== 'archived' && !Number.isFinite(f.x));
  // An option's line as its title (its bold words, or all of it) and the rest, its description; "recommended" said apart.
  const optionParts = (id: string, o: number) => {
    const line = (b.latest?.frames.find((f) => f.id === id)?.text || '').split('\n').filter((l) => /^\d+[.)]\s+\S/.test(l))[o - 1]?.replace(/^\d+[.)]\s+/, '') || '';
    const rec = /\brecommended\b/i.test(line);
    const clean = (t: string) => t.replace(/[*_`]/g, '').replace(/\s*\(?\brecommended\b[^).]*\)?\.?/i, '').replace(/\s+([.,;:])/g, '$1').trim();
    const bold = /^\*\*(.+?)\*\*\s*(.*)$/.exec(line);
    return { title: clean(bold ? bold[1] : line).replace(/[.:]$/, ''), desc: bold ? clean(bold[2]) : '', rec };
  };
  const optionWords = (id: string, o: number) => optionParts(id, o).title;
  // The phone's drawer of an option's mocks: a handle, the option's words, the mocks side by side to swipe through. Pulled
  // down or tapped outside, it goes (no close button: a phone's overlays are drawers, Leo 20 Nov).
  const drawer = (id: string, o: number, ms: Frame[]) => {
    const back = Object.assign(document.createElement('div'), { className: 'od' });
    const sheet = document.createElement('div');
    sheet.className = 'sh';
    sheet.innerHTML = '<div class="hd"></div>';
    const part = optionParts(id, o);
    // (quiet: its number grey, a yellow dot for recommended, two lines of its description that open on a tap)
    const head = document.createElement('b');
    text('i', String(o), head);
    head.append(part.title);
    if (part.rec) head.className = 'rec'; // (its number in yellow, the board's mark for recommended)
    sheet.append(head);
    if (part.desc) {
      const ds = text('p', part.desc, sheet) as HTMLElement;
      ds.className = 'ds';
      ds.addEventListener('click', () => ds.classList.toggle('open'));
    }
    const strip = document.createElement('div');
    strip.className = 'st';
    for (const m of ms) {
      const fig = document.createElement('figure');
      const img = Object.assign(document.createElement('img'), { src: `${m.src}${m.v ? `?v=${m.v}` : ''}`, alt: m.label || '', decoding: 'async' });
      img.style.aspectRatio = `${m.iw || m.w} / ${m.ih || m.h}`;
      fig.append(img);
      text('figcaption', (m.label || '').split(' · ').pop() || '', fig);
      strip.append(fig);
    }
    sheet.append(strip);
    back.append(sheet);
    const close = () => {
      sheet.style.transform = 'translateY(100%)';
      back.style.opacity = '0';
      setTimeout(() => back.remove(), 220);
    };
    // (a touch outside it: on its way down, as the board's own touch handling takes the pointer after)
    back.addEventListener('pointerdown', (e) => e.target === back && close(), { capture: true });
    // (pulled down by its handle or title)
    let y0 = -1;
    sheet.addEventListener('pointerdown', (e) => {
      if (strip.contains(e.target as Node)) return;
      y0 = e.clientY;
      sheet.setPointerCapture(e.pointerId);
    });
    sheet.addEventListener('pointermove', (e) => {
      if (y0 >= 0) sheet.style.transform = `translateY(${Math.max(0, e.clientY - y0)}px)`;
    });
    sheet.addEventListener('pointerup', (e) => {
      if (y0 < 0) return;
      const d = e.clientY - y0;
      y0 = -1;
      if (d > 70) close();
      else sheet.style.transform = '';
    });
    for (const t of ['pointerdown', 'wheel', 'touchstart', 'touchmove', 'gesturestart']) back.addEventListener(t, (e) => e.stopPropagation(), { signal: b.signal });
    b.root.append(back);
    requestAnimationFrame(() => back.classList.add('in'));
  };
  b.world.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return; // (a finger's tap opens the drawer instead)
    const li = e.composedPath().find((t): t is HTMLElement => t instanceof HTMLElement && t.matches('.tx li[data-o]'));
    const box = li?.closest<HTMLElement>('.f');
    const id = box?.dataset.id;
    if (!li || !box || !id) return void hidePop();
    const o = +li.dataset.o!;
    if (popKey === `${id} ${o}`) return;
    hidePop();
    const ms = mocksOf(id, o);
    if (!ms.length) return;
    popKey = `${id} ${o}`;
    const forId = b.latest?.frames.find((f) => f.id === id)?.for;
    const scr = forId ? find(forId) : undefined;
    if (scr && scr.f.kind === 'image') return void showInPlace(scr, ms, o);
    pop = Object.assign(document.createElement('div'), { className: 'om' });
    for (const m of ms) {
      const fig = document.createElement('figure');
      const img = Object.assign(document.createElement('img'), { src: `${m.src}${m.v ? `?v=${m.v}` : ''}`, alt: m.label || '', decoding: 'async' });
      img.style.aspectRatio = `${m.iw || m.w} / ${m.ih || m.h}`;
      fig.append(img);
      text('figcaption', (m.label || '').split(' · ').pop() || '', fig);
      pop.append(fig);
    }
    // (in the window's own coordinates: the board's root reaches past the window's edges)
    const [VW, VH] = [innerWidth, innerHeight];
    const r = box.getBoundingClientRect();
    const at = li.getBoundingClientRect();
    b.root.append(pop);
    const pw = pop.offsetWidth;
    // Right of the proposal, else left of it, whichever has more room; smaller when neither holds them all.
    const roomR = VW - 8 - (r.right + 16);
    const roomL = r.left - 16 - 8;
    const room = Math.max(roomR, roomL, 200);
    if (pw > room) for (const img of pop.querySelectorAll('img')) img.style.height = `${Math.max(120, img.offsetHeight * (room - 24) / (pw - 24))}px`;
    const [w2, h2] = [pop.offsetWidth, pop.offsetHeight];
    const left = roomR >= w2 || roomR >= roomL ? r.right + 16 : r.left - 16 - w2;
    pop.style.left = `${Math.max(8, Math.min(VW - w2 - 8, left))}px`;
    pop.style.top = `${Math.max(8, Math.min(VH - h2 - 8, at.top + at.height / 2 - h2 / 2))}px`;
  }, { signal: b.signal });
  b.world.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hidePop(), { signal: b.signal }); // (a finger leaves at each lift)
  // A phone's tap while an option's mocks are in a screen's place: on that screen, the next one; anywhere else, done (the
  // board's own tap, input.ts: no click comes off the canvas).
  b.tapOver = (x, y) => {
    if (!nextMock || !inPlace) {
      if (!coarse) return false;
      const li = (b.world.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y).find((t): t is HTMLElement => t instanceof HTMLElement && t.matches('.tx li[data-o]'));
      return li ? optionTap(li) : false;
    }
    const r = inPlace.box.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) nextMock();
    else hidePop();
    return true;
  };
  b.root.addEventListener('wheel', hidePop, { signal: b.signal, passive: true });
  const note = (t: string) => {
    const n = text('div', t, b.root);
    n.className = 'note';
    setTimeout(() => n.remove(), 3000);
  };
  // The board written back, with one change to its frames (patch: what a frame becomes, or nothing), one at a time, and read again
  // (a move, a frame or more taken off the board and ⌘Z). Taken off (archived: the file stays) and moved are the owner's (this
  // computer's browser, or a device with a pass). A frame drawn in the lab's rows stays in them unless it is put somewhere:
  // a move puts every frame where it is drawn now, so the ones that were not touched don't move to fill its place.
  // Gives whether it was written. A step that throws never stops the ones after it.
  let saving: Promise<unknown> = Promise.resolve();
  const write = (patch: (f: Frame) => Partial<Frame> | undefined, undo?: Undo) => {
    const run = saving.then(async () => {
      if (!b.latest || b.signal.aborted) return false;
      const frames = b.latest.frames.map((f) => {
        const p = patch(f);
        return { ...f, ...p, ...(!p && f.auto ? { x: undefined, y: undefined } : {}) };
      });
      const res = await fetch(url(), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...b.latest, frames }) }).catch(() => null);
      if (res?.ok) {
        if (undo) b.taken.push({ ...undo, at: Date.now() });
      } else note(res?.status === 409 ? 'The board changed meanwhile: look, then try again.' : "Only the board's owner can do that.");
      try {
        await load(); // the frames as they are now (a move that failed: put back)
      } catch (e) {
        console.warn('[lab] board', e);
      }
      return Boolean(res?.ok);
    });
    saving = run.catch(() => {});
    return run;
  };
  // Every frame where it is drawn, but the ones in at (their new places). A page drawn taller than stored (its picture came in
  // taller) is written as tall as it is drawn: lay() pushes the frames under a grown one down by what it grew, so a frame
  // dropped there, or the frames under a page dropped over them, jumped down after the drop (Leo: "auto-snapping").
  // (Up to the 4000 px a board stores.)
  const placed = (at: { id: string; x?: number; y?: number }[]) => (f: Frame): Partial<Frame> | undefined => {
    const to = at.find((p) => p.id === f.id);
    const c = b.rows ? undefined : find(f.id); // (a phone's rows are its own layout: the stored places stay)
    const h = c && f.kind !== 'image' && c.f.h > f.h ? { h: Math.min(4000, c.f.h) } : {};
    return f.state === 'archived' ? undefined : { x: c?.f.x ?? f.x, y: c?.f.y ?? f.y, ...h, ...to, auto: false };
  };
  return { find, pickFrames, open, load, note, write, placed };
}
