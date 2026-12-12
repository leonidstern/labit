// A lab that is stopped ends the waits on it at once: the agent is told the lab was stopped and its wait ends (it held
// on 2 minutes for a lab that might come back: stray listeners for labs that were closed, Leo 12 Dec).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { LAB, site, rm, spawnLab, sleep, up } from './harness.mjs';

const { DIR, PORT, B } = site('wait-stopped', 11300, 40);
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><h1>Hi</h1>');
const lab = spawnLab(DIR, PORT, { env: { ...process.env, LABIT_IDLE_MS: '0' }, stdio: 'ignore' });
let tab;
after(() => {
  tab?.destroy();
  lab.kill();
  rm([DIR]);
});

test('stopping the lab ends a wait on it at once, and says why', async () => {
  await up(B + '/');
  // A page open (its live stream), so the wait isn't ended for a closed page.
  await new Promise((ok, no) => {
    tab = http.get({ host: '127.0.0.1', port: PORT, path: '/_lab/live?tab=t1', headers: { host: `localhost:${PORT}` } }, (res) => ok(res));
    tab.on('error', no);
  });
  const t0 = Date.now();
  const waited = new Promise((resolve) =>
    execFile(process.execPath, [LAB, 'wait', '--bg', '--timeout', '60'], { cwd: DIR }, (err, stdout) => resolve({ code: err?.code ?? 0, out: stdout, ms: Date.now() - t0 })),
  );
  await sleep(1500); // (the wait is open on the lab)
  const stoppedAt = Date.now();
  lab.kill('SIGTERM');
  const { code, out, ms } = await waited;
  assert.match(out, /lab was stopped/);
  assert.equal(code, 0);
  assert.ok(Date.now() - stoppedAt < 5000, `ended ${ms} ms after it began, ${Date.now() - stoppedAt} ms after the stop`);
});
