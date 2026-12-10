// A page's shot waits for what the page itself still waits on, not a fixed time (Leo, 10 Dec: "do it" on hot swap 3):
// a page that adds to itself a moment after it loads (a timer, a fetch) is taken with it; a page that animates forever
// (a timer loop) is not waited on to the end.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { tmp, rm } from './harness.mjs';
import { shooter } from '../lib/shots.ts';

const was = process.env.LABIT_CHROME;
delete process.env.LABIT_CHROME; // (test/setup.mjs turns shots off for every other test)
const probe = shooter({ dir: tmp('shots-probe'), url: () => '', done: () => {}, anchors: () => [] });
const chrome = probe.can;

const tall = `document.body.insertAdjacentHTML('beforeend', '<div style="height:2000px">late</div>')`;
const pages = {
  '/timer': `<!doctype html><title>t</title><h1>Timer</h1><script>setTimeout(() => ${tall}, 200)</script>`,
  '/fetch': `<!doctype html><title>f</title><h1>Fetch</h1><script>fetch('/slow').then((r) => r.text()).then(() => ${tall})</script>`,
  '/loop': `<!doctype html><title>l</title><h1>Loop</h1><script>let n = 0; const go = () => { document.title = String(n++); setTimeout(go, 16); }; go();</script>`,
};
const server = http.createServer((req, res) => {
  if (req.url === '/slow') return void setTimeout(() => res.end('ok'), 400);
  res.writeHead(200, { 'content-type': 'text/html' }).end(pages[req.url] || '');
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;
const dir = tmp('shots-wait');
const s = shooter({ dir, url: (src) => `http://127.0.0.1:${port}${src}`, done: () => {}, anchors: () => [] });
process.env.LABIT_CHROME = was;
after(() => {
  s.close();
  server.close();
  rm([dir]);
});
const shot = async (src) => {
  const a = { src, w: 400, h: 300 };
  const t = Date.now();
  s.get(a);
  await s.idle();
  return { h: s.get(a)?.h || 0, ms: Date.now() - t };
};

test('a page that adds to itself on a timer is taken with it', { skip: !chrome && 'no Chrome here' }, async () => {
  const { h } = await shot('/timer');
  assert.ok(h > 600, `height ${h}`); // (300 without it)
});
test('a page that adds to itself once its fetch is back is taken with it', { skip: !chrome && 'no Chrome here' }, async () => {
  const { h } = await shot('/fetch');
  assert.ok(h > 600, `height ${h}`); // (300 without it)
});
test('a page that animates on a timer loop is not waited on', { skip: !chrome && 'no Chrome here' }, async () => {
  const { ms } = await shot('/loop');
  assert.ok(ms < 1200, `${ms} ms`); // (~0.3 s; the most it waits for a page that never stops is 1.5 s)
});
