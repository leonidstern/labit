// What a person sees changes only with Leo's yes (Leo, 11 Dec: "all ui changes … must be approved by me, do it in ci
// check as well"). A PR that changes a file the page or the board is drawn from needs his approval: he looks at the
// change (a lab page, before and after) and adds the `ui-approved` label. An agent never adds it.
//
// The yes is for the change he saw: when he adds the label, this records a fingerprint of the PR's UI lines in a
// comment; a later push whose UI lines differ needs a new yes (take the label off and add it again). A rebase that
// leaves them as they were keeps it.
//
//   node ci/ui-approval.mjs <base dir> <pr dir>    (gates.yml, from the base branch's copy: a PR can't loosen it)
//
// env: GITHUB_TOKEN, GITHUB_REPOSITORY, PR (number), ACTION and LABEL (the event's), ACTOR, LABELS (the PR's, JSON).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

export const APPROVER = 'leonidstern';
export const LABEL = 'ui-approved';
// Where what people see comes from: the widget and board code, the lab's own pages and styles, the shared card.
export const isUi = (f) => /^(src|public|co\/public)\/|^co\/cf\/card\.mjs$/.test(f) && !/\.(md|txt)$/.test(f);

const tracked = (root) => execFileSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8' }).split('\n').filter(isUi);
const read = (root, f) => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), 'utf8') : '');

// The UI files that differ, and a fingerprint of the lines the PR adds and removes in them (not where they sit, so a
// rebase onto a newer base keeps it).
export function uiChanges(base, pr) {
  const files = [...new Set([...tracked(base), ...tracked(pr)])].sort().filter((f) => read(base, f) !== read(pr, f));
  const h = crypto.createHash('sha256');
  for (const f of files) {
    const [a, b] = [read(base, f).split('\n'), read(pr, f).split('\n')];
    const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
    const [ca, cb] = [count(a), count(b)];
    const lines = [...new Set([...a, ...b])].map((l) => `${(cb.get(l) ?? 0) - (ca.get(l) ?? 0)} ${l}`).filter((l) => !l.startsWith('0 ')).sort();
    h.update(`${f}\n${lines.join('\n')}\n`);
  }
  return { files, print: h.digest('hex').slice(0, 16) };
}

const api = async (p, init = {}) => {
  const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}${p}`, { ...init, headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', ...init.headers } });
  if (!r.ok) throw new Error(`${p}: ${r.status} ${await r.text()}`);
  return r.json();
};
const MARK = 'UI approved by';

if (import.meta.url === `file://${process.argv[1]}`) {
  const [base, pr] = process.argv.slice(2);
  if (!base || !pr) {
    console.error('usage: node ci/ui-approval.mjs <base dir> <pr dir>');
    process.exit(2);
  }
  const { files, print } = uiChanges(base, pr);
  const say = (s) => console.log(s);
  if (!files.length) {
    say('UI approval: no UI files changed.');
    process.exit(0);
  }
  const list = files.join(', ');
  const labelled = JSON.parse(process.env.LABELS || '[]').includes(LABEL);
  const n = process.env.PR;
  // Leo adding the label now: record what he approved.
  if (process.env.ACTION === 'labeled' && process.env.LABEL === LABEL && process.env.ACTOR === APPROVER) {
    await api(`/issues/${n}/comments`, { method: 'POST', body: JSON.stringify({ body: `${MARK} @${APPROVER} for UI change \`${print}\` (${list}).` }) });
    say(`UI approval: approved by ${APPROVER} for \`${print}\`.`);
    process.exit(0);
  }
  let ok = false;
  if (labelled) {
    const comments = await api(`/issues/${n}/comments?per_page=100`);
    ok = comments.some((c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(`${MARK} @${APPROVER} for UI change \`${print}\``));
  }
  if (ok) say(`UI approval: approved by ${APPROVER} for \`${print}\` (${list}).`);
  else {
    say(`**UI approval: FAIL**: this PR changes what people see (${list}), UI change \`${print}\`. ${labelled ? 'The UI changed since it was approved: Leo takes the `ui-approved` label off and adds it again once he has seen the new version.' : 'Show Leo the change (a lab page, before and after); he adds the `ui-approved` label when he is happy with it.'}`);
    process.exit(1);
  }
}
