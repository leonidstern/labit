// `labit export`: every thread of a project's lab as JSON lines, with how each ended (lib/export.ts). Pin outcomes as
// preference data (Wu et al., CHI '26); it only reads the store.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { rm, tmp } from './harness.mjs';
import { exportRecords, labOf, outcomeOf } from '../lib/export.ts';

const dirs = [];
after(() => rm(dirs));
const agent = { name: 'Claude' };
const pin = (id, more = {}) => ({ id, name: 'Leo', text: 'tighter', createdAt: `2026-11-29T08:0${id.length % 10}:00.000Z`, resolved: false, anchor: { kind: 'element', selector: '.card', element: '<div class="card">', ink: { mark: 'circled', pts: [] }, fits: '80% overlap · <div class="card">' }, ...more });
const reply = (id, parent, at, more) => ({ id, parent, name: 'Leo', createdAt: `2026-11-29T09:${at}:00.000Z`, ...more });

test('outcomes: accepted, rejected, redo, thanks still accepted, asked, open, closed', () => {
  const done = reply('r1', 'p', '01', { text: 'Done: tighter', session: agent, intent: 'done' });
  assert.equal(outcomeOf({}, [done]), 'accepted');
  assert.equal(outcomeOf({}, [done, reply('r2', 'p', '02', { text: 'No: do not do this; leave it as it was.' })]), 'rejected');
  assert.equal(outcomeOf({}, [done, reply('r2', 'p', '02', { text: 'more space under the title' })]), 'redo');
  assert.equal(outcomeOf({}, [done, reply('r2', 'p', '02', { text: 'thanks!' })]), 'accepted');
  assert.equal(outcomeOf({}, [reply('q', 'p', '01', { text: 'Which?', session: agent, intent: 'question', choices: ['A', 'B'] })]), 'asked');
  assert.equal(outcomeOf({}, [reply('q', 'p', '01', { text: 'Which?', session: agent, intent: 'question', choices: ['A', 'B'] }), reply('k', 'p', '02', { text: 'A', picked: { of: 'q', n: 0 } })]), 'open');
  assert.equal(outcomeOf({}, []), 'open');
  assert.equal(outcomeOf({ resolved: true }, []), 'closed');
});

test('export reads comments and archive, one line per thread, oldest first, and writes only with --out', () => {
  const root = fs.realpathSync(tmp('export-'));
  dirs.push(root);
  const lab = path.join(root, '.lab');
  fs.mkdirSync(path.join(lab, 'comments'), { recursive: true });
  fs.mkdirSync(path.join(lab, 'archive'));
  fs.writeFileSync(path.join(lab, '.gitignore'), '*\n');
  const comments = { a: pin('a'), r1: reply('r1', 'a', '01', { text: 'Done', session: agent, intent: 'done' }), r2: reply('r2', 'a', '02', { text: 'no' }) };
  fs.writeFileSync(path.join(lab, 'comments', 'index.json'), JSON.stringify({ v: 2, page: '/index', comments }));
  fs.writeFileSync(path.join(lab, 'archive', 'index.json'), JSON.stringify({ v: 2, page: '/index', comments: { bb: pin('bb', { resolved: true, resolvedBy: 'agent' }), r3: reply('r3', 'bb', '00', { text: 'Done', session: agent, intent: 'done' }) } }));
  fs.writeFileSync(path.join(lab, 'comments', 'broken.json'), '{');
  fs.mkdirSync(path.join(root, 'sub'));
  assert.equal(labOf(path.join(root, 'sub')), lab, 'found from a folder below');

  const recs = exportRecords(lab);
  assert.deepEqual(recs.map((r) => [r.id, r.outcome, Boolean(r.archived)]), [['a', 'rejected', false], ['bb', 'accepted', true]]);
  assert.equal(recs[0].on.drawn, 'circled');
  assert.equal(recs[0].on.fits, '80% overlap · <div class="card">');
  assert.deepEqual(recs[0].replies.map((r) => r.by), ['agent', 'person']);

  const before = fs.readdirSync(lab, { recursive: true }).sort();
  const out = path.join(root, 'pins.jsonl');
  const said = execFileSync(process.execPath, [path.resolve('local.mjs'), 'export', '--out', out], { cwd: path.join(root, 'sub'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.equal(said, '', 'nothing on stdout with --out');
  assert.equal(fs.readFileSync(out, 'utf8').trim().split('\n').length, 2);
  assert.deepEqual(fs.readdirSync(lab, { recursive: true }).sort(), before, '.lab unchanged');
  const printed = execFileSync(process.execPath, [path.resolve('local.mjs'), 'export'], { cwd: root, encoding: 'utf8' });
  assert.equal(JSON.parse(printed.split('\n')[0]).id, 'a');
});
