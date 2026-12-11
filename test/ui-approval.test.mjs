// The UI approval check (ci/ui-approval.mjs): which files count, and that a yes holds through a rebase but not a change.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isUi, uiChanges } from '../ci/ui-approval.mjs';

test('what counts as UI', () => {
  for (const f of ['src/board/paint.ts', 'src/widget/pins.ts', 'public/_lab/lab.css', 'co/public/index.html', 'co/cf/card.mjs']) assert.ok(isUi(f), f);
  for (const f of ['lib/shots.ts', 'local.mjs', 'ci/metrics.mjs', 'test/browser/boardheat.mjs', 'src/README.md', 'co/cf/worker.mjs']) assert.ok(!isUi(f), f);
});

test('the fingerprint is the UI lines changed: same after a rebase, new after another change', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'uiappr-'));
  const repo = (name, files) => {
    const d = path.join(tmp, name);
    for (const [f, t] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true });
      fs.writeFileSync(path.join(d, f), t);
    }
    execFileSync('git', ['init', '-q'], { cwd: d });
    execFileSync('git', ['add', '-A'], { cwd: d });
    return d;
  };
  try {
    const base = repo('base', { 'src/a.ts': 'one\ntwo\n', 'lib/x.ts': 'x\n' });
    const pr = repo('pr', { 'src/a.ts': 'one\nTWO\n', 'lib/x.ts': 'y\n' });
    const first = uiChanges(base, pr);
    assert.deepEqual(first.files, ['src/a.ts']);
    // the base moved on elsewhere in the file; the PR's own lines are the same
    const base2 = repo('base2', { 'src/a.ts': 'zero\none\ntwo\n', 'lib/x.ts': 'x\n' });
    const pr2 = repo('pr2', { 'src/a.ts': 'zero\none\nTWO\n', 'lib/x.ts': 'y\n' });
    assert.equal(uiChanges(base2, pr2).print, first.print);
    const pr3 = repo('pr3', { 'src/a.ts': 'one\nThree\n', 'lib/x.ts': 'y\n' });
    assert.notEqual(uiChanges(base, pr3).print, first.print);
    assert.deepEqual(uiChanges(base, repo('pr4', { 'src/a.ts': 'one\ntwo\n', 'lib/x.ts': 'z\n' })).files, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
