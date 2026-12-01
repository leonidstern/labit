// A lab started with no terminal (an agent's shell) runs on in its own session: the command that started it ends,
// its process group can go, SIGHUP doesn't stop it, and every stop says when and why in .lab/lab.log.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { LAB, claimPort, tmp, rm, sleep } from './harness.mjs';

const DIR = tmp('detach');
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><meta name="viewport" content="width=device-width"><h1>Hi</h1>');
let labPid = 0;
after(() => {
  try {
    if (labPid) process.kill(labPid, 'SIGKILL');
  } catch {}
  rm([DIR]);
});
const alive = async (port) => {
  try {
    await fetch(`http://localhost:${port}/_lab/pages`, { signal: AbortSignal.timeout(500) });
    return true;
  } catch {
    return false;
  }
};

test('no terminal: the lab detaches, outlives its process group, ignores SIGHUP and logs its stop', async () => {
  const port = String(claimPort(5500, 90));
  // Like an agent's shell: no terminal, its own process group, and a run that isn't a test run.
  const env = { ...process.env, LABIT_EXIT_WITH_PARENT: '', NODE_TEST_CONTEXT: '', PORT: '' };
  const run = spawn(process.execPath, [LAB, '.', '--no-open', '--port', port], { cwd: DIR, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  run.stdout.on('data', (d) => (out += d));
  run.stderr.on('data', (d) => (out += d));
  const code = await new Promise((r) => run.on('exit', r));
  labPid = JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8')).pid;
  assert.equal(code, 0, out);
  assert.match(out, /runs in the background \(pid \d+\)/);
  assert.match(out, new RegExp(`http://localhost:${port}`), 'passes on what the lab says');
  assert.notEqual(labPid, run.pid);
  // The agent's process group goes: the lab is in a session of its own.
  try {
    process.kill(-run.pid, 'SIGHUP');
  } catch {}
  process.kill(labPid, 'SIGHUP');
  await sleep(500);
  assert.ok(await alive(port), 'still running after SIGHUP');
  process.kill(labPid, 'SIGTERM');
  for (let i = 0; i < 30 && (await alive(port)); i++) await sleep(100);
  await sleep(200);
  const log = fs.readFileSync(path.join(DIR, '.lab/lab.log'), 'utf8');
  assert.match(log, /SIGHUP at \S+ with no terminal: this lab keeps running/);
  assert.match(log, /\[lab\] stopped \d{4}-\d\d-\d\dT\S+Z: SIGTERM \(pid \d+/);
  labPid = 0;
});
