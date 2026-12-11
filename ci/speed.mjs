// Speed checks (Leo, 11 Dec: "keep those useful tools in ci"): the four tools that found or proved speed-ups, run on a PR
// and written to the job's summary. Node, Playwright's Chromium and npx only, so labit keeps zero dependencies.
//
//   size      what the page script and the npm package are made of (esbuild's --analyze): which file to trim first
//   server    the lab's CPU for a wait and a pin's round trip with 500 pins and with 4,000. The one gate: 8 times the
//             pins may cost about 8 times the CPU (a straight line), never 64 (a loop inside a loop: on 10 Dec a wait
//             at 4,000 pins cost 1.2 s of CPU). Ratios, not times, so a slow runner doesn't fail it
//   selectors Chrome's selector stats for pin mode turning on and off on a 12,600-element page: the CSS rules that cost
//             the most. A pin-mode rule tried on every element is a warning (on 11 Dec three were 47, 38 and 37 ms of
//             a 46 ms flip; :hover first made the flip 21 ms)
//   lighthouse Lighthouse on a lab page with the widget: score, blocking time, layout shift, the widget's unused bytes
//
// Run: npm run speed   (ONLY=size,server picks parts; SPEED_OUT=<file> also writes the summary there)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmp, rm, spawnLab, stop, up, serverJson, claimPort, sleep } from '../test/harness.mjs';
import { labEnv } from '../test/browser/harness.mjs';

const ROOT = process.cwd();
const ONLY = (process.env.ONLY || 'size,server,selectors,lighthouse').split(',');
const out = [];
const say = (s = '') => { out.push(s); console.log(s); };
let failed = false;
const warn = (s) => { console.log(process.env.GITHUB_ACTIONS ? `::warning title=speed::${s}` : `warning: ${s}`); out.push(`> ⚠️ ${s}`); };
const fail = (s) => { failed = true; console.log(process.env.GITHUB_ACTIONS ? `::error title=speed::${s}` : `error: ${s}`); out.push(`> ❌ ${s}`); };
const kb = (b) => `${(b / 1024).toFixed(1)} KB`;
const playwright = () => {
  try { return createRequire(path.join(ROOT, 'package.json'))('playwright'); } catch {}
  return createRequire(path.join(process.env.NODE_PATH || ROOT, 'x'))('playwright');
};

say('## Speed');

// ---- size ----
if (ONLY.includes('size')) {
  say('\n### What the scripts are made of\n');
  const analyze = (args) => {
    const r = spawnSync('npx', ['-y', 'esbuild@0.25.12', ...args, '--bundle', '--minify', '--analyze', `--outfile=${path.join(tmp('speed-size'), 'o.js')}`], { cwd: ROOT, encoding: 'utf8' });
    return [...r.stderr.matchAll(/├ (\S+)\s+([\d.]+)kb\s+([\d.]+)%/g)].map((m) => [m[1], +m[2], +m[3]]);
  };
  for (const [name, args] of [['page script (src/comments.js, before gzip)', ['src/comments.js', '--format=iife', '--loader:.css=text']], ['lab (local.mjs)', ['local.mjs', '--format=esm', '--platform=node', '--packages=external']]]) {
    const rows = analyze(args);
    say(`**${name}**: ${rows.slice(0, 6).map(([f, k, p]) => `${f} ${k} KB (${p}%)`).join(' · ')}`);
  }
}

// ---- server ----
const cpuMs = (pid) => {
  try {
    const f = fs.readFileSync(`/proc/${pid}/stat`, 'utf8').split(') ')[1].split(' ');
    return (Number(f[11]) + Number(f[12])) * 10; // utime + stime, in 1/100 s
  } catch {
    const [m, s] = execFileSync('ps', ['-o', 'time=', '-p', String(pid)]).toString().trim().split(':');
    return (Number(m) * 60 + Number(s)) * 1000;
  }
};
const request = (B, method, p, body, headers = {}) => new Promise((done) => {
  const d = body ? Buffer.from(JSON.stringify(body)) : null;
  const r = http.request(B + p, { method, headers: { ...(d ? { 'content-type': 'application/json', 'content-length': d.length, origin: B } : {}), ...headers } }, (res) => {
    const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => done({ status: res.statusCode, body: Buffer.concat(c).toString(), headers: res.headers }));
  });
  r.on('error', () => done({ status: 0, body: '', headers: {} }));
  r.end(d);
});
// A page with `n` pins as a busy lab holds them: 4 in 5 open threads, 1 in 5 a reply, a sixth of the threads resolved.
const seedLab = (n) => {
  const dir = tmp('speed-server');
  let body = '';
  for (let s = 1; s <= 12; s++) { body += `<section><h2>Part ${s}</h2>`; for (let p = 1; p <= 8; p++) body += `<p>Part ${s} line ${p}: words to pin.</p>`; body += '</section>'; }
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html><head><title>pins</title></head><body><main>${body}</main></body></html>`);
  const comments = {}; const roots = [];
  const t0 = Date.parse('2026-12-01T00:00:00Z');
  for (let i = 0; i < n; i++) {
    const id = i.toString(16).padStart(12, '0');
    const at = new Date(t0 + i * 1000).toISOString();
    if (i % 5 === 4 && roots.length) comments[id] = { v: 2, id, parent: roots[(i * 7) % roots.length], name: 'claude', text: `Done: reply ${i}`, createdAt: at, session: { name: 'Claude', agent: 'Claude' }, intent: 'done' };
    else {
      const s = (i % 12) + 1, p = (i % 8) + 1;
      comments[id] = { v: 2, id, parent: null, name: 'leo', text: `Pin ${i}: this line reads wrong.`, createdAt: at, ...(i % 6 === 0 ? { resolved: true } : {}), anchor: { selector: `main > section:nth-of-type(${s}) > p:nth-of-type(${p})`, kind: 'element', x: 0.2, y: 0.5, element: '<p>', text: `Part ${s} line ${p}: words to pin.` } };
      roots.push(id);
    }
  }
  fs.mkdirSync(path.join(dir, '.lab/comments'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.lab/comments/index.json'), JSON.stringify({ v: 2, page: '/index', comments }));
  return dir;
};
const serverRun = async (n) => {
  const dir = seedLab(n);
  const port = claimPort(14600 + (n % 97), 40);
  const B = `http://127.0.0.1:${port}`;
  const lab = spawnLab(dir, port, { env: labEnv(), stdio: 'ignore' });
  try {
    await up(`${B}/_lab/labs`, { tries: 300 });
    const srv = serverJson(dir);
    const admin = { 'x-lab-admin': srv.token };
    const agent = { 'x-lab-admin': srv.agent, 'x-lab-agent': '1' };
    const as = { ...agent, 'x-lab-session': encodeURIComponent(JSON.stringify({ id: 'speed', name: 'speed' })) };
    const first = await request(B, 'POST', '/_lab/wait', { timeout: 1, pages: ['/index'], ack: true }, as); // takes the open pins
    await request(B, 'POST', '/_lab/ack', { id: first.headers['x-lab-delivery'] || '' }, as);
    await sleep(1500);
    const step = async (times, fn) => {
      await sleep(1000);
      const c0 = cpuMs(lab.pid);
      for (let i = 0; i < times; i++) await fn(i);
      await sleep(1000); // the writes a step left for later
      return (cpuMs(lab.pid) - c0) / times;
    };
    const wait = await step(10, () => request(B, 'POST', '/_lab/wait', { timeout: 0.2, pages: ['/index'], ack: true }, as));
    const pin = await step(10, async (i) => {
      const c = await request(B, 'POST', '/_lab/api/comments', { page: '/index', name: 'leo', text: `speed ${i}`, anchor: { selector: 'h2', kind: 'element', x: 0.2, y: 0.3 } }, admin);
      const w = await request(B, 'POST', '/_lab/wait', { timeout: 5, pages: ['/index'], ack: true }, as);
      await request(B, 'POST', '/_lab/ack', { id: w.headers['x-lab-delivery'] || '' }, as);
      await request(B, 'POST', '/_lab/api/comments', { page: '/index', parent: JSON.parse(c.body).comment.id, name: 'Claude', text: 'Done: ok' }, as);
    });
    const text = await step(10, () => request(B, 'GET', '/_lab/agent/index', null, agent));
    return { wait, pin, text };
  } finally {
    await stop(lab);
    rm([dir]);
  }
};
if (ONLY.includes('server')) {
  say('\n### The lab with 500 and 4,000 pins (CPU per request)\n');
  const small = await serverRun(500);
  const big = await serverRun(4000);
  say('| | 500 pins | 4,000 pins | × |\n|---|--:|--:|--:|');
  const MAX = 24; // a straight line is 8×; a loop inside a loop 64×
  for (const [k, name] of [['wait', 'a wait with nothing new'], ['pin', 'a pin: posted, handed over, confirmed, answered'], ['text', "a page's agent text"]]) {
    // Under 20 ms at 4,000 pins the clock's 10 ms steps are most of it: no ratio is read from it.
    const x = big[k] / Math.max(small[k], 5);
    say(`| ${name} | ${small[k].toFixed(0)} ms | ${big[k].toFixed(0)} ms | ${big[k] < 20 ? '–' : x.toFixed(1)} |`);
    if (big[k] >= 20 && x > MAX) fail(`${name}: ${x.toFixed(0)}× the CPU for 8× the pins (more than ${MAX}×): something goes over every pin for every pin`);
  }
}

// ---- selectors ----
if (ONLY.includes('selectors')) {
  say('\n### Pin mode on a 12,600-element page (Chrome selector stats)\n');
  const dir = tmp('speed-sel');
  let deep = '';
  for (let i = 0; i < 630; i++) { let s = `<p>row ${i} some words here</p>`; for (let d = 0; d < 20; d++) s = `<div class="d${d}">${s}</div>`; deep += s; }
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html><head><title>deep</title></head><body><h1>Deep</h1>${deep}</body></html>`);
  const port = claimPort(14700, 40);
  const lab = spawnLab(dir, port, { env: labEnv(), stdio: 'ignore' });
  const { chromium } = playwright();
  const b = await chromium.launch();
  const trace = path.join(dir, 'trace.json');
  try {
    await up(`http://127.0.0.1:${port}/`, { tries: 300 });
    const p = await b.newPage();
    await p.goto(`http://127.0.0.1:${port}/`);
    await p.waitForFunction(() => document.querySelector('[data-lab-comments]'));
    await p.waitForTimeout(800);
    const elements = await p.evaluate(() => document.querySelectorAll('*').length);
    await b.startTracing(p, { path: trace, categories: ['devtools.timeline', 'disabled-by-default-blink.debug'] });
    await p.evaluate(() => { const host = document.querySelector('[data-lab-comments]'); for (let i = 0; i < 6; i++) { host.toggleAttribute('data-lab-pinning'); void document.body.offsetHeight; } });
    await b.stopTracing();
    const ev = JSON.parse(fs.readFileSync(trace, 'utf8')).traceEvents;
    const by = new Map();
    for (const e of ev) if (e.name === 'SelectorStats') for (const s of e.args?.selector_stats?.selector_timings || []) {
      const o = by.get(s.selector) || { us: 0, tries: 0 };
      o.us += s['elapsed (us)'] || 0; o.tries += s.match_attempts || 0; by.set(s.selector, o);
    }
    const rows = [...by].sort((x, y) => y[1].us - x[1].us);
    const total = rows.reduce((a, [, o]) => a + o.us, 0) / 1000;
    say(`6 flips, ${elements.toLocaleString('en')} elements: ${total.toFixed(0)} ms matching selectors in all.\n`);
    say('| rule | ms | tried |\n|---|--:|--:|');
    for (const [sel, o] of rows.slice(0, 6)) say(`| \`${sel.replace(/\|/g, '\\|').slice(0, 110)}\` | ${(o.us / 1000).toFixed(1)} | ${o.tries.toLocaleString('en')} |`);
    // A pin-mode rule read on every element each flip, not only the hovered ones: its long list after `body` is the cost.
    for (const [sel, o] of rows) if (/data-lab-pinning/.test(sel) && !/::selection/.test(sel) && o.tries >= elements * 6 && o.us / 1000 > total * 0.15)
      warn(`pin mode rule tried on every element (${(o.us / 1000).toFixed(0)} ms of ${total.toFixed(0)}): ${sel.slice(0, 120)}. Put :hover first, or match body's children only`);
  } finally {
    await b.close();
    await stop(lab);
    rm([dir]);
  }
}

// ---- lighthouse ----
if (ONLY.includes('lighthouse')) {
  say('\n### Lighthouse on a lab page\n');
  const dir = tmp('speed-lh');
  let body = '';
  for (let s = 1; s <= 6; s++) body += `<section><h2>Part ${s}</h2><p>${'Words on a page to read. '.repeat(20)}</p></section>`;
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>page</title></head><body><main><h1>A page</h1>${body}</main></body></html>`);
  const port = claimPort(14800, 40);
  const lab = spawnLab(dir, port, { env: labEnv(), stdio: 'ignore' });
  const json = path.join(dir, 'lh.json');
  try {
    await up(`http://127.0.0.1:${port}/`, { tries: 300 });
    const chrome = playwright().chromium.executablePath();
    execFileSync('npx', ['-y', 'lighthouse@12.8.2', `http://127.0.0.1:${port}/`, '--quiet', '--chrome-flags=--headless=new --no-sandbox', '--only-categories=performance', '--preset=desktop', '--output=json', `--output-path=${json}`], { env: { ...process.env, CHROME_PATH: chrome }, stdio: 'ignore', timeout: 240_000 });
    const r = JSON.parse(fs.readFileSync(json, 'utf8')); const a = r.audits;
    const widget = (a['unused-javascript']?.details?.items || []).find((i) => /\/_lab\/comments\.js/.test(i.url));
    say(`Score ${Math.round(r.categories.performance.score * 100)} · first paint ${a['first-contentful-paint'].displayValue} · largest paint ${a['largest-contentful-paint'].displayValue} · blocking ${a['total-blocking-time'].displayValue} · layout shift ${a['cumulative-layout-shift'].displayValue} · all bytes ${a['total-byte-weight'].displayValue.replace(/^Total size was /, '')}`);
    if (widget) say(`\nThe widget's script: ${kb(widget.totalBytes)} sent, ${kb(widget.wastedBytes)} of it not run at load.`);
    if (a['total-blocking-time'].numericValue > 50) warn(`the widget blocks the page for ${a['total-blocking-time'].displayValue} at load`);
    if (a['cumulative-layout-shift'].numericValue > 0.01) warn(`the page moves at load with the widget (layout shift ${a['cumulative-layout-shift'].displayValue})`);
  } finally {
    await stop(lab);
    rm([dir]);
  }
}

const md = out.join('\n') + '\n';
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
if (process.env.SPEED_OUT) fs.writeFileSync(process.env.SPEED_OUT, md);
if (failed) process.exit(1);
