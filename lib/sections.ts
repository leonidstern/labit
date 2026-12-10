// A page's sections, and the earlier versions of each (Leo, 10 Dec: "what from boards can be on pages as well": a section
// rewritten keeps what it said before, to flip back to in place, as a board's frame keeps its earlier pictures).
//
// A section is a <section> or <article> that holds no other one, named by its id or by its first heading's (the innermost: the part that changed, not the
// whole page around it). When a page's file is saved, each section whose markup changed keeps its markup from before in
// .lab/versions/<page file>.json, five at most each, newest last. Only what the lab saw before the save is kept: a page
// never opened since the lab started has nothing to compare and keeps nothing (nothing is guessed). The page itself is
// never written.
import fs from 'node:fs';
import path from 'node:path';

const MAX = 5; // earlier versions kept per section
const MAX_HTML = 200_000; // a section's markup over this is not kept (a page pasted whole into one)
const ID = /^[A-Za-z][\w:.-]{0,99}$/;

export type Version = { at: string; html: string };
type Kept = { v: 1; sections: Record<string, Version[]> };

/** Each innermost <section id> or <article id> of a page: its id and its inner markup. Plain markup only: a tag in a
 *  comment, a script or a style is not one of them. */
export function sectionsOf(html: string): Map<string, string> {
  const out = new Map<string, string>();
  const clean = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi, (m) => ' '.repeat(m.length)); // (same length: offsets still match html)
  const tag = /<(\/?)(section|article)\b([^>]*)>/gi;
  const open: { id: string; start: number; inner: boolean }[] = [];
  for (let m = tag.exec(clean); m; m = tag.exec(clean)) {
    if (!m[1]) {
      for (const o of open) o.inner = true; // (an outer one holds this one: not innermost)
      const id = /\bid\s*=\s*["']?([^"'\s>]+)/i.exec(m[3])?.[1] || ''; // (or its heading's: below, at its end)
      open.push({ id, start: m.index + m[0].length, inner: false });
    } else {
      const o = open.pop();
      if (!o || o.inner) continue;
      const inner = html.slice(o.start, m.index);
      // No id of its own: the id of the heading it starts with (lab pages put it on the <h2>: SKILL.md), as the widget does.
      const id = o.id || /^\s*(?:<header\b[^>]*>\s*)?<h[1-4]\b[^>]*\bid\s*=\s*["']?([^"'\s>]+)/i.exec(clean.slice(o.start, m.index))?.[1] || '';
      if (ID.test(id) && !out.has(id)) out.set(id, inner);
    }
  }
  return out;
}

const fileOf = (root: string, page: string) => path.join(root, '.lab', 'versions', `${page.replace(/^\/+/, '').replace(/[^\w.-]+/g, '__').slice(0, 180)}.json`);

export function versionsOf(root: string, page: string): Kept['sections'] {
  try {
    const k = JSON.parse(fs.readFileSync(fileOf(root, page), 'utf8')) as Kept;
    return k && k.v === 1 && k.sections && typeof k.sections === 'object' ? k.sections : {};
  } catch {
    return {};
  }
}

/** A page's file saved: each section whose markup changed from `before` keeps its old markup. Returns the ids kept. */
export function keepChanged(root: string, page: string, before: Map<string, string>, after: Map<string, string>, at = new Date().toISOString()): string[] {
  const changed = [...before].filter(([id, html]) => after.has(id) && after.get(id)!.trim() !== html.trim() && html.length <= MAX_HTML).map(([id]) => id);
  if (!changed.length) return [];
  const sections = versionsOf(root, page);
  for (const id of changed) sections[id] = [...(sections[id] || []), { at, html: before.get(id)! }].slice(-MAX);
  const file = fileOf(root, page);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, sections } satisfies Kept));
  fs.renameSync(tmp, file);
  return changed;
}
