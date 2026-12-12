/*!
 * lab comments: click anywhere on a lab page to pin a comment. No login, just a name.
 * https://github.com/leonidstern/labit · PolyForm Small Business 1.0.0
 */
// The lab (local.mjs) puts this script on every page it serves. When comments are on, click anywhere that isn't a
// link or control to pin one (alt/option-click pins on those too); esc or a click outside closes an open comment.
// Dragging (mouse/pen) marks an area instead of a point. data-admin (this computer's browser) may resolve, move and delete.
import styles from './widget/styles.css';
import {
  bindAnchoring,
  anchorAt,
  lookedUp,
  drawZone,
  foundAt,
  fillAt,
  spotChanged,
  inPage,
  ease,
  findTarget,
  markQuote,
  ms,
  nameLine,
  pageBottom,
  pageEnd,
  position,
  dlgKit,
  readable,
  selectorFor,
  winW,
} from './widget/anchoring.ts';
import { anyWriting, bindComposer, composer } from './widget/composer.ts';
import { numberOf as pinNumber } from '../lib/schema.mjs';
import { flushPins, heldPin, holdPin, letPin, newPass, readPins } from './widget/pinhold.ts';
import { bindMessages, foldRow, foldStatus, isStatus, stamped, stampOf } from './widget/messages.ts';
import { afterLeave, backCloses, backFromReveal, bindSheets, fromTap, holdKeyboard, leave, letGo, liftedDraft, revealDraft, roomFor, scrollPageTo, slideAway, startSheets, swipeDown } from './widget/sheets.ts';
import { bindList, drawList, lineOf, lineUp, needsReply, noteOpened, ord, stepBack, stepNew, workState } from './widget/list.ts';
import { bindThread, choicesEl, grab, openAsk, moveTicked, pickByKey, pickTicked, placeBeside, placeCard, threadCard } from './widget/thread.ts';
import { isTrying, pauseTry, relight } from './widget/trial.ts';
import { bindLive, startLive, MARK_PATHS } from './widget/live.ts';
import { holdWhileOpen } from './widget/hold.ts';
import { stickToEnd } from './widget/stick.ts';
import { fitInk, inkSvg } from './widget/ink.ts';
import { bindActions } from './widget/actions.ts';
import { bindDrag, draftHasText, drawOnce, endDrag, inkSaid, offerSelection, startDrag } from './widget/drag.ts';
import { asks, bindBoardCam, boardHas, inkParked, inksOnBoard, newBoard, pressBoard, showBoard } from './widget/boardcam.ts';
import { bindFramework, overFramework, scanForFramework } from './widget/framework.ts';
import { bindKeys } from './widget/keys.ts';
import { followTap, liftTarget } from './widget/lifttap.ts';

(() => {
  // colabit stays off on a page a labit lab serves (lib/colabit.ts): the lab's reload holder (window.__lab, first on a
  // page behind a dev server) or the lab's own widget tag is there. One comment layer per page, so pins never split
  // between the lab's store and the colabit's. The lab takes colabit's tag out of its pages already; this covers a page
  // that adds the script by itself. The lab's own build leaves the check out (globalThis.__LAB_CO__ is false there).
  if (globalThis.__LAB_CO__ && (/** @type {any} */ (window).__lab || [...document.scripts].some((s) => /\/_lab\/comments\.js\b/.test(s.src)))) {
    console.info('[colabit] off: a labit lab serves this page, and its own comments are here.');
    return;
  }
  // The widget's state, in one place, so its parts can live in their own files (src/widget/*) and share it.
  const state = {};
  // Debug only (a page, e.g. a test, sets window.__labDebug before this loads): a change to what the page shows that no
  // render() follows within two frames goes into window.__labMissed, with where it was made. From the first render on;
  // a change left unredrawn on purpose says so with quiet(key). Otherwise S is the plain object and this costs nothing.
  const win = /** @type {any} */ (window);
  /** @type {Map<string | symbol, Error> | null} */
  let unseen = null;
  const quiet = (/** @type {string} */ k) => unseen?.delete(k);
  /** @type {any} */
  const S = !win.__labDebug
    ? state
    : new Proxy(state, {
        set(o, k, v) {
          o[k] = v;
          if (unseen && !unseen.has(k) && /^(openId|draft|chatOpen|comments|on|showDone|page|seen|isAdmin)$/.test(String(k))) {
            const e = Error(String(k));
            unseen.set(k, e);
            requestAnimationFrame(() => requestAnimationFrame(() => unseen?.get(k) === e && unseen.delete(k) && (win.__labMissed ||= []).push(e.stack)));
          }
          return true;
        },
      });
  const UNDO_MS = 3000; // a sent pin can be taken back this long (takeBack)
  S.undo = null; // { id, until, text, anchor, touched }: the pin this tab just sent, while undo is on offer
  // What the parts in src/widget/ use from here, read when they use it (getters: nothing is read before it exists). A
  // function declared here (hoisted) or imported is there from the start, so it goes in as it is.
  const W = {
    paintWho: /** @type {(() => void) | null} */ (null), // set by live.ts: the pill's words, painted again as the agent's work moves on
    fade: /** @type {Promise<unknown> | null} */ (null), // set by live.ts while a patched-in save cross-fades: the page can't be hit-tested then (see pinned)
    get $() { return $; },
    get OFF() { return OFF; },
    get isOff() { return isOff; },
    S,
    get actionOf() { return actionOf; },
    get agentOf() { return agentOf; },
    anchorAt,
    begin,
    offerSelection,
    drawOnce: () => (drawOnce(), void part('draw')),
    get dropThread() { return dropThread; },
    get placed() { return placed; },
    sendDrawing,
    get addComment() { return addComment; },
    get bar() { return bar; },
    get chatBtn() { return chatBtn; },
    get chatEl() { return chatEl; },
    get closeOrNudge() { return closeOrNudge; },
    get coarse() { return coarse; },
    get sheetMode() { return sheetMode; },
    composer,
    get contentEnd() { return contentEnd; },
    get control() { return control; },
    get commenting() { return commenting; },
    get pinsControls() { return pinsControls; },
    get using() { return using; },
    get sayMode() { return sayMode; },
    get doneBtn() { return doneBtn; },
    get movedBtn() { return movedBtn; },
    get pinsEl() { return pinsEl; },
    get toggleDone() { return toggleDone; },
    get mayResolve() { return mayResolve; },
    toggleResolved,
    workState,
    needsReply,
    lineUp,
    asks,
    findTarget,
    dlgKit,
    get pinsPart() { return pinsPart; },
    get boardsBtn() { return boardsBtn; },
    drawList,
    get el() { return el; },
    goTo: (c, keys) => goTo(c, keys),
    elsewhere: (c) => elsewhere(c),
    pageBottom,
    scrollPageTo,
    get headers() { return headers; },
    get host() { return host; },
    get keepSpot() { return keepSpot; },
    get isPage() { return isPage; },
    get KEYS() { return KEYS; },
    get keyLabel() { return keyLabel; },
    get layer() { return layer; },
    get listBtn() { return listBtn; },
    load,
    get loadChanges() { return loadChanges; },
    get markSeen() { return markSeen; },
    ms,
    get mine() { return mine; },
    nameLine,
    get numberOf() { return numberOf; },
    get openSheet() { return openSheet; },
    get part() { return part; },
    patchKids,
    choicesEl,
    stickToEnd,
    get pinData() { return pinData; },
    get pinsById() { return pinsById; },
    placeBar,
    position,
    get placeOf() { return placeOf; },
    readable,
    get recheck() { return recheck; },
    get reflow() { return reflow; },
    get followOpen() { return followOpen; },
    get relook() { return relook; },
    letPin,
    render,
    isTrying,
    get repliesOf() { return repliesOf; },
    get root() { return root; },
    get scrim() { return scrim; },
    selectorFor, // motion.js names the element a moment is on with it, so it carries no copy of anchoring.ts
    say,
    get script() { return script; },
    send,
    get showAgain() { return showAgain; },
    stampOf,
    foldRow,
    foldStatus,
    isStatus,
    stamped,
    swipeDown,
    get still() { return still; },
    get store() { return store; },
    syncReads,
    takeBack,
    get typing() { return typing; },
    UNDO_MS,
    get tabTitle() { return tabTitle; },
    threads,
    get unread() { return unread; },
    get vv() { return vv; },
  };
  bindLive(W);
  bindList(W);
  bindThread(W);
  bindSheets(W);
  const script = /** @type {HTMLScriptElement | null} */ (document.currentScript);
  // In a page the lab takes a board's picture of (lib/shots.ts), or live in a board's frame (src/board/live.ts names its
  // iframe lab-live), the widget draws nothing and binds nothing (src/widget/frame.ts, its own file beside this script): the
  // board has the pins.
  if (!globalThis.__LAB_CO__ && (/** @type {any} */ (window).__labShot === 1 || (self !== top && window.name === 'lab-live'))) return void import(new URL('frame.js', script?.src || location.href).href).then((m) => m.startFrame({ anchorAt, bindAnchoring, position })); // colabit has no boards
  // colabit (npm run build:co, co/README.md): this widget on a site of your own, with no lab and no
  // agent: anyone on the page comments under a name they type. The owner's link (#lab-admin=<token>) leaves the
  // admin key in this browser: resolve, move and delete anyone's.
  let coAdmin = '';
  if (globalThis.__LAB_CO__) { // the build's own constant, so the lab's script leaves all of this out
    const linked = /[#&]lab-admin=([\w.-]+)/.exec(location.hash)?.[1];
    try {
      if (linked) localStorage.setItem('lab-admin', linked);
      coAdmin = localStorage.getItem('lab-admin') || '';
    } catch {}
    coAdmin = script?.dataset.admin || coAdmin; // co.vc.cv: the share's owner, signed in there (co/cf/worker.mjs)
    if (linked) history.replaceState(history.state, '', location.pathname + location.search + location.hash.replace(/([#&])lab-admin=[^&]*&?/, '$1').replace(/[#&]$/, ''));
  }
  // Parts loaded only when they are used: each is its own file beside this script (scripts/build-widget.mjs), its
  // styles with it. Asked for once; a module that can't load leaves the rest of the widget as it is.
  const parts = {};
  /** @param {string} name */
  // colabit is one script: the parts it has (drawing, motion, going to a block, the chat, the pins panel, components) are built
  // into it, the board view is beside it (co.vc.cv/_lab/boardview.js); the lab's own (labs & pages, live reload, trying a
  // choice in place) it does without.
  const part = (name) => (parts[name] ??= globalThis.__LAB_CO__ ? (name === 'draw' ? import('./widget/draw.ts') : name === 'motion' ? import('./widget/motion.ts') : name === 'goto' ? import('./widget/goto.ts') : name === 'chat' ? import('./widget/chat.ts') : name === 'pins' ? import('./widget/pins.ts') : name === 'switcher' ? import('./widget/switcher.ts') : name === 'components' ? import('./widget/components.ts') : name === 'attach' ? import('./widget/attach.ts') : name === 'boardview' ? import(/* @vite-ignore */ new URL(`boardview.js${script?.src ? new URL(script.src).search : ''}`, script?.src || location.href).href) : Promise.reject(new Error('not in colabit'))) : import(new URL(`${name}.js`, script?.src || location.href).href));
  // Shortcuts, action → key: these defaults, with what a project or you changed (labit.json or your settings.json
  // `shortcuts`, passed by the lab as data-keys; docs/settings.md).
  const KEYS = { toggle: 'm', chat: 't', next: 'w', pause: 'p', slow: 's', draw: 'd', done: 'e', reply: 'r', pinTool: 'c', arrowTool: 'v', fold: 'h' };
  try {
    Object.assign(KEYS, JSON.parse(script?.dataset.keys || '{}'));
  } catch {}
  // Your one list of actions (settings.json `actions`, passed as data-actions; lib/actions.ts, docs/settings.md): as many
  // chips as fit, the rest behind "…".
  const actButton = (name) => el('button', { type: 'button', 'data-k': name }, name);
  let LIST = [];
  try {
    const l = JSON.parse(script?.dataset.actions || 'null');
    if (Array.isArray(l)) LIST = l;
  } catch {}
  // The key pressed, as the settings name it: a digit by its place (Shift or AZERTY don't matter), a letter as typed
  // when it's Latin (QWERTZ and AZERTY move letters), else by its place (Cyrillic and other layouts).
  const keyOf = (e) => {
    const d = /^(Digit|Numpad)(\d)$/.exec(e.code || '');
    // Shift and a digit is the board's (⇧1 fit, ⇧2 100%, ⇧0): its key shows another character ("!"), which a plain 1 never does.
    if (d) return e.shiftKey && e.key !== d[2] ? '' : d[2];
    return /^[a-z]$/i.test(e.key || '') ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code || '') ? e.code.slice(3).toLowerCase() : '';
  };
  const actionOf = (e) => Object.keys(KEYS).find((a) => KEYS[a] === keyOf(e)) || '';
  // A word with its key marked: in it, (c)hat, or after it when it doesn't hold the key, chat (x).
  const keyLabel = (word, key) => {
    const i = word.indexOf(key);
    return i >= 0 ? keyWord(word.slice(0, i), key, word.slice(i + 1)) : keyWord(`${word} `, key, '');
  };
  if (/** @type {any} */ (window).__labComments) return;
  /** @type {any} */ (window).__labComments = true;

  const API = globalThis.__LAB_CO__ ? new URL('co/comments', script?.src || location.href).href : '/_lab/api/comments'; // co.js at <host>/_lab/co.js: its API beside it
  // Behind a dev server the page is the live address (named as the lab names pages, lib/labs.ts keyFor): an app that
  // navigates on its own keeps no first page's marks. A page the lab serves keeps the name it was served under.
  const enc = new TextEncoder();
  const pageNow = () =>
    script?.dataset.proxied === '1'
      ? '/' + (location.pathname.replace(/^\/+|\/+$/g, '').replace(/\.html?$/i, '') || 'index').split('/').map((seg) =>
          [...enc.encode(seg.toLowerCase())].map((b, i) => (/[a-z0-9]/.test(String.fromCharCode(b)) || (b === 45 && i) ? String.fromCharCode(b) : `_${b.toString(16)}`)).join('')).join('/')
      : script?.dataset.page || location.pathname.replace(/\/+$/, '') || '/';
  S.page = pageNow();
  // One pass (a drawing, a handler) asks the same things many times: who replied to a pin, what is unread, what
  // localStorage holds. Each is worked out once and kept until the pass ends (the next microtask) or what it comes from
  // changes (a new list of comments, something stored, something read), so a lab with thousands of pins draws in one
  // sweep, not one per question.
  /** @type {{ list: any[], n: number, by: Map<string, any[]>, unread: Map<string, any[]>, stored: Map<string, string>, threads: any[] | null } | null} */
  let pass = null;
  const passNow = () => {
    const list = S.comments || [];
    if (pass?.list === list && pass.n === list.length) return pass;
    const by = new Map();
    for (const c of list) if (c.parent) (by.get(c.parent) || by.set(c.parent, []).get(c.parent)).push(c);
    const mine = (pass = { list, n: list.length, by, unread: new Map(), stored: new Map(), threads: null });
    queueMicrotask(() => pass === mine && (pass = null));
    return mine;
  };
  // A sandboxed page (colabit's hosted labs) has no localStorage at all: keep values for this visit instead.
  const kept = new Map();
  const store = {
    get: (k) => {
      const stored = passNow().stored;
      if (!stored.has(k)) {
        try {
          stored.set(k, localStorage.getItem(k) || '');
        } catch {
          return kept.get(k) || '';
        }
      }
      return stored.get(k);
    },
    set: (k, v) => {
      pass = null;
      try {
        localStorage.setItem(k, v);
      } catch {
        kept.set(k, v);
      }
    },
  };

  // Your name lives in localStorage, which is per origin — and every lab has its own port, so a name given to one
  // lab was a stranger to the next. The lab hands it over instead: this computer's remembered name, or, for a guest,
  // the name their one-time link carried. The browser still wins if it already knows one.
  const ME = script?.dataset.me || '';
  if (ME && !store.get('lab-name')) store.set('lab-name', ME);
  // Where to tell the lab a new name, so the next lab on this computer starts out knowing it.
  const MEAPI = script?.dataset.live ? script.dataset.live.replace(/live$/, 'me') : '';
  let meSent = ME;
  const rememberMe = (name) => {
    if (!MEAPI || !name || name === meSent) return;
    meSent = name;
    fetch(MEAPI, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).catch(() => {});
  };

  // The lab hands this computer's browser its admin key; a guest's page has none.
  const adminToken = globalThis.__LAB_CO__ ? coAdmin : script?.dataset.admin || '';

  S.comments = [];
  S.isAdmin = false;
  // Off by default: the page looks clean until someone turns comments on (button or c); remembered per browser.
  S.on = store.get('lab-on') ? store.get('lab-on') === '1' : script?.dataset.on === '1';
  // A board page (src/board/): a tap selects a frame; 1 (comment mode) pins the board.
  S.board = /^\/_board\/[^/]+$/.test(S.page);
  S.openId = null;
  S.closeFast = false; // the next redraw that closes a comment fades it out quickly instead of sliding it
  S.cardFull = false; // a comment pulled up to full height (the card is drawn anew on each redraw)
  S.draft = null; // { anchor, docX, docY }
  // An unsent comment is kept whole — the words (composer.ts) and the spot they were pinned to — so a page that
  // reloads under you, a dev server rebuilding it most of all, gives both back instead of eating them.
  const spotKey = () => `lab-spot:${S.page}`;
  // Kept with it: whether it is on selected words (the dialog, not the plain box) and the action picked.
  const keepSpot = (anchor) => store.set(spotKey(), anchor ? JSON.stringify({ anchor }) : '');
  // The unsent comment kept (words and spot), as a draft that comes back with no motion; none when nothing was typed.
  const keptDraft = () => {
    try {
      const k = JSON.parse(store.get(spotKey()) || 'null');
      return k?.anchor && store.get(`lab-typing:${S.page}:new`) ? { ...k, back: true } : null;
    } catch {
      return null;
    }
  };

  // ---------- DOM ----------
  const host = document.createElement('div');
  host.setAttribute('data-lab-comments', '');
  const root = host.attachShadow({ mode: 'open' });
  // One line of markup (each \ joins the next line): no whitespace text between the parts, nothing to ship.
  root.innerHTML = `\
<style>${styles}</style>\
<div class="scrim"></div>\
<i class="fit" aria-hidden="true"></i>\
<div class="layer"></div>\
<div class="ui"><div class="hint" role="status" hidden></div>\
<div class="list chatwin" hidden><div class="tabs"></div><div class="msgs"></div><div class="chat"></div></div>\
<div class="list pinswin" hidden><div class="tabs"></div><div class="msgs"></div></div>\
<div class="left"><button class="secondary copy-all" type="button" hidden>copy link</button></div>\
<div class="bar" hidden>\
<button class="secondary fold" type="button" hidden aria-expanded="true"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M3.5 2l3 3-3 3"/></svg></button>\
<button class="secondary chat-btn" type="button" hidden>chat</button>\
<button class="secondary list-btn" type="button" hidden>list</button>\
<button class="secondary boards-btn" type="button" hidden aria-expanded="false" aria-controls="lab-more" title="this page's boards"></button>\
<button class="secondary done-btn" type="button" hidden title="show or hide done pins on the page"></button>\
<button class="secondary moved-btn" type="button" hidden></button>\
<span class="mode" hidden><button type="button" data-m="comment" data-t="comment, links and buttons too (⌥ click uses them)"><svg viewBox="0 0 16 16" aria-hidden="true"><path class="body" d="M8 1.5a5 5 0 0 1 5 5c0 3.6-5 8-5 8s-5-4.4-5-8a5 5 0 0 1 5-5z"/><path class="plus" d="M8 4.5v4M6 6.5h4"/></svg></button><button type="button" data-m="use" data-t="use the page (⌥ click comments)"><svg viewBox="0 0 16 16" aria-hidden="true"><path class="body" d="M4 2l8.5 7H8.3l2.4 4.6-1.6.8-2.4-4.6L4 12.6z"/></svg></button></span>\
<button class="toggle" type="button"></button>\
<button class="secondary more" type="button" hidden aria-label="more options" aria-expanded="false" aria-controls="lab-more">⋯</button>\
</div>\
<div class="more-menu" id="lab-more" hidden></div></div>`;
  // The widget's own parts, which are always there: typed as HTML elements.
  /** @param {string} sel @param {ParentNode} [box] */
  const $ = (sel, box = root) => /** @type {HTMLElement} */ (box.querySelector(sel));
  const layer = $('.layer');
  const hint = $('.hint');
  // Leaving: the card's exit (lab-out: fades and sinks 2 px, quick, in curve) for a card closing at once, the ⋯ menu,
  // ⌘K and the hint, as they all come in with lab-in / lab-fade; then `hide`. With reduced motion quick is 0 ms.
  const goOut = (/** @type {HTMLElement | null} */ node, /** @type {() => void} */ hide) => {
    if (!node || node.classList.contains('out')) return;
    if (node.hidden) return hide();
    node.classList.remove('in');
    node.classList.add('out');
    setTimeout(() => {
      if (!node.classList.contains('out')) return; // shown again meanwhile
      node.classList.remove('out');
      hide();
    }, still.matches ? ms('calm') : ms('quick')); // reduced motion: a short fade (styles.css, lab-calm-out)
  };
  const toggleBtn = $('.toggle');
  const bar = /** @type {HTMLElement} */ (root.querySelector('.bar'));
  const moreBtn = $('.more');
  const moreMenu = $('.more-menu');
  const copyBtn = $('.copy-all');
  // The bar's "new" pill: J/K step through the new comments, R replies, E resolves.
  const listBtn = /** @type {HTMLButtonElement} */ ($('.list-btn'));
  const doneBtn = /** @type {HTMLButtonElement} */ ($('.done-btn'));
  const movedBtn = /** @type {HTMLButtonElement} */ ($('.moved-btn'));
  const tabTitle = { base: '' };
  // Done pins show unless hidden (Leo, 17 Nov): closed ones are faded on the page, and D hides them.
  S.showDone = store.get('lab-hide-done') !== '1';
  const toggleDone = () => {
    S.showDone = !S.showDone;
    store.set('lab-hide-done', S.showDone ? '' : '1');
    render();
  };
  const chatEl = $('.chatwin');
  const pinsEl = $('.pinswin');
  const chatBtn = /** @type {HTMLElement} */ (root.querySelector('.chat-btn'));
  chatBtn.title = `chat (${KEYS.chat.toUpperCase()})`;
  S.refit = () => {}; // phones: fit the sheets to the keyboard again (below)
  S.chatOpen = false;
  S.pinsOpen = false;

  const el = (tag, attrs = {}, text) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text instanceof Node) node.append(text); // an icon
    else if (text != null) node.textContent = text;
    return node;
  };

  // ---------- anchoring (src/widget/anchoring.ts) ----------
  bindAnchoring({ host, layer, el });
  bindFramework(W);
  // The message box and a message's small pieces (src/widget/composer.ts, messages.ts). Arrows, so helpers defined
  // further down are read when called.
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  bindComposer({ el, store, root, still, ms, ease, refreshPinCursor: () => refreshPinCursor(), syncReads: () => syncReads(), rememberMe, whileWriting: () => setPinning(), part });
  bindMessages({ el, mine: (c) => mine(c), repliesOf: (id) => repliesOf(id), lineUp, ord, render: () => render(), S, root });

  // Puts `next` into `box` in order, touching only what changed: nodes already in place stay (a node taken out and put
  // back restarts its animations, which showed as a blink), new ones go in where they belong, the rest come out.
  function patchKids(box, next) {
    const keep = new Set(next);
    for (const n of Array.from(box.childNodes)) if (!keep.has(n)) n.remove();
    let at = box.firstChild;
    for (const n of next) {
      if (n === at) at = at.nextSibling;
      else box.insertBefore(n, at);
    }
  }

  // Which agent wrote a message, for its brand colour: the session's kind, else the first word of its name.
  const AGENT_KINDS = ['claude', 'codex', 'cursor', 'gemini', 'antigravity', 'copilot', 'amp', 'opencode'];
  const agentOf = (m) => {
    if (!m?.session) return '';
    const k = String(m.session.kind || m.name || '').trim().split(/\W/)[0].toLowerCase();
    return AGENT_KINDS.includes(k) ? (k === 'antigravity' ? 'gemini' : k) : '';
  };

  // ---------- data ----------
  // colabit: which site (data-site on the script tag, so a Vercel preview shares production's comments).
  const headers = () => ({ 'content-type': 'application/json', ...(adminToken ? { 'x-lab-admin': adminToken } : {}), ...(globalThis.__LAB_CO__ ? { 'x-co-site': script?.dataset.site || location.hostname } : {}) });

  S.loaded = false;
  // A box has the cursor (not a pin: a pin now stays the same element across redraws, so in Chrome, where a clicked
  // button keeps focus, a clicked pin held every later redraw back).
  /** A text field: a text box, a select or editable text. @param {unknown} n @returns {n is HTMLElement} */
  const field = (n) => n instanceof HTMLElement && (n.isContentEditable || /^(input|textarea|select)$/.test(n.localName));
  const typed = () => field(root.activeElement) || [...root.querySelectorAll('textarea')].some((t) => t.value.trim());
  let loads = 0; // a load that answers after a newer one (the app moved on to another page, or back) is dropped
  async function load() {
    const mine = ++loads;
    try {
      // colabit asks with its last answer's tag (co.vc.cv answers 304 when nothing changed: a poll every 15 s costs bytes, not the list).
      // colabit's first look: the list came with the page (data-first), as co.vc.cv had it a moment ago.
      const given = globalThis.__LAB_CO__ && !S.loaded && script?.dataset.first;
      if (given) delete script.dataset.first;
      const res = given ? new Response(given) : await fetch(`${API}?page=${encodeURIComponent(S.page)}${framesAsk()}`, { headers: headers(), cache: globalThis.__LAB_CO__ ? 'no-cache' : 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (mine !== loads) return true; // the newer load brings the list
      S.comments = (data.comments || []).map(asPagePin).map(homed);
      for (const id of readSeen()) S.seen.add(id); // (threads of other pages: read where they were read)
      S.rev = res.headers.has('x-lab-rev') ? Number(res.headers.get('x-lab-rev')) : null; // the lab's comments version this list is as of
      S.isAdmin = Boolean(data.admin);
      // A thread you were part-way through writing in opens again: the page may have reloaded under you
      // (a dev server rebuilding) and the words are kept, so the box they belong to comes back with them.
      if (!S.loaded && !S.openId) {
        const half = S.comments.find((c) => !c.parent && store.get(`lab-typing:${S.page}:${c.id}`));
        if (half) S.openId = half.id;
        // A comment that was being written but never sent: its words and its spot both come back.
        else if (!S.draft) S.draft = keptDraft();
      }
      S.loaded = true;
      setTimeout(found, 3000);
    } catch {
      // Keep what is already on screen when a refresh fails.
      shownAgain();
      return false;
    }
    shownAgain();
    return true;
  }
  // A pin found again somewhere else than its saved path (the page changed around it) says where it is now, so the
  // next look and the agent's text start from there. Once per pin and page load, once the page has settled, and only
  // from a browser that may move the pin, and again after the page was patched in place (relook).
  const looked = new Set();
  const found = (quick = false) => {
    for (const c of document.readyState === 'complete' ? threads() : []) {
      const bare = !c.anchor?.element; // a pin from a selector alone: the agent's (labit pin), or one it placed (pin move)
      if (quick === true && !bare) continue;
      const edit = store.get(`lab-edit:${c.id}`) || undefined;
      if ((c.resolved && !bare) || looked.has(c.id + c.anchor?.selector + c.resolved) || !(S.isAdmin || edit) || !c.anchor?.selector || c.anchor.gone || c.anchor.kind === 'board' || c.home) continue; // (a board pin's element is in its frame's page, not this one; nor another page's pin: mock/page-board-zoom)
      if (position(c.anchor).wait) continue; // in a closed dialog or on another view: not gone, looked at once it shows (lookAgain)
      looked.add(c.id + c.anchor.selector + c.resolved); // a pin moved to a new selector (pin move) or reopened is looked at again
      const anchor = !c.resolved && foundAt(c.anchor);
      // Its words or element were changed or taken away (the agent's edit): the lab says so on the pin's next wait.
      const changed = !c.resolved && spotChanged(c.anchor);
      // Told gone before and on the page again (its dialog open): no longer gone.
      const back = !changed && c.spotChange?.gone && findTarget(c.anchor);
      if (anchor || changed || back) send({ action: 'move', id: c.id, found: true, anchor, changed, back, edit }).then(({ comment }) => Object.assign(c, comment, back ? { spotChange: comment.spotChange } : {}), () => {});
      // A bare pin learns what a person's pin carries, once, so it survives edits (done ones too: a placed pin went to
      // the next card when one before it was deleted, Leo 27 Nov); an agent's open one whose selector finds nothing says
      // so (the agent is told), and fills in when it is found later.
      if (bare && !anchor) {
        const fill = fillAt(c.anchor);
        if (fill || (c.session && !c.resolved && !c.unmatched)) send({ action: 'move', id: c.id, anchor: fill || c.anchor, [fill ? 'fill' : 'unmatched']: true, was: c.anchor.selector, edit }).then(({ comment }) => Object.assign(c, comment), () => {});
      }
    }
  };
  // Not while a choice is tried in the page (its words are swapped in): once it is put back.
  const relook = () => {
    looked.clear();
    setTimeout(() => (isTrying() ? relook() : found()), 500);
  };
  // Only what changed since comments version `since` (local labs): a reply costs ~1 KB, not the page's whole list.
  // Anything odd (a gap, an error, an old lab) falls back to the whole list. Says whether either came in (live.ts asks
  // the same again on the next state when neither did).
  // One at a time, in the order asked: two answers on the way (wifi) may arrive the other way round, and the older would
  // then overwrite what the newer one brought (a pin resolved, then reopened, shown resolved; a deleted pin back).
  let changesChain = /** @type {Promise<boolean | void>} */ (Promise.resolve());
  // mock/page-board-zoom: a pin put on a frame of this very page is this page's pin, on the page and on the board (drawn on
  // the page's frame there, anchoring.ts spotOf): one set of pins. Shown as one; what is stored stays as it was put.
  const flatPage = (/** @type {string} */ p) => String(p || '').replace(/\.html?$/i, '').replace(/\/index$/, '') || '/';
  const asPagePin = (/** @type {any} */ c) => {
    const a = c?.anchor;
    if (a?.kind !== 'board' || !a.page || !a.selector || a.zw || flatPage(a.page) !== flatPage(S.page)) return c;
    const { board: _b, frame: _f, fx: _x, fy: _y, bx: _bx, by: _by, lay: _l, page: _p, ...rest } = a;
    return { ...c, anchor: { ...rest, kind: a.quote?.exact ? 'text' : 'element' } };
  };
  // mock/page-board-zoom: with the board open over this page, the threads of every page its frames show come too (each on
  // its page's frame; home: the page that keeps it, where its writes go, lib/comments-api.mjs). Closed, only this page's.
  // (With the board closed too: the pages its board shows, read at startup and kept from the last visit (boardcam.ts).)
  const framesAsk = () => {
    if (globalThis.__LAB_CO__) return '';
    const B = /** @type {any} */ (window).__labBoard;
    const pages = (B?.pageFrame && B.framePages?.()) || S.boardPages;
    return pages?.length ? `&frames=${encodeURIComponent(pages.join(','))}` : '';
  };
  const homed = (/** @type {any} */ c) => (c.home && c.anchor && c.anchor.kind !== 'board' ? { ...c, anchor: { ...c.anchor, home: c.home } } : c);
  addEventListener('lab-board-pages', () => ((S.seen = readSeen()), reflow(), requestAnimationFrame(() => requestAnimationFrame(reflow)), void load().then(() => render()))); // (laid out again at once, and once the page's scroll is put back (overlay.ts hold): a board gone left its pins placed for it, a scroll off)
  const loadChanges = (since) => (changesChain = changesChain.then(() => changesSince(since)));
  async function changesSince(since) {
    try {
      const url = new URL('/_lab/api/changes', new URL(API, location.href));
      url.search = String(new URLSearchParams({ page: S.page, since: String(since) }));
      const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) }); // a hung ask must not hold the ones behind it
      const data = res.ok ? await res.json() : { full: true };
      if (data.full || !S.loaded || framesAsk() || S.comments.some((c) => c.home)) return load(); // (other pages' threads, or a board's pages that have none yet: the whole list again)
      const gone = new Set(data.del);
      const fresh = new Map(data.set.map((c) => [c.id, asPagePin(c)]));
      // (in one pass, and only what came in looked up: the list is 10,000 drawings on a big board)
      const kept = [];
      const had = new Set();
      for (const c of S.comments) {
        if (gone.has(c.id)) continue;
        const now = fresh.get(c.id);
        if (now) had.add(c.id);
        kept.push(now || c);
      }
      S.comments = kept;
      for (const c of data.set) if (!had.has(c.id)) S.comments.push(asPagePin(c));
      // (sorted only when what came in is out of order: the list is in order, and sorting 10,000 by their times again on
      // each stroke added took 2 ms; the times are ISO strings of one shape, so in order by their characters is in order)
      if (S.comments.some((c, i) => i && c.createdAt < S.comments[i - 1].createdAt)) S.comments.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    } catch {
      return load();
    }
    shownAgain();
    return true;
  }
  function shownAgain() {
    setTimeout(found, 400, true); // an agent's new pin is looked at at once (labit pin waits for it)
    if (!typed() && !S.grabbing) render();
    // Someone is in a box: the open thread gets its new replies in place, the chat its new messages (its box is left
    // alone); everything else shows on the next render.
    else {
      quiet('comments'); // drawn on the next render, not under the cursor
      if (S.openCard?.isConnected) S.openCard.sync();
      if (S.chatOpen) drawChat();
      drawList(); // the bar's counts and the tab's "(3)" keep up even while a box has the cursor (a tab left in the background)
    }
  }

  // While the agent works on something, every 10 s: the ages in the pill, the sheets' lines and the tooltips move on, and a
  // pin that has gone 5 minutes without a sign turns grey (a pin changing state is drawn again, as with any change).
  const BUSY = new Set(['now', 'got', 'wait', 'stale']);
  setInterval(() => {
    if (document.hidden || !S.on) return;
    S.line = null;
    const now = lineUp();
    W.boardWorking?.(); // a frame gone quiet turns grey on the board too
    if (![...now.values()].some((e) => BUSY.has(e.s))) return;
    if ([...now].some(([id, e]) => pinsById.has(id) && S.rings.get(id) !== e.s)) return shownAgain();
    W.paintWho?.();
    for (const [id, pin] of pinsById) {
      const tip = pin.querySelector('.tip');
      if (tip) tip.textContent = lineOf(now.get(id));
    }
  }, 10000);

  // Where sheets take the screen's bottom (styles.css), phones upright or on their side: a new comment on selected words
  // grows into the sheet there.
  const coarse = matchMedia('(pointer: coarse)').matches;
  const sheetMode = matchMedia('(pointer: coarse) and (max-width: 560px), (pointer: coarse) and (max-height: 500px)');
  // One way to pin (Leo, 20 Nov): a click pins, on a page or a board, the page's own links and buttons keep their
  // clicks, and holding Option pins on anything, controls too. There is no mode to switch.
  // Whether a click on the page would place something: comments on, and not while you are
  // writing one — mid-sentence the page's own pointer is what you want, not a second pin waiting to be dropped.
  const setPinning = () => {
    const placing = S.on && !anyWriting() && !S.draft && !using(); // an open new comment, empty or not, gives the page its own pointer (Leo, 18 Nov); so does the arrow (Leo, 26 Nov)
    // A phone's sheet (a new comment, a thread, the chat, the list) covers the page with its dimmed layer: nothing on the page
    // can be pointed at, held or selected until it closes, so the page's rules stay as they are. Each flip of this attribute
    // restyles the whole page (its rules are on every element: html:has(...) body *), 12-16 ms on the iOS 27 simulator: twice
    // a new comment (27 Nov), and on the first key in a reply and on clearing it (20 and 25 ms a key, 6 for the others).
    const covered = S.on && !using() && coarse && sheetMode.matches && host.hasAttribute('data-sheet');
    host.toggleAttribute('data-lab-pinning', placing || covered); // not a class on <html>: a framework that hydrates the page (Next) reports it
    sayMode();
    recheck();
  };
  // A thread or the chat opened at its newest message stays there while its words settle (a phone's sheet grows into
  // place and long messages lay out after the first frame): Leo, 20 Nov, the last message was half hidden. It lets go at
  // the first touch or wheel, or after a second.
  // `at` says where it stays: the end, or (a computer's thread with new messages) the first new one, found again as the
  // words settle (it opened at 734 px of a box that grew 500 px a frame later, and neither the new message nor the last
  // one was in view).
  const staying = new WeakMap(); // a box's running stay, so a newer one replaces it
  const stays = new Set(); // every running stay: a tap that opens folded updates lets go of them all (they'd pull the list to the end)
  function stayAtEnd(box, at = () => box.scrollHeight) {
    staying.get(box)?.();
    let until = performance.now() + 1000;
    const stop = () => (until = 0);
    box.addEventListener('touchstart', stop, { once: true, passive: true });
    box.addEventListener('wheel', stop, { once: true, passive: true });
    const end = () => (performance.now() < until ? (box.scrollTop = at()) : ro.disconnect());
    const ro = new ResizeObserver(end);
    ro.observe(box);
    for (const k of box.children) ro.observe(k);
    const timer = setTimeout(() => cancel(), 1100); // done: it leaves `stays` too
    const cancel = () => {
      stop();
      ro.disconnect();
      clearTimeout(timer);
      box.removeEventListener('touchstart', stop);
      box.removeEventListener('wheel', stop);
      stays.delete(cancel);
    };
    staying.set(box, cancel);
    stays.add(cancel);
    end(); // there now, and kept there
    requestAnimationFrame(() => requestAnimationFrame(end));
  }
  S.stayAtEnd = stayAtEnd;
  S.endStays = () => [...stays].forEach((f) => f());
  // Beside a video (Leo, 23 Nov, 10a): a comment's box on a video opens past its edge, right else left, so the frames you
  // step through stay in view. No room on either side (a video as wide as the window): by its pin, as before. Computers.
  const besideVideo = (a) => {
    if (coarse || !a || a.kind === 'board' || a.kind === 'page') return null;
    const el = findTarget(a);
    const v = el instanceof HTMLVideoElement ? el : el?.closest?.('video');
    if (!v) return null;
    const r = v.getBoundingClientRect(), w = 320, vw = winW();
    const x = r.right + 12 + w <= vw - 12 ? r.right + 12 : r.left - 12 - w >= 12 ? r.left - 12 - w : null;
    return x == null ? null : x + scrollX;
  };
  function begin(anchor) {
    if (!anchor.moment) {
      const moment = mo?.momentFor(anchor); // the moment as the pin goes down, not as it is sent
      if (moment) anchor = { ...anchor, moment };
    }
    S.draft = { anchor };
    keepSpot(anchor);
    ptr.classList.add('still'); // the new pin is where the drawn pointer is: it goes at once (it faded over the pin), back with the next move
    render();
  }
  // A new comment the lab saved: on the page, its box closed, undo for a moment (takeBack).
  function posted(comment, edit, said, anchor) {
    if (edit) store.set(`lab-edit:${comment.id}`, edit); // lets this browser drag the pin later
    addComment(comment, 1);
    S.draft = null;
    keepSpot(null);
    S.openId = null; // once posted, the card closes and the new pin stays (click it to open)
    // Undo for 3 s (takeBack): the card is closed at once (Leo, 20 Nov: "autoclose modal if its first comment"), with
    // no strip above the bar (Leo, 20 Nov: "no need this pill"); opening the pin meanwhile puts undo in its card
    // (thread.ts), and Command-Z takes it back too, on a computer.
    // A tapped action (go, fix, remove…) closes at once with no undo (Leo, 20 Nov: "if action close it right away").
    if ((S.isAdmin || edit) && !anchor.act) {
      const u = { id: comment.id, until: Date.now() + UNDO_MS, text: said, anchor, touched: false };
      S.undo = u;
      setTimeout(() => {
        if (S.undo !== u) return;
        S.undo = null;
        if (u.touched || S.openId !== u.id) return;
        S.closeFast = true;
        S.openId = null;
        render();
      }, UNDO_MS);
    }
    S.posted = comment.id;
    holdKeyboard(); // the keyboard waits until the card has gone (sheets.ts)
    render();
  }
  // A drawing goes as it is, with what it reads as, the moment it is done: no box to send it from (Leo, 21 Nov: "just
  // draw maybe and send dont open comment to send it, just send"). Undo stays (⌘Z, or the pin's card). With no name
  // given yet, or the lab refusing it, its box opens instead.
  async function sendDrawing(anchor) {
    const name = store.get('lab-name');
    if (!name) return begin(anchor);
    const said = `${inkSaid(anchor.ink.mark)}${anchor.ink.cut ? ` (the first ${anchor.ink.pts.length} of ${anchor.ink.cut} strokes kept)` : ''}`; // more than 64: said, not cut silently (issue 423)
    try {
      const { comment, edit } = await send({ name, text: said, anchor });
      posted(comment, edit, said, anchor);
    } catch {
      begin(anchor);
    }
  }
  // Sent once the lab answers: while it can't be reached (restarting, the laptop just woke), the message waits and is
  // tried again every 2 s for up to 5 minutes, instead of failing. Only a lab that answers with an error fails it.
  // A try the lab took but never answered (it was restarted mid-request, or the computer was too busy) is given up
  // after 10 s and made again: one such try held the message forever, under "it goes as soon as the lab is back"
  // (Leo, 9 Dec: "cant even left pin … its not and this timeouts"). Its nonce keeps a try that did land from saving twice.
  // One line in the lab's own log (local.mjs onClientLog): a lab on this computer, not a shared one.
  const oneWord = (s) => String(s || '').slice(0, 80);
  const labLog = (line) => !(/** @type {any} */ (globalThis).__LAB_CO__) && fetch('/_lab/api/log', { method: 'POST', headers: headers(), body: JSON.stringify({ page: S.page, line }), keepalive: true }).catch(() => {});
  const TRY_MS = 10000;
  async function send(payload) {
    let res = null;
    // A new comment or reply carries a nonce, so a retry after a lost answer can't save it twice.
    // Paused when written: the agent is told, with the moment (a loop's pass and second, a video's time, lib/moment.mjs).
    // The page stays paused after (Leo, 19 Nov: "dont need to play again"): pause, pin, pin again, play when you like.
    if (S.paused && payload.anchor && !payload.action) payload = { ...payload, anchor: { ...payload.anchor, paused: true, atMs: mo.msOf(mo.pausedEl(payload.anchor)) } };
    const moment = payload.anchor && !payload.action && !payload.anchor.moment ? mo?.momentFor(payload.anchor) : undefined;
    if (moment) payload = { ...payload, anchor: { ...payload.anchor, moment } };
    if ((S.slow || mo?.anySlow()) && payload.anchor && !payload.action) payload = { ...payload, anchor: { ...payload.anchor, slow: true } }; // at ¼ speed
    const t0 = performance.now();
    // On a page's frame: what it is on in the page (board/mount.ts), asked of the lab as the pin went down. Waited for 2 s at
    // most: on a busy computer the lab's page browser took long, and the comment waited, unsent (Leo, 9 Dec).
    if (payload.anchor?.kind === 'board' && !payload.action && /** @type {any} */ (window).__labBoard?.settled) {
      const a = payload.anchor;
      payload = { ...payload, anchor: await Promise.race([/** @type {any} */ (window).__labBoard.settled(a), new Promise((r) => setTimeout(() => r(a), 2000))]) };
    }
    const tSettled = performance.now();
    if (payload.anchor && !payload.action) payload = { ...payload, anchor: lookedUp(payload.anchor) }; // looks left for now (anchorAt)
    if (!payload.action && !payload.nonce) payload = { ...payload, nonce: Math.random().toString(36).slice(2) + Date.now().toString(36) };
    // The page it was written on, for every try: the app may move to another page while it waits to try again.
    const homeOf = S.comments.find((c) => c.home && (c.id === payload.id || c.id === payload.parent))?.home;
    const body = JSON.stringify({ page: S.page, ...(homeOf && { home: homeOf }), ...payload });
    let sendTries = 0;
    for (let tries = 0; !res; tries++) {
      sendTries = tries;
      try {
        // A pick (thread.ts) may go as the page is hidden or closed: keepalive lets the request finish.
        res = await fetch(API, { method: 'POST', headers: headers(), body, keepalive: payload.picked !== undefined, signal: AbortSignal.timeout(TRY_MS) });
      } catch {
        if (tries === 3) labLog('the lab did not answer a comment for 6 s: trying again every 2 s');
        if (tries >= 150) throw new Error("couldn't reach the lab; your text is still here");
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
    const data = await res.json().catch(() => ({}));
    // A send that took seconds, or failed: told to the lab's log, with where the time went (labLog).
    const ms = performance.now() - t0;
    if (ms > 2000 || !res.ok) labLog(`${payload.action || (payload.parent ? 'reply' : 'comment')} ${res.ok ? 'saved' : `failed (${res.status} ${oneWord(data.error)})`} in ${Math.round(ms)} ms: ${Math.round(tSettled - t0)} ms waiting for its place on the board, ${Math.round(performance.now() - tSettled)} ms to the lab${sendTries ? `, ${sendTries} tries` : ''}`);
    if (!res.ok) throw new Error(data.error || `could not save (${res.status})`);
    // A new pin or go from this tab can be taken back with Command-Z (the newest first).
    if (data.comment && !payload.parent && !payload.action && payload.anchor?.kind !== 'page') {
      placed.push(data.comment.id);
      placedAt.set(data.comment.id, Date.now());
    }
    return data;
  }
  const placed = [];
  const placedAt = new Map(); // id -> when it was placed: a board's newer move is what ⌘Z takes back first (Leo, 23 Nov)
  // Where a thread's pin goes (anchoring.ts).
  const placeOf = (c) => /** @type {any} */ (position(c.anchor || {}));
  // Undo, 3 s after a new pin is sent (Leo, 19 Nov): its card opens with "undo" in the resolve key's place (thread.ts).
  // A tap deletes it (this computer as admin, anyone else with the pin's own key, which the lab takes for a fresh pin
  // nobody answered) and closes the card: no comment box, no words kept anywhere.
  // An agent may have been handed it already (the lab hands pins after batchSeconds, 2 s): it is gone on its next look.
  async function takeBack(c) {
    const u = S.undo;
    if (!u || u.id !== c.id) return;
    const ownKey = store.get(`lab-edit:${c.id}`);
    await send({ action: 'delete', id: c.id, ...(ownKey && !S.isAdmin ? { edit: ownKey } : {}) });
    S.undo = null;
    S.comments = S.comments.filter((x) => x.id !== c.id && x.parent !== c.id);
    if (ownKey) store.set(`lab-edit:${c.id}`, '');
    const at = placed.indexOf(c.id);
    if (at >= 0) placed.splice(at, 1);
    // Gone for good (Leo, 19 Nov: "undo should not leave text in input"): the card closes, no box, no kept words.
    S.openId = null;
    S.draft = null;
    store.set(`lab-typing:${S.page}:new`, '');
    keepSpot(null);
    render();
  }
  // Command-Z (Control-Z elsewhere), not in a text box: the last pin or go placed from this tab goes away. This
  // computer deletes it; a guest, who can't delete, resolves it (it steps aside).
  // This computer takes a thread away for good (⌘Z on the last one placed, a pin's right-click menu): its replies go with it.
  const dropThread = async (id) => {
    await send({ action: 'delete', id });
    S.comments = S.comments.filter((x) => x.id !== id && x.parent !== id);
  };
  async function undoLast() {
    const id = placed.pop();
    const c = id && S.comments.find((x) => x.id === id);
    if (!c) return;
    const ownKey = store.get(`lab-edit:${id}`);
    try {
      if (S.isAdmin) await dropThread(id);
      else if (ownKey) {
        const { comment } = await send({ action: 'resolve', id, edit: ownKey });
        Object.assign(c, comment);
      } else return void placed.push(id);
    } catch {
      return void placed.push(id); // not taken back: it stays next in line
    }
    if (S.openId === id) S.openId = null;
    if (S.undo?.id === id) S.undo = null;
    render();
    say(`took back a pin · ${placed.length ? 'again for the one before' : 'nothing more to take back'}`);
  }
  // Option-click on a pin: its thread is resolved, or opened again, without opening its card (Leo, 17 Nov). For whoever
  // may resolve it, as in the card: this computer, and whoever started the thread (its key is kept in their browser).
  const autoShut = new Set();
  const mayResolve = (c) => S.isAdmin || Boolean(store.get(`lab-edit:${c.id}`));
  function toggleResolved(c) {
    const ownKey = store.get(`lab-edit:${c.id}`);
    const reopen = Boolean(c.resolved);
    send({ action: reopen ? 'reopen' : 'resolve', id: c.id, ...(ownKey ? { edit: ownKey } : {}) }).then(
      ({ comment }) => {
        Object.assign(c, comment);
        if (!reopen && S.openId === c.id) { // as its resolve button closes it
          S.closeFast = true;
          S.openId = null;
        }
        render();
        say(reopen ? 'open again' : 'resolved');
      },
      () => say("couldn't save that, try again"),
    );
  }
  // A short note in the hint strip (an undo, a copied link), then the strip goes back to its own words.
  const said = { was: undefined, t: undefined };
  function say(words) {
    said.was ??= hint.textContent;
    hint.textContent = words;
    hint.classList.remove('out');
    hint.hidden = false;
    clearTimeout(said.t);
    said.t = setTimeout(() => goOut(hint, () => {
      hint.hidden = true;
      hint.textContent = said.was;
      said.was = undefined;
    }), 1800);
  }

  // ---------- copy for an agent ----------
  // The link an agent reads: every open comment on this page as plain text.
  const agentLink = () => globalThis.__LAB_CO__ ? `${API}?page=${encodeURIComponent(S.page)}&format=text` : new URL('/_lab/agent' + S.page, new URL(API, location.href)).href; // colabit: the API's text, for an agent to read

  async function copy(textPromise) {
    const textValue = await textPromise;
    try {
      await navigator.clipboard.writeText(textValue);
    } catch {
      const area = document.createElement('textarea');
      area.value = textValue;
      area.style.cssText = 'position:fixed;opacity:0;';
      document.body.append(area);
      area.select();
      document.execCommand('copy');
      area.remove();
    }
    say('link copied');
  }

  // ---------- render ----------
  // Everyone sees done threads the same way (a guest's resolved pin vanished at once, with the answer in it unread):
  // done ones with nothing new step aside, and show done brings them back.
  // A declaration, not a const: on a board page the live state arrives while the widget is still setting up, and the
  // pill's line reads the threads then (it threw "Cannot access 'threads' before initialization" and the board stopped).
  // Another page's thread (read so its board shows it at once: framesAsk, homed) is that page's: its pin shows only on its
  // frame with the board open over this page, never on this page's own elements (they stacked on whatever matched its
  // selector here). It is still one of this page's threads: listed and counted (one new count for a page and its board:
  // Leo, 12 Dec), and going to it zooms out to its frame (pins.ts goTo).
  const flatPath = (p) => String(p || '').replace(/\.html?$/i, '').replace(/\/index$/, '') || '/';
  // (A pin put on this page's frame of a board is kept by the board's page but is this page's: it stays.)
  const elsewhere = (c) => Boolean(c?.home && flatPath(c.home) !== flatPath(S.page) && !host.hasAttribute('data-board') && !(c.anchor?.kind === 'board' && flatPath(c.anchor.page) === flatPath(S.page)));
  // (kept for the pass: a render asks for them a dozen times; a copy, so a caller's sort doesn't reach the next one)
  function threads() {
    const p = passNow();
    return [...(p.threads ||= (S.comments || []).filter((c) => !c.parent))];
  }
  // The threads whose spot is looked for when the pins are drawn: not one about the page as a whole, nor a resolved one
  // that isn't shown (done ones hidden, nothing new in it, not open), which neither shows a pin nor counts as moved
  // (list.ts movedPins). Finding a spot can mean reading the page's words; a lab collects resolved threads by the dozen.
  /** @param {any} c */
  const pinPlaced = (c) => c.anchor?.kind !== 'page' && !elsewhere(c) && (S.showDone || !c.resolved || S.openId === c.id || unread(c).length > 0);
  const isPage = (c) => c.anchor?.kind === 'page'; // about the page as a whole: no pin; it lives in the chat
  // prev / next / J / K: the thread swaps in place, no slide; the keyboard stays as it was (up stays up, down stays down).
  S.stepping = false;
  S.keepKeys = false;
  // Computers (Leo, 2026-11-15, option 1b): one bar of segments (chat, new, go, ⋯) at the bottom right; the less used
  // ones (show done, copy link, hide) sit in the ⋯ menu. Comments hidden: the bar is just "comments". Phones keep theirs.
  // A word with its key marked inside it, as in menus: (c)hat, ne(w).
  const keyWord = (before, key, after) => {
    const w = el('span');
    w.append(before, el('span', { class: 'mn', 'aria-hidden': 'true' }, `(${key})`), after);
    return w;
  };
  // Which labit this is, at the very foot of the ⋯ menu (the lab passes it as data-labit), so labs on different
  // builds can be told apart at a glance.
  const versionLine = script?.dataset.labit ? el('div', { class: 'labit-version' }, script.dataset.labit) : null;
  // A newer release (a lab from npm, on this computer): "update" in the menu. It asks the agent in the chat, as an
  // action: the agent says what's new and runs labit update. Nothing changes on its own (Leo, 19 Nov).
  let update = null;
  try {
    update = script?.dataset.admin && script.dataset.update ? JSON.parse(script.dataset.update) : null;
  } catch {}
  // A small "update" beside the version line (Leo, 19 Nov), not a menu item of its own.
  const updateBtn = update && versionLine && el('button', { type: 'button', class: 'update-btn', title: `update to labit ${update.version}` }, 'update');
  if (updateBtn) versionLine.append(' · ', updateBtn);
  updateBtn?.addEventListener('click', async () => {
    setMenu(false);
    const act = `update labit to ${update.version}`;
    try {
      const { comment } = await send({ name: store.get('lab-name') || '', text: act, anchor: { kind: 'page', width: innerWidth, height: innerHeight, act } });
      addComment(comment);
      S.chatOpen = true;
      render();
    } catch {}
  });
  // Labs & pages (⌘K, src/widget/switcher.ts): local labs only. The menu opens with which lab this is, then the item.
  // colabit: what the signed-in visitor shared on co.vc.cv (data-labs, the Worker's), each share as a lab.
  const LABS = globalThis.__LAB_CO__ ? script?.dataset.labs || '' : script?.dataset.live ? script.dataset.live.replace(/live$/, 'labs') : '';
  // Labs & pages is its own file, loaded and set up the first time it is asked for (⌘K, or the ⋯ menu opening); labs:
  // the module, once it is.
  /** @type {any} */
  let labs = null;
  const switcher = () => (S.switcher ??= part('switcher').then((m) => {
    m.bindSwitcher({
      root, el, api: LABS, admin: script?.dataset.admin || '', page: S.page, beforeOpen: () => {
        setMenu(false);
        if (coarse) S.chatOpen = false; // one sheet at a time on a phone
      },
      // Phones: labs & pages is a sheet like the list and the chat (see openSheet); a computer keeps its box over the page.
      sheet: (open) => {
        S.labsOpen = open;
        render();
      },
      swipe: swipeDown,
      leave: goOut,
    });
    return (labs = m);
  }).catch(() => (S.switcher = null))); // couldn't load: nothing opens, and the next ask tries again
  const MAC = navigator.platform.startsWith('Mac');
  // The keys you hold rather than press, under a hairline at the menu's foot (Leo, 25 Nov, the menu-shortcuts page, 2b):
  // grey hints, not buttons. Computers only: a phone has no keys.
  const heldKeys = (/** @type {[string, string][]} */ rows) => {
    const box = el('div', { class: 'held', 'aria-hidden': 'true' });
    for (const [what, key] of rows) {
      const row = el('div', { class: 'hint-row' }, what);
      row.append(el('kbd', {}, key));
      box.append(row);
    }
    return box;
  };
  const pageHeld = heldKeys([['draw', `hold ${KEYS.draw}`], ['comment · use', `${KEYS.pinTool} · ${KEYS.arrowTool}`], ['fold the bar', KEYS.fold], ['resolve/click', `${MAC ? '⌥' : 'alt'} click`], ['quote words', '⇧ drag']]);
  const boardHeld = heldKeys([['pin', `${MAC ? '⌥' : 'alt'} click`], ['move around', 'hold space'], ['back to the page', '⇧b']]);
  const labHead = LABS && !globalThis.__LAB_CO__ ? el('div', { class: 'lab-head' }, `${script?.dataset.labName || 'lab'} · ${location.port || '80'}`) : null;
  const labsBtn = LABS ? el('button', { type: 'button' }) : null;
  if (labsBtn) {
    labsBtn.append(globalThis.__LAB_CO__ ? 'what you shared' : 'labs & pages', el('kbd', { 'aria-hidden': 'true' }, MAC ? '⌘k' : 'ctrl k'));
    // The menu closes without taking the focus back to ⋯ (its own click handler would, after the box opened, and on a
    // phone that blurred the search and bounced the keyboard).
    labsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setMenu(false);
      void switcher().then((m) => m?.openSwitcher());
    });
  }
  // The motion part (src/widget/motion.ts, loaded below), once it is: declared here, as the bar reads it.
  /** @type {any} */
  let mo = null;
  /** @type {Promise<any> | null} */
  let moAsked = null;
  // Phones (Leo, 23 Nov, 3a): ⋯ → motion opens the motion sheet; there once the page has something that moves.
  const motionBtn = el('button', { type: 'button' }, 'motion');
  motionBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMenu(false);
    mo?.openMotion();
  });
  // The page's boards (Leo, 23 Nov, S5): a part of the bar while the page has any; it opens the ⋯ menu's place with
  // them in it and "new board". The ⋯ menu has "new board" too, for a page with none yet.
  const boardsBtn = /** @type {HTMLButtonElement} */ ($('.boards-btn'));
  const newBoardBtn = el('button', { type: 'button' }, 'new board');
  // colabit, on the owner's own share (Leo, 7 Dec): a new link for it; the old one stops working, the pins move with it.
  const newLinkBtn = globalThis.__LAB_CO__ ? el('button', { type: 'button' }, 'new link') : null;
  if (globalThis.__LAB_CO__ && newLinkBtn)
    newLinkBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      setMenu(false);
      if (!confirm('Give this share a new link? The old link stops working for everyone; the pins stay.')) return;
      const res = await fetch(new URL('co/relink', script?.src || location.href).href, { method: 'POST', headers: headers(), body: JSON.stringify({ page: S.page }) }).catch(() => null);
      const got = res?.ok ? await res.json().catch(() => null) : null;
      if (got?.url) location.replace(got.url);
      else alert('No new link: try again in a moment.');
    });
  // A board opening keeps the focus off ⋯ (the menu's own click gives it back there), so Esc closes the board.
  newBoardBtn.addEventListener('click', (e) => (e.stopPropagation(), setMenu(false), void newBoard()));
  // On a board, the draw tool (Leo, 27 Nov: "so people with ipads and pencils can draw"): while it is on, a pen or a mouse
  // draws, as holding D does (drag.ts), and a finger still moves the board. It goes off with the board.
  S.penTool = false;
  const drawBtn = el('button', { type: 'button' }, 'draw');
  drawBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setMenu(false);
    S.penTool = !S.penTool;
    if (S.penTool) void part('draw');
    else S.dKey = false; // off: a press points again
    say(S.penTool ? 'draw with a pen or mouse; a finger moves the board' : 'drawing off');
    render();
  });
  const boardRows = () => [...(S.pageBoards || []).map((b) => {
    const row = el('button', { type: 'button' }, b.title || b.name);
    row.append(el('span', { class: 'n' }, ` · ${b.frames}`));
    row.addEventListener('click', (e) => (e.stopPropagation(), setMenu(false), void showBoard(b.name)));
    row.addEventListener('pointerdown', pressBoard);
    return row;
  }), newBoardBtn, ...(coarse ? [] : [boardHeld])];
  function placeBar() {
    if (S.penTool && !boardShown()) S.penTool = S.dKey = false;
    drawBtn.textContent = S.penTool ? 'stop drawing' : 'draw';
    const inMenu = !S.on ? [] : S.menuBoards ? (S.menuRows ??= boardRows()) : [...(labHead ? [labHead, labsBtn] : []), ...(boardShown() ? [drawBtn] : []), doneBtn, movedBtn, ...(globalThis.__LAB_CO__ && adminToken && newLinkBtn ? [newLinkBtn] : []), copyBtn, ...(coarse && mo ? [motionBtn] : []), toggleBtn, ...(coarse ? [] : [pageHeld]), ...(versionLine ? [versionLine] : [])];
    // In this order every time: a part that came back (hide comments, after showing them again) went to the end, below
    // the version line.
    if (S.on && (inMenu.some((b, i) => moreMenu.children[i] !== b) || moreMenu.children.length !== inMenu.length)) moreMenu.replaceChildren(...inMenu);
    if (!S.on && toggleBtn.parentNode !== bar) bar.insertBefore(toggleBtn, moreBtn);
    if (!S.on) root.querySelector('.left').append(copyBtn);
    moreBtn.hidden = !S.on;
    if (!S.on && !moreMenu.hidden) setMenu(false);
    // The first segment shown has no line before it.
    let first = true;
    for (const b of /** @type {HTMLCollectionOf<HTMLElement>} */ (bar.children)) {
      b.classList.toggle('first', first && !b.hidden);
      if (!b.hidden) first = false;
    }
  }
  // The work tab: what the agent is on now (handed to it, not answered yet, or answered "On it"), what's next (sent,
  // not handed yet) and what's done today (resolved, or answered "Done"), from what the lab records on each thread.
  S.newFrom = null;
  // A pin's number: the one it was made with (the same for everyone, admins and the agent text; never shared by two pins).
  const numberOf = (c) => pinNumber(c, S.comments);

  // Unread: comments and replies by someone else that this browser hasn't opened yet (kept per page).
  // mock/page-board-zoom: kept by the page that keeps the thread (its home), and read for every page the board shows, so a
  // pin read on the board, on its own page or on another page's board is read everywhere (Leo, 11 Dec: "new count … fucked up").
  const seenKey = (page = S.page) => `lab-seen:${page}`;
  S.boardPages = (() => { try { return (localStorage.getItem(`lab-board-pages:${S.page}`) || '').split(',').filter(Boolean); } catch { return []; } })();
  const seenPages = () => [...new Set([S.page, ...(S.boardPages || []), .../** @type {any[]} */ ((S.comments || []).map((c) => c.home).filter(Boolean))])];
  const readSeen = () => new Set(seenPages().flatMap((p) => store.get(seenKey(p)).split(',').filter(Boolean)));
  const homeOf = (item) => item.home || S.page;
  S.seen = readSeen();
  // Yours is never new: your name (any case or spacing), or a pin this browser started (it keeps its edit key).
  const plain = (n) => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const mine = (c) => (plain(c.name) && plain(c.name) === plain(store.get('lab-name'))) || Boolean(store.get(`lab-edit:${c.id}`));
  // The agent's status messages ("on it") are never unread: they fold once the answer comes (messages.ts).
  const isNew = (c) => !S.seen.has(c.id) && !mine(c) && !isStatus(c);
  // A drawing is no pin (Leo, 11 Dec: "i think drawings not needed to be pins btw, we can drop it and just select delete
  // them if needed"): its lines only, never new, not in the pins list nor stepped to (⌥W); the agent still has it.
  const isInk = (c) => Boolean(c && !c.parent && c.anchor?.ink);
  // What a drawing's pin shows besides its place, as render() reads it: kept to see whether it can be left as it is.
  const inkState = (c) => {
    const sg = lineUp().get(c.id);
    return [S.on, S.showDone, S.openId === c.id, Boolean(S.inkSel?.includes(c.id)), sg?.s, sg?.n, Boolean(repliesOf(c.id).length && needsReply(c)), S.posted === c.id, c.resolved, c.num, viewW, c.anchor];
  };
  // A drawing parked (the board draws it) and as it was at the last render: the same thread, lines and state, its frame there.
  // (compared as they are, nothing made for each of 10,000 drawings)
  let framesThere = new Map(); // (each frame asked of the board once a render)
  const frameThere = (id) => framesThere.get(id) ?? framesThere.set(id, boardHas(id)).get(id);
  const parkedAsWas = (c) => {
    const pin = pinsById.get(c.id);
    const d = pin && inkParked(pin) ? pinData.get(pin) : null;
    const w = d?.was;
    if (!w || d.c !== c || d.ink !== c.anchor?.ink || c.anchor?.kind !== 'board' || (c.anchor.frame && !frameThere(c.anchor.frame))) return false;
    if (w[0] !== S.on || w[1] !== S.showDone || w[2] !== (S.openId === c.id) || w[3] !== Boolean(S.inkSel?.includes(c.id)) || w[7] !== (S.posted === c.id) || w[8] !== c.resolved || w[9] !== c.num || w[10] !== viewW || w[11] !== c.anchor) return false;
    const sg = lineUp().get(c.id);
    return w[4] === sg?.s && w[5] === sg?.n && w[6] === Boolean(repliesOf(c.id).length && needsReply(c));
  };
  const unread = (c) => {
    if (isInk(c)) return [];
    const memo = passNow().unread;
    if (!memo.has(c.id)) memo.set(c.id, [c, ...repliesOf(c.id)].filter(isNew));
    return /** @type {any[]} */ (memo.get(c.id));
  };
  // A comment this page just sent, added unless it is there already: the live stream and /changes may have brought it
  // before the POST's answer (or a retry of the POST answers with the same comment again).
  // seen: it was written here, so it is read already (markSeen).
  const addComment = (comment, seen) => {
    if (!S.comments.some((c) => c.id === comment.id)) S.comments.push(comment);
    if (seen) markSeen([comment]);
  };
  const markSeen = (items) => {
    const fresh = items.filter((item) => !S.seen.has(item.id));
    for (const item of items) S.seen.add(item.id);
    pass = null;
    for (const p of new Set([S.page, ...items.map(homeOf)])) {
      const had = new Set(store.get(seenKey(p)).split(',').filter(Boolean));
      for (const item of items) if (homeOf(item) === p) had.add(item.id);
      store.set(seenKey(p), [...had].join(','));
      const ids = fresh.filter((item) => homeOf(item) === p).map((item) => item.id);
      if (ids.length) shareReads(ids, p);
    }
  };
  // On a local lab, what's read is shared by name: your phone and your Mac (the same name) show the same new and read.
  const READS = script?.dataset.live ? script.dataset.live.replace(/live$/, 'api/reads') : '';
  const shareReads = (ids, page = S.page) => {
    const who = store.get('lab-name').trim();
    if (!READS || !who || !ids.length) return;
    fetch(READS, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: who, page, ids }) }).catch(() => {});
  };
  async function syncReads() {
    const who = store.get('lab-name').trim();
    if (!READS || !who) return;
    const at = S.page;
    try {
      let any = false;
      for (const p of seenPages()) {
        const { ids } = await (await fetch(`${READS}?name=${encodeURIComponent(who)}&page=${encodeURIComponent(p)}`, { cache: 'no-store' })).json();
        if (at !== S.page) return;
        const theirs = new Set(ids);
        const kept = store.get(seenKey(p)).split(',').filter(Boolean);
        const mineOnly = kept.filter((id) => !theirs.has(id));
        if (mineOnly.length) shareReads(mineOnly, p); // read here before: the other devices get it too
        const added = ids.filter((id) => !kept.includes(id));
        if (!added.length) continue;
        store.set(seenKey(p), [...kept, ...added].join(','));
        for (const id of added) any = S.seen.add(id) && true;
      }
      if (!any) return;
      pass = null;
      shownAgain(); // typed text in an open box stays
    } catch {}
  }
  const repliesOf = (id) => passNow().by.get(id) || [];
  // Pins show who left them: the first letter of the name.
  const initial = (name) => [...String(name || '').trim()][0]?.toUpperCase() || '';
  // A pin the agent left wears labit's own mark — the same one the bar shows while an agent listens — instead of a
  // letter, so you can tell at a glance across a page who asked.
  const agentMark = () => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 64 64');
    svg.setAttribute('class', 'agentmark');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = MARK_PATHS;
    return svg;
  };
  // An agent's own comment carries the session it was written in; a person's carries where they wrote it from.
  const byAgent = (c) => Boolean(c.session);
  // Where the page's own content ends (not the pins' layer): see inPage().
  const contentEnd = () => {
    inPage(0);
    return pageEnd.y;
  };

  // What the last render had open (a thread id or a draft), so cards, pins and areas only animate when they
  // appear, not on every re-render, and a card that closes to nothing can fade out.
  S.shown = null;
  S.posted = null;
  const pinsById = new Map(); // the pins on the layer now, by thread id, for movePins()
  S.faces = new Map(); // each pin's last drawn state, so a change can ease in
  S.rings = new Map(); // and its state with the agent, for the ring
  const RINGS = { now: '', got: ' got', wait: ' wait', stale: ' stale', missed: ' stale', asks: ' asks' }; // the ring each state wears (none: sent, done)
  const SAY = { now: 'agent working on it', got: 'picked up by the agent', wait: 'waiting', stale: 'no update from the agent', missed: 'not answered', asks: 'agent asked a question' };
  // Ends a pin drag's window listener when the layer is redrawn under it (the pin is gone, its pointer events with it).
  S.dropDrag = null;
  // A link on the page to a board opens it over this same page, its pins this page's (Leo, 19 Nov: "can board be part
  // of same page?"); /_lab/board/<name> itself still works as a link from anywhere else. Any other way to a board keeps
  // the scroll under the page's key, so the board's back lands where you were. A page the browser gives back whole
  // (bfcache) has its scroll already, so the key goes, or a later reload would jump.
  if (!S.board && self === top) {
    const scrollKey = 'lab-scroll:' + location.pathname;
    document.addEventListener('pointerdown', (e) => !e.button && !pinsControls(e) && e.target instanceof Element && /\/_lab\/board\/[a-z0-9]/i.test(e.target.closest('a[href]')?.getAttribute('href') || '') && pressBoard(), true);
    document.addEventListener('click', (e) => {
      const a = /** @type {HTMLAnchorElement | null} */ (e.target instanceof Element ? e.target.closest('a[href]') : null);
      if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (a.target && a.target !== '_self')) return;
      try {
        const u = new URL(a.href, location.href);
        const bn = u.origin === location.origin && /^\/_lab\/board\/([a-z0-9][a-z0-9_-]*)\/?$/i.exec(u.pathname)?.[1];
        if (bn) {
          e.preventDefault();
          return void showBoard(bn, u.searchParams.get('of') || '');
        }
        if (u.origin === location.origin && u.pathname.startsWith('/_lab/board/')) sessionStorage.setItem(scrollKey, JSON.stringify({ y: scrollY }));
      } catch {}
    });
    addEventListener('pageshow', (e) => {
      if (!e.persisted) return;
      try {
        sessionStorage.removeItem(scrollKey);
      } catch {}
    });
  }
  // What each pin on the layer was drawn from, so a redraw can keep the pin itself and only update it.
  /** @type {WeakMap<Element, any>} */
  const pinData = new WeakMap();
  // A board is held to the screen (its own page, or a view over a page), so what sits on it is too: its pins, an open
  // card, a new comment's box. The page scrolling under a half view then moves none of them, and nothing is put back a
  // frame late (Leo, 19 Nov: "when on half board scrolling pins flickering weirdly"). n was just placed by the page's px.
  // A pin the browser holds (pinhold.ts) is tied to its frame's box and left alone.
  // The page's scroll, read once a turn: read for each pin after the last one's classes were set, it worked the styles of
  // every pin out again, once a pin (10,000 drawings on a board: a second each time a stroke was added).
  /** @type {number[] | null} */
  let scrolled = null;
  const scrollNow = () => scrolled || (queueMicrotask(() => (scrolled = null)), (scrolled = [scrollX, scrollY]));
  const onBoard = (/** @type {HTMLElement} */ n, /** @type {any} */ a, fresh = false) => {
    // mock/page-board-zoom: a page's own pin with its board open is drawn on the page's frame (anchoring.ts spotOf), so it is
    // held to the screen like a board pin (as one of the page's, scrolled with the page, it sat as far below its spot as the
    // page was scrolled, and slid off it as the camera zoomed: Leo, 11 Dec, "why pins also follow camera?").
    const W0 = /** @type {any} */ (window);
    const held = a?.kind === 'board' || Boolean(a && a.kind !== 'page' && W0.__labBoard?.pageFrame && !W0.__labZoomOut && W.host.hasAttribute('data-board')); // (a boolean: classList.toggle with undefined flips) // (not as the board starts to leave: the page's pins come back on the page then)
    n.classList.toggle('onb', held && !heldPin(n)); // hidden while the view slides (styles.css)
    n.classList.toggle('onp', !held); // the page's own: hidden all at once while a board is over the page (styles.css)
    n.classList.toggle('offb', held && Boolean(heldPin(n)) && a?.kind !== 'board'); // a page pin the browser holds (a sticky bar's): not on the frame, so hidden under the board
    if (!held || heldPin(n)) return void (n.style.position && (n.style.position = ''));
    n.style.position = 'fixed';
    // (an open card reads the scroll as it is: one read before the board scrolled the page under it, in the same task, put the
    // card that far below its pin, monkey test 12 Dec; the many pins of a render share one read)
    const [sx, sy] = fresh ? [scrollX, scrollY] : scrollNow();
    n.style.left = `${parseFloat(n.style.left) - sx}px`;
    n.style.top = `${parseFloat(n.style.top) - sy}px`;
  };
  // Phones: the page behind an open sheet doesn't scroll (the rule is with the page's other styles, below).
  const holdPage = (/** @type {boolean} */ on) => {
    const de = document.documentElement;
    de.classList.remove('lab-hold-b', 'lab-hold-h');
    if (!on) return;
    const cs = getComputedStyle(de);
    const own = /auto|scroll|hidden|clip/.test(cs.overflowX + cs.overflowY); // html has an overflow of its own
    de.classList.add(own ? 'lab-hold-h' : 'lab-hold-b');
  };
  let seekedFor = null; // the open pin whose video was taken back to its frame
  let viewW = 0; // the screen's width without its scrollbar (flipAt)
  // The chat: its button and count, here on every render; its messages are its own file (src/widget/chat.ts, public/_lab/chat.js),
  // asked for as the button shows, so it is there by the time the chat opens. Asked to open before it came, it opens
  // once it has.
  /** @type {any} */
  let chatPart = null;
  /** @type {Promise<any> | null} */
  let chatAsked = null;
  const loadChat = () => (chatAsked ??= part('chat').then((m) => (chatPart = m)).catch(() => (chatAsked = null)));
  function drawChat() {
    const byId = new Map(S.comments.map((c) => [c.id, c]));
    // Only the chat's own messages (about the page as a whole) and the replies to them: pins live on the page and in the list.
    const msgs = S.comments
      .filter((c) => isPage(c) || (c.parent && isPage(byId.get(c.parent) || {})))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(-150);
    if (S.on && !chatPart) void loadChat().then((m) => m && S.chatOpen && render());
    const open = Boolean(S.on && S.chatOpen && chatPart);
    if (open && chatEl.hidden) S.newFrom = msgs.find(isNew)?.id || null; // opening: a "new" line above the first unread
    if (!S.chatOpen) S.newFrom = null;
    if (open) markSeen(msgs.filter(isNew)); // open: what's there is read
    const fresh = msgs.filter(isNew).length;
    chatBtn.hidden = !S.on;
    // "chat" with a count (kept in place, grey 0, when there's nothing new); phones the same, without the key letter.
    // Phones: the agent's mark sits first on this button (live.ts puts it there). It stays where it is across renders,
    // so its blink or twitch isn't restarted every time the count is redrawn.
    const mark = chatBtn.querySelector('.mark');
    while (chatBtn.lastChild && chatBtn.lastChild !== mark) chatBtn.lastChild.remove();
    chatBtn.append(coarse ? 'chat' : keyLabel('chat', KEYS.chat), el('b', { class: `cnt${fresh ? '' : ' zero'}` }, String(fresh)));
    chatBtn.setAttribute('aria-label', `chat, ${fresh} new`);
    chatBtn.setAttribute('aria-keyshortcuts', KEYS.chat);
    placeBar(); // the chat button may have just shown: the segment lines follow
    const opening = chatEl.hidden;
    chatEl.hidden = !open;
    if (chatEl.hidden) chatEl.classList.remove('full'); // opens at its lower height again
    if (chatEl.hidden && chatEl.contains(root.activeElement)) /** @type {HTMLElement} */ (root.activeElement).blur(); // a closed chat keeps no focus, so keys work again
    if (!chatEl.hidden) chatPart.drawMsgs(W, msgs, byId, opening);
  }
  // The pins panel (pins.ts, its own file): loaded the first time it opens.
  let pinsPart = null;
  // Going to a pin is pins.js's (goTo there); until it has loaded, the thread just opens.
  const goTo = (c, keys = false) => (pinsPart ? pinsPart.goTo(W, c, keys) : ((S.openId = c.id), (S.draft = null), render()));
  let pinsAsked = null;
  // The pins panel, the tab on the window's edge and the ⋯ entry are drawn by its own file (pins.ts), loaded as soon as
  // comments show, with no pins yet too.
  const loadPins = () => (pinsAsked ??= part('pins').then((m) => ((pinsPart = m), m.start(W), render())).catch(() => (pinsAsked = null)));
  function drawPins(places) {
    if (S.on) void loadPins(); // (also with none yet: it lifts the widget over a modal <dialog>, which makes the rest inert)
    pinsEl.hidden = !(S.on && S.pinsOpen && pinsPart);
    pinsPart?.drawPins(W, places);
  }
  function render() {
    // The bar shows from its first drawing on: as it comes in the page's source it holds one empty button with a dot, and that
    // dot stood where the menu comes for as long as the comments took to arrive (Leo, 21 Nov, on his phone over wifi:
    // "some dot blinking on page reload on menu place").
    bar.hidden = false;
    if (!moAsked && (S.draft?.anchor?.moment || S.comments.some((/** @type {any} */ x) => x.anchor?.moment))) void loadMotion().then(() => render()); // a moment's chip is the motion file's
    newPass(); // what pinhold read about the pins' elements is read again (pinhold.ts)
    viewW = winW(); // read once a pass, before any pin is written (flipAt)
    if (win.__labDebug) unseen = new Map();
    const dragged = S.grabbing;
    S.line = null; // where each thread stands with the agent is worked out again (list.ts lineUp)
    W.boardWorking?.(); // a board draws the frames Claude is changing now (boardcam.ts)
    W.pageWorking?.(); // and a page its sections (sections.ts)
    // A question's choice tried in the page (thread.ts): the page's own words are back before anything is read or drawn;
    // the same card drawn again tries the same row again.
    pauseTry(S.on ? S.openId : null);
    // A pin just opened on a video: the video goes back to the frame the pin was placed on (motion.ts showMoment).
    if (S.openId !== seekedFor) {
      if (seekedFor) void loadMotion().then((x) => x?.leaveMoment()); // the pin left: its video plays again (motion.ts)
      seekedFor = S.openId;
      const m = S.openId ? S.comments.find((/** @type {any} */ x) => x.id === S.openId)?.anchor?.moment : null;
      if (m?.kind === 'video') void loadMotion().then((x) => x?.showMoment(m));
    }
    S.grabbing = false; // a pin being dragged is replaced: its drag ends here
    S.dropDrag?.();
    const prev = /** @type {HTMLElement | null} */ (layer.querySelector('.card:not(.out), .float:not(.out)'));
    const prevTyping = Boolean(prev && field(root.activeElement) && prev.contains(root.activeElement)); // (read now: the layer is cleared below)
    const prevHeight = S.stepping && coarse && prev ? prev.offsetHeight : 0; // stepping on a phone: the sheet's top doesn't drop
    // The same thread drawn again (reopened, resolved, a reply came in): it keeps where its messages were scrolled to.
    const prevBody = prev?.querySelector('.body');
    const prevScroll = prevBody ? prevBody.scrollTop : null;
    // …or, read at its newest, stays at its newest, so an answer that just came in is in view (as the chat follows new
    // messages; Leo, 17 Nov: "message scrolled up" on a phone).
    const prevAtEnd = prevBody ? prevBody.scrollHeight - prevBody.scrollTop - prevBody.clientHeight < 48 : false;
    // A drawing the board draws (its pin parked out of the page: boardcam.ts) that is as it was at the last render (the
    // same thread and lines, not open, picked or worked on) is left as it is: not placed, read or drawn again. Its place
    // goes stale while it is parked; it is placed again as it comes back into the page (boardcam.ts near, syncInk). Placing
    // all 10,000 again took ~80 ms each time a stroke was added to such a board.
    framesThere = new Map();
    S.renders = (S.renders || 0) + 1; // (a pin drawn in full this time says so: info.drawn, boardcam.ts syncInk)
    const asWas = new Set(S.on && !dragged && inksOnBoard() ? threads().filter(parkedAsWas).map((c) => c.id) : []);
    // Every pin's place is read before anything is written, so the page lays out once per render, not once per pin.
    const pinned = threads().filter((c) => !asWas.has(c.id) && pinPlaced(c));
    const places = new Map(S.on ? pinned.map((c) => [c.id, placeOf(c)]) : []);
    readPins(pinned.map((c) => (c.anchor?.kind === 'board' ? frameBox(c.anchor) : c.anchor && c.anchor.kind !== 'page' && !places.get(c.id)?.moved ? findTarget(c.anchor) : null)));
    // A pin that is still there stays the same element, updated in place, so what runs on it (the agent's ring, a pop, a
    // swap, a hover or open transition) carries on instead of starting again (Leo, 18 Nov: clicking or leaving a pin
    // "reloads" its animation). Everything else on the layer (cards, outlines, drafts) is drawn anew, as before; a pin
    // that was being dragged is drawn anew too.
    const old = dragged ? new Map() : new Map(pinsById);
    // (what isn't a pin kept is drawn anew: found by the browser, not by going through 10,000 drawings' pins)
    for (const n of dragged ? [...layer.children] : layer.querySelectorAll(':scope > :not(.pin), :scope > .pin.draft')) if (dragged || !pinData.get(n) || pinsById.get(pinData.get(n).c?.id) !== n) n.remove();
    pinsById.clear();
    const next = []; // what the layer holds when this is drawn, in order
    const add = (n) => (n && next.push(n), n);
    const now = S.on ? S.draft || S.openId : null;
    const appear = now !== S.shown;
    const anim = appear ? ' in' : '';
    let quoted = null;
    const lost = new Set(); // pins whose spot isn't on the page right now (see watchLost)
    const done = () => {
      watchLost(lost);
      // Pins still in place stay; the new ones go in, the gone ones come out (patchKids, without a set of 10,000 drawings'
      // pins and a copy of the layer's children each time: the pins gone are the old ones not drawn again, and what is
      // left past the last one drawn is not drawn).
      for (const [id, p] of old) if (pinsById.get(id) !== p) p.remove();
      let at = layer.firstChild;
      for (const n of next) {
        if (n === at) at = at.nextSibling;
        else layer.insertBefore(n, at);
      }
      while (at) {
        const after = at.nextSibling;
        at.remove();
        at = after;
      }
      flushPins(); // the rules of the pins the browser holds, now they are on the page (pinhold.ts)
      if ((S.closeFast || (still.matches && S.shown)) && !now && prev) { // reduced motion: a card or sheet fades out (a computer's went at once), no slide
        S.closeFast = false;
        prev.inert = true;
        layer.append(prev);
        goOut(prev, () => prev.remove());
      } else if (coarse && !now && S.shown && prev && !still.matches && !prev.style.transform) { // phones slide the sheet away; computers close at once, like the chat // not when it already slid away (phones)
        prev.classList.remove('in');
        prev.classList.add('out');
        prev.inert = true;
        layer.append(prev);
        // It shrinks back with the keyboard going (sheets.ts); after a send it slides down and the new pin pops in.
        const newPin = S.posted && pinsById.get(S.posted);
        if (newPin) newPin.style.animationDelay = 'var(--_t-quick)'; // as the card goes (lab option 5)
        const dur = leave(prev, 0, Boolean(newPin));
        afterLeave(prev, dur, () => (prev.remove(), letGo(prev), prev.classList.contains('float') && backFromReveal())); // the page goes back once the card has landed in its pin
      }
      // Phones: a new comment's sheet has gone (dropped, swiped away; a sent one waits for its card above): the page goes
      // back where it was (sheets.ts).
      if (coarse && prev?.classList.contains('float') && !prev.classList.contains('out') && !root.querySelector('.float:not(.out)')) setTimeout(backFromReveal, ms('slow'));
      // Phones: a sheet that opens grows out of what was tapped (sheets.ts).
      if (coarse) {
        const sheet = /** @type {HTMLElement | null} */ (root.querySelector('.card:not(.out), .float:not(.out)')) || (S.chatOpen ? chatEl : null) || (S.pinsOpen ? pinsEl : null);
        const key = sheet && (S.draft ? 'draft' : S.openId || (S.chatOpen ? 'chat' : ''));
        if (sheet && key !== S.sheetKey) fromTap(sheet);
        S.sheetKey = key;
        // Its pin above the sheet, before the keyboard (sheets.ts): made by a hold, now, while the finger is still down.
        if (appear && S.draft && S.pinnedByHold) revealDraft();
        else if (appear && S.draft) requestAnimationFrame(() => revealDraft(true));
      }
      if (!isTrying()) markQuote(quoted); // a tried choice wears the green itself
      S.quoted = quoted;
      S.shown = now;
      S.posted = null;
    };
    const list = threads();
    const open = list.filter((c) => !c.resolved && c.anchor?.kind !== 'page').length; // chat messages count in the chat
    const fresh = list.filter((c) => !c.resolved && c.anchor?.kind !== 'page').reduce((n, c) => n + unread(c).length, 0); // the chat counts its own
    // New replies are counted on "list" while comments show, on the toggle while they are hidden.
    toggleBtn.replaceChildren(
      document.createTextNode((S.on ? 'hide comments' : open ? `comments · ${open}` : 'comments') + (!S.on && fresh ? ` · ${fresh} new` : '')),
      el('kbd', { 'aria-hidden': 'true' }, KEYS.toggle),
    );
    toggleBtn.classList.toggle('secondary', S.on);
    modeBox.hidden = !S.on || coarse;
    sayFold();
    host.toggleAttribute('data-labs', Boolean(!coarse && S.labsOpen)); // the page dims behind labs & pages (the widget's .scrim)
    host.toggleAttribute('data-sheet', Boolean((coarse && (S.labsOpen || S.motionOpen)) || (S.on && (S.draft || S.openId || S.chatOpen || S.pinsOpen)))); // phones: the sheet has the screen's bottom
    // The first sheet after the page loads slides in once its first frame is drawn (see data-opening in styles.css): laying
    // it out took 130 ms and ate the slide. Later ones start with their first frame, a frame sooner: their layout is quick
    // (iOS 27 simulator, 27 Nov: 10-20 ms) and waiting two frames only made the tap feel slower.
    if (coarse && appear && now && !S.sheetShown) {
      host.setAttribute('data-opening', '');
      requestAnimationFrame(() => requestAnimationFrame(() => host.removeAttribute('data-opening')));
    }
    if (coarse && appear && now) S.sheetShown = true;
    if (coarse && host.hasAttribute('data-sheet') !== document.documentElement.classList.contains('lab-sheet')) holdPage(host.hasAttribute('data-sheet'));
    document.documentElement.classList.toggle('lab-sheet', host.hasAttribute('data-sheet'));
    holdWhileOpen(host.hasAttribute('data-sheet')); // a dev server's reload waits until the chat, thread or list is closed
    backCloses();
    S.refit();
    setPinning();
    copyBtn.hidden = !S.on || !S.isAdmin || list.every((c) => c.resolved);
    drawList();
    drawChat();
    drawPins(places);
    if (!S.on) return done();
    list.forEach((c) => {
      if (asWas.has(c.id)) { // (as it was: above)
        const pin = old.get(c.id);
        next.push(pin);
        pinsById.set(c.id, pin);
        return;
      }
      if (isPage(c) || elsewhere(c)) return; // in the chat, not on the page (another page's: on its frame, with the board open)
      // Done pins with nothing new in them step aside when done ones are hidden (D); an open one stays.
      if (!S.showDone && S.openId !== c.id && (c.resolved || workState(c)[0] === 'done') && !unread(c).length && !needsReply(c)) return;
      const { left, top, moved, zone, clipped, why, under } = places.get(c.id) || placeOf(c);
      if (moved || why === 'hidden' || under) lost.add(c.id); // (under a modal: back when it closes)
      // A pin whose spot is gone is off the page: the ⋯ menu lists them ("moved · N"); an open one shows, to drop on a
      // new spot (drag) or close. The agent finishing one closes it.
      if (moved) {
        if (!c.resolved && !autoShut.has(c.id) && workState(c)[0] === 'done' && mayResolve(c)) {
          autoShut.add(c.id);
          send({ action: 'resolve', id: c.id, edit: store.get(`lab-edit:${c.id}`) || undefined }).then(({ comment }) => (Object.assign(c, comment), render()), () => autoShut.delete(c.id)); // failed: tried again on a later render
        }
        if (S.openId !== c.id) return;
      }
      const ink = zone && c.anchor.ink; // a drawing is its own pin: its lines, no marker (draw.ts)
      const outline = S.openId === c.id && !ink ? add(drawZone(zone, `saved${anim}`)) : null; // a drawn area shows its outline while open
      const news = unread(c);
      const movable = !zone && (S.isAdmin || store.get(`lab-edit:${c.id}`));
      const sg = lineUp().get(c.id) || { s: null, n: 0, at: '', line: '' }; // where it stands with the agent: sent, got (picked up), now (working), wait, stale, asks or done
      // A question you've read goes back to a plain pin: amber is for one still unread (Leo, 20 Nov: "orange pin after
      // opening should become regular").
      const state = sg.s === 'asks' && !news.length ? null : sg.s;
      const tip = coarse || (state !== 'now' && state !== 'stale') ? '' : lineOf(sg); // hovering a working ring says what it is doing
      const waits = needsReply(c); // the agent's answer waits on you: no done look, even on a thread resolved before it came
      const born = !old.has(c.id);
      const pin = old.get(c.id) || el('button', { type: 'button' });
      const info = pinData.get(pin) || {};
      pinData.set(pin, Object.assign(info, { c, zone, hot: info.hot }));
      // Its state as classes and words (the ring, the tick and the new dot are only seen). Set one by one: the
      // classes that carry an animation (.in, .swap) are left as they are, so nothing starts again.
      for (const [cls, on] of Object.entries({
        resolved: c.resolved && !waits, done: state === 'done' && !waits, new: news.length, moved, unsure: why === 'unsure' || why === 'changed',
        grab: movable, open: S.openId === c.id, dragging: false,
      })) pin.classList.toggle(cls, Boolean(on));
      pin.classList.add('pin');
      if (born && S.posted === c.id) pin.classList.add(coarse ? 'arrive' : 'in');
      if (tip) pin.removeAttribute('title');
      else pin.title = `${c.resolved ? '' : `${numberOf(c)} · `}${c.name}${movable ? ' · drag to move' : ''}${!coarse && mayResolve(c) ? ` · option-click to ${c.resolved ? 'open it again' : 'resolve'}` : ''}`;
      pin.setAttribute('aria-label', `comment${c.resolved ? '' : ` ${numberOf(c)}`} by ${c.name}${c.resolved || state === 'done' ? ', done' : SAY[state] ? `, ${SAY[state]}${state === 'wait' ? ` ${ord(sg.n)} in line` : ''}` : ''}${news.length ? `, ${news.length} new` : ''}`);
      // Done wins over every face: a pin that has been answered or resolved wears the tick.
      const ticked = (state === 'done' || c.resolved) && !waits;
      const mark = !ticked && byAgent(c);
      const key = ticked ? '✓' : mark ? '\0mark' : initial(c.name);
      if (info.face !== key) {
        const node = mark ? agentMark() : document.createTextNode(key);
        if (info.node) info.node.replaceWith(node);
        else pin.prepend(node);
        Object.assign(info, { face: key, node });
      }
      // Its face changed since the last drawing (the agent took it, it's done, something new in it): it eases into the
      // new one and the ring fades in or out, instead of a cut (see .swap in styles.css).
      // A new reply read (the dot goes) is no change of face: it doesn't play (Leo, 18 Nov: closing one made it jump).
      const face = `${state}${c.resolved ? ' resolved' : ''}`;
      const was = S.faces.get(c.id);
      S.faces.set(c.id, face);
      const changed = was !== undefined && was !== face && !still.matches;
      if (changed) {
        pin.classList.remove('swap');
        void pin.offsetWidth; // so it plays again if it played before
        pin.classList.add('swap');
      }
      // The ring is the state (src/widget/styles.css): turning green while it works, still pale green when picked up, muted
      // while it waits in line, grey when it went quiet, amber when it asks. Moving between them crossfades; none to one fades in.
      // The pin is kept across redraws, so is its ring: one that stays in its state keeps turning, uninterrupted.
      const before = S.rings.get(c.id);
      S.rings.set(c.id, state);
      const ring = (/** @type {string | null} */ st, extra = '') => el('i', { class: `ring${RINGS[st] ?? ''}${extra}`, 'aria-hidden': 'true' });
      const shifted = changed && before !== state;
      let r = /** @type {HTMLElement | null} */ (pin.querySelector(':scope > .ring:not(.gone)'));
      if (state in RINGS) {
        pin.querySelector(':scope > .ring.gone')?.remove();
        const to = ring(state).className;
        if (!r) {
          r = ring(state, shifted ? (state === 'now' ? ' come' : ' off') : '');
          pin.append(r);
          const nr = r;
          if (shifted && state !== 'now') requestAnimationFrame(() => requestAnimationFrame(() => nr.classList.remove('off')));
        } else if (r.className !== to && !r.classList.contains('come')) {
          const nr = r;
          if (shifted) requestAnimationFrame(() => requestAnimationFrame(() => (nr.className = to)));
          else nr.className = to;
        } else if (r.classList.contains('come') && r.className !== `${to} come`) r.className = to;
      } else if (r) {
        if (shifted) {
          const gone = r;
          gone.classList.add('gone');
          gone.addEventListener('animationend', () => gone.remove(), { once: true });
        } else r.remove();
      }
      const oldTip = pin.querySelector(':scope > .tip');
      if (!tip) oldTip?.remove();
      else if (oldTip) { if (oldTip.textContent !== tip) oldTip.textContent = tip; }
      else pin.append(el('span', { class: 'tip', 'aria-hidden': 'true' }, tip));
      if (coarse && !pin.querySelector(':scope > .hit')) pin.append(el('i', { class: 'hit', 'aria-hidden': 'true' })); // a 44 pt place to tap (styles.css)
      pin.classList.toggle('ink', Boolean(ink));
      pin.classList.toggle('sel', Boolean(ink && S.inkSel?.includes(c.id))); // a picked drawing
      // Its lines are made again only when the drawing changed: every render made all of them anew (49,900 strokes: half a
      // second before a pen press drew, 6 Dec). An arrow kept as its shaft only (before 23 Nov) has its head worked out at
      // the size shown, so it is made again each time, as before.
      if (ink && (info.ink !== ink || (ink.mark.startsWith('arrow') && !ink.whole) || !(pin.querySelector(':scope > svg.ink') || (info.ink === ink && inkParked(pin))))) {
        // (made again while under the pointer: still to be clicked, its see-through line kept in the page)
        const was = pin.querySelector(':scope > svg');
        const svg = inkSvg(ink, { left: 0, top: 0, width: zone.width, height: zone.height });
        if (was?.classList.contains('near')) svg.classList.add('near');
        was?.remove();
        pin.append(svg);
      }
      info.ink = ink || null;
      const held = placePin(pin, c, ink && zone, left, top, moved);
      // Cut off by a box it's inside (see position; a held pin: the browser). Under a board's view: styles.css, .onp.
      pin.style.visibility = clipped && !held && S.openId !== c.id ? 'hidden' : '';
      if (born) {
        // Bound once; they read what the pin shows now (pinData), not what it showed when it was made.
        grab(pin, () => pinData.get(pin).c);
        // Hovering a pin shows what it's on, as an open one does: a drawn area its outline, selected words their highlight.
        pin.addEventListener('pointerenter', () => {
          const d = pinData.get(pin);
          d.hot = true;
          if (coarse || S.openId === d.c.id) return;
          // Where it is now, not where it was at the last whole drawing: a board panned or zoomed moves its pins with no
          // redraw, and the outline came out at the old place till something redrew (Leo, 4 Dec: "selection pin on board
          // sometimes don't show zone for a second").
          if (d.zone && !d.c.anchor.ink) d.shown = drawZone(placeOf(d.c).zone, 'saved');
          else if (d.c.anchor?.quote) markQuote(d.c.anchor);
        });
        pin.addEventListener('pointerleave', () => {
          const d = pinData.get(pin);
          d.hot = false;
          if (S.openId !== d.c.id) {
            d.shown?.remove();
            d.shown = null;
          }
          if (d.zone || !d.c.anchor?.quote) return;
          if (isTrying()) relight(); // a tried choice: its green back
          else markQuote(S.quoted);
        });
        // A right-click on a pin or a drawing: its own menu (Leo, 26 Nov: "on pins also should work and on drawings"):
        // open or close it, resolve it or open it again, and a pin on a video takes the video back to its frame (Leo,
        // 24 Nov). ⇧ or ⌥ right-click: the browser's. Phones hold a pin to move it, as before.
        pin.addEventListener('contextmenu', (e) => {
          if (coarse || e.shiftKey || e.altKey) return;
          e.preventDefault();
          e.stopPropagation();
          S.menuAt = Date.now();
          const c = pinData.get(pin).c;
          const m = c.anchor?.moment;
          if (m?.kind === 'video') void loadMotion().then((x) => x?.showMoment(m)); // the video back to its frame, as before (Leo, 24 Nov)
          const open = () => S.openId === c.id || pin.click();
          const rows = [[S.openId === c.id ? 'close' : 'open', () => pin.click()],
            ['reply', () => (open(), setTimeout(() => /** @type {HTMLElement | null} */ (root.querySelector('.card textarea'))?.focus({ preventScroll: true }), 60)), KEYS.reply]];
          if (mayResolve(c)) rows.push([c.resolved ? 'open again' : 'resolve', () => toggleResolved(c), KEYS.done]);
          // This computer (the lab's admin) can take a thread away, as ⌘Z does for the last one placed.
          if (S.isAdmin) rows.push(['delete', () => void dropThread(c.id).then(() => ((S.openId = S.openId === c.id ? null : S.openId), render()), () => {})]);
          void loadMotion().then((x) => x?.menuWith(e.clientX, e.clientY, rows));
        });
        pin.addEventListener('click', (e) => {
          e.stopPropagation();
          const c = pinData.get(pin).c;
          if (pin.dataset.dragged) return;
          if (e.altKey && mayResolve(c)) return toggleResolved(c);
          // A drawing: a click picks it (Delete or Backspace takes it away, ⌘Z brings it back), no card.
          if (isInk(c)) return void part('draw').then((d) => d.pickInk(W, c.id, e.shiftKey));
          // Phones: opening it goes through goTo, which moves the page so the pin sits above its sheet, not under it.
          // A board's pin too: the board flies in to it when zoomed out past reading (board/mount.ts look).
          if ((coarse || c.anchor?.kind === 'board') && S.openId !== c.id) return goTo(c);
          // A pin on a video: each click, the one that closes it too, takes the video back to its frame (Leo, 24 Nov).
          if (S.openId === c.id && c.anchor?.moment?.kind === 'video') void loadMotion().then((x) => x?.showMoment(c.anchor.moment));
          S.openId = S.openId === c.id ? null : c.id;
          S.draft = null;
          render();
        });
      }
      // Its own outline, kept for the board's camera to move (boardcam.ts). Pointing at it while the page is redrawn: what it
      // shows for being pointed at is drawn again with it.
      info.shown = outline;
      if (info.hot && !coarse && S.openId !== c.id) {
        if (zone && !ink) info.shown = add(drawZone(zone, 'saved'));
        else if (c.anchor?.quote && !quoted) quoted = c.anchor;
      }
      info.was = ink && !moved ? inkState(c) : null; // (what parkedAsWas compares)
      info.drawn = S.renders;
      next.push(pin);
      pinsById.set(c.id, pin);
      if (S.openId === c.id) {
        // Area comments open below the area, so the card doesn't hide what it is about.
        // Opened by a click: the reply box takes focus (not on touch screens, where it would pop the keyboard).
        // The reply box takes the cursor on a computer. Phones don't (no keyboard popping up over what you came to read,
        // Leo 15 Nov); a keyboard already up while stepping to the next one stays up.
        // What was new when it opened stays new while it is open, as the chat's "new" line does (S.newFrom): opening marks
        // it read, and the next redraw (a tap, a read shared from another device, a reply) lost the "new" line, so the
        // messages above it slid down by its height (Leo, 8 Dec: tapping his message, it jumped onto the agent's).
        if (appear || S.openNew?.id !== c.id) S.openNew = { id: c.id, ids: new Set() };
        for (const x of news) S.openNew.ids.add(x.id);
        // The same thread drawn again just after it opened with the cursor in its reply box (a board's camera settling, the
        // thread marked read: within 1.5 s) keeps the cursor there: the box is a new one, and Safari left the cursor nowhere
        // (Leo, 9 Dec: "clicking in safari on pin then input focus disappearing right away"). Later redraws are as before.
        const again = !appear && !openAsk(c) && prev?.classList.contains('card') && prev.hasAttribute('data-focus') && performance.now() - (S.inAt || 0) < 1500;
        const kept = Boolean(again && (prevTyping || !field(root.activeElement)));
        const focus = (appear && (coarse ? S.keepKeys : !S.stepping || S.keepKeys)) || kept;
        const card = threadCard(c, new Set(S.openNew.ids), focus);
        if (focus && !openAsk(c)) card.setAttribute('data-focus', ''); // (an open question's box was not given the cursor)
        S.openCard = card;
        if (appear && !S.stepping) card.classList.add('in');
        // Reduced motion: the page's scroll to the pin is instant, so the card is drawn again within its fade: it keeps the fade (a fresh node has no class).
        if (appear) S.inAt = performance.now();
        if (appear) noteOpened(c.id); // ⌥⇧W walks back through these (list.ts)
        else if (still.matches && performance.now() - S.inAt < 200) card.classList.add('in');
        if (prevHeight) card.style.minHeight = `min(${prevHeight}px, var(--_thread-max))`;
        S.stepping = S.keepKeys = false;
        next.push(card);
        // (A page's pin drawn on its frame, with the board open over the page, too: its card went on as the page's, left on the
        // screen as the board zoomed under it. Leo, 12 Dec: "comment dialog on screen not attached to pin".)
        const W0 = /** @type {any} */ (window);
        const onFrame = Boolean(c.anchor && c.anchor.kind !== 'page' && W0.__labBoard?.pageFrame && !W0.__labZoomOut && host.hasAttribute('data-board'));
        const boardPin = (c.anchor?.kind === 'board' || onFrame) && !heldPin(pin); // held to the screen by the script (onBoard), not tied
        // An area's card goes past the area (so it doesn't hide it) only while that edge is near the pin: a tall area
        // with its pin far from the edge put the card hundreds of px from its pin (#467, Leo: "pin should be connected
        // to window"). Then it goes by the pin, as a point's does.
        const near = 120;
        const under = zone && zone.top + zone.height - top < near ? zone.top + zone.height : top;
        const over = zone && top - zone.top < near ? zone.top - 12 : top - 40;
        const byPin = !zone || (under === top && over === top - 40); // by the pin itself: laid as a point's, beside it too
        const bx = besideVideo(c.anchor); // 10a: on a video, past its edge
        if (bx != null) placeCard(card, bx + 14, under, null, over);
        else placeCard(card, byPin ? left : left + 14, under, nativeTie() && !boardPin ? pin : null, over);
        if (boardPin && !sheetMode.matches) onBoard(card, c.anchor, true);
        // (laid by the page's spot of its pin; the board then puts the pin on the frame's spot, which can differ by the scroll
        // the board gave the page as it opened: there, it is laid again by the pin, boardcam.ts cardBack; monkey test, 12 Dec)
        if (boardPin && !sheetMode.matches) requestAnimationFrame(() => W.cardBack?.());
        // A question with choices (an agent's pin with --choice, or a reply asking one) is this same card, placed, turned
        // over and closed as every other (Leo, 25 Nov: "agent pin doesnt act like regular"; its own margin place ran off
        // the window's bottom).
        // Opens at the newest message, as the chat does (a short thread doesn't scroll), on phones too (they opened at
        // the first message).
        if (!appear && prevScroll != null) {
          const body = card.querySelector('.body');
          if (prevAtEnd) stayAtEnd(body); // a new message at the end stays in view while its words settle
          else body.scrollTop = prevScroll;
        }
        else if (appear) {
          // Computers: at the first new message when there is one. Phones: already at the end when it shows, the last
          // message in view, as the chat opens (Leo, 15 Nov: no scroll you can see; the sheet's height is fixed now, so
          // nothing grows after it's set).
          const body = card.querySelector('.body');
          // An open question: at the question and its rows, not below them (thread.ts).
          const asks = openAsk(c) ? [...body.querySelectorAll('.msg.asks')].pop() : null;
          const first = asks || (coarse ? null : body.querySelector('.fresh, .newline'));
          const at = first ? () => !first.isConnected ? body.scrollTop : first.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8 : undefined;
          stayAtEnd(body, at); // the end or the first new message, kept while it settles
        }
        if (coarse && S.cardFull) card.classList.add('full'); // stays pulled up while you step from comment to comment
        swipeDown(card, () => ((S.openId = null), (S.cardFull = false), render()), true);
        markSeen(unread(c)); // its own thread: the board's threads are read on the board, where they are seen
        pin.classList.remove('new'); // read: its dot shrinks away now, not when the pin is next drawn (closing it)
        if (news.length) {
          drawList(); // opened is read: the "N new" pill and the tab title count it off at once
        }
        quoted = zone ? null : c.anchor; // an area's outline says what it's on; only selected words get the highlight
      }
    });

    if (S.draft) {
      const draft = S.draft;
      const { anchor } = draft;
      const { left, top, zone } = position(anchor);
      if (zone && anchor.ink) add(inkSvg(anchor.ink, zone)); // a drawing shows its lines, with no draft pin
      else add(drawZone(zone, 'draft'));
      quoted = zone ? null : anchor; // an area lights no single word
      if (!anchor.ink) {
        const pin = el('div', { class: `pin draft${anim}` }, initial(store.get('lab-name')));
        pin.style.left = `${left}px`;
        pin.style.top = `${top}px`;
        flipAt(pin, left, null);
        onBoard(pin, anchor);
        layer.append(pin);
        next.push(pin);
      }
      const float = el('div', { class: `float${anim}` });
      const box = composer({
        placeholder: anchor.ink ? `${inkSaid(anchor.ink.mark)} · Enter sends, or add words` : S.unheard ? 'comment · no agent yet' : 'add a comment', // S.unheard: local labs, set from the lab's state; short, so on a phone it fits beside "as <name>" and the arrow (the long words wrapped and were cut), and the same wording on a computer (Leo, 21 Nov)
        opened: true, // the comment is already picked and its box open (the actions are one tap away)
        // Made by a hold on a phone: the finger's lift focuses the box (below). Focused before it, Safari could put the
        // cursor in without a keyboard, and the lift's focus then changed nothing (Leo, 19 Nov: "sometimes not in focus").
        autofocus: !S.pinnedByHold,
        draftKey: `lab-typing:${S.page}:new`,
        empty: anchor.ink ? inkSaid(anchor.ink.mark) : '',
        attach: true,
        onSubmit: async (name, said, att) => {
          const on = S.page;
          const { comment, edit } = await send({ name, text: said, anchor, ...att });
          // Saved after the app moved to another page: it is on the page it was written on, and this page's draft stays.
          if (S.page !== on) return void (edit && store.set(`lab-edit:${comment.id}`, edit));
          posted(comment, edit, said, anchor);
        },
      });
      float.append(el('div', { class: 'handle' }));
      // The moment this pin will carry, so you know it is kept (Leo, 19 Nov: "some info in pin where it was"): a quiet
      // line, as under the sent pin's first message (Leo, 23 Nov, 4c).
      const when = anchor.moment && S.momentLine?.(anchor.moment);
      if (when) float.append(when);
      const row = quickRow(draft, box);
      if (row?.children.length) float.append(row);
      float.append(box);
      swipeDown(float, () => ((S.draft = null), keepSpot(null), render()));
      next.push(float);
      const bx = zone ? null : besideVideo(anchor);
      if (zone) placeCard(float, left + 14, zone.top + zone.height);
      else if (bx != null) placeBeside(float, bx - 36, top, null); // 10a: on a video, past its edge
      else placeBeside(float, left, top, nativeTie() && anchor.kind !== 'board' ? layer.querySelector(':scope > .pin.draft') : null);
      if (!sheetMode.matches) onBoard(float, anchor, true);
      draft.back = false;
    }
    done();
  }

  S.grabbing = false; // a pin is being dragged to fix its spot (thread.ts grab)

  // The open thread's card. New replies (Claude's too) are added to it in place, so the reply box keeps focus.
  S.openCard = null;

  // ---------- events ----------
  const setOn = (value) => {
    S.on = value;
    if (!S.on) ptr.classList.remove('show'); // comments hidden: the system pointer is back at once
    else recheck();
    store.set('lab-on', S.on ? '1' : '0');
    S.draft = S.on ? keptDraft() : null; // hidden, a new comment lets go of the screen; its words wait, and come back when comments do
    S.openId = null;
    render();
    if (!S.on) mo?.closeMotion(); // the motion menu goes with the comments
  };
  toggleBtn.addEventListener('click', () => setOn(!S.on));
  // Comment or use (Leo, 26 Nov, pick 2: the two pointers). Commenting, a click on a link, button or field drops a pin
  // there like anywhere else, and ⌥ click uses it; using, the page's controls keep their clicks and ⌥ click pins on them
  // (labit's way before). The pair in the bar says which, and lights the other one while ⌥ is held. Computers only:
  // phones pin by holding a finger still.
  const modeBox = $('.mode');
  // Each place starts where it's used most (Leo, 26 Nov): a lab page with the pin, colabit and boards with the arrow.
  // A pick is kept per browser, pages and boards each their own.
  // A board: its own page (/_board/…), or one open over the page (board/overlay.ts sets __labBoard while it shows).
  const boardShown = () => Boolean(S.board || /** @type {any} */ (window).__labBoard);
  // One mode for a page and its board (mock/page-board-zoom: they are one thing now; it was kept apart, lab-mode-board).
  const modeKey = () => 'lab-mode';
  const modeNow = () => {
    const v = store.get(modeKey());
    return v === 'use' || v === 'comment' ? v : globalThis.__LAB_CO__ || boardShown() ? 'use' : 'comment';
  };
  S.altHeld = false;
  const commenting = () => Boolean(S.on) && !coarse && modeNow() === 'comment';
  // Whether this press pins on a control: commenting unless ⌥ is held, using only while it is.
  const pinsControls = (e) => (commenting() ? !e.altKey : e.altKey);
  // The arrow: the page is the page, its own pointers and clicks everywhere; ⌥ click pins (Leo, 26 Nov: the pointer
  // didn't change when the arrow was picked).
  const using = () => Boolean(S.on) && !coarse && modeNow() === 'use';
  function sayMode() {
    const de = document.documentElement;
    const c = commenting();
    const alt = Boolean(S.altHeld);
    // The pin pointer over links and controls too: said on the widget's own element (data-lab-all), never on <html>, which
    // a framework that hydrates the page reports; lab-alt and lab-use (⌥ held, flipping it) only while the key is down.
    host.toggleAttribute('data-lab-all', c && !alt);
    de.classList.toggle('lab-alt', !c && alt);
    de.classList.toggle('lab-use', c && alt);
    const mode = modeNow();
    const now = (mode === 'comment') !== alt ? 'comment' : 'use';
    for (const b of /** @type {HTMLCollectionOf<HTMLElement>} */ (modeBox.children)) {
      b.classList.toggle('on', b.dataset.m === now);
      b.setAttribute('aria-pressed', String(b.dataset.m === mode));
      b.title = `${b.dataset.t} (${KEYS[b.dataset.m === 'use' ? 'arrowTool' : 'pinTool']})`;
    }
  }
  // Folding the bar (Leo, 26 Nov, option 1 of /bar-collapse): › at its left end folds it into the rabbit, ‹ beside the
  // rabbit opens it again; the arrow points where the bar goes. Only the bar folds: pins stay, clicks still follow the pin
  // or the arrow. Kept per browser. Computers only: a phone's bar is its only way in.
  const foldBtn = $('.fold');
  const sayFold = () => {
    const folded = !coarse && store.get('lab-folded') === '1';
    host.toggleAttribute('data-folded', folded);
    foldBtn.hidden = coarse;
    foldBtn.setAttribute('aria-expanded', String(!folded));
    foldBtn.title = `${folded ? 'open' : 'fold'} the bar (${KEYS.fold})`;
  };
  const setFolded = (on) => {
    store.set('lab-folded', on ? '1' : '0');
    // The bar changes size under a still pointer: no segment lights up for hover or press until it moves again (Leo, 26
    // Nov: "still flickering from active/hover state when closing").
    host.setAttribute('data-still', '');
    addEventListener('pointermove', () => host.removeAttribute('data-still'), { once: true, capture: true });
    if (on) setMenu(false);
    sayFold();
    placeBar();
  };
  foldBtn.addEventListener('click', (e) => (e.stopPropagation(), setFolded(!host.hasAttribute('data-folded'))));
  // Phones: the bar steps out of the way while you scroll your page down and comes back when you scroll up, as a phone
  // browser's own bars do; the rabbit stays, and a tap on it brings the bar back. The same fold as above (only the
  // rabbit shows), nothing kept. Any scroller of the page's counts (an app that scrolls a box of its own, not the body),
  // never one of ours (a sheet's scroll stays in its shadow root), nor the page moving just after a tap on ours (a jump to
  // a pin). Not told by touch events: iOS Safari often sends none for a swipe that scrolls (Leo, 1 Dec: "sometimes not
  // disappearing"; the iOS 27 simulator: no touchstart for the first swipe after a load).
  if (coarse) {
    const at = new WeakMap(), o = { capture: true, passive: true }; // each scroller's last top
    let run = 0, oursAt = 0; // how far this way so far (+ down, - up); the last press on ours
    const tuck = (on) => host.toggleAttribute('data-tucked', on);
    root.addEventListener('pointerdown', () => (oursAt = Date.now()), o);
    addEventListener('scroll', (e) => {
      const el = /** @type {Element} */ (e.target === document ? document.scrollingElement : e.target);
      const y = Math.max(0, el.scrollTop), d = y - (at.get(el) ?? y); // not the rubber band above the top
      at.set(el, y);
      if (!sheetMode.matches || host.hasAttribute('data-sheet') || !moreMenu.hidden || Date.now() - oursAt < 1500) return (run = 0);
      run = d * run > 0 ? run + d : d;
      // No rabbit (nobody listens): nothing to bring the bar back with.
      if (y < 8 || run < -8 || !root.querySelector('.listener:not([hidden])')) tuck(false);
      else if (run > 24) tuck(true);
    }, o);
    // While tucked, a tap on the rabbit only brings the bar back (not its link, an update or closing what's open).
    root.addEventListener('click', (e) => host.hasAttribute('data-tucked') && /** @type {Element} */ (e.target).closest('.listener') && (e.preventDefault(), e.stopImmediatePropagation(), tuck(false)), true);
  }
  modeBox.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('button[data-m]'));
    if (!b) return;
    e.stopPropagation();
    setMode(b.dataset.m);
  });
  function setMode(m) {
    store.set(modeKey(), m === 'use' ? 'use' : 'comment');
    S.ptrHold = S.stickyCursor;
    setPinning(); // says the mode, and the pointer at once

  }
  // The ⋯ menu is a disclosure: the button says whether it's open; opening puts focus on its first item, and Escape
  // or a pick gives focus back to the button.
  // On a computer the menu is a popover the ⋯ button opens: the browser closes it on a press elsewhere or Esc, gives
  // focus back, and shows it above the page's own dialogs. hidden still says whether it is open.
  const popMenu = !coarse && CSS.supports('overlay', 'auto'); // phones: the menu stays in the bar (a pinch zoom scales the bar, not the top layer); Safari has no `overlay`, so a popover would close in one frame: it stays in the bar too, and fades (goOut)
  if (popMenu) {
    moreMenu.popover = 'auto';
    /** @type {HTMLButtonElement} */ (moreBtn).popoverTargetElement = moreMenu;
    moreMenu.addEventListener('beforetoggle', (e) => {
      const open = /** @type {ToggleEvent} */ (e).newState === 'open';
      if (open || !still.matches) moreMenu.hidden = !open;
      else { // reduced motion: it fades out where it is (display and hidden would end that at once)
        moreMenu.classList.add('out');
        setTimeout(() => (moreMenu.classList.remove('out'), moreMenu.matches(':popover-open') || (moreMenu.hidden = true)), ms('calm'));
      }
      moreBtn.setAttribute('aria-expanded', String(open)); // the browser doesn't write it for its invoker
      if (open) {
        moreMenu.classList.remove('out');
        if (LABS) void switcher().then((m) => m?.preloadSwitcher());
        requestAnimationFrame(() => [...moreMenu.querySelectorAll('button')].find((b) => !b.hidden && !b.disabled)?.focus({ preventScroll: true }));
      }
    });
  }
  function setMenu(open, refocus = false) {
    if (popMenu) {
      if (open !== moreMenu.matches(':popover-open')) moreMenu[open ? 'showPopover' : 'hidePopover']();
      if (!open && refocus) moreBtn.focus({ preventScroll: true });
      return;
    }
    if (open && LABS) void switcher().then((m) => m?.preloadSwitcher()); // the box and its list, ready by the time it is picked
    if (open) {
      moreMenu.classList.remove('out');
      moreMenu.hidden = false;
    } else if (!moreMenu.hidden) goOut(moreMenu, () => (moreMenu.hidden = true));
    moreBtn.setAttribute('aria-expanded', String(open));
    if (open) [...moreMenu.querySelectorAll('button')].find((b) => !b.hidden && !b.disabled)?.focus({ preventScroll: true });
    else if (refocus) moreBtn.focus({ preventScroll: true });
  }
  // One thing open at a time (Leo, 23 Nov: "close it and open menu or chat"): opening the menu, the boards list or the
  // chat closes an open thread, a new comment with nothing typed in it (typed words stay) and, on a computer, the chat.
  const closeOthers = (keepChat = false) => {
    if (coarse) return;
    S.openId = null;
    if (S.draft && !/** @type {HTMLTextAreaElement | null} */ (root.querySelector('.float textarea'))?.value.trim()) S.draft = null;
    if (!keepChat) S.chatOpen = false;
  };
  // Drawn again once the click is done: the bar's buttons are swapped out by a render, and the menu opens from this one.
  // Always: a press on ⋯ already closed the chat (below), and its redraw waits for a click these buttons don't pass on.
  const closeOthersAfter = () => {
    closeOthers();
    setTimeout(() => render(), 0);
  };
  // The labit mark at the bar's end (live.ts) too (Leo, 23 Nov: "yes it should"): its click closes what is open, then does its own.
  // Not while it carries the update's "!": that click takes the update, and the open thread comes back with the reload (live.ts).
  root.addEventListener('click', (e) => e.composedPath().some((n) => n instanceof Element && n.classList.contains('listener') && !n.classList.contains('has-upd')) && closeOthersAfter(), true);
  moreBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeOthersAfter();
    if (S.menuBoards) {
      S.menuBoards = false; // the whole menu again, not the boards
      placeBar();
    }
    if (!popMenu) setMenu(moreMenu.hidden || moreMenu.classList.contains('out')); // leaving counts as closed (a popover: the browser)
  });
  boardsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeOthersAfter();
    const open = popMenu ? moreMenu.matches(':popover-open') : !moreMenu.hidden && !moreMenu.classList.contains('out');
    if (open && S.menuBoards) return setMenu(false, true);
    S.menuBoards = true;
    S.menuRows = null; // the list as it is now
    placeBar();
    setMenu(true);
  });
  // "hide comments" from the menu: the rows change at once (done and moved go, it and copy link go back to the bar) while
  // the menu is still fading out, and it snapped ~100 px shorter on its way (Leo, 26 Nov: "hiding menu flickering"). It
  // leaves with copies of the rows as they were; the next open puts the real ones back (render).
  moreMenu.addEventListener('click', (e) => {
    // The row under the pointer keeps its grey in the copy (a copy has no :hover; it went white mid-fade, Leo 26 Nov).
    if (e.composedPath().includes(toggleBtn)) moreMenu.replaceChildren(...[...moreMenu.children].map((n) => {
      const copy = /** @type {Element} */ (n.cloneNode(true));
      for (const [i, b] of [n, ...n.querySelectorAll('button')].entries()) if (b.matches('button:hover')) (i ? copy.querySelectorAll('button')[i - 1] : copy).classList.add('hov');
      return copy;
    }));
  }, true);
  moreMenu.addEventListener('click', () => setTimeout(() => setMenu(false, true), 0));
  // A press outside the open menu only closes it: the click it ends pins nothing (Leo, 23 Nov: "if menu opened click on
  // canvas closing menu not opening pin"). A popover closes itself (light dismiss); the click is still the page's.
  addEventListener('pointerdown', (e) => {
    S.menuShut = 0;
    // The right-click menu (motion.ts) closes here, from this early listener: on a board in comment mode a later one takes
    // the press for a pin and stops it, so the menu's own never heard it (Leo, 9 Dec: a video's menu "stuck").
    if (S.motionPress?.(e)) return;
    // The pins panel too, for a person's press on the page only (a pin, its card or the bar keep it open beside them); the
    // click it ends pins nothing. Not the press a row sends to a dialog's button (pins.ts reach; Leo, 28 Nov: it closed the panel).
    if (!coarse && S.pinsOpen && !S.openId && e.isTrusted && !e.button && !e.composedPath().includes(host)) return void ((S.pinsOpen = false), (S.menuShut = Date.now() + 1500), render()); // (an open pin first: its card closes, the panel stays; Leo, 28 Nov: "to close pin i need to click twice")
    const open = popMenu ? moreMenu.matches(':popover-open') : !moreMenu.hidden && !moreMenu.classList.contains('out');
    if (!open || e.composedPath().some((n) => n === moreMenu || n === moreBtn || n === boardsBtn)) return;
    S.menuShut = Date.now() + 1500;
    if (!popMenu) setMenu(false);
  }, true);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popMenu && !moreMenu.hidden) {
      setMenu(false, true);
      e.stopPropagation();
    }
  }, true);
  // Motion (src/widget/motion.ts: pause and speed from a right-click or ⋯ → motion, a pin's moment) is its own file, loaded
  // once something on the page moves (a video, an animation: looked for a second after the page starts, when one
  // starts, and on a phone each second), when P or S is pressed, or a comment has a moment; mo: the module, once it is.
  const loadMotion = () => (moAsked ??= part('motion').then((m) => (m.bindMotion(W), (mo = m), placeBar(), m)).catch(() => (moAsked = null))); // placeBar: phones get ⋯ → motion
  // A computer's right-click menu is the motion file's (motion.ts menuAt): it comes in once the page is idle, so the first
  // right-click opens at once instead of after a download (Leo, 26 Nov: "it was some super lag").
  if (!coarse) setTimeout(() => void loadMotion(), 1500);
  const lookForMotion = () => {
    if (!moAsked && (document.querySelector('video') || document.getAnimations().some((a) => !root.contains(/** @type {any} */ (a.effect)?.target)))) void loadMotion();
  };
  for (const type of ['animationstart', 'play']) addEventListener(type, lookForMotion, true);
  // Computers: an animation a script started says nothing; the pointer moving over the page looks again (once a second),
  // so a right-click on it opens the motion menu.
  let lookedAt = 0;
  if (!coarse) addEventListener('pointermove', () => !moAsked && performance.now() - lookedAt > 1000 && ((lookedAt = performance.now()), lookForMotion()), { capture: true, passive: true });
  setTimeout(lookForMotion, 1000);
  if (coarse) {
    const phone = setInterval(() => (moAsked ? clearInterval(phone) : document.hidden || lookForMotion()), 1000);
  }
  doneBtn.addEventListener('click', toggleDone);
  const togglePins = () => ((S.pinsOpen = !S.pinsOpen), S.pinsOpen && (S.chatOpen = false), render());
  movedBtn.addEventListener('click', () => (setMenu(false), togglePins()));
  // Option-click (or Option-drag) with comments hidden still pins: comments come back with the new one.
  const showAgain = () => {
    if (S.on) return;
    S.on = true;
    store.set('lab-on', '1');
  };
  copyBtn.addEventListener('click', () => copy(agentLink()));
  // A #block link in a message: go to that block on the page (src/widget/goto.ts, its own file, loaded on the first
  // one). A phone's sheet covers the page, so it closes first.
  addEventListener('lab-goto', (e) => {
    const to = /** @type {CustomEvent} */ (e).detail;
    const target = document.getElementById(to);
    if (!target) return;
    if (coarse) {
      S.openId = null;
      S.chatOpen = false;
      render();
    }
    setTimeout(() => void part('goto').then((m) => m.goToBlock(target, host, ms('hold', 2)), () => {}), coarse ? 60 : 0); // after the sheet has started closing
  });
  listBtn.addEventListener('click', () => stepNew());
  chatBtn.addEventListener('click', () => {
    S.chatOpen = !S.chatOpen;
    if (S.chatOpen) {
      closeOthers(true);
      S.pinsOpen = false;
    }
    goOut(hint, () => (hint.hidden = true));
    render();
    // Computers: the cursor goes in the message box (phones wait for a tap, so the keyboard doesn't cover the chat), once
    // the chat's part is there (it is, but for a click as the page loads).
    if (S.chatOpen && !coarse) void loadChat().then(() => S.chatOpen && /** @type {HTMLElement | null} */ (chatEl.querySelector('.chat textarea'))?.focus({ preventScroll: true }));
  });
  // No close cross on the chat: a click outside it, Escape or T closes it (phones: the handle or the dimmed page).
  // On a computer a click outside the chat closes it (phones have the dimmed page for that); what you typed stays.
  // That click only closes: it doesn't start a comment or press what's under it.
  S.closingClick = false;
  document.addEventListener('pointerdown', (e) => {
    S.closingClick = false;
    if (coarse || !S.chatOpen || e.button !== 0) return;
    const path = e.composedPath();
    if (path.includes(chatEl) || path.includes(chatBtn)) return;
    S.chatOpen = false;
    // The widget's own buttons (N new, go, hide…) still do their thing; only a click on the page just closes. Their
    // bar is drawn again only after the click, or the button would be swapped out under it and the click lost.
    if (path.includes(host)) return void addEventListener('click', () => render(), { once: true });
    S.closingClick = true;
    render();
  }, true);
  addEventListener('click', (e) => {
    if (!S.closingClick) return;
    S.closingClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  const typing = (e) => e.composedPath().some(field);
  const onDocKey = (e) => {
    if (e.labOwn) return; // (the Escape goTo sends a page's dialog to close it: not the widget's)
    const inOtherWidget = document.activeElement?.localName.includes('-') && document.activeElement !== host; // e.g. an input in a closed shadow root
    const bare = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey; // no modifier held
    if (actionOf(e) === 'toggle' && bare && !e.repeat && !typing(e) && !inOtherWidget) {
      e.preventDefault();
      setOn(!S.on);
      return;
    }
    // 1 to 6 answer an open question with that choice (thread.ts): before 1 is comment / pointer, which it keeps when no
    // question is open. Not while a text box has the focus.
    if (S.on && !coarse && /^Digit[1-6]$/.test(e.code) && bare && !e.repeat && !typing(e) && !inOtherWidget && pickByKey(Number(e.code.slice(5)))) {
      e.preventDefault();
      return;
    }
    // ArrowDown / ArrowUp move the ticked row of an open question (tried in the page like pointing), stopping at the ends;
    // the page does not scroll while they are taken. Same rules as Enter.
    if (S.on && !coarse && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && bare && !typing(e) && !inOtherWidget
      && moveTicked(e.key === 'ArrowDown' ? 1 : -1)) {
      e.preventDefault();
      return;
    }
    // Enter takes the agent's pick of an open question (the ticked row), the same path as a tap. Not in a text box, nor
    // on a button or link (Enter presses that), and only when a row is ticked.
    if (S.on && !coarse && e.key === 'Enter' && bare && !e.repeat && !typing(e) && !inOtherWidget
      && !e.composedPath().some((n) => n instanceof HTMLElement && /^(BUTTON|A)$/.test(n.tagName)) && pickTicked()) {
      e.preventDefault();
      return;
    }
    // The picked drawing: Delete or Backspace takes it away (kept, for ⌘Z to bring back), Escape lets it go (draw.ts).
    if (S.inkSel && bare && !e.repeat && !typing(e) && !inOtherWidget && /^(Backspace|Delete|Escape)$/.test(e.key)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return void part('draw').then((d) => d.dropInk(W, e.key));
    }
    if (S.on && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.code === 'KeyZ' && !typing(e) && !inOtherWidget && S.inkGone?.at(-1)?.at > (placedAt.get(placed.at(-1)) || 0)
      && !(/** @type {any} */ (window).__labBoard?.undoAt?.() > S.inkGone.at(-1).at)) {
      e.preventDefault();
      return void part('draw').then((d) => d.backInk(W));
    }
    if (S.on && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (/^z$/i.test(e.key || '') || (!/^[a-z]$/i.test(e.key || '') && e.code === 'KeyZ')) && !typing(e) && !inOtherWidget && placed.length
      && !(/** @type {any} */ (window).__labBoard?.undoAt?.() > (placedAt.get(placed.at(-1)) || 0))) {
      e.preventDefault();
      return void undoLast();
    }
    // ⌥W goes to the next new comment, ⌥⇧W back to the one read before (Leo, 27 Nov); Control-D is next too. They work
    // from the widget's own text boxes too, where a plain W types a letter (Leo 18 Nov), and type nothing there. ⌥W is the
    // next key's place with Option (actionOf: Option turns W into ∑ on a Mac, so the key's place, not its letter). Shift
    // alone takes no W: it selects text.
    const optKey = e.altKey && !e.ctrlKey && actionOf(e) === 'next';
    if (S.on && (optKey || (e.ctrlKey && !e.altKey && !e.shiftKey && e.code === 'KeyD')) && !e.metaKey && !(typing(e) && !e.composedPath().includes(host))) {
      e.preventDefault();
      // Words typed in a reply box aren't thrown away: it nudges instead, send or clear them first.
      const typed = /** @type {HTMLTextAreaElement | null} */ (root.querySelector('.card textarea, .float textarea'));
      if (typed?.value.trim()) return shake(typed.closest('.card, .float'));
      return optKey && e.shiftKey ? stepBack() : stepNew();
    }
    const act = actionOf(e);
    // The list's keys, with comments shown and nothing typed: L list, T chat, J/K next/previous, R reply, E resolve.
    // By the key's place, not its letter, so the keys work with any layout (Russian, Greek…): the C key is C (keyOf).
    // The keys (Leo, 2026-11-15/16), marked in the bar's words: cha(t) (C was chat until 19 Nov), ne(w) (⌥⇧W: back to the one read before, above),
    // P pause, M hide, E show/hide done. With a thread open: R reply, E resolve (done's own key).
    // Shift takes none of these (it selects text): ⇧D draws straight, ⇧B and the rest belong to the board.
    // H folds the bar into the rabbit or opens it (Leo, 26 Nov). Computers only.
    // C and V (Leo, 26 Nov): the pin (comment on links and buttons too) or the arrow (use the page), as in the bar, with
    // comments shown. Computers only.
    if (!coarse && !typing(e) && !inOtherWidget && bare && !e.repeat && (act === 'fold' || (S.on && act.endsWith('Tool')))) {
      e.preventDefault();
      return act === 'fold' ? setFolded(!host.hasAttribute('data-folded')) : setMode(act === 'arrowTool' ? 'use' : 'comment');
    }
    if (S.on && !typing(e) && !inOtherWidget && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat && ['pause', 'slow', 'chat', 'next', 'draw', 'done', 'reply'].includes(act) && (act === 'draw' || !e.shiftKey)) { // ⇧D draws too: Shift straightens (below)
      const k = act;
      e.preventDefault();
      if (k === 'pause') return void loadMotion().then((m) => m?.setPause(!S.paused));
      if (k === 'slow') return void loadMotion().then((m) => m?.setSlow(!S.slow));
      if (k === 'chat') return chatBtn.click();
      if (k === 'next') return stepNew();
      if (k === 'draw') return void ((S.dKey = true), (S.drew = false), part('draw')); // held, D draws (draw.ts); ⇧D tapped alone stays the board's
      // E (Leo, 21 Nov: "another key its clashing now with draw, move to E"): done threads show or hide; with a thread open it is its resolve (the same key, the thread open first).
      if (k === 'done' && !S.openId) return toggleDone();
      if (k === 'done') return void [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.card .btn'))].find((b) => /^(resolve|reopen)$/.test(b.textContent))?.click();
      if (k === 'reply' && S.openId) /** @type {HTMLElement | null} */ (root.querySelector('.card textarea'))?.focus({ preventScroll: true });
      return;
    }
    // Escape closes the top one: a thread or new comment first, then the chat, then the list (typed chat text stays).
    if (e.key === 'Escape' && (S.draft || S.openId)) {
      // A new comment let go with Escape takes its words and its spot with it (a reload would give a box back that was
      // closed on purpose); a click elsewhere only closes an empty one, and the words wait.
      if (S.draft) {
        store.set(`lab-typing:${S.page}:new`, '');
        keepSpot(null);
      }
      S.draft = null;
      S.openId = null;
      e.preventDefault(); // this press was this one's: whatever listens after (the board's Esc) leaves it
      render();
    } else if (e.key === 'Escape' && (S.chatOpen || S.pinsOpen)) {
      S.chatOpen = S.pinsOpen = false;
      e.preventDefault();
      render();
    }
  };
  document.addEventListener('keydown', onDocKey);
  // Keys typed in the widget's own boxes stay in the widget: a page that binds Space, arrows or letters (a video player,
  // a slide deck) never hears them, so a comment can be typed in full (Leo, 23 Nov: Space played the page's player and
  // no space reached the comment). The widget's own document keys still run, here. ⌘/Control and Esc go on as before
  // (⌘K, the page's shortcuts, the board's Esc).
  const inWidgetBox = (e) => {
    const t = e.composedPath()[0];
    return field(t) && t.getRootNode() === root;
  };
  for (const type of ['keydown', 'keypress', 'keyup']) {
    host.addEventListener(type, (/** @type {KeyboardEvent} */ e) => {
      if (e.metaKey || e.ctrlKey || e.key === 'Escape' || !inWidgetBox(e)) return;
      if (type === 'keydown') onDocKey(e);
      e.stopPropagation();
    });
  }

  // Always ready to pin: a click on the page (not on a link or control) opens a new comment there.
  // Alt/Option-click pins on links and controls too. With a comment open, the first click outside only closes it.
  const INTERACTIVE =
    'a, button, input, textarea, select, label, summary, video[controls], audio, iframe, [contenteditable], [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="option"], [role="checkbox"], [role="switch"], [tabindex]:not([tabindex="-1"]), [onclick]';
  // The page's own controls: links, buttons and fields, and anything the page gives a hand pointer (a clickable card, a
  // demo you tap to play), or that's inside one. A click there is the page's, as its pointer says; the widget's pointer
  // steps aside over them (lab-ctl). Clicking demos dropped stray pins (Leo, 16 Nov).
  // Whether the thing under the mouse keeps its own click, said in the class the pointer rules read.
  const sayCtl = (t) =>
    document.documentElement.classList.toggle(
      'lab-ctl',
      !host.contains(/** @type {Node} */ (t)) && t !== host && control(t),
    );
  // Said again without waiting for the mouse to move.
  const control = (t) => {
    for (let n = t instanceof Element ? t : null; n && n !== document.body && n !== document.documentElement; n = n.parentElement)
      if (n.matches(INTERACTIVE) || getComputedStyle(n).cursor === 'pointer') return true;
    return false;
  };
  // data-lab-off: labit's own parts (board labels, zoom box, hand layer, overlay bar) where no new pin or area starts.
  // A page's own data-uncommentable is not honoured: every part of the person's page takes a pin (Leo, 25 Nov).
  const OFF = '[data-lab-off]';
  // Is this press on a part marked so? Through shadow roots (a board's view has one), where the press's own target is the host.
  const isOff = (e) => e.composedPath().some((n) => n instanceof Element && n.matches(OFF));
  bindDrag(W);

  // Option (Alt) presses are for commenting: the page never sees them, so a menu item or a button doesn't run
  // and close itself before the pin lands on it.
  // Commenting, presses on a link or a control are taken the same way: the page never sees them, ⌥ ones it does.
  const optionPress = (e) => !e.metaKey && !e.ctrlKey && e.button === 0 && !e.composedPath().includes(host) && !isOff(e) &&
    (commenting() ? e.isTrusted && !e.altKey && !(e.shiftKey && !S.shiftUp) && control(e.target) && !e.target.closest?.('[data-lab-action]') : e.altKey); // a page's own el.click() stays its own // an action button opens its own comment (actions.ts)
  // ⌥ click on a link while commenting follows it: the browser's own ⌥ click on a link downloads it instead.
  addEventListener('click', (e) => {
    const a = commenting() && e.isTrusted && e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0 && !e.composedPath().includes(host) && e.target instanceof Element ? e.target.closest('a[href]') : null;
    if (!(a instanceof HTMLElement)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    a.click();
  }, true);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
    addEventListener(type, (e) => {
      if (!optionPress(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === 'pointerdown') startDrag(e);
      if (type === 'pointerup') endDrag(e);
    }, true);
  }
  addEventListener('click', (e) => {
    if (!optionPress(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!S.afterDrag) onPageClick(e, true); // the click that ends an Option-drag belongs to the area
  }, true);

  // Whether a click is on one of the page's controls is read as it starts, before the page's own handlers run: a demo
  // that redraws itself on click left its target off the page, which then didn't look like a control (and got pinned).
  S.ctlClick = false;
  addEventListener('click', (e) => (S.ctlClick = control(e.target)), true);
  document.addEventListener('click', (e) => onPageClick(e));

  // Phones. A tap only reads (it closes what's open); holding a finger still for half a second pins, anywhere, links
  // and buttons too (the phone's Option-click). Text selected the phone's way gets the actions bar that pins on it.
  S.lastTouch = 0;
  S.pinnedByHold = false; // a hold just made a pin: the lift that ends it puts the cursor in its box (phones open the keyboard only then)
  const scrim = /** @type {HTMLElement} */ (root.querySelector('.scrim'));
  // The open sheet (phones): a thread, a new comment, the list or the chat.
  /** @returns {HTMLElement | null} */
  const openSheet = () => (S.motionOpen && mo?.motionSheet()) || (S.labsOpen && labs?.switcherSheet()) || root.querySelector('.card:not(.out), .float:not(.out)') || (S.chatOpen ? chatEl : null) || (S.pinsOpen ? pinsEl : null);
  const closeAll = () => {
    if (S.motionOpen) return mo?.closeMotion(); // the motion sheet sits over the others: only it goes
    if (S.labsOpen) return labs?.closeSwitcher(); // labs & pages sits over the others: only it goes
    S.draft = null;
    S.openId = null;
    S.chatOpen = S.pinsOpen = false;
    render();
  };
  // Unsent words: the card or sheet shakes sideways ("no") instead of closing, on a computer (⌥W) and a phone alike.
  const shake = (/** @type {Element | null | undefined} */ node) => node?.animate([{ transform: 'none' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'none' }], { duration: ms('base'), easing: ease() });
  // Text typed in a thread or a new comment would be lost, so the sheet stays and shakes instead; the chat's box keeps
  // its text when closed, so the chat always closes.
  const closeOrNudge = () => {
    const node = openSheet();
    if (![...root.querySelectorAll('textarea')].some((t) => t.value.trim() && !chatEl.contains(t))) return slideAway(node, closeAll);
    shake(node);
  };
  // A tap on the dimmed page closes the sheet; a pull on it moves the sheet with the finger (see swipeDown), and the
  // click that ends such a pull isn't a tap.
  S.sheetDraggedAt = -1e9;
  scrim.addEventListener('click', () => performance.now() - S.sheetDraggedAt > 300 && closeOrNudge());
  scrim.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false }); // iOS's sheet curve
  // Phones: a tap on a pin or on the dimmed page acts on the finger's lift, not on the click iOS makes of it afterwards.
  // iOS sends a tap's mouse events first and holds its click back when something on the page appears meanwhile (a demo
  // that animates, a pin's tip on :hover): 3 taps in 60 did nothing (iOS 27 simulator, 27 Nov: touchend, then mouseover,
  // and no mousedown or click). The lift's default is stopped, so no click follows to do it a second time.
  // Only the touch that began on a pin or on the dimmed page is followed, on that element alone (a touch's events all go
  // to where it began): a scroll or a pull anywhere else in the widget (a thread, the chat) has nothing of this in its way.
  /** @param {TouchEvent} e */
  const liftFrom = (e) => {
    const at = !e.touches[1] && liftTarget(e.composedPath());
    if (at) followTap(e, at, (lift) => {
      if (!at.isConnected || !lift.cancelable) return;
      lift.preventDefault();
      // Its own click handler, and the page's click listeners, as for the click iOS would have sent; after the sheet's own
      // handling of this lift (a wobble it followed springs back first, sheets.ts swipeDown).
      setTimeout(() => at.isConnected && at.click(), 0);
    });
  };
  scrim.addEventListener('touchstart', liftFrom, { passive: true });
  layer.addEventListener('touchstart', liftFrom, { passive: true }); // the pins
  // Tablets (a coarse pointer with a computer's cards: no dimmed page to tap): a tap on the page outside an open thread or new
  // comment closes it on the finger's lift, as a click there does on a computer. iOS often sends no click for a tap on the
  // page (2 of 17 thread closes and 3 of 12 new comments did nothing, an empty column never got one: iPad Pro 11 simulator,
  // 27 Nov). The lift isn't stopped, so the page's own link or button under it still gets its click; that click, if it
  // comes, doesn't act on the widget a second time (S.outsideTapAt, onPageClick).
  if (coarse) addEventListener('touchstart', (/** @type {TouchEvent} */ e) => {
    const open = S.draft || S.openId;
    if (e.touches[1] || sheetMode.matches || !S.on || !open || boardShown() || e.composedPath().includes(host)) return; // a board takes its own taps (board/mount.ts)
    followTap(e, window, () => {
      if (S.pinnedByHold || (S.draft || S.openId) !== open) return; // a hold that pinned (that lift is the new comment's), or something else opened
      S.outsideTapAt = Date.now() + 800; // until when its click may come
      S.draft = S.openId = null; // as onPageClick: typed words stay as a draft
      render();
    }, { capture: true });
  }, { capture: true, passive: true });
  // Android's back gesture closes an open sheet first, like a native one, instead of leaving the page (CloseWatcher,
  // Chrome 120+; elsewhere back works as before). With something typed it nudges, as a tap on the dimmed page does.
  S.backWatcher = null;
  // iOS lays fixed things out on the page's full height while the keyboard covers its bottom part (and Safari may
  // pan the view). Measure what is hidden below what the screen shows, from a fixed probe the height of the layout,
  // so the sheets keep their box just above the keyboard and fit the rest (see --lab-kb and --lab-vh in the CSS).
  const vv = window.visualViewport;
  startSheets();
  swipeDown(chatEl, () => ((S.chatOpen = false), render()), true);
  swipeDown(pinsEl, () => ((S.pinsOpen = false), render()), true);
  S.press = null;
  const stopPress = () => S.press && (clearTimeout(S.press.timer), (S.press = null));
  // The page can't be selected while a finger is down on it (see lab-press in the CSS below), and can again a frame
  // after the lift, once iOS has let go of its own long press. Safari doesn't repaint the quoted words' green when the
  // text turns selectable, so the highlight a hold just set is set again, a frame later.
  const pressing = (on) => {
    const html = document.documentElement;
    if (on) return html.classList.add('lab-press');
    if (!html.classList.contains('lab-press')) return;
    requestAnimationFrame(() => {
      html.classList.remove('lab-press');
      const lit = window.CSS?.highlights?.get('lab-quote');
      if (lit) CSS.highlights.set('lab-quote', new Highlight(...lit));
    });
  };
  document.addEventListener(
    'pointerdown',
    (e) => {
      stopPress();
      S.pinnedByHold = false;
      if (e.pointerType === 'touch') S.lastTouch = Date.now();
      if (e.pointerType !== 'touch' || S.draft || !(e.target instanceof Element) || e.composedPath().includes(host) || isOff(e)) return;
      const { clientX: x, clientY: y } = e;
      pressing(true);
      S.press = {
        x,
        y,
        timer: setTimeout(() => {
          S.press = null;
          S.pinnedByHold = true;
          navigator.vibrate?.(8);
          getSelection?.()?.removeAllRanges();
          S.afterDrag = true; // the lift that ends the hold isn't a tap on the link
          setTimeout(() => (S.afterDrag = false), 800);
          showAgain();
          S.openId = null;
          pinned(() => begin(anchorAt(x, y, false, null, true)));
          // 400 ms: before iOS's own long press (~500 ms), which selects text and cancels the touch. At 500 ms the two
          // raced, and the hold sometimes gave a text selection instead of a pin (iOS 27 simulator, 16 Nov).
        }, 400),
      };
    },
    true,
  );
  document.addEventListener('pointermove', (e) => S.press && Math.hypot(e.clientX - S.press.x, e.clientY - S.press.y) > 10 && stopPress(), true);
  document.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'touch') S.lastTouch = Date.now();
    stopPress();
    pressing(false);
    // A finger's lift is touchend's (one focus, so the keyboard doesn't close and open again).
    if (S.pinnedByHold && e.pointerType !== 'touch') /** @type {HTMLElement | null} */ (root.querySelector('.float textarea'))?.focus({ preventScroll: true });
  }, true);
  // The lift after a hold: no click follows it (it would land on the dimmed page and take the cursor away), and the
  // touch's own end puts the cursor in the box, so the phone opens its keyboard.
  document.addEventListener('touchend', (e) => {
    pressing(false);
    if (!S.pinnedByHold) return;
    e.preventDefault();
    const box = /** @type {HTMLElement | null} */ (root.querySelector('.float textarea'));
    if (box && root.activeElement === box) box.blur(); // focused without a keyboard: again from the lift, so it opens
    // The cursor goes in here, in the lift itself: a real iPhone opens its keyboard only for a focus made in the touch (one
    // made a moment later, from a timer, opened it in the simulator and not on Leo's phone: "its not in focus now", 21 Nov).
    S.pinnedByHold = false;
    getSelection?.()?.removeAllRanges();
    box?.focus({ preventScroll: true });
    liftedDraft(); // (the page was put where the pin shows above the sheet as the pin appeared: sheets.ts revealDraft)
  }, { capture: true, passive: false });
  // Phones: nothing but the widget's own fields starts a selection (no Shift there to ask for one), and a hold's lift
  // clears one that iOS began anyway.
  if (coarse) document.addEventListener('selectstart', (e) => {
    const t = e.composedPath()[0];
    if (!(t instanceof Node) || !(t instanceof Element ? t : t.parentElement)?.closest?.('textarea, input, [contenteditable]')) e.preventDefault();
  }, true);
  // iOS took the touch (its own long press): no lift comes, and a tap in the box opens the keyboard. The next touch's
  // lift isn't this hold's.
  document.addEventListener('touchcancel', () => (S.pinnedByHold = false), true);
  document.addEventListener('pointercancel', () => (stopPress(), pressing(false)), true);
  addEventListener('scroll', stopPress, { passive: true, capture: true });
  document.addEventListener('contextmenu', (e) => (S.press || S.afterDrag) && e.preventDefault(), true);
  // ⌃ click is a Mac's right-click: it opens the menu, and its click, which still comes, does nothing (it opened the pin
  // under it, and the menu's "open" then closed it again: Leo, 26 Nov, "open/resolve doesnt work").
  addEventListener('click', (e) => e.ctrlKey && Date.now() - S.menuAt < 1000 && (e.preventDefault(), e.stopImmediatePropagation()), true);
  // The right-click menu (Leo, 26 Nov, option 3 of /context-menu): labit's own, its rows from what is under the pointer
  // (motion.ts menuAt). ⌥ or ⇧ right-click, a board (but on its videos: their motion menu, as a page's), full screen or comments hidden: the browser's. Computers only.
  addEventListener('contextmenu', (e) => {
    if (coarse || !S.on || e.shiftKey || e.altKey || (boardShown() && !(/** @type {any} */ (window).__labBoard?.videoAt?.(e.clientX, e.clientY) || /** @type {any} */ (window).__labBoard?.pictureAt?.(e.clientX, e.clientY))) || document.fullscreenElement || e.composedPath().includes(host) || isOff(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    S.menuAt = Date.now();
    const [x, y, t] = [e.clientX, e.clientY, e.target];
    void loadMotion().then((m) => m?.menuAt(x, y, t));
  }, true);
  // The actions row of a new comment (the box is the comment, so no button for it): your own actions (labit.json
  // `actions`), each sending its text at once on a click. They go through the box's own send, so a missing name is asked
  // for there, a lab that can't be reached keeps them. ⌥ + 1…4 runs the nth button (holding ⌥ shows the numbers).
  const quickRow = (draft, box) => {
    const row = el('div', { class: 'quick' });
    const field = /** @type {HTMLTextAreaElement} */ (box.querySelector('textarea'));
    const fill = (v) => ((field.value = v), field.dispatchEvent(new Event('input')));
    const go = (said, prompt = '') => {
      if (prompt) draft.anchor.act = prompt; // the agent reads the whole prompt: "action: …"
      else delete draft.anchor.act;
      fill(said);
      /** @type {HTMLElement} */ (box.querySelector('.send')).click();
    };
    const chip = (a) => {
      const b = actButton(a.name);
      b.title = a.prompt;
      b.addEventListener('mousedown', (e) => e.preventDefault()); // the cursor stays in the box
      b.addEventListener('click', () => go(field.value.trim() ? `${a.name}: ${field.value.trim()}` : a.name, a.prompt));
      return b;
    };
    // Your list, in its order, as many chips as fit on one line (measured); the ones that don't fit are not shown. The
    // list itself is set in labit.json or your settings.json (`actions`, docs/settings.md): nothing on the page edits it.
    const chips = LIST.map(chip);
    row.append(...chips);
    let tries = 0;
    const measure = () => {
      if (!row.isConnected || !row.clientWidth) return void (tries++ < 10 && requestAnimationFrame(measure));
      const over = () => row.scrollWidth > row.clientWidth + 1;
      for (let shown = chips.length; over() && shown; ) chips[--shown].remove(); // from the end: the others keep their numbers
    };
    queueMicrotask(measure);
    // ⌥ + 1…4 (by the key's place, so Option's own characters don't matter) runs the nth button; holding ⌥ shows the numbers.
    [...row.children].forEach((b, n) => b.setAttribute('data-n', String(n + 1)));
    const alt = (on) => row.classList.toggle('alt', on);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Alt') alt(true);
      const n = e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey ? /^Digit([1-4])$/.exec(e.code)?.[1] : '';
      const b = row.isConnected && n ? row.children[+n - 1] : null; // a line saved over (✎) answers no more
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      /** @type {HTMLElement} */ (b).click();
    }, true);
    box.addEventListener('keyup', (e) => e.key === 'Alt' && alt(false), true);
    box.addEventListener('focusout', () => alt(false));
    return row;
  };
  // Computers: Shift + drag (or Shift + double or triple click) selects words; letting go opens the comment dialog.
  document.addEventListener('mouseup', (e) => {
    if (S.on && e.shiftKey && !S.shiftUp && e.button === 0 && !draftHasText() && !e.composedPath().includes(host)) setTimeout(offerSelection, 0);
  }, true);
  // A sent pin's card, opened by the send for its undo and not touched since, lets go on a press on the page, at once, so a
  // drag over words it covered still selects them (a4c5ddc). The click that press makes only lets it go (Leo, 19 Nov:
  // "when comment still 'undo' clicking outside opening another comment"): no new pin there; the sent one stays, and the
  // next click pins as usual. A link or the page's own control still acts (onPageClick prevents nothing).
  // S.undoLetGo: until when a press that let a sent pin's undo card go has its click to come; that click starts no pin.
  S.letUndoGo = (e, draw = true) => {
    if (S.draft || !S.undo || S.openId !== S.undo.id || S.undo.touched || e.composedPath().includes(host)) return false;
    S.undo = null;
    S.openId = null;
    if (draw) render();
    return true;
  };
  document.addEventListener('pointerdown', (e) => {
    S.undoLetGo = 0;
    if (S.letUndoGo(e)) S.undoLetGo = Date.now() + 2000;
  }, true);
  function onPageClick(e, taken = false) {
    if (e.labOwn || e.composedPath().includes(host)) return; // (the press goTo sends a dialog's button: pins.ts reach)
    if (Date.now() < S.outsideTapAt) return void (S.outsideTapAt = 0); // this tap's lift closed the card already (above)
    if (Date.now() < S.undoLetGo) return void (S.undoLetGo = 0); // this click let a sent pin's undo card go (above)
    if (Date.now() < S.menuShut) return void (S.menuShut = 0); // this click closed the ⋯ menu (above)
    if (S.draft || S.openId) {
      // Typed text doesn't keep it open (Leo, 18 Nov): the click closes it and the words stay as a draft (the box saves them as
      // they are typed, and the spot is kept, so it comes back); Escape discards them.
      S.draft = null;
      S.openId = null;
      render();
      return;
    }
    if (commenting() ? e.altKey : using() && !e.altKey) return; // the other pointer's click (⌥ held or not): the page's own
    if ((!S.on && !e.altKey) || e.button !== 0 || e.metaKey || e.ctrlKey || (e.shiftKey && !S.shiftUp)) return;
    if (S.lastTouch && Date.now() - S.lastTouch < 800) return; // phones: a tap scrolls and reads; holding pins (below)
    if (e.altKey || taken) e.preventDefault();
    else if (e.defaultPrevented || S.ctlClick) return;
    if (isOff(e)) return;
    if (String(getSelection?.() || '').trim()) return;
    showAgain();
    if (S.dKey && S.drew) return; // D held and something drawn (or cancelled): a click is part of that, not a pin
    if (S.dKey) S.drew = true; // a click with D held is a pin: letting D go then doesn't also show or hide done pins
    pinned(() => begin(anchorAt(e.clientX, e.clientY, false, null, true)));
  }
  // While a patched-in save cross-fades (live.ts) the browser hits nothing but <html> under a point: the pin is made once it is done.
  const pinned = (go) => (W.fade ? W.fade.then(go) : go());

  // A pin whose 28 px would hang past the screen's right edge points the other way: its body left of its tip, so it is
  // seen whole and never makes the page scroll sideways (a phone's sheets then measure a wider page and are cut off).
  // Its tip (what a working pin is doing, on hover) opens toward the wider side and never past the window: shown or not,
  // it is laid out, and one past the right edge widened the page (a 390 px page scrolled sideways to 587 px).
  const flipAt = (pin, left, zone) => {
    const flip = !zone && left + 28 > viewW;
    const toLeft = left * 2 > viewW;
    pin.classList.toggle('flip', flip);
    pin.classList.toggle('tl', toLeft);
    pin.style.setProperty('--tm', `${Math.max(0, toLeft ? left + (flip ? 4 : 32) : viewW - left + (flip ? 24 : -4)) - 8}px`);
  };
  // A pin at its spot; a drawing (draw.ts) over its whole area, its lines stretched to it.
  const inkAt = (pin, zone, left, top) => {
    const svg = zone && pin.querySelector(':scope > svg');
    if (svg) Object.assign(svg.style, { width: `${zone.width}px`, height: `${zone.height}px` });
    pin.style.left = `${zone ? zone.left : left}px`;
    pin.style.top = `${zone ? zone.top : top}px`;
  };
  // A card or box tied to its pin by the browser (thread.ts tieToPin): on a computer; phones keep their sheets.
  const nativeTie = () => !sheetMode.matches;
  // A board pin's frame box, read with the other pins' elements before any pin is written (pinhold.ts readPins).
  const frameBox = (a) => (a.frame && a.fx !== undefined ? /** @type {any} */ (window).__labBoard?.box?.(a.frame) : null) || null;
  const placePin = (pin, c, zone, left, top, moved) => {
    const a = c.anchor || {};
    flipAt(pin, left, zone || a.kind === 'board');
    let held;
    if (a.kind === 'board') {
      // A board pin on a frame: tied to the frame's box by its share of it, so the board's camera carries it (pinhold.ts).
      // Its size from the board, not the box (t: as tall as its page, h: as stored, what an area's shares are of): reading the box after the last pin was written lays the page out again, once per pin.
      const B = /** @type {any} */ (window).__labBoard;
      const box = frameBox(a);
      const size = box && B.size(a.frame);
      const [fx, fy] = (box && B.at?.(a)) || [a.fx, a.fy || 0]; // on its element in the frame's page, when it has one there
      // (an area's pin is at the corner where the drag ended)
      const share = size?.w && size.h ? { x: (fx + (a.pinX ? (a.zw || 0) * size.w : 0)) / size.w, y: (fy + (a.pinY ? (a.zh || 0) * size.h : 0)) / size.t } : null;
      held = holdPin(pin, Boolean(share), share ? box : null, left, top, share || undefined);
    } else {
      const node = moved ? null : findTarget(a);
      held = holdPin(pin, Boolean(node), node, zone ? zone.left : left, zone ? zone.top : top);
    }
    if (!held) inkAt(pin, zone, left, top);
    else if (zone) inkAt(pin, zone, zone.left, zone.top);
    onBoard(pin, a); // a board's pin the browser doesn't hold: held to the screen
    const svg = zone && a.kind === 'board' && !held && pin.querySelector(':scope > svg.ink');
    if (svg) fitInk(svg, zone.width, zone.height, parseFloat(pin.style.left), parseFloat(pin.style.top)); // off the screen: not drawn (ink.ts)
    return held;
  };
  // A pin off its spot is looked for again as the page changes (pins.ts watchLost, once loaded).
  const watchLost = (ids) => pinsPart?.watchLost(W, ids);
  // Scrolling an inner box or the page growing only moves the pins: their places are read together, then written.
  // A full redraw happens only when something is open (a card or a composer follows its pin) or the pins changed.
  // After a scroll, the pins the browser holds are left alone.
  const movePins = (scrolled = false) => {
    // An open thread is drawn again with its pin; after a scroll, not when the browser holds the pin and its card.
    const openHeld = () => { const pin = pinsById.get(S.openId); return heldPin(pin) && !pinData.get(pin)?.zone; };
    if (!S.on || (S.openId && !(scrolled && openHeld()))) return render();
    newPass();
    viewW = winW();
    const all = threads().filter(pinPlaced);
    const skip = (c) => scrolled && heldPin(pinsById.get(c.id));
    const read = all.filter((c) => !skip(c)).map((c) => [pinsById.get(c.id), placeOf(c), c]);
    watchLost(new Set(read.filter(([, at]) => at.moved || at.why === 'hidden' || at.under).map(([, , c]) => c.id)));
    const places = read.filter(([, at]) => !at.moved);
    readPins(places.map(([, , c]) => (c.anchor?.kind === 'board' ? frameBox(c.anchor) : findTarget(c.anchor || {}))));
    if (places.length + all.filter(skip).length !== pinsById.size || places.some(([pin]) => !pin)) return render(); // one lost or found its spot
    for (const [pin, { left, top, clipped, zone }, c] of places) {
      const held = placePin(pin, c, pin.classList.contains('ink') && zone, left, top, false);
      pin.style.visibility = clipped && !held ? 'hidden' : '';
    }
    flushPins();
  };
  // An open card with the cursor in its reply box is not drawn again (the box would lose its caret, selection and words):
  // its pin and card are put at the page's new place where they stand. False when that is not a plain pin and card (an
  // area, a board, a phone's sheet): they wait for the cursor to leave, as before.
  const followOpen = () => {
    const c = threads().find((t) => t.id === S.openId);
    const pin = pinsById.get(S.openId);
    const card = S.openCard;
    const a = c?.anchor || {};
    if (!c || !pin || !card?.isConnected || sheetMode.matches || a.kind === 'board' || a.kind === 'page') return false;
    // (a page's pin on its frame, the board open: held to the screen, drawn whole; laid here on the page's px it sat as far below
    // its pin as the page was scrolled, monkey test 12 Dec)
    if (card.style.position === 'fixed') return false;
    newPass();
    viewW = winW();
    const at = /** @type {any} */ (position(a));
    if (at.moved || at.zone) return false;
    readPins([findTarget(a)]);
    const held = placePin(pin, c, false, at.left, at.top, false);
    pin.style.visibility = at.clipped && !held ? 'hidden' : '';
    flushPins();
    const bx = besideVideo(a);
    if (bx != null) placeCard(card, bx + 14, at.top, null, at.top - 40);
    else placeCard(card, at.left, at.top, nativeTie() ? pin : null, at.top - 40);
    return true;
  };
  // The host sits at the page's top left corner (styles.css :host), as its box's own: a page that makes <body> or <html>
  // the box an absolute child counts from (position: relative, transform, filter, contain, will-change, a margin on it)
  // moves that corner, and every pin with it. Zoom does the same (`zoom` on the page scales what is drawn inside it).
  // So the host is measured where it stands, and set back at the page's corner, zoomed the other way.
  const fitProbe = $('.fit');
  const fitVars = { x: 0, y: 0, z: 1 };
  const fit = () => {
    const k = fitProbe.getBoundingClientRect().width / 100;
    if (k > 0 && Math.abs(k - 1) > 0.001) host.style.setProperty('--lab-fz', String((fitVars.z = Math.min(10, Math.max(0.1, fitVars.z / k)))));
    const r = host.getBoundingClientRect();
    const [dx, dy] = [r.left + scrollX, r.top + scrollY];
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    host.style.setProperty('--lab-fx', `${(fitVars.x -= dx)}px`);
    host.style.setProperty('--lab-fy', `${(fitVars.y -= dy)}px`);
  };
  S.frame = 0;
  let reflowAll = false; // something but a scroll asked (a resize, the page's size): every pin is placed again
  const reflow = (scrolled) => {
    reflowAll ||= scrolled !== true;
    cancelAnimationFrame(S.frame);
    S.frame = requestAnimationFrame(() => {
      fit();
      const scrolledOnly = !reflowAll;
      // Keep an open composer's text: a new comment's box (and a drag) is not drawn again; neither is a reply box with
      // the cursor in it (its card follows in place).
      if (S.draft || S.grabbing || isTrying()) return; // words tried in place: the pins stay put
      const box = field(root.activeElement);
      if (box && !(S.openId && followOpen())) return;
      reflowAll = false;
      if (!box) movePins(scrolledOnly);
    });
  };
  addEventListener('resize', reflow);
  addEventListener('resize', () => requestAnimationFrame(() => requestAnimationFrame(() => pinsPart?.revealOpen(W)))); // a turned phone: the open thread's pin stays in sight, above its sheet (pins.ts)
  // A box of the page that scrolls: its pins fade while it scrolls (pins.ts, loaded once the page has pins).
  addEventListener('scroll', (e) => {
    const box = /** @type {Node} */ (e.target);
    if (box === document || host.contains(box)) return; // the page's own scroll moves only what is held to the screen
    if (S.openId || !pinsPart) return reflow(true);
    pinsPart.scrolled(W, box);
  }, { capture: true, passive: true });

  // Client-side navigation (pushState, back/forward, Astro view transitions): comments follow the new page,
  // and the layer comes back if the page swapped out <body>.
  let hrefWas = location.href;
  const navigated = () => {
    if (!host.isConnected && document.body) {
      document.body.append(host);
      sized.observe(document.body); // a new <body>: its size is the one to follow now
      fit();
      writingIn?.focus({ preventScroll: true }); // the words being written go on where they were
    }
    if (!pageStyle.isConnected) document.head.append(pageStyle);
    if (!pinCursorStyle.isConnected) document.head.append(pinCursorStyle);
    const was = S.page;
    S.page = pageNow();
    // The same page on another view (?tab=, #/route, a path the page pushed itself): its pins are drawn again, so the ones
    // on the view that went wait and the ones on this one come back (pins.wait in anchoring.ts).
    if (S.page === was) return void (location.href !== hrefWas && ((hrefWas = location.href), requestAnimationFrame(render))); // (a framework draws the new view a moment later)
    hrefWas = location.href;
    S.seen = readSeen();
    pass = null;
    syncReads();
    S.comments = [];
    S.draft = null;
    S.openId = null;
    S.loaded = false; // the new page's list is a first load: its half-written thread or unsent comment comes back
    render();
    load();
  };
  // The Navigation API says when the current entry changed (pushState, replaceState, back and forward alike), so the
  // page's own history is left as it is.
  // Without it (Safari before 26.2, older Firefox): back and forward, and a look at the address twice a second for the
  // app's own pushState, so a comment is always written to the page on screen.
  const nav = /** @type {any} */ (window).navigation;
  if (nav?.addEventListener) nav.addEventListener('currententrychange', () => queueMicrotask(navigated));
  else {
    addEventListener('popstate', () => queueMicrotask(navigated));
    setInterval(() => pageNow() !== S.page && navigated(), 500);
  }
  document.addEventListener('astro:after-swap', navigated);
  // A framework's hot update that writes the whole <body> again (or swaps it) takes the widget out with it, and with it an
  // unsent comment (issue 428): it is put back at once, its words and cursor as they were. Only <html>'s and <body>'s own
  // children are watched, not the page below them.
  /** @type {HTMLElement | null} */
  let writingIn = null; // the box being written in, kept through its host being taken out (no blur to trust then)
  root.addEventListener('focusin', (e) => (writingIn = /** @type {HTMLElement} */ (e.target)));
  root.addEventListener('focusout', () => host.isConnected && (writingIn = null));
  const keepOn = new MutationObserver(() => {
    if (document.body) keepOn.observe(document.body, { childList: true });
    if (!host.isConnected) navigated();
  });
  keepOn.observe(document.documentElement, { childList: true });
  // Pick up comments others left while this tab was in the background.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !S.draft && !root.activeElement) load();
  });
  const sized = new ResizeObserver(reflow);
  sized.observe(document.body);

  // The rules that act on the page itself (the pinning cursor, a drag's no-select, a sheet's overscroll), not on the
  // widget: a stylesheet in the document's head, since the widget's own live in its shadow root. The font is the system's
  // own, so nothing downloads.
  const pageStyle = document.createElement('style');
  pageStyle.setAttribute('data-lab-own', ''); // anchoring.ts: its changes are not the page's

  // A comment pin as the pointer over everything you can comment on (links and controls keep theirs): the white
  // teardrop with a +, clicking at its point. Holding Shift gives the text cursor back for selecting words.
  // It looks like your own pin: the white teardrop with your initial (a + before you've given a name). It points (bottom
  // left) where the click lands.
  const pinCursorStyle = document.createElement('style');
  pinCursorStyle.setAttribute('data-lab-own', '');
  // The pointer itself is drawn (an element styled with CSS that follows the mouse), not an image: so it changes
  // smoothly, and fades out where the system pointer takes over (links, fields, the widget, Shift). Mice only; touch and
  // pens keep what they had.
  const ptr = el('div', { class: 'ptr', 'aria-hidden': 'true' });
  ptr.append(el('span', { class: 'ini' }, '+'));
  root.append(ptr);
  // It shows exactly where the system pointer is hidden (cursor: none from the rules above): never two pointers, never
  // none. That's checked on every move, and again when the page scrolls under a still mouse, Shift or Option is pressed,
  // or comments are switched.
  S.mouse = null; // the last mouse position
  const place = (target) => {
    // D held (draw.ts): the pointer is the pen's tip, a dot of the ink's colour where the line goes.
    const pen = Boolean(S.on && S.dKey);
    document.documentElement.classList.toggle('lab-pen', pen);
    ptr.classList.toggle('draw', pen);
    const show = Boolean(target) && target !== host && !host.contains(target) && (getComputedStyle(target).cursor === 'none' || (S.ptrHold && ptr.classList.contains('show')));
    ptr.classList.toggle('show', show);
  };
  // The element under a still mouse, into open shadow roots (a board's view): its host alone inherits the page's hidden
  // pointer, and the drawn pin showed over a board for a moment after a picture was deleted (Leo, 21 Nov).
  const under = (x, y) => {
    let t = document.elementFromPoint(x, y);
    for (let n; t?.shadowRoot && t !== host && (n = t.shadowRoot.elementFromPoint(x, y)) && n !== t;) t = n;
    return t;
  };
  const recheck = () => S.mouse && requestAnimationFrame(() => S.mouse && place(under(S.mouse.x, S.mouse.y)));
  // A board's camera moving under a still mouse (a zoom, a pan) puts other things under it: a pin's hand, a frame's hidden
  // pointer. Each frame the drawn pin may only go; it comes back once the camera has rested, when the browser has put its own
  // pointer right too (Safari does that only after the motion): both at once showed for a moment (Leo, 9 Dec: "briefly
  // cursor with pin on zoom especially on safari").
  let restCheck = 0;
  S.ptrRecheck = () => {
    if (!S.mouse) return;
    requestAnimationFrame(() => {
      if (!S.mouse || !ptr.classList.contains('show')) return;
      const t = under(S.mouse.x, S.mouse.y);
      if (t && t !== host && !host.contains(t) && getComputedStyle(t).cursor !== 'none') ptr.classList.remove('show');
    });
    clearTimeout(restCheck);
    // Safari redraws its own pointer only on the next move: a drawn pin the motion hid comes back with that move, not at rest
    // beside Safari's arrow (Leo, 12 Dec: "sometimes on zoom in out i see pin cursor and mac cursor").
    restCheck = window.setTimeout(() => (!S.stickyCursor || ptr.classList.contains('show')) && recheck(), 180);
  };
  // Safari draws the system pointer again only once the mouse moves: a switch with a still mouse (the pin to the arrow,
  // ⌥) left no pointer at all (Leo, 26 Nov). There the drawn one stays until the first move.
  S.stickyCursor = /AppleWebKit/.test(navigator.userAgent) && !/Chrom|Edg/.test(navigator.userAgent);
  S.ptrHold = false;
  // Read once a frame, not on every move: what is under the mouse is a style read (its cursor, its controls' cursors), and
  // on a page that changes all the time (a trade page's live prices) each read restyled it, as many times a frame as the
  // mouse moved (Leo, 30 Nov, pin 39: "when surfing with pin cursor everything lagging muuuch more than with regular").
  let moved = null;
  const onMove = () => {
    const e = moved;
    moved = null;
    if (!e) return;
    const t = e.t;
    // Over the page's own controls the widget's pin pointer steps aside (the page's hand shows): a click there is theirs.
    if (t !== S.ctlTarget) {
      S.ctlTarget = t;
      sayCtl(t);
    }
    place(t instanceof Element ? t : null);
  };
  // A board's pan takes its moves before anything else hears them (board/input.ts eats them): it hands them here first, so
  // the drawn pin goes with the mouse through a drag that pans the board, and hides under the hand (Leo, 9 Dec: "when
  // panning i see pin stuck from cursor": it stayed where the pan started, and came back there once Space was let go).
  const followMouse = (/** @type {PointerEvent} */ e) => {
    if (e.pointerType !== 'mouse') return;
    S.ptrHold = false;
    ptr.classList.remove('still');
    document.documentElement.classList.add('lab-drawn');
    S.mouse = { x: e.clientX, y: e.clientY };
    // The pin follows the mouse at once (a write, no read): only what is under it waits for the frame.
    ptr.style.transform = `translate(${e.clientX - 1}px, ${e.clientY - 27}px)`;
    if (!moved) requestAnimationFrame(onMove);
    moved = { clientX: e.clientX, clientY: e.clientY, t: e.composedPath()[0] }; // (a path is empty once the event is over)
  };
  S.followMouse = followMouse;
  addEventListener('pointermove', followMouse, { capture: true, passive: true });
  addEventListener('scroll', recheck, { capture: true, passive: true });
  addEventListener('keydown', (e) => !e.repeat && recheck(), true); // Shift, Option, D: what the pointer is (a frame later, once the key's state is set)
  addEventListener('keyup', recheck, true);
  document.documentElement.addEventListener('mouseleave', () => ((S.mouse = null), ptr.classList.remove('show')));
  addEventListener('blur', () => ((S.mouse = null), ptr.classList.remove('show')));
  // No pictures: where the drawn pin can't show (an open dialog or full screen draws above it, or before the mouse first
  // moves) the system pointer is a plain crosshair for comments.
  S.cursorKey = '';
  function refreshPinCursor() {
    const ch = (initial(store.get('lab-name')) || '+').replace(/[<>&'"]/g, '');
    if (ch === S.cursorKey) return; // nothing changed: leave the pointers alone
    S.cursorKey = ch;
    ptr.querySelector('.ini').textContent = ch;
    // In a cascade layer, so a page's own pointers (a clickable card) still win over ours.
    // On the hovered elements only (:hover, first in each rule: the long lists after it are only read for those; Chrome's
    // selector stats, 11 Dec: the crosshair rule alone was 47 ms of a pin-mode flip on a 12,600-element page). The browser
    // takes the pointer from the element under it, and lab-ctl flips on
    // <html> each time the mouse crosses a control. Matching every element, each flip restyled the whole page (frames of 25 to 50 ms on
    // a trade page in WebKit, 18 ms with this; Leo, 30 Nov, pin 39: "everything lagging muuuch more").
    const plain = `:not(${INTERACTIVE}, a *, button *, label *, [role="button"] *, [contenteditable], [contenteditable] *, ${OFF}, ${OFF} *, [data-lab-comments])`;
    const top = `dialog, dialog *, [popover], [popover] *, :fullscreen, :fullscreen *`;
    pinCursorStyle.textContent =
      `@layer lab-pointer { html:has([data-lab-pinning]):not(.lab-shift-cur, .lab-ctl, .lab-use), html:has([data-lab-pinning]):not(.lab-shift-cur, .lab-ctl, .lab-use) body, html:has([data-lab-pinning]):not(.lab-shift-cur, .lab-ctl, .lab-use) body *:hover${plain} { cursor: crosshair; } ` +
      // With the drawn pointer the system one hides over plain parts of the page (not in the top layer, which is above it).
      // html too: under a page shorter than the window there is no body, and the plain arrow showed (Leo, 23 Nov).
      `html.lab-drawn:has([data-lab-pinning]):not(.lab-shift-cur, .lab-ctl, .lab-use):not(.lab-dragging), html.lab-drawn:has([data-lab-pinning]):not(.lab-shift-cur, .lab-ctl, .lab-use):not(.lab-dragging) body, html.lab-drawn:has([data-lab-pinning]):not(.lab-shift-cur, .lab-ctl, .lab-use):not(.lab-dragging) body *:hover${plain}:not(${top}) { cursor: none; } ` +
      // Holding Shift (drag to quote words): the drawn I-beam with a low ink band at its foot (C3, Leo 18 Nov; text where a cursor image isn't drawn) over the page's content, back to the pin when it's let go.
      `html:has([data-lab-pinning]).lab-shift-cur:not(.lab-dragging) body *:hover${plain}:not(img, svg, video, canvas) { cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24'%3E%3Crect x='5' y='15.5' width='14' height='5' rx='1.5' fill='%23f0b70a' fill-opacity='.6'/%3E%3Cpath d='M9 4h6M12 4v16M9 20h6' stroke='white' stroke-width='4' stroke-linecap='round' fill='none'/%3E%3Cpath d='M9 4h6M12 4v16M9 20h6' stroke='%23141414' stroke-width='1.5' stroke-linecap='round' fill='none'/%3E%3C/svg%3E") 12 12, text; } ` +
      // The pointer is inherited, so places that aren't commented on name theirs: editable text a text cursor, a part
      // of labit's own (data-lab-off) the plain arrow (a pin pointer there would promise a comment that won't come).
      `html:has([data-lab-pinning]) body :hover:is([contenteditable], [contenteditable] *) { cursor: text; } html:has([data-lab-pinning]) body :hover:is(${OFF}, ${OFF} *) { cursor: auto; } }` +
      // Holding Option (Alt) pins links and controls too: the drawn pin shows over them (the system pointer hides).
      `:is(html.lab-alt, html:has([data-lab-all][data-lab-pinning])):not(.lab-shift-cur) body, :is(html.lab-alt, html:has([data-lab-all][data-lab-pinning])):not(.lab-shift-cur) body *:hover:not([data-lab-comments], [data-lab-comments] *, ${OFF}, ${OFF} *) { cursor: crosshair !important; }` +
      `:is(html.lab-alt, html:has([data-lab-all][data-lab-pinning])).lab-drawn:not(.lab-shift-cur) body, :is(html.lab-alt, html:has([data-lab-all][data-lab-pinning])).lab-drawn:not(.lab-shift-cur) body *:hover:not([data-lab-comments], [data-lab-comments] *, ${OFF}, ${OFF} *, ${top}) { cursor: none !important; }` +
      // Holding D (drawing), anywhere on the page, links and controls too, even mid-stroke: the system pointer hides and the drawn
      // one is the pen's tip (Leo, 23 Nov: "need cursor for drawing"). The widget's own parts keep theirs.
      `html.lab-pen.lab-drawn, html.lab-pen.lab-drawn body, html.lab-pen.lab-drawn body *:hover:not([data-lab-comments], ${top}) { cursor: none !important; } html.lab-pen [data-lab-comments] { cursor: auto !important; }`;
  }
  // The page's own rules, in one stylesheet.
  pageStyle.textContent =
    // Computers, comments on: a click or drag doesn't select the page's text; hold Shift to select (and quote) words.
    // Fields and editable text stay selectable (user-select reaches the rest from the page's top parts: set on each element
    // too, turning comments on restyled the whole page, 45 ms on a deep one).
    `@media (pointer: fine) { html:has([data-lab-pinning]):not(.lab-shift, .lab-lit) body > :not([data-lab-comments]) { -webkit-user-select: none; user-select: none; } }` +
    // Pictures and videos are never selected by a press in comment mode, even with ⌥ or ⇧ held: Safari painted a clicked
    // video as selected, blue over the frame you were pinning (Leo, 23 Nov: "clicking on 4.1 s selecting it").
    '@media (pointer: fine) { html:has([data-lab-comments]) :is(video, img, canvas, picture) { -webkit-user-select: none; user-select: none; } }' +
    'html.lab-dragging, html.lab-dragging * { user-select: none !important; -webkit-user-select: none !important; cursor: crosshair !important; }' +
    // While a sheet is open, a swipe down is the sheet's, not the browser's pull-to-refresh.
    'html.lab-sheet, html.lab-sheet body { overscroll-behavior-y: none; }' +
    // The agent's ring draws its arc in (lab C2): an arc length that can animate has to be registered on the page itself.
    '@property --lab-arc { syntax: "<percentage>"; inherits: false; initial-value: 66%; }' +
    // The room a phone's sheet made below the page's end (see goTo) stays after the sheet closes, so the page doesn't jump
    // up at the end of the slide; it shrinks away as you scroll back up.
    // Registered as not inherited: set on <html> as plain custom property, every element of the page inherited it, and each
    // change restyled all of it (22 ms on the labit homepage, iOS 27 simulator, 27 Nov). html's own ::after takes it.
    '@property --lab-room { syntax: "<length>"; inherits: false; initial-value: 0px; }' +
    "html.lab-room::after { --lab-room: inherit; content: ''; display: block; height: var(--lab-room); }" +
    // While a phone's sheet moves the page (scrolled, then held where it was by --lab-shift), the browser must not move it
    // too: Safari's scroll anchoring took the shift for the page's content moving and scrolled as much again, so a new pin
    // went off screen (Leo's iPhone, 25 Nov, a page with a tall product picture: scrolled 988 for 494).
    'html.lab-sheet, html.lab-moved, html.lab-room { overflow-anchor: none; }' +
    // Phones: and the page behind stays put, even when the part of the sheet you drag on has nothing to scroll.
    // On the one element whose overflow is the screen's: body when the page leaves html's alone (the browser takes body's for
    // the screen, and body is laid out as before), else html. On both, body got an overflow of its own and its first
    // child's top margin stopped collapsing through it: the whole page moved down by that margin (21 px under an h1) each
    // time a sheet opened and back up when it closed (Leo, 21 Nov: the page jumps when the chat opens or closes).
    '@media (pointer: coarse) { html.lab-hold-b body, html.lab-hold-h { overflow: hidden; } }' +
    // Holding a finger on a link pins it (see Phones above): no link preview while comments are on.
    // (Inherited: on body alone, so turning comments on doesn't restyle every element of the page for it.)
    `html:has([data-lab-pinning]) body { -webkit-touch-callout: none; }` +
    // Phones: with comments on, a hold is labit's (a pin), not the start of a text selection: iOS would cancel the touch
    // for its selection, and the lift that lets the box open the keyboard would never come. Only while a finger is down
    // (lab-press): Safari paints the quoted words' green (::highlight) over whole blocks of text that can't be selected,
    // so with the page unselectable all the time an open comment tinted half the page (iOS 27 simulator, 17 Nov).
    // Nor the start of a drag: iOS lifts a held link or image to drag it, which cancels the touch the same way.
    // On a phone there is no Shift, so its text is never selected (Leo, 21 Nov: "text selection only with shift remember";
    // a hold with a sheet open, or on the dimmed page, still selected it): all the time, but for the frames a quote is lit
    // in (lab-lit, as on a computer) and never while a finger is down.
    `@media (pointer: coarse) { html:has([data-lab-pinning]):not(.lab-lit) body > :not([data-lab-comments]), html:has([data-lab-pinning]).lab-press body > :not([data-lab-comments]) { -webkit-user-select: none; user-select: none; } html:has([data-lab-pinning]) body > :not([data-lab-comments]) :is(a, img, [draggable]) { -webkit-user-drag: none; } }`; // (only what is dragged: a link, a picture)
  bindKeys(W);
  // Once the scroll rests, not on each scroll event: each new value restyles the whole page (roomFor), and the room is below
  // the window's bottom while you scroll up, so nothing shows it going a moment later.
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let roomRest;
  addEventListener('scroll', () => {
    if (!document.documentElement.classList.contains('lab-room') || host.hasAttribute('data-sheet')) return;
    clearTimeout(roomRest);
    roomRest = setTimeout(() => !host.hasAttribute('data-sheet') && roomFor(scrollY, true), 150);
  }, { passive: true });

  const start = () => {
    document.head.append(pageStyle, pinCursorStyle);
    refreshPinCursor();
    document.body.append(host);
    keepOn.observe(document.body, { childList: true });
    fit();
    // The page's own selection while commenting, and the quoted words of an open text comment.
    // A soft green, so the quoted words stay readable in the page's own colour, on light and dark pages.
    const paint = 'background-color: rgba(52, 199, 89, .3); color: inherit;';
    pageStyle.textContent += `html:has([data-lab-pinning]) ::selection { ${paint} } ::highlight(lab-quote) { ${paint} }`;
    bindActions(W); // data-lab-action buttons leave a pin the agent acts on
    load();
    scanForFramework();
    if (!S.components) {
      addEventListener('load', scanForFramework, { once: true });
      addEventListener('pointerover', overFramework, { capture: true, passive: true });
    }
  };
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
  // colabit has no live stream: the build leaves it out (globalThis.__LAB_CO__ is its constant). Its boards are a shared
  // board's own page (lib/share.ts): pins go on its frames and move with its camera, as on a lab's board page.
  bindBoardCam(W);
  // A page's sections get a board frame's signals (sections.ts): loaded only where there are sections, after the page is in.
  const sections = () => {
    if (document.querySelector('section, article')) void part('sections').then((m) => m.bindSections(W), () => {});
  };
  if (self === top && !globalThis.__LAB_CO__) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sections, { once: true });
    else sections();
  }
  if (!globalThis.__LAB_CO__) startLive();
  // colabit has no live stream: others' comments come in every 15 s while the page is in view (and when it comes back,
  // as in the lab: visibilitychange, above).
  if (globalThis.__LAB_CO__) setInterval(() => document.hidden || load(), 15000);
  // ⌘K / Control-K from anywhere but a field of the page's own (where it may mean "add a link"): the first press loads
  // labs & pages and opens it once it is there.
  if (LABS) document.addEventListener('keydown', (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || (e.key || '').toLowerCase() !== 'k') return;
    const typing = e.composedPath().some((n) => field(n) && n.getRootNode() !== root);
    if (typing) return;
    e.preventDefault();
    void switcher().then((m) => m && (m.switcherSheet() ? m.closeSwitcher() : m.openSwitcher()));
  });
})();
