// What a wait hands over when the person wrote more than once and not every message was answered: each message of
// theirs after the agent's last word is marked (new, or handed before and still not answered), in a thread's short form
// and when the whole thread goes out again; a chat message comes with the chat before it; a chat message is not one
// job with the pins on the page's file (Leo, 7 Dec: "sometimes its mixed up if chat or comments was not answered on
// last messages").
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { site, tmp, rm, spawnLab, stop, sleep, up, serverJson, agentCall, openTab, H1 } from './harness.mjs';

const { DIR, PORT, B } = site('handoff-context', 9850, 40);
fs.writeFileSync(path.join(DIR, 'index.html'), '<!doctype html><title>Home</title><h1>Home</h1><p id="a">Words here.</p>');
const env = { ...process.env, LABIT_HOME: tmp('home'), LABIT_NO_UPDATE_CHECK: '1', LABIT_IDLE_MS: '0', LAB_SETTLE_MS: '50', LAB_ACK_MS: '20000', LAB_ANSWER_MS: '600000', LAB_REMIND_MS: '600000' };
const lab = spawnLab(DIR, PORT, { env, stdio: 'ignore' });
const call = agentCall(PORT, () => serverJson(DIR).agent);
let tab;
after(async () => {
  tab?.destroy();
  await stop(lab);
  rm([DIR], { maxRetries: 5 });
});
const person = (body) => fetch(B + '/_lab/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: B }, body: JSON.stringify({ page: '/index', name: 'Leo', ...body }) }).then((r) => r.json()).then((j) => j.comment);
const chat = (text) => person({ text, anchor: { kind: 'page', width: 1000, height: 800 } });
const pin = (text) => person({ text, anchor: H1 });
const reply = (parent, text) => person({ parent, text });
const answer = (parent, text, who) => call('/_lab/api/comments', { page: '/index', name: 'Claude', parent, text, intent: 'done' }, who);
const wait = async (who) => {
  const w = await call('/_lab/wait', { timeout: 2, ack: true }, who);
  if (w.delivery) await call('/_lab/ack', { id: w.delivery }, who);
  return w.text;
};
// The line (in either form) that holds a message's words.
// (the message's line in its thread, not the one-line list of what to answer at the top: → page · id …)
const lineOf = (text, words) => text.split('\n').find((l) => l.includes(words) && !l.startsWith('→ ')) || '';

let P;
test('a reply handed before and never answered is marked as not answered when the next one comes', async () => {
  await up(B + '/');
  tab = openTab(PORT);
  await sleep(300);
  P = await pin('make the heading red');
  await wait('s1');
  await answer(P.id, 'Made it red.', 's1');
  await reply(P.id, 'darker please');
  await wait('s1'); // handed, and nothing said back
  await reply(P.id, 'and bigger');
  const t = await wait('s1');
  assert.match(lineOf(t, 'and bigger'), /← new$/);
  assert.match(lineOf(t, 'darker please'), /← not answered yet$/, t);
  assert.doesNotMatch(lineOf(t, 'Made it red.'), /←/);
  assert.doesNotMatch(lineOf(t, 'make the heading red'), /←/, 'the pin itself was answered');
});

test('the whole thread handed to another session marks what is new and what is still owed', async () => {
  await reply(P.id, 'any news?');
  const t = await wait('s2');
  assert.match(t, /^reply: Leo .*any news\?  ← new$/m, t);
  assert.match(lineOf(t, 'darker please'), /← not answered yet$/);
  assert.match(lineOf(t, 'and bigger'), /← not answered yet$/);
  assert.doesNotMatch(lineOf(t, 'Made it red.'), /←/);
});

test('a chat message comes with the chat before it, the unanswered ones marked, and no pins', async () => {
  const c1 = await chat('chat one: change the font');
  await wait('s1');
  await answer(c1.id, 'Changed the font.', 's1');
  await chat('chat two: also the spacing');
  await wait('s1'); // handed, and nothing said back
  await chat('chat three: and the colours too, same as above');
  const t = await wait('s1');
  const before = t.split(/^# Earlier in this chat/m)[1] || '';
  assert.ok(before, `the chat before it comes along:\n${t}`);
  assert.match(lineOf(before, 'chat two'), /← not answered yet$/);
  assert.ok(before.includes('chat one: change the font') && before.includes('Changed the font.'), 'the answered ones as they were');
  assert.doesNotMatch(lineOf(before, 'chat one'), /←/);
  assert.ok(!before.includes('make the heading red'), 'pins are not chat');
});

test('a chat message and a pin reply together: not one job on the file', async () => {
  await chat('chat four: and the footer');
  await reply(P.id, 'the pin again: also bold');
  const t = await wait('s1');
  assert.ok(t.includes('chat four') && t.includes('also bold'), t);
  assert.doesNotMatch(t, /^Same file:/m, 'a chat message is about the page, not one job with the pin');
  assert.match(lineOf(t, 'also bold'), /← new$/);
});

// The chat before is measured, not a fixed count (Leo, 7 Dec: "and context before is measured/weighted?"): every
// message of the person's still not answered comes along whatever its age, then the answered chat newest first up to a
// budget, long words shortened with a marker.
test('an unanswered chat message older than the recent ones still comes along', async () => {
  const old = await chat('old ask: swap the logo');
  await wait('s1'); // handed, never answered
  for (let i = 1; i <= 5; i++) {
    const c = await chat(`answered ${i}: tweak ${i}`);
    await wait('s1');
    await answer(c.id, `Did tweak ${i}.`, 's1');
  }
  await chat('new one: and the header');
  const t = await wait('s1');
  const before = t.split(/^# Earlier in this chat/m)[1] || '';
  assert.match(lineOf(before, 'old ask: swap the logo'), /← not answered yet$/, before);
  assert.ok(before.includes('answered 5: tweak 5') && before.includes('Did tweak 5.'), 'the newest answered ones too');
  assert.ok(old.id && before.indexOf('old ask') < before.indexOf('answered 5'), 'in the order they were said');
});

test('long answered words are shortened with a marker and the chat before stays within its budget', async () => {
  const c = await chat('answered 6: explain the layout');
  await wait('s1');
  await answer(c.id, 'Long answer. ' + 'The layout is a grid of cards. '.repeat(80), 's1');
  await chat('new two: thanks, now the footer');
  const t = await wait('s1');
  const before = t.split(/^# Earlier in this chat/m)[1] || '';
  assert.ok(before.includes('Long answer.'), before);
  assert.match(lineOf(before, 'Long answer.'), /…\(\d+ more\)/, 'shortened, and says so');
  const owed = before.split('\n').filter((l) => l.includes('← not answered yet')).join('\n').length;
  assert.ok(before.length - owed < 2600, `answered context within the budget: ${before.length - owed} characters`);
});
