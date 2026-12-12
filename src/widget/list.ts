// Part of the comment widget (src/comments.js bundles it). Uses the widget's own parts through W, set once at startup.
import { PROGRESS_MS, RENEWAL } from '../../lib/schema.mjs';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let W: any;
export function bindList(w: unknown) {
  W = w;
}

export function drawList() {
  const all = W.threads();
  W.paintWho?.(); // the pill's words and a phone sheet's line follow the agent's work
  const freshAll = all.filter((c) => !W.isPage(c)).reduce((n, c) => n + W.unread(c).length, 0); // a new message in a done thread counts too
  // The middle shows how many are new (a click goes to the next one). The pills keep their place whatever the counts:
  // with nothing new or done they stay, quiet and disabled, so nothing in the bar moves.
  W.listBtn.hidden = !W.S.on;
  W.listBtn.replaceChildren(W.coarse ? 'new' : W.keyLabel('new', W.KEYS.next), W.el('b', { class: `cnt${freshAll ? '' : ' zero'}` }, String(freshAll))); // phones: no keys
  W.listBtn.setAttribute('aria-label', `next new comment, ${freshAll} new`);
  W.listBtn.setAttribute('aria-keyshortcuts', W.KEYS.next);
  const key = W.KEYS.next.toUpperCase();
  W.listBtn.title = `next new comment: ${key}, or ⌥${key} while typing (⌥⇧${key}: back to the one read before)`;
  W.listBtn.disabled = !freshAll;
  W.listBtn.classList.toggle('quiet', !freshAll);
  const doneCount = all.filter((c) => !W.isPage(c) && (c.resolved || workState(c)[0] === 'done') && !W.unread(c).length).length;
  const boards = W.S.pageBoards?.length || 0; // this page's boards (boardcam.ts): the bar's part while there are any
  W.boardsBtn.hidden = true; // no boards in menus: a page zooms out into its board (⌘−) (mock/page-board-zoom)
  W.boardsBtn.textContent = `boards · ${boards}`;
  W.doneBtn.hidden = !W.S.on;
  W.doneBtn.disabled = !doneCount && !W.S.showDone;
  W.doneBtn.classList.toggle('quiet', W.doneBtn.disabled);
  W.doneBtn.replaceChildren(W.S.showDone ? `hide done · ${doneCount}` : `show done · ${doneCount}`, W.el('kbd', { 'aria-hidden': 'true' }, W.KEYS.done));
  W.doneBtn.setAttribute('aria-keyshortcuts', W.KEYS.done);
  W.placeBar();
  // The browser tab shows how many new messages there are, as "(3) Page title".
  const tabNew = all.reduce((n, c) => n + W.unread(c).length, 0);
  if (!W.tabTitle.base || !document.title.startsWith('(')) W.tabTitle.base = document.title.replace(/^\(\d+\) /, '');
  const want = tabNew ? `(${tabNew}) ${W.tabTitle.base}` : W.tabTitle.base;
  if (document.title !== want) document.title = want;
}

// A thread's last word from a person (its time) and the agent's last answer: read in one go, nothing made (each drawing
// is a thread: 10,000 lists made, filtered and sorted on every drawing of the pins).
const lastWords = (c): [string, any] => {
  let person = '';
  let gap = false; // (a person's message with no time: none, as the sorted list's last said)
  let answer;
  const replies = W.repliesOf(c.id);
  for (let i = -1; i < replies.length; i++) {
    const m = i < 0 ? c : replies[i];
    if (m.session) {
      if (!answer || answer.createdAt.localeCompare(m.createdAt) <= 0) answer = m;
    } else if (m.createdAt === undefined) gap = true;
    else if (String(m.createdAt) > person) person = String(m.createdAt);
  }
  return [gap ? '' : person || '', answer];
};
// A thread's state for the agent: ['now' | 'got' | 'missed' | 'asks' | 'next' | 'done' | null, since when]. now: it said it is on it
// (--on-it) or gave a progress line; got: handed to it, nothing from it yet; asks: it asked a question (--question) and
// waits for the person; missed: handed to a session that never answered; next: sent, not handed yet. "since" is its latest sign.
export const workState = (c) => {
  const [lastPerson, answer] = lastWords(c);
  const answered = answer && answer.createdAt > lastPerson;
  // What the answer is: its intent (labit reply --done / --on-it / --question; the lab reads it from the first words
  // of an answer that doesn't say).
  const said = answered && answer.intent;
  if (c.resolved || said === 'done') return ['done', answered ? answer.createdAt : c.createdAt];
  if (said === 'question') return ['asks', answer.createdAt];
  // A progress line is a sign for PROGRESS_MS, then it lapses: only its time is kept (build() greys it).
  if (said === 'working' || c.progress) return ['now', [said === 'working' && answer.createdAt, (c.progress && (Date.now() - Date.parse(c.progress.at) < PROGRESS_MS || !said)) && c.progress.at].filter(Boolean).sort().at(-1)];
  // Handed over and nothing came back within the lab's two minutes (local.mjs ANSWER_MS): it goes to the next wait.
  if (!answered && c.unanswered && c.unanswered >= lastPerson && !(c.handedAt > c.unanswered)) return ['missed', c.unanswered];
  if (!answered && c.handedAt && c.handedAt >= lastPerson) return ['got', c.handedAt];
  return answered ? [null, ''] : ['next', lastPerson];
};

// Waiting on the person: an open thread whose last word is the agent's, and not a status (on it, done): it built
// something and asks if it's right, proposed something (its own pin), or asked a question. The same rule as a board's
// "needs your reply" (local.mjs boardStatus). It stays until the person answers or resolves it, read or not (Leo, 9 Dec:
// pins where the agent built something or asks should be marked, not searched for every time).
// A thread resolved before that answer came (an older lab kept it shut) counts too.
export const needsReply = (c) => {
  if (W.isPage(c)) return false;
  const [lastPerson, answer] = lastWords(c);
  if (!answer || answer.createdAt <= lastPerson || answer.intent === 'done' || answer.intent === 'working') return false;
  return !c.resolved || Boolean(c.resolvedAt && answer.createdAt > c.resolvedAt);
};

// Where each thread stands with the agent: { s, n, at, line }. s is workState's, but with now → stale when it has shown
// no sign for 5 minutes (a picked-up one too), and the pins handed over while another is being worked on → wait, n their
// place in line (1st, 2nd…). With none being worked on, the oldest picked-up one is "got" and the rest wait behind it.
const STALE_MS = 300000;
// A progress line's words: the agent's own, then what the session is doing now ("editing", from the plugin's hook), so the
// line moves while it works even when the agent says nothing; the verb alone in place of "session activity".
const lineText = (p) => {
  if (!p) return '';
  const words = p.text && p.text !== RENEWAL ? p.text : '';
  return words && p.doing ? `${words} · ${p.doing}` : words || p.doing || p.text || '';
};
function build() {
  const out = new Map();
  const live = [];
  const pend = [];
  for (const c of W.threads()) {
    const [s, at] = workState(c);
    const e = { s, n: 0, at, line: lineText(c.progress), c };
    out.set(c.id, e);
    if (s === 'now') live.push(e);
    else if (s === 'got') pend.push(e);
  }
  pend.sort((a, b) => a.at.localeCompare(b.at) || a.c.createdAt.localeCompare(b.c.createdAt));
  pend.forEach((e, i) => {
    if (live.length || i) Object.assign(e, { s: 'wait', n: i + (live.length ? 1 : 0) });
  });
  // No sign: 5 minutes for a pin picked up, PROGRESS_MS when its only sign is a status line that was not renewed.
  for (const e of [...live, ...pend]) if (e.s !== 'wait' && Date.now() - Date.parse(e.at) > (e.at === e.c.progress?.at ? PROGRESS_MS : STALE_MS)) e.s = 'stale';
  return out;
}
// Kept until the next drawing (or the 10 s tick) sets W.S.line to null: stamps and pins ask for it many times a drawing.
export const lineUp = () => (W.S.line ||= build());
// "just now", "40 s ago", "3 min ago", and the bare "3 min" for "no update for 3 min".
const mins = (at) => {
  const m = Math.floor((Date.now() - Date.parse(at)) / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
};
const age = (at) => {
  const s = (Date.now() - Date.parse(at)) / 1000;
  return s < 10 ? 'just now' : s < 60 ? `${Math.floor(s / 10) * 10} s ago` : `${mins(at)} ago`;
};
export const ord = (n) => n + (['th', 'st', 'nd', 'rd'][((n % 100) - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
// The line for one thread as it stands: its progress and age, or "no update for 6 min · last: …" once it has gone quiet.
export const lineOf = (e) => (e.s === 'stale' ? `no update for ${mins(e.at)}${e.line ? ` · last: ${e.line}` : ''}` : e.line ? `${e.line} · ${age(e.at)}` : '');
// What the pill's box says about the agent's work: the line of the thread it signed most recently (when even that one went
// quiet, "No update for 6 min" and, as last, what it said then), and how many wait.
export function pillLine() {
  const all = [...lineUp().values()];
  const top = all.filter((e) => e.s === 'now' || e.s === 'stale').sort((a, b) => b.at.localeCompare(a.at))[0];
  const stale = top?.s === 'stale';
  return { text: !top ? '' : stale ? `No update for ${mins(top.at)}` : top.line, last: stale && top.line ? `Last: ${top.line}` : '', stale, waiting: all.filter((e) => e.s === 'wait').length };
}

export const stepNew = () => {
  const fresh = W.threads().filter((c) => !W.isPage(c) && W.unread(c).length);
  if (!fresh.length) return;
  // (Another page's, its board closed: after this page's, a page at a time; going to one zooms out to its frame.)
  const pages = [...new Set(fresh.filter((c) => W.elsewhere(c)).map((c) => c.home))].sort();
  const tops = new Map(fresh.map((c) => [c.id, W.elsewhere(c) ? 1e9 * (1 + pages.indexOf(c.home)) + (c.anchor?.docY || 0) : W.position(c.anchor || {}).top])); // read once each, not in the comparator
  const top = (c) => tops.get(c.id) ?? W.position(c.anchor || {}).top;
  fresh.sort((a, b) => top(a) - top(b));
  // The open one was read when it opened, so it's no longer in the list: step on from where it is on the page.
  const open = W.S.openId && W.threads().find((c) => c.id === W.S.openId);
  const here = open ? top(open) : null;
  const after = here == null ? -1 : fresh.findIndex((c) => top(c) > here);
  const at = fresh.findIndex((c) => c.id === W.S.openId);
  const next = at >= 0 ? (at + 1) % fresh.length : after < 0 ? 0 : after;
  W.S.chatOpen = false; // N new from the chat: the chat closes and the new comment opens
  W.goTo(fresh[next], !W.coarse); // the reply box takes the cursor (not on phones: no keyboard popping up)
};

// ⌥⇧W goes back to the thread read before the open one, read or not, in the order they were first read; with none open,
// to the last one read (Leo, 26 Nov: "doesnt open last readed comment"; it went to the unread one above).
const opened: string[] = [];
let last = '';
export const noteOpened = (id: string) => ((last = id), opened.includes(id) || opened.push(id));
export const stepBack = () => {
  const c = W.threads().find((t) => t.id === (W.S.openId ? opened[opened.indexOf(W.S.openId) - 1] : last));
  if (!c) return;
  W.S.chatOpen = false;
  W.goTo(c, !W.coarse);
};

