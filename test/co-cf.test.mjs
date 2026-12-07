// The hosted colabit on Cloudflare (co/cf): its store keeps colabit's Redis commands in Durable Objects, its
// project addresses are named as in the OOZE lab, and its sign-in cookie can't be forged or moved to another address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { durableRedis, home, runCommands } from '../co/cf/store.mjs';
import { filesFor, okFile, projectPath, typeOf, under } from '../co/cf/hosts.mjs';
import { sign, unsign } from '../co/cf/auth.mjs';
import { GET, POST, useRedis } from '../co/api/comments.mjs';

// A Durable Object's storage, as much of it as the store uses.
const storage = () => {
  const m = new Map();
  return {
    m,
    get: async (k) => m.get(k),
    put: async (k, v) => void m.set(k, structuredClone(v)),
    delete: async (k) => m.delete(k),
    list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => a.localeCompare(b))),
  };
};
// A namespace of objects by name, each answering the store's /run as the Worker's Store class does.
const namespace = () => {
  const objects = new Map();
  return {
    objects,
    idFromName: (n) => n,
    get: (n) => ({
      fetch: async (r) => {
        if (!objects.has(n)) objects.set(n, storage());
        return Response.json(await runCommands(objects.get(n), await r.json()));
      },
    }),
  };
};

test('each key lives with its page, its address or the accounts', () => {
  assert.equal(home('lab:comments:/co/anna/pricing'), 'page:/co/anna/pricing');
  assert.equal(home('lab:nonce:/co/anna/pricing:abcdefgh12'), 'page:/co/anna/pricing');
  assert.equal(home('co:rate:1.2.3.4:493000'), 'rate:1.2.3.4');
  assert.equal(home('acct:anna'), 'accounts');
  assert.equal(home('pages:anna:site'), 'accounts');
  assert.throws(() => home('something:else'));
});

test('the commands colabit sends, kept as Redis keeps them', async () => {
  const s = storage();
  let t = 1000;
  const now = () => t;
  assert.deepEqual(await runCommands(s, [['HSET', 'h', 'a', '1', 'b', '2'], ['HGETALL', 'h']], now), [2, ['a', '1', 'b', '2']]);
  assert.deepEqual(await runCommands(s, [['HDEL', 'h', 'a'], ['HGETALL', 'h'], ['HGETALL', 'none']], now), [1, ['b', '2'], []]);
  assert.deepEqual(await runCommands(s, [['SET', 'n', 'x', 'EX', '900'], ['GET', 'n']], now), ['OK', 'x']);
  t += 901e3;
  assert.deepEqual(await runCommands(s, [['GET', 'n']], now), [null]);
  assert.deepEqual(await runCommands(s, [['INCR', 'c'], ['EXPIRE', 'c', '3600'], ['INCR', 'c'], ['GET', 'c']], now), [1, 1, 2, 2]);
  t += 3601e3;
  assert.deepEqual(await runCommands(s, [['GET', 'c'], ['INCR', 'c']], now), [null, 1]);
});

test("colabit's API runs on it unchanged, one object per page", async () => {
  const ns = namespace();
  useRedis(durableRedis(ns));
  process.env.LAB_COMMENTS_ADMIN_TOKEN = 'owner';
  const pin = { kind: 'element', selector: 'h1', x: 0.5, y: 0.5, docX: 10, docY: 10, width: 1000 };
  const headers = (site, admin) => ({ 'content-type': 'application/json', 'x-co-site': site, 'x-forwarded-for': '9.9.9.9', ...(admin ? { 'x-lab-admin': 'owner' } : {}) });
  const post = (site, body, admin) => POST(new Request('https://x/_lab/co/comments', { method: 'POST', headers: headers(site, admin), body: JSON.stringify(body) }));
  const made = await post('anna', { page: '/', name: 'Bo', text: 'too big', anchor: pin });
  assert.equal(made.status, 201);
  await post('carl', { page: '/', name: 'Bo', text: 'other site', anchor: pin });
  const list = async (site) => (await GET(new Request('https://x/_lab/co/comments?page=%2F', { headers: headers(site) }))).json();
  assert.deepEqual((await list('anna')).comments.map((c) => c.text), ['too big']);
  assert.deepEqual((await list('carl')).comments.map((c) => c.text), ['other site']);
  assert.ok(ns.objects.has('page:/co/anna') && ns.objects.has('page:/co/carl') && ns.objects.has('rate:9.9.9.9'));
  const { comment } = await made.json();
  assert.equal((await post('anna', { page: '/', action: 'resolve', id: comment.id })).status, 403);
  assert.equal((await post('anna', { page: '/', action: 'resolve', id: comment.id }, true)).status, 200);
});

test('project addresses as in the OOZE lab; sites only over https and never the service itself', () => {
  assert.deepEqual(projectPath('/anna/site/0123456789/pricing'), { login: 'anna', project: 'site', secret: '0123456789', prefix: '/anna/site/0123456789', rest: '/pricing' });
  assert.equal(projectPath('/anna/site/0123456789').rest, '/');
  assert.equal(projectPath('/anna/site/012345678/x'), null);
  assert.deepEqual(projectPath('/ab3xy9zq2k7/about'), { short: true, secret: 'ab3xy9zq2k7', prefix: '/ab3xy9zq2k7', rest: '/about' }, 'a new link: its secret alone');
  assert.equal(projectPath('/ab3xy9zq2k/x/0123456789/y').login, 'ab3xy9zq2k', 'a login of 10 is a long link');
  assert.equal(projectPath('/aB3xy9zq2k7/x'), null);
  assert.equal(projectPath('/_lab/site/0123456789/x'), null);
  assert.equal(projectPath('/Anna/site/0123456789/x'), null);
  for (const p of ['index.html', 'a/b.css', 'img/my pic (1).png']) assert.equal(okFile(p), true, p);
  for (const p of ['../x', 'a/../b', '.env', 'a/.git/x', 'a//b', 'a\\b', '/abs', '']) assert.equal(okFile(p), false, p);
  assert.deepEqual(filesFor('/'), ['index.html']);
  assert.deepEqual(filesFor('/about'), ['about.html', 'about/index.html']);
  assert.deepEqual(filesFor('/docs/'), ['docs/index.html']);
  assert.deepEqual(filesFor('/a/b.css'), ['a/b.css']);
  assert.deepEqual(filesFor('/%E0'), []);
  assert.equal(typeOf('a/B.SVG'), 'image/svg+xml');
  assert.equal(typeOf('x.unknown'), 'application/octet-stream');
  assert.equal(under('/assets/a.css', '/anna/site/0123456789'), '/anna/site/0123456789/assets/a.css');
  assert.equal(under('/anna/site/0123456789/x', '/anna/site/0123456789'), '/anna/site/0123456789/x');
  assert.equal(under('//cdn.example.com/a.js', '/anna/site/0123456789'), '//cdn.example.com/a.js');
  assert.equal(under('/_lab/lab.css', '/anna/site/0123456789'), '/_lab/lab.css');
  assert.equal(under('about', '/anna/site/0123456789'), 'about');
});

test("a signed cookie can't be changed, forged or kept past its time", async () => {
  const v = await sign('s', { login: 'anna', host: 'anna.co.vc.cv' }, 60);
  assert.equal((await unsign('s', v)).login, 'anna');
  assert.equal(await unsign('other', v), null);
  const [payload, sig] = v.split('.');
  const changed = Buffer.from(JSON.stringify({ login: 'leonidstern', host: 'anna.co.vc.cv', until: Date.now() + 6e4 })).toString('base64url');
  assert.equal(await unsign('s', `${changed}.${sig}`), null);
  assert.equal(await unsign('s', payload), null);
  assert.equal(await unsign('s', await sign('s', { login: 'anna' }, -1)), null);
});

test('an account changes in one step inside its object: shares, keys let go past the limit, sign-outs', async () => {
  const s = storage();
  const run = async (...ops) => JSON.parse((await runCommands(s, [['ACCT', 'acct:leo', JSON.stringify(ops)]]))[0]);
  await s.put('key:k1', 'leo');
  await run({ op: 'key', hash: 'k1', max: 2 }, { op: 'key', hash: 'k2', max: 2 });
  const { acct, removed } = await run({ op: 'key', hash: 'k3', max: 2 });
  assert.deepEqual(acct.keys, ['k2', 'k3']);
  assert.deepEqual(removed, ['k1']);
  assert.equal(await s.get('key:k1'), undefined);
  const first = (await run({ op: 'project', name: 'p', init: { secret: 'aaaaaaaaaa', at: 't0' }, set: { files: 1 } })).acct.projects.p;
  const again = (await run({ op: 'project', name: 'p', init: { secret: 'bbbbbbbbbb', at: 't1' }, set: { files: 2 } })).acct.projects.p;
  assert.deepEqual([first.secret, again.secret, again.at, again.files], ['aaaaaaaaaa', 'aaaaaaaaaa', 't0', 2]);
  assert.equal((await run({ op: 'gid', gid: 7 }, { op: 'gid', gid: 8 })).acct.gid, 7);
  assert.equal((await run({ op: 'signout' }, { op: 'signout' })).acct.sv, 2);
  assert.deepEqual((await run({ op: 'unproject', name: 'p' }, { op: 'nokeys' })).acct, { projects: {}, keys: [], gid: 7, sv: 2 });
});
