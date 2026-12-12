// No stray listeners (Leo, 12 Dec): a wait ends by itself when its lab is stopped (at once, told so), when the lab dies
// without a word (in seconds, not the 2 minutes a lab coming back gets), when the agent that started it is gone, and when
// the person closes the lab's last tab (in seconds; a reload doesn't count).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile, spawn } from 'node:child_process';
import { LAB, site, rm, spawnLab, sleep, up } from './harness.mjs';

const { DIR, PORT, B } = site('wait-stopped', 11300, 40);
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><h1>Hi</h1>');
const start = () => spawnLab(DIR, PORT, { env: { ...process.env, LABIT_IDLE_MS: '0', LAB_BYE_GRACE: '2' }, stdio: 'ignore' });
let lab = start();
const alive = (pid) => {
  try {
    return process.kill(pid, 0), true;
  } catch {
    return false;
  }
};
let tab;
after(() => {
  tab?.destroy();
  lab.kill();
  rm([DIR]);
});

const openTab = () =>
  new Promise((ok, no) => {
    tab?.destroy();
    tab = http.get({ host: '127.0.0.1', port: PORT, path: '/_lab/live?tab=t1', headers: { host: `localhost:${PORT}` } }, (res) => ok(res));
    tab.on('error', no);
  });

const bye = (id) => fetch(`${B}/_lab/bye`, { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ tab: id }) });
const waitCli = () => {
  const t0 = Date.now();
  let done = null;
  let child;
  const p = new Promise((resolve) => (child = execFile(process.execPath, [LAB, 'wait', '--bg', '--timeout', '60'], { cwd: DIR, env: { ...process.env, LABIT_WAIT_BACK_S: '2' } }, (err, stdout) => resolve((done = { out: stdout, ms: Date.now() - t0 })))));
  return { p, done: () => done, c: child };
};

test('a wait begun after the last tab closed listens (an agent may listen before the person opens the page)', async () => {
  await up(B + '/');
  await openTab();
  await bye('t1');
  tab.destroy();
  await sleep(3000); // past the 2 s grace, with no wait open
  const w = waitCli();
  await sleep(4000);
  assert.equal(w.done(), null, 'the wait still listens');
  await openTab(); // (the person opens the page: the next test starts from here)
  w.c?.kill?.();
});

test('a reload (bye, and the tab back at once) keeps the wait; the last tab closed ends it in seconds', async () => {
  await up(B + '/');
  await openTab();
  const w = waitCli();
  await sleep(1000);
  await bye('t1'); // a reload: the page says bye, and is back within a second
  tab.destroy();
  await sleep(300);
  await openTab();
  await sleep(3500); // past the 2 s grace
  assert.equal(w.done(), null, 'the wait still listens after a reload');
  await bye('t1'); // closed
  tab.destroy();
  const closedAt = Date.now();
  const { out } = await w.p;
  assert.match(out, /page was closed/);
  assert.ok(Date.now() - closedAt < 6000, `ended ${Date.now() - closedAt} ms after the tab closed`);
});

test('a wait whose agent is gone (its shell killed) ends within seconds', async () => {
  await up(B + '/');
  await openTab(); // (a page open, so the wait isn't ended for a closed page)
  const sh = spawn('sh', ['-c', `"${process.execPath}" "${LAB}" wait --bg --timeout 60 & echo $!; wait`], { cwd: DIR, stdio: ['ignore', 'pipe', 'ignore'] });
  const pid = Number(await new Promise((ok) => sh.stdout.once('data', (d) => ok(String(d).trim()))));
  await sleep(1500);
  assert.ok(alive(pid), 'the wait listens');
  sh.kill('SIGKILL');
  for (let i = 0; i < 60 && alive(pid); i++) await sleep(100);
  assert.ok(!alive(pid), 'the wait ended once its agent was gone');
});

test('stopping the lab ends a wait on it once no lab is back in its place, and says why', async () => {
  await up(B + '/');
  await openTab();
  const t0 = Date.now();
  const waited = new Promise((resolve) =>
    execFile(process.execPath, [LAB, 'wait', '--bg', '--timeout', '60'], { cwd: DIR, env: { ...process.env, LABIT_WAIT_BACK_S: '2' } }, (err, stdout) => resolve({ code: err?.code ?? 0, out: stdout, ms: Date.now() - t0 })),
  );
  await sleep(1500); // (the wait is open on the lab)
  const stoppedAt = Date.now();
  lab.kill('SIGTERM');
  const { code, out, ms } = await waited;
  assert.match(out, /lab was stopped/);
  assert.equal(code, 0);
  assert.ok(Date.now() - stoppedAt < 5000, `ended ${ms} ms after it began, ${Date.now() - stoppedAt} ms after the stop`);
});

test('a lab killed without a word ends a wait on it in seconds', async () => {
  if (lab.exitCode === null && !lab.signalCode) await new Promise((r) => lab.once('exit', r)); // (the test before stopped it)
  lab = start();
  await up(B + '/');
  await openTab();
  const t0 = Date.now();
  const waited = new Promise((resolve) => execFile(process.execPath, [LAB, 'wait', '--bg', '--timeout', '60'], { cwd: DIR, env: { ...process.env, LABIT_WAIT_BACK_S: '2' } }, (err, stdout, stderr) => resolve({ out: stdout + stderr })));
  await sleep(1500);
  const killedAt = Date.now();
  lab.kill('SIGKILL');
  const { out } = await waited;
  assert.match(out, /isn't running/);
  assert.ok(Date.now() - killedAt < 9000, `ended ${Date.now() - killedAt} ms after the kill (began ${killedAt - t0} ms in)`);
});
