// Live reload, timed: from a file saved to the page showing it, in WebKit and Chromium, and what the lab spends on it.
// Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: NODE_PATH=<a node_modules with playwright> node bench/reload.mjs
//   ENGINES=webkit,chromium   N=15 (saves per case)   CPU=1 (the lab's CPU and memory, idle and under saves)   LABEL=after
//
// Each save is split in two: the lab (written → the state message on the live stream, read by this process) and the
// page (that message → the change on screen, seen by a requestAnimationFrame loop in the page). Clocks are one machine's.
// The cases:
//   css        a stylesheet saved: swapped in place
//   html       a plain page's own file saved: patched in place (morph)
//   img        a picture saved: swapped in place
//   js         a page's own script saved: a full reload, until the new script has run
//   js+scroll  the same, scrolled down: is the page back where it was at its first frame (state restore)
//   other      a file the page doesn't use (a README): nothing should happen; timed to the message only
//   board      a board variant saved (.lab/boards/<b>/<v>.html): to the message only (the shot is taken on request)
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { claimPort } from '../test/browser/port.mjs';
import { playwright, tmp, labEnv, startLab, labUp, stopLab, sleep } from '../test/browser/harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium, webkit } = playwright();
const ENGINES = (process.env.ENGINES || 'webkit,chromium').split(',');
const N = Number(process.env.N || 15);
const PORT = claimPort(12560, 30);
const B = `http://localhost:${PORT}`;
const DIR = tmp('labit-reload-');
const w = (f, t) => fs.writeFileSync(path.join(DIR, f), t);
const filler = Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i}: the quick brown fox jumps over the lazy dog, again and again.</p>`).join('\n');
const plain = (n) => `<!doctype html><html><head><meta charset="utf-8"><title>plain</title><link rel="stylesheet" href="s.css"></head><body><h1 id="t">Plain ${n}</h1><img id="pic" src="pic.svg" width="40" height="40">${filler}</body></html>`;
w('plain.html', plain(0));
w('s.css', 'h1{color:rgb(0,0,0)}');
const svg = (n) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="rgb(${n % 255},0,0)"/></svg>`;
w('pic.svg', svg(0));
w('app.html', `<!doctype html><html><head><meta charset="utf-8"><title>app</title><link rel="stylesheet" href="s.css"></head><body><h1>App</h1><div style="height:4000px">${filler}</div><script src="app.js"></script></body></html>`);
const app = (n) => `window.__v=${n};window.__ran=Date.now();`;
w('app.js', app(0));
w('README.md', '# readme\n');
const board = path.join(DIR, '.lab', 'boards', 'b');
fs.mkdirSync(board, { recursive: true });
fs.writeFileSync(path.join(DIR, '.lab', 'boards', 'b.json'), JSON.stringify({ name: 'b', frames: [{ id: 'f1', src: '/_lab/board/b/v1.html', x: 0, y: 0, w: 400, h: 300 }] }));
fs.writeFileSync(path.join(board, 'v1.html'), '<!doctype html><h1>v1 0</h1>');

const lab = startLab(DIR, labEnv({ LABIT_IDLE_MS: '0', LABIT_NO_FOLLOW: '1' }), { port: PORT, stdio: 'ignore' });
await labUp(B);

// The live stream, read here: when each state message comes (Date.now()), and what it says.
const states = [];
(async () => {
  const res = await fetch(B + '/_lab/live?tab=bench');
  const reader = res.body.getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read().catch(() => ({ done: true }));
    if (done) return;
    buf += new TextDecoder().decode(value);
    for (let i; (i = buf.indexOf('\n\n')) >= 0; ) {
      const msg = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const d = /^data: (.*)$/m.exec(msg);
      if (d && !/^event:/m.test(msg)) states.push({ at: Date.now(), v: JSON.parse(d[1]) });
    }
  }
})();
const msgAfter = async (t0, ms = 3000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(2)) {
    const s = states.find((x) => x.at >= t0);
    if (s) return s;
  }
  return null;
};

const stats = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  if (!s.length) return { n: 0 };
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { n: s.length, p50: q(0.5), p90: q(0.9), min: s[0], max: s.at(-1) };
};

// In the page: resolves with Date.now() the first frame `cond` holds.
const until = (page, cond, ms = 5000) =>
  page.evaluate(([src, ms]) => new Promise((done) => {
    const f = new Function(`return (${src})`);
    const end = Date.now() + ms;
    (function tick() {
      let ok = false;
      try { ok = f(); } catch {}
      if (ok) return done(Date.now());
      if (Date.now() > end) return done(null);
      requestAnimationFrame(tick);
    })();
  }), [cond, ms]);

const results = {};
const cpuOf = () => {
  const [cpu, rss] = execSync(`ps -o %cpu=,rss= -p ${lab.pid}`).toString().trim().split(/\s+/).map(Number);
  return { cpu, rssMB: Math.round(rss / 1024) };
};
const cpuTime = () => {
  // cumulative user+sys seconds of the lab process
  const t = execSync(`ps -o time= -p ${lab.pid}`).toString().trim(); // m:ss.cc
  const [m, s] = t.split(':');
  return Number(m) * 60 + Number(s);
};

for (const name of ENGINES) {
  const browser = await { webkit, chromium }[name].launch();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  // the scroll at the first frame after load: a reload that comes back at the top for a moment shows as a jump
  await ctx.addInitScript(() => addEventListener('load', () => requestAnimationFrame(() => (window.__y1 = scrollY))));
  const page = await ctx.newPage();
  const r = (results[name] = {});
  const run = async (key, n, save, cond, { reloads = false, msgOnly = false } = {}) => {
    const lab_ = [], pg = [], total = [];
    for (let i = 1; i <= n; i++) {
      await sleep(250); // quiet between saves (the lab waits for 80 ms of quiet)
      const t0 = Date.now();
      const seen = msgOnly ? null : reloads ? page.waitForFunction(cond(i), null, { timeout: 8000, polling: 'raf' }).then(() => page.evaluate(() => window.__ran)).catch(() => null) : until(page, cond(i));
      if (process.env.DEBUG && reloads) { page.removeAllListeners('request'); page.on('request', (q) => console.log('   ', Date.now() - t0, q.url().replace(B, ''))); }
      save(i);
      const m = await msgAfter(t0);
      const t2 = msgOnly ? null : await seen;
      lab_.push(m ? m.at - t0 : null);
      if (t2 && m) pg.push(t2 - m.at);
      if (t2) total.push(t2 - t0);
    }
    r[key] = { lab: stats(lab_), page: stats(pg), total: stats(total) };
    console.log(name, key.padEnd(10), 'lab', r[key].lab.p50, 'page', r[key].page.p50, 'total p50', r[key].total.p50, 'p90', r[key].total.p90);
  };

  await page.goto(B + '/plain.html');
  await page.waitForFunction(() => document.querySelector('script[data-live]'));
  await sleep(1500);
  // first save on a page loads reload.js: timed alone
  await run('css-first', 1, (i) => w('s.css', `h1{color:rgb(${i},0,0)}`), (i) => `getComputedStyle(document.getElementById('t')).color==='rgb(${i}, 0, 0)'`);
  await run('css', N, (i) => w('s.css', `h1{color:rgb(${i + 1},0,0)}`), (i) => `getComputedStyle(document.getElementById('t')).color==='rgb(${i + 1}, 0, 0)'`);
  await run('html', N, (i) => w('plain.html', plain(i)), (i) => `document.getElementById('t').textContent==='Plain ${i}'`);
  await run('img', N, (i) => w('pic.svg', svg(i)), (i) => `[...document.images].some(m=>m.id==='pic'&&m.complete&&m.src.includes('${''}'))&&performance.getEntriesByType('resource').filter(e=>e.name.includes('pic.svg')).length>=${i + 1}`);
  await run('other', N, (i) => w('README.md', `# readme ${i}\n`), () => 'true', { msgOnly: true });
  await run('board', N, (i) => fs.writeFileSync(path.join(board, 'v1.html'), `<!doctype html><h1>v1 ${i}</h1>`), () => 'true', { msgOnly: true });

  w('app.js', app(0));
  await page.goto(B + '/app.html');
  await page.waitForFunction(() => window.__v === 0 && document.querySelector('script[data-live]'));
  await sleep(1500);
  await run('js', N, (i) => w('app.js', app(i)), (i) => `window.__v===${i}`, { reloads: true });
  // scrolled: until the new page is back at 2000 px
  const base = N;
  const restore = [];
  for (let i = 1; i <= N; i++) {
    await page.evaluate(() => scrollTo(0, 2000));
    await sleep(300);
    const t0 = Date.now();
    w('app.js', app(base + i));
    try {
      await page.waitForFunction((v) => window.__v === v, base + i, { timeout: 8000, polling: 'raf' });
      const ran = await page.evaluate(() => window.__ran);
      const y1 = await page.waitForFunction(() => window.__y1 !== undefined, null, { timeout: 4000 }).then(() => page.evaluate(() => window.__y1));
      restore.push({ ran: ran - t0, atFirstFrame: Math.abs(y1 - 2000) < 2 });
    } catch {}
  }
  r['js+scroll'] = { scriptRan: stats(restore.map((x) => x.ran)), backAtFirstFrame: `${restore.filter((x) => x.atFirstFrame).length}/${restore.length}` };
  console.log(name, 'js+scroll ', 'script ran p50', r['js+scroll'].scriptRan.p50, 'scroll back at the first frame', r['js+scroll'].backAtFirstFrame);

  // what one full reload costs on the wire: the requests from the message to load
  const reqs = [];
  page.on('request', (q) => reqs.push(q.url().replace(B, '')));
  w('app.js', app(999));
  await page.waitForFunction(() => window.__v === 999, null, { timeout: 8000 });
  await sleep(500);
  r.jsRequests = reqs;
  console.log(name, 'requests for one js reload:', reqs.join(' '));
  await browser.close();
}

if (process.env.CPU !== '0') {
  // idle: one page open, nothing saved, 30 s
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(B + '/plain.html');
  await sleep(3000);
  let c0 = cpuTime();
  const idleS = Number(process.env.IDLE_S || 30);
  await sleep(idleS * 1000);
  const idle = { cpuPct: +(((cpuTime() - c0) / idleS) * 100).toFixed(2), ...cpuOf() };
  // under saves: 10 saves a second (css + html alternately) for 10 s
  c0 = cpuTime();
  const t = Date.now();
  let i = 0;
  let peak = 0;
  while (Date.now() - t < 10000) {
    i++;
    if (i % 2) w('s.css', `h1{color:rgb(${i % 255},0,0)}`);
    else w('plain.html', plain(1000 + i));
    if (i % 10 === 0) peak = Math.max(peak, cpuOf().rssMB);
    await sleep(100);
  }
  const busy = { cpuPct: +(((cpuTime() - c0) / ((Date.now() - t) / 1000)) * 100).toFixed(2), ...cpuOf(), peakRssMB: peak, saves: i };
  results.cpu = { idle, busy };
  console.log('lab CPU idle', idle, 'under 10 saves/s', busy);
  await browser.close();
}

await stopLab(lab);
const out = path.join(HERE, 'results', `reload-${process.env.LABEL || 'now'}.json`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), n: N, results }, null, 2));
console.log('wrote', path.relative(process.cwd(), out));
fs.rmSync(DIR, { recursive: true, force: true });
process.exit(0);
