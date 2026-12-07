// How many requests a lab answers, and how fast, with N clients asking at once: a small lab (5 pages, 50 comments) and a
// big one (40 pages, 6,400 comments spread over them), each seeded through the comments API as the widget and the agent
// fill one. Node only, no browser. Not part of `npm test` or CI: numbers are only comparable on one quiet machine.
// Run: node bench/labserver.mjs
//   CLIENTS=8 (requests in flight at once)   DURATION=3 (seconds, each endpoint's timed run)   WARM=0.5 (untimed run before it)
//   REPS=3 (timed runs per endpoint, pooled)   LABS=small,big   ONLY=pending,agent (endpoints whose name has one of these)
//   LABEL=after (the results file's suffix)   KEEP=<folder> (the seeded labs copied there)
//
// The endpoints, each run on its own (one at a time, the lab left to settle for a second between runs), every client
// going round the lab's pages in turn:
//   comments          GET /_lab/api/comments?page=/pN: the widget's list, as a page load asks it (the lab keeps the
//                     answer per page until the page's comments change, so this is mostly the kept one)
//   comments, built   the same list with one more query parameter, which the lab never keeps: made anew each time
//   post, reply,      one run: each client posts a comment on a page, a reply to it, then deletes the thread (so the
//   delete            lab holds no more than CLIENTS extra threads at any moment and ends as it was seeded). The three
//                     are timed apart; their requests/s share the run's time, so they add up to the run's rate
//   page              GET /pN: the page's HTML with the widget's tag put in, as this computer's browser gets it
//   pending           GET /_lab/pending with the agent's key: what the plugin's hook asks every few seconds
//   agent             GET /_lab/agent/pN: the page's agent text, made anew for each request
//   wait, ack,        one run: a session per client (as many as there are pages), each on a page of its own: the person
//   answer            pins, the session's wait is handed the pin (POST /_lab/wait), confirms it (/_lab/ack) and answers it
//   errors            POST /_lab/errors: a page's errors as its widget reports them (its agent text put together again)
//   file saved        a page's file written with its words changed, then its agent text asked for (the watcher, live reload)
//   missing           GET of a page that is not there: the lab's 404 and the note it keeps of missing pages
//   labs              GET /_lab/labs: what the lab switcher asks when it opens
//   guest             the wifi lab only (started with --wifi; guests come from this computer's wifi address): an invite,
//                     its link opened (a guest cookie), the guest's page, its list and a pin of its own
// LABS=small,big,wifi: wifi is a small lab started with --wifi, all of the above plus the guests.
// Requests ask for br/gzip as a browser does (bodies are read, not decoded). One keep-alive connection per client.
// The clients are this one node process: on the fastest endpoints it may be them that set the limit, not the lab.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { claimPort } from '../test/browser/port.mjs';
import { tmp, labEnv, startLab, labUp, stopLab, sleep } from '../test/browser/harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENTS = Number(process.env.CLIENTS || 8);
const DURATION = Number(process.env.DURATION || 3);
const WARM = Number(process.env.WARM ?? 0.5);
const REPS = Number(process.env.REPS || 3);
const LABS = (process.env.LABS || 'small,big,wifi').split(',');
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const SIZES = { small: { pages: 5, comments: 50 }, big: { pages: 40, comments: 6400 }, wifi: { pages: 5, comments: 50, wifi: true } };

const PORT = claimPort(12470, 30);
const B = `http://localhost:${PORT}`;
// This computer's wifi address: guests in the wifi lab come from it (not from localhost, which is never a guest).
const LAN = Object.values(os.networkInterfaces()).flat().find((a) => a && a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address))?.address;
const agent = new http.Agent({ keepAlive: true, maxSockets: CLIENTS + 4 });

// ---------- the pages and the comments ----------
const words = 'pricing plan team studio billing invoice export import members roles settings profile search filter sort table chart release notes changelog onboarding checkout cart order shipping refund support docs guide api key token webhook'.split(' ');
const line = (n, len) => Array.from({ length: len }, (_, i) => words[(n * 7 + i * 5) % words.length]).join(' ');
const pageHtml = (n) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Page ${n}</title><style>
body{margin:0;font:16px/1.55 system-ui,sans-serif;color:#222}main{max-width:860px;margin:0 auto;padding:32px}h1{font-size:36px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.card{border:1px solid #ddd;border-radius:12px;padding:16px}
table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #eee;padding:6px 8px;text-align:left}pre{background:#f5f5f5;padding:12px;border-radius:8px}</style></head>
<body><header><nav><a href="/p0">Home</a> <a href="/p1">Docs</a> <a href="/p2">Pricing</a></nav></header><main><h1>Page ${n}</h1>
${Array.from({ length: 6 }, (_, s) => `<section id="s${s}"><h2>Part ${s}: ${line(n + s, 3)}</h2>
${Array.from({ length: 5 }, (_, i) => `<p>${line(n * 31 + s * 7 + i, 30)}.</p>`).join('\n')}
<div class="grid">${[0, 1, 2].map((i) => `<div class="card"><h3>${line(n + s + i, 2)}</h3><p>${line(n + i, 12)}</p><button>Choose</button></div>`).join('')}</div>
<table><tr><th>Name</th><th>Plan</th><th>Seats</th></tr>${[0, 1, 2, 3].map((r) => `<tr><td>${line(r + s, 2)}</td><td>${line(r, 1)}</td><td>${(r + 1) * (s + 2)}</td></tr>`).join('')}</table>
<pre><code>const ${line(s, 1)} = await fetch('/api/${line(n, 1)}');\nif (!res.ok) throw new Error('${line(s + n, 4)}');</code></pre></section>`).join('\n')}
</main><footer><p>Footer ${n}</p></footer></body></html>`;

// An anchor of the size and shape the widget saves for a plain click on a paragraph (src/widget/anchoring.ts anchorAt):
// its path, its words, its element, where it sat, and the looks, rules and box strings that make up most of its bytes.
const anchorFor = (page, i) => {
  const s = i % 6, p = 1 + (i % 5);
  const text = line(page * 31 + s * 7 + p, 30);
  return {
    selector: `main > section:nth-of-type(${s + 1}) > p:nth-of-type(${p})`,
    x: ((i * 37) % 100) / 100, y: ((i * 53) % 100) / 100, docX: 0.4, docY: 300 + s * 900 + p * 60, width: 1440, height: 900, dpr: 2,
    element: '<p>', eh: 75, kind: 'element', text: text.slice(0, 80), section: `Part ${s}: ${line(page + s, 3)}`, block: `#s${s}`,
    looks: 'font 16px/24.8px system-ui 400, colour rgb(34, 34, 34) on rgb(255, 255, 255), margin 16px 0px',
    rules: 'body { font: 16px/1.55 system-ui, sans-serif; color: #222 } main { max-width: 860px; margin: 0 auto; padding: 32px }',
    box: `796×75 at ${32},${300 + s * 900 + p * 60}`,
    word: { exact: words[(i * 3) % words.length], prefix: line(i, 3), suffix: line(i + 1, 3) },
    fp: { h: (i * 2654435761 >>> 0).toString(36), t: text.slice(0, 80), u: 1, k: 0, x: '', l: 1, o: [0, 1], b: `${line(i, 6)}\u0001${line(i + 2, 6)}` },
  };
};
const say = (i) => [`The ${line(i, 2)} here reads wrong: should say ${line(i + 3, 3)}.`, `Can this ${line(i, 1)} move under ${line(i + 1, 2)}?`, `Too much space above ${line(i, 2)}; make it match the cards below.`][i % 3];

// ---------- requests ----------
const BROWSER = { 'accept-encoding': 'br, gzip, deflate', 'user-agent': 'labit-bench' };
/** One request on the shared keep-alive agent: its status and how long it took, in ms (the body read whole). */
const ask = (method, url, { headers = {}, body, base = B } = {}) =>
  new Promise((done) => {
    const t0 = process.hrtime.bigint();
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(`${base}${url}`, { method, agent, headers: { ...BROWSER, ...(data ? { 'content-type': 'application/json', 'content-length': data.length, origin: base } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => done({ status: res.statusCode, ms: Number(process.hrtime.bigint() - t0) / 1e6, body: Buffer.concat(chunks), enc: res.headers['content-encoding'] || '', headers: res.headers }));
      res.on('error', () => done({ status: 0, ms: Number(process.hrtime.bigint() - t0) / 1e6, body: Buffer.alloc(0) }));
    });
    req.on('error', () => done({ status: 0, ms: Number(process.hrtime.bigint() - t0) / 1e6, body: Buffer.alloc(0) }));
    if (data) req.write(data);
    req.end();
  });
const json = (r) => {
  try {
    // (bodies come compressed, as a browser asks for them)
    const b = r.enc === 'br' ? zlib.brotliDecompressSync(r.body) : r.enc === 'gzip' ? zlib.gunzipSync(r.body) : r.enc === 'deflate' ? zlib.inflateSync(r.body) : r.body;
    return JSON.parse(b.toString());
  } catch {
    return {};
  }
};

async function seed(keys, size) {
  const admin = { 'x-lab-admin': keys.token };
  const threads = Math.round(size.comments * 0.8); // the rest are replies, on the first threads of each page
  const jobs = [];
  for (let i = 0; i < threads; i++) jobs.push({ page: `/p${i % size.pages}`, i });
  const made = [];
  const pool = async (items, fn) => {
    let next = 0;
    await Promise.all(Array.from({ length: 16 }, async () => {
      while (next < items.length) await fn(items[next++]);
    }));
  };
  await pool(jobs, async ({ page, i }) => {
    const r = await ask('POST', '/_lab/api/comments', { headers: admin, body: { page, name: 'leo', text: say(i), anchor: anchorFor(Number(page.slice(2)), i) } });
    const c = json(r).comment;
    if (!c) throw new Error(`seed ${page} #${i}: ${r.status} ${r.body.toString().slice(0, 200)}`);
    made.push({ page, id: c.id });
  });
  const replies = made.slice(0, size.comments - threads).map((t, i) => ({ ...t, i }));
  await pool(replies, async ({ page, id, i }) => {
    const agentSays = i % 2 === 0;
    const r = await ask('POST', '/_lab/api/comments', { headers: agentSays ? { 'x-lab-admin': keys.agent, 'x-lab-agent': '1' } : admin, body: { page, parent: id, name: agentSays ? 'claude' : 'leo', text: agentSays ? `Done: ${say(i + 1)}` : 'Still off by a few px.' } });
    if (!json(r).comment) throw new Error(`seed reply ${page}: ${r.status} ${r.body.toString().slice(0, 200)}`);
  });
  await sleep(1500); // the lab writes its files in the background: settled before anything is timed
  let total = 0;
  for (let p = 0; p < size.pages; p++) total += (json(await ask('GET', `/_lab/api/comments?page=/p${p}`)).comments || []).length;
  return total;
}

// ---------- one timed run ----------
/** CLIENTS loops of `step(client, n)` for `secs` seconds. step returns [[row, result], …] for the requests it made. */
async function run(secs, step) {
  const rows = new Map();
  const end = performance.now() + secs * 1000;
  const t0 = performance.now();
  await Promise.all(Array.from({ length: CLIENTS }, async (_, k) => {
    for (let n = 0; performance.now() < end; n++)
      for (const [row, r] of await step(k, n)) {
        const x = rows.get(row) || rows.set(row, { ms: [], errors: 0 }).get(row);
        x.ms.push(r.ms);
        if (!(r.status >= 200 && r.status < 300)) x.errors++;
      }
  }));
  return { rows, secs: (performance.now() - t0) / 1000 };
}

// A request whose answer is meant to be this status (a 404, a redirect) is not counted as an error.
const ok = (r, status) => (r.status === status ? { ...r, status: 200 } : { ...r, status: r.status || 0 });
function endpoints(keys, size, DIR) {
  const agentKey = { 'x-lab-admin': keys.agent, 'x-lab-agent': '1' };
  const page = (k, n) => `/p${(k * 7 + n) % size.pages}`;
  const admin = { 'x-lab-admin': keys.token };
  return [
    ['comments', async (k, n) => [['comments', await ask('GET', `/_lab/api/comments?page=${encodeURIComponent(page(k, n))}`)]]],
    ['comments, built', async (k, n) => [['comments, built', await ask('GET', `/_lab/api/comments?page=${encodeURIComponent(page(k, n))}&bench=${k}-${n}`)]]],
    ['post, reply, delete', async (k, n) => {
      const p = page(k, n);
      const a = await ask('POST', '/_lab/api/comments', { headers: admin, body: { page: p, name: 'leo', text: say(n), anchor: anchorFor(Number(p.slice(2)), n) } });
      const id = json(a).comment?.id;
      if (!id) return [['post', a]];
      const b = await ask('POST', '/_lab/api/comments', { headers: admin, body: { page: p, parent: id, name: 'leo', text: 'And the one below it too.' } });
      const c = await ask('POST', '/_lab/api/comments', { headers: admin, body: { page: p, action: 'delete', id } });
      return [['post', a], ['reply', b], ['delete', c]];
    }],
    ['page', async (k, n) => [['page', await ask('GET', page(k, n))]]],
    ['pending', async () => [['pending', await ask('GET', '/_lab/pending', { headers: { 'x-lab-admin': keys.agent, 'x-lab-agent': '1' } })]]],
    ['agent', async (k, n) => [['agent', await ask('GET', `/_lab/agent${page(k, n)}`)]]],
    // A session's round with a pin: the person pins, the session's wait is handed it, confirms it, answers, and the thread
    // goes. Each client is a session of its own on a page of its own (a second wait on the same pages would end the first):
    // only as many clients as there are pages.
    ['wait, ack, answer', async (k, n) => {
      if (k >= size.pages) return (await sleep(50), []);
      const p = `/p${k}`;
      const as = { ...agentKey, 'x-lab-session': encodeURIComponent(JSON.stringify({ id: `bench-${k}`, name: `bench ${k}` })) };
      const a = await ask('POST', '/_lab/api/comments', { headers: admin, body: { page: p, name: 'leo', text: say(n), anchor: anchorFor(k, n) } });
      const id = json(a).comment?.id;
      if (!id) return [['post', a]];
      const w = await ask('POST', '/_lab/wait', { headers: as, body: { timeout: 2, pages: [p], ack: true } }); // (ack: the wait's hand-off is confirmed, as the CLI's wait does)
      const c = await ask('POST', '/_lab/ack', { headers: as, body: { id: w.headers?.['x-lab-delivery'] || '' } });
      const r = await ask('POST', '/_lab/api/comments', { headers: as, body: { page: p, parent: id, name: 'Claude', text: 'Done: moved it under the cards.' } });
      await ask('POST', '/_lab/api/comments', { headers: admin, body: { page: p, action: 'delete', id } });
      return [['wait', w], ['ack', c], ['answer', r]];
    }],
    // A page's errors as its widget reports them (a new list each time): the page's agent text is put together again.
    ['errors', async (k, n) => [['errors', await ask('POST', '/_lab/errors', { body: { page: page(k, n), tab: `bench-${k}`, list: [`TypeError: cannot read ${words[n % words.length]} of undefined (p${k}.html:${n})`] } })]]],
    // A page's file saved (its words changed, as an editor writes it), then its agent text asked for: the lab's watcher
    // reads the file again, live reload tells the open pages, and the text's file lines are found again.
    ['file saved', async (k, n) => {
      if (k >= size.pages) return (await sleep(50), []);
      fs.writeFileSync(path.join(DIR, `p${k}.html`), pageHtml(k).replace('</main>', `<p>edit ${n}</p></main>`));
      return [['file saved', await ask('GET', `/_lab/agent/p${k}`)]];
    }],
    // A page that is not there (a link to a page not made yet): the 404 the lab answers and the note it keeps of it.
    ['missing', async (k, n) => [['missing', ok(await ask('GET', `/missing-${k}-${n % 50}`), 404)]]],
    // The labs list (the lab switcher asks it when it opens).
    ['labs', async () => [['labs', await ask('GET', '/_lab/labs')]]],
    // Guests on the wifi (the wifi lab only): an invite made, its link opened from this computer's wifi address (redeemed
    // for a guest cookie), then the guest's page, its list (guest text) and a guest's pin, which is deleted again.
    ...(size.wifi && LAN ? [['guest', async (k, n) => {
      const inv = await ask('POST', '/_lab/invite', { headers: agentKey, body: { name: `guest ${k}` } });
      const link = (json(inv).links || []).find((l) => l.includes(LAN));
      if (!link) return [['invite', { ...inv, status: inv.status < 300 ? 599 : inv.status }]];
      const g = `http://${LAN}:${PORT}`;
      const j = await ask('GET', link.slice(g.length), { base: g });
      const cookie = String(j.headers?.['set-cookie'] || '').split(';')[0];
      const as = { cookie };
      const p = page(k, n);
      const pg = await ask('GET', p, { base: g, headers: as });
      const l = await ask('GET', `/_lab/api/comments?page=${encodeURIComponent(p)}`, { base: g, headers: as });
      const c = await ask('POST', '/_lab/api/comments', { base: g, headers: as, body: { page: p, name: `guest ${k}`, text: say(n), anchor: anchorFor(Number(p.slice(2)), n) } });
      const id = json(c).comment?.id;
      if (id) await ask('POST', '/_lab/api/comments', { headers: admin, body: { page: p, action: 'delete', id } });
      return [['invite', inv], ['join', ok(j, 302)], ['guest page', pg], ['guest list', l], ['guest pin', c]];
    }]] : []),
  ].filter(([name]) => !ONLY || ONLY.some((o) => name.includes(o)));
}

// ---------- the labs ----------
const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(q * a.length))];
const f1 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(1));
const f2 = (n) => (n === undefined || Number.isNaN(n) ? '-' : n.toFixed(2));
const out = [];
const notes = [];
for (const name of LABS) {
  const size = SIZES[name];
  if (!size) throw new Error(`no lab ${name}: small or big`);
  const DIR = tmp(`labit-labserver-${name}-`);
  for (let n = 0; n < size.pages; n++) fs.writeFileSync(path.join(DIR, `p${n}.html`), pageHtml(n));
  fs.writeFileSync(path.join(DIR, 'labit.json'), JSON.stringify({ port: PORT }));
  const server = startLab(DIR, labEnv(), { stdio: 'ignore', ...(size.wifi ? { args: ['--wifi'] } : {}) });
  try {
    await labUp(B);
    const keys = JSON.parse(fs.readFileSync(path.join(DIR, '.lab/server.json'), 'utf8'));
    const t0 = performance.now();
    const held = await seed(keys, size);
    // KEEP=<folder>: the seeded lab's pages and comments copied there (<folder>/<lab>), for checking two builds' answers on the same lab
    if (process.env.KEEP) {
      const to = path.join(process.env.KEEP, name);
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(DIR, to, { recursive: true, filter: (f) => !/\.lab\/(?!comments|state\.json)[^/]+$/.test(f) });
    }
    const plain = { headers: { 'accept-encoding': 'identity' } };
    const listKB = (await ask('GET', '/_lab/api/comments?page=/p0', plain)).body.length / 1024;
    const textKB = (await ask('GET', '/_lab/agent/p0', plain)).body.length / 1024;
    notes.push(`${name}: ${size.pages} pages, ${held} comments (${Math.round(size.comments * 0.8)} threads) seeded in ${((performance.now() - t0) / 1000).toFixed(1)} s; a page's list ${listKB.toFixed(0)} KB, its agent text ${textKB.toFixed(0)} KB (uncompressed)`);
    for (const [, step] of endpoints(keys, size, DIR)) {
      if (WARM > 0) await run(WARM, step);
      await sleep(1000);
      const pooled = new Map();
      let secs = 0;
      for (let rep = 0; rep < REPS; rep++) {
        const got = await run(DURATION, step);
        secs += got.secs;
        for (const [row, x] of got.rows) {
          const p = pooled.get(row) || pooled.set(row, { ms: [], errors: 0 }).get(row);
          for (const m of x.ms) p.ms.push(m); // (hundreds of thousands: too many to spread)
          p.errors += x.errors;
        }
        await sleep(1000); // the lab's background writes after a change done before the next run
      }
      for (const [row, x] of pooled) {
        const sorted = [...x.ms].sort((a, b) => a - b);
        const r = { lab: name, row, n: sorted.length, rps: sorted.length / secs, p50: pct(sorted, 0.5), p95: pct(sorted, 0.95), max: sorted.at(-1), errors: x.errors };
        out.push(r);
        console.log(`${name} ${row}: ${r.n} requests, ${f1(r.rps)}/s, p50 ${f2(r.p50)} ms, p95 ${f2(r.p95)} ms${r.errors ? `, ${r.errors} errors` : ''}`);
      }
    }
    let after = 0;
    for (let p = 0; p < size.pages; p++) after += (json(await ask('GET', `/_lab/api/comments?page=/p${p}`)).comments || []).length;
    if (after !== held) notes.push(`${name}: ${after} comments after the runs, ${held} before (writes not all cleaned up)`);
  } finally {
    await stopLab(server);
    fs.rmSync(DIR, { recursive: true, force: true, maxRetries: 5 });
  }
}
agent.destroy();

const cols = [['lab', (r) => r.lab, 5], ['endpoint', (r) => r.row, 16], ['requests', (r) => String(r.n), 8], ['req/s', (r) => f1(r.rps), 8], ['p50 ms', (r) => f2(r.p50), 7], ['p95 ms', (r) => f2(r.p95), 7], ['max ms', (r) => f1(r.max), 7], ['errors', (r) => String(r.errors), 6]];
const table = [cols.map(([h, , w]) => h.padEnd(w)).join('  '), ...out.map((r) => cols.map(([, get, w]) => get(r).padEnd(w)).join('  '))].map((l) => l.trimEnd()).join('\n');
let commit = '';
try {
  commit = execSync('git log -1 --format=%h\\ %s', { cwd: HERE, encoding: 'utf8' }).trim();
  if (execSync('git status --porcelain -- ../local.mjs ../lib', { cwd: HERE, encoding: 'utf8' }).trim()) commit += ' + uncommitted changes in local.mjs or lib';
} catch {}
const date = new Date().toLocaleDateString('sv'); // yyyy-mm-dd, this computer's day
const text = `lab server throughput, ${date}
code: ${commit}
machine: ${os.cpus()[0].model}, ${os.cpus().length} cores, load ${os.loadavg().map((n) => n.toFixed(1)).join(' ')}; node ${process.version}
${CLIENTS} clients at once, ${REPS} runs of ${DURATION} s per endpoint (after ${WARM} s untimed), pooled. Latency is per request, from sending it to its last byte.
post, reply and delete share one run (each client does the three in turn): their req/s add up to the run's.

${table}

${notes.join('\n')}
`;
console.log(`\n${text}`);
fs.mkdirSync(path.join(HERE, 'results'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'results', `labserver-${date}${process.env.LABEL ? `-${process.env.LABEL}` : ''}.txt`), text);
