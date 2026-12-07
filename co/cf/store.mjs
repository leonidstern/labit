// The hosted colabit's store: the few Redis commands colabit's API sends (co/api/comments.mjs), kept in Cloudflare
// Durable Objects instead of Upstash. One object per page (its comments and nonces) and one per address (its hourly
// count), so a page's writes take turns in one place and nothing is shared between pages; and one for the accounts.

/** Which object a key lives in: lab:comments:<page> and lab:nonce:<page>:<nonce> in the page's, co:rate:<ip>:<hour> in the address's. */
export function home(key) {
  if (/^(acct|pages|key):/.test(key)) return 'accounts'; // people, their projects, the pages with comments and the computers that share (worker.mjs)
  const rate = /^co:rate:(.+):\d+$/.exec(key);
  if (rate) return `rate:${rate[1]}`;
  const kept = /^kept:([a-f0-9]{24}):/.exec(key);
  if (kept) return `kept:${kept[1]}`; // a visitor's storage on shared pages (worker.mjs STORAGE)
  if (key.startsWith('frames:')) return key; // a shared board's visitors' pictures (worker.mjs)
  if (key.startsWith('lab:comments:')) return `page:${key.slice('lab:comments:'.length)}`;
  const nonce = /^lab:nonce:(.+):[\w-]{8,40}$/.exec(key);
  if (nonce) return `page:${nonce[1]}`;
  throw new Error(`no home for ${key}`);
}

/**
 * The redis(commands) colabit's API calls (useRedis), sending each command to its object and the answers back in order.
 * @param {{ idFromName(n: string): any, get(id: any): { fetch(r: Request): Promise<Response> } }} ns the STORE namespace
 */
export const durableRedis = (ns) => async (commands) => {
  const groups = new Map();
  commands.forEach((c, i) => {
    const h = c[0] === 'PING' ? null : home(c[1]);
    if (!h) return;
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push([i, c]);
  });
  const out = commands.map((c) => (c[0] === 'PING' ? 'PONG' : null));
  await Promise.all(
    [...groups].map(async ([h, list]) => {
      const res = await ns.get(ns.idFromName(h)).fetch(new Request('https://store/run', { method: 'POST', body: JSON.stringify(list.map(([, c]) => c)) }));
      if (!res.ok) throw new Error(`store ${res.status}`);
      const answers = await res.json();
      list.forEach(([i], n) => (out[i] = answers[n]));
    }),
  );
  return out;
};

/**
 * The commands on one object's storage (get/put/delete of string keys, as Durable Objects' storage gives them). A value
 * with an end time (SET … EX, EXPIRE) is kept as { v, until } and read as gone after it.
 * @param {{ get(k: string): Promise<any>, put(k: string, v: any): Promise<void>, delete(k: string): Promise<boolean>, list(o: { prefix: string }): Promise<Map<string, any>> }} storage
 * @param {() => number} [now]
 */
export async function runCommands(storage, commands, now = Date.now) {
  const read = async (k) => {
    const v = await storage.get(k);
    if (v && typeof v === 'object' && 'until' in v) {
      if (v.until <= now()) return (await storage.delete(k), undefined);
      return v.v;
    }
    return v;
  };
  const out = [];
  for (const [cmd, key, ...rest] of commands) {
    if (cmd === 'GET') out.push((await read(key)) ?? null);
    else if (cmd === 'SET') {
      const ex = rest[1] === 'EX' ? Number(rest[2]) : 0;
      await storage.put(key, ex ? { v: rest[0], until: now() + ex * 1000 } : rest[0]);
      out.push('OK');
    } else if (cmd === 'DEL') {
      out.push(Number(await storage.delete(key)));
    } else if (cmd === 'INCR') {
      const was = await storage.get(key);
      const n = (Number(was && typeof was === 'object' ? was.v : was) || 0) + 1;
      await storage.put(key, was && typeof was === 'object' ? { ...was, v: n } : n);
      out.push(n);
    } else if (cmd === 'EXPIRE') {
      const v = await read(key);
      if (v !== undefined) await storage.put(key, { v, until: now() + Number(rest[0]) * 1000 });
      out.push(v === undefined ? 0 : 1);
    } else if (cmd === 'HGETALL') {
      // A hash's fields are keys of their own (<key>\0<field>): one comment per value, far under a value's size cap.
      const at = `${key}\0`;
      out.push([...(await storage.list({ prefix: at }))].flatMap(([k, v]) => [k.slice(at.length), v]));
    } else if (cmd === 'HSET') {
      for (let i = 0; i < rest.length; i += 2) await storage.put(`${key}\0${rest[i]}`, rest[i + 1]);
      out.push(rest.length / 2);
    } else if (cmd === 'HDEL') {
      for (const f of rest) await storage.delete(`${key}\0${f}`);
      out.push(rest.length);
    } else throw new Error(`unknown command ${cmd}`);
  }
  return out;
}
