// `labit export`: every thread this project's lab keeps (.lab/comments and .lab/archive), one JSON line each: the pin,
// what it was on, every reply, and how it ended. Preference data, as Wu et al. (CHI '26, "Improving User Interface
// Generation Models from Designer Feedback") built from designers' comments and marks: a pin and its outcome is a pair
// to learn from, or a real case for bench/. Only reads; writes nothing unless --out names a file. Leo's pick, 29 Nov ("try 6").
import fs from 'node:fs';
import path from 'node:path';
import { imagesOf, wordsOf } from './schema.mjs';

type C = Record<string, any>;

/** The .lab of this folder or the nearest one above it that labit made (its .gitignore holds "*"). */
export function labOf(from: string): string | null {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    try {
      if (fs.readFileSync(path.join(d, '.lab', '.gitignore'), 'utf8') === '*\n') return path.join(d, '.lab');
    } catch {}
    if (path.dirname(d) === d) return null;
  }
}

// The "no" action's words (lib/actions.ts SEED), or a reply that starts with no: the person turned the answer down.
const NO = /^\s*(no\b|don'?t\b|undo\b|revert\b|put it back\b)/i;
// Thanks and the like after a done are no request for more.
const OK = /^\s*(go ahead: do what is proposed here\.?|ok(ay)?|yes|yep|thanks?( you)?|thx|ty|nice|great|perfect|good|cool|love it|👍|🙏|❤️|✅)[\s.!]*$/iu;

/** How a thread ended, read from what is stored:
 *  accepted: the agent said done and the person said nothing after (or closed it);
 *  rejected: the person said no (or undo, revert) after the agent's done;
 *  redo: the person asked for more after the agent's done;
 *  asked: the agent's last word is a question with nothing picked yet;
 *  open: the agent never said done; closed: closed by the person with no agent answer. */
export function outcomeOf(pin: C, replies: C[]): string {
  const agent = replies.filter((r) => r.session);
  const lastDone = [...agent].reverse().find((r) => r.intent === 'done');
  if (lastDone) {
    const after = replies.filter((r) => !r.session && !r.picked && String(r.createdAt) > String(lastDone.createdAt) && wordsOf(r).trim());
    if (after.some((r) => NO.test(wordsOf(r)))) return 'rejected';
    if (after.some((r) => !OK.test(wordsOf(r)))) return 'redo';
    return 'accepted';
  }
  const last = agent.at(-1);
  if (last?.intent === 'question' && !replies.some((r) => r.picked?.of === last.id)) return 'asked';
  if (pin.resolved && !agent.length) return 'closed';
  return 'open';
}

const ANCHOR = ['kind', 'selector', 'element', 'text', 'section', 'component', 'source', 'act', 'zoneText', 'fits', 'board', 'frame'];

/** One record per thread, oldest first. */
export function exportRecords(lab: string): C[] {
  const out: C[] = [];
  for (const sub of ['archive', 'comments']) {
    const dir = path.join(lab, sub);
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
    } catch {}
    for (const n of names) {
      let file: C;
      try {
        file = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      } catch {
        continue; // a file half written or put aside: the others still count
      }
      if (typeof file.page !== 'string' || !file.comments) continue;
      const all = Object.values(file.comments) as C[];
      for (const pin of all.filter((c) => !c.parent)) {
        const replies = all.filter((c) => c.parent === pin.id).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
        const a = pin.anchor || {};
        const on = Object.fromEntries(ANCHOR.filter((k) => a[k] !== undefined && a[k] !== '').map((k) => [k, a[k]]));
        if (a.quote?.exact) on.quote = a.quote.exact;
        if (a.ink?.mark) on.drawn = a.ink.mark;
        if (a.ink?.marks?.length) on.marks = a.ink.marks;
        out.push({
          page: file.page,
          id: pin.id,
          at: pin.createdAt,
          by: pin.session ? 'agent' : 'person',
          ...(pin.from ? { from: pin.from } : {}),
          text: wordsOf(pin),
          ...(imagesOf(pin).length ? { pictures: imagesOf(pin).length } : {}),
          on,
          replies: replies.map((r) => ({
            by: r.session ? 'agent' : 'person',
            at: r.createdAt,
            ...(r.intent ? { intent: r.intent } : {}),
            text: wordsOf(r),
            ...(r.choices ? { choices: r.choices } : {}),
            ...(r.picked ? { picked: r.picked.n } : {}),
            ...(r.doit ? { doit: true } : {}),
          })),
          outcome: outcomeOf(pin, replies),
          ...(pin.resolved ? { resolvedBy: pin.resolvedBy || 'person' } : {}),
          ...(sub === 'archive' ? { archived: true } : {}),
        });
      }
    }
  }
  return out.sort((x, y) => String(x.at).localeCompare(String(y.at)));
}
