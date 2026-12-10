// labit for Codex, Cursor, Gemini CLI, Antigravity and opencode (hooks/agent.mjs): the status line of a claimed pin, and the wake for pins nobody
// was handed, against a real lab. Same rules as the Claude Code hook (hooks/wake.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { site, tmp, rm, spawnLab, sleep, up, serverJson, agentCall, pinPost, cli } from './harness.mjs';

const HOOK = fileURLToPath(new URL('../hooks/agent.mjs', import.meta.url));
const { DIR, PORT, B } = site('agent-hooks', 9010, 9);
for (const n of ['index', 'other']) fs.writeFileSync(path.join(DIR, n + '.html'), `<!doctype html><title>${n}</title><h1>${n}</h1>`);
const home = tmp('home');
const scratch = tmp('scratch'); // the hook's state files (TMPDIR)
const env = { ...process.env, LAB_CLOSE_GRACE: '1', LAB_SETTLE_MS: '100', LAB_ACK_MS: '1500', LAB_CLAIM_LIFE_MS: '3000', LABIT_HOME: home, LABIT_NO_UPDATE_CHECK: '1' };
const server = spawnLab(DIR, PORT, { env });
after(() => { server.kill(); rm([DIR, home, scratch]); });
const key = () => serverJson(DIR).agent;
const call = agentCall(PORT, key);
const post = pinPost(B);
const comments = async (page = '/index') => (await (await fetch(`${B}/_lab/api/comments?page=${page}`)).json()).comments;
const pending = async () => (await fetch(B + '/_lab/pending', { headers: { 'x-lab-admin': key(), 'x-lab-agent': '1' } })).json();
// The hook as an agent runs it: the event on stdin, the answer on stdout.
const hook = (mode, event) =>
  new Promise((resolve) => {
    const p = execFile(process.execPath, [HOOK, mode], { env: { ...env, TMPDIR: scratch } }, (_e, out) => resolve(out.trim()));
    p.stdin.end(JSON.stringify(event));
  });
const codex = (sid, extra = {}) => ({ session_id: sid, cwd: DIR, hook_event_name: 'PostToolUse', tool_name: 'Bash', ...extra });
const cursor = (sid, extra = {}) => ({ conversation_id: sid, workspace_roots: [DIR], hook_event_name: 'postToolUse', tool_name: 'Shell', ...extra });
const progressAt = async (id) => (await comments()).find((c) => c.id === id).progress?.at || '';

test('start', async () => { await up(B + '/', { fail: () => assert.fail('no start') }); });

test('progress: only the session that listened last, only a pin it claimed, once a minute, a helper never', async () => {
  const id = (await post('fix the heading')).comment.id;
  const free = (await post('another one')).comment.id;
  const w = await call('/_lab/wait', { timeout: 3, pages: null, ack: true }, 'S1');
  assert.equal(w.status, 200);
  await call('/_lab/ack', { id: w.delivery }, 'S1');
  assert.equal(await progressAt(id), '', 'nothing claimed yet');
  assert.equal(await hook('progress', codex('S1')), '');
  assert.equal(await progressAt(id), '', 'a pin nobody claimed gets no line');
  await call('/_lab/api/comments', { page: '/index', action: 'progress', id, text: 'drawing' }, 'S1');
  const first = await progressAt(id);
  assert.ok(first);
  fs.rmSync(path.join(scratch, 'labit-hook-S1.json'), { force: true }); // the list of claimed pins is kept 15 s: ask again now
  await hook('progress', codex('S2'));
  await hook('progress', codex('S1', { agent_id: 'helper-1' }));
  assert.equal(await progressAt(id), first, "another session's and a helper's tool calls renew nothing");
  await sleep(20);
  await hook('progress', codex('S1'));
  const second = await progressAt(id);
  assert.ok(second > first, 'its own tool call renews the line');
  const line = (await comments()).find((c) => c.id === id).progress.text;
  assert.equal(line, 'drawing', "the agent's own words stay: a renewal moves only the time, and never says the command");
  assert.equal((await comments()).find((c) => c.id === id).progress.doing, 'running a command', 'and the kind of tool, never the command');
  await hook('progress', cursor('S1'));
  assert.equal(await progressAt(id), second, 'within the minute: no second line');
  assert.equal(await progressAt(free), '');
});

test('progress: the hook stops renewing a pin the agent said nothing on for a while, so the page can say no update (#425)', async () => {
  const id = (await post('left behind')).comment.id;
  const w = await call('/_lab/wait', { timeout: 3, pages: null, ack: true }, 'S1');
  await call('/_lab/ack', { id: w.delivery }, 'S1');
  await call('/_lab/api/comments', { page: '/index', action: 'progress', id, text: 'building' }, 'S1');
  assert.ok((await pending()).working.some((p) => p.id === id), 'claimed: listed for renewal');
  await sleep(3200); // LAB_CLAIM_LIFE_MS: nothing from the agent itself since
  assert.ok(!(await pending()).working.some((p) => p.id === id), 'no longer listed: renewals alone do not keep it claimed');
  const before = await progressAt(id);
  fs.rmSync(path.join(scratch, 'labit-hook-S1.json'), { force: true });
  await hook('progress', codex('S1'));
  assert.equal(await progressAt(id), before, 'its tool calls renew nothing now');
  await call('/_lab/api/comments', { page: '/index', action: 'progress', id, text: 'building, step 2' }, 'S1');
  assert.ok((await pending()).working.some((p) => p.id === id), 'a new line of its own claims it again');
});

test('wake: the session that listened last, at most three times per set of pins, no page named; Codex blocks the stop, Cursor follows up', async () => {
  await post('while you were away', '/other');
  assert.equal((await pending()).listening, false);
  assert.equal(await hook('wake', codex('S2', { hook_event_name: 'Stop' })), '', 'another session is not woken');
  const out = JSON.parse(await hook('wake', codex('S1', { hook_event_name: 'Stop' })));
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /^labit: A new pin \(http:\/\/localhost:\d+\) while you weren't listening\. Run `.*wait --timeout 5`/);
  assert.doesNotMatch(out.reason, /\/other/);
  assert.match(JSON.parse(await hook('wake', codex('S1', { hook_event_name: 'Stop' }))).reason, /A new pin/, 'still unhanded at the next stop: once more (#420)');
  assert.match(JSON.parse(await hook('wake', codex('S1', { hook_event_name: 'Stop' }))).reason, /A new pin/, 'three wakes in all, as the Claude Code hook');
  assert.equal(await hook('wake', codex('S1', { hook_event_name: 'Stop' })), '', 'then never again for the same pins');
  await post('and another', '/other');
  const next = JSON.parse(await hook('wake', cursor('S1', { hook_event_name: 'stop', status: 'completed' })));
  assert.match(next.followup_message, /^labit: 2 new pins /);
  assert.equal(next.decision, undefined);
});

test('the session is found from any folder through the lab registry', async () => {
  await post('from elsewhere', '/index');
  const elsewhere = tmp('elsewhere');
  try {
    const out = JSON.parse(await hook('wake', { session_id: 'S1', cwd: elsewhere, hook_event_name: 'Stop' }));
    assert.match(out.reason, /new pin/);
  } finally {
    rm([elsewhere]);
  }
});

// A server.json a killed lab left behind, its pid now some other live process: the registry names no lab on its port,
// so its key goes nowhere (#627, as wake.ts).
test('a left-behind server.json whose port the registry has no lab on is not asked', async () => {
  const asked = [];
  const other = http.createServer((q, r) => (asked.push(q.url), r.end('{}'))).listen(0);
  await new Promise((r) => other.once('listening', r));
  const stale = tmp('stale');
  try {
    fs.mkdirSync(path.join(stale, '.lab'));
    fs.writeFileSync(path.join(stale, '.lab/server.json'), JSON.stringify({ port: other.address().port, pid: process.pid, agent: 'f'.repeat(32) }));
    assert.equal(await hook('wake', { session_id: 'S7', cwd: stale, hook_event_name: 'Stop' }), '');
    assert.equal(await hook('progress', { session_id: 'S7', cwd: stale, hook_event_name: 'PostToolUse' }), '');
    assert.deepEqual(asked, [], 'nothing was sent to whatever answers on that port');
  } finally {
    other.close();
    rm([stale]);
  }
});

test('Cursor: the start hook says the session to the shells, and wait signs with it', async () => {
  assert.deepEqual(JSON.parse(await hook('start', cursor('conv-1', { hook_event_name: 'sessionStart' }))), { env: { LAB_SESSION_ID: 'conv-1' } });
  assert.equal(await hook('start', codex('S1', { hook_event_name: 'SessionStart' })), '', 'Codex has its own id');
  // The Cursor CLI doesn't pass the start hook's env on to shells (seen on 2026.11.22); it sets CURSOR_CONVERSATION_ID.
  const out = await cli(['wait', '--timeout', '1', '--no-open'], { cwd: DIR, env: { ...env, CURSOR_AGENT: '1', CURSOR_CONVERSATION_ID: 'conv-1' } });
  assert.doesNotMatch(out.out, /Error/i);
  assert.equal((await pending()).last, 'conv-1');
});

// #420, on a real Codex (0.166): Codex has no idle event, and a `wait --bg` it left running took a pin while it sat idle,
// printed it to nobody and confirmed it, so the pin read "picked up" and nothing brought it in again.
test("Codex: a background wait doesn't confirm its hand-off, so the pin comes back; the person's next message brings it in", async () => {
  const sid = 'codex-thread-1';
  const codexEnv = { ...env, LAB_AGENT: '', CODEX_THREAD_ID: sid };
  const listening = cli(['wait', '--bg', '--timeout', '4', '--no-open'], { cwd: DIR, env: codexEnv });
  for (let i = 0; i < 40 && !(await pending()).listening; i++) await sleep(50);
  await post('left while codex sat idle', '/other');
  const got = await listening;
  assert.match(got.out, /left while codex sat idle/, 'the background wait took it');
  // Right away too, before it goes back: a Stop just after the background wait took a pin mid-turn must still see it
  // (on the Mac, Stop came 1 s before the take-back and the pin sat until the next message).
  const early = await (await fetch(`${B}/_lab/pending?for=${sid}`, { headers: { 'x-lab-admin': key(), 'x-lab-agent': '1' } })).json();
  assert.equal(early.fresh, 1, 'an unconfirmed hand-off still counts for its session');
  assert.equal((await (await fetch(`${B}/_lab/pending?for=someone-else`, { headers: { 'x-lab-admin': key(), 'x-lab-agent': '1' } })).json()).fresh, 0);
  await sleep(2000); // LAB_ACK_MS is 1.5 s here: unconfirmed, it goes back
  const p = await (await fetch(`${B}/_lab/pending?for=${sid}`, { headers: { 'x-lab-admin': key(), 'x-lab-agent': '1' } })).json();
  assert.equal(p.fresh, 1, 'not left "picked up" and unread');
  const out = JSON.parse(await hook('prompt', codex(sid, { hook_event_name: 'UserPromptSubmit', prompt: 'hi', turn_id: 't1' })));
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(out.hookSpecificOutput.additionalContext, /^labit: A new pin .*wait --timeout 5/);
  assert.equal(await hook('prompt', cursor(sid, { hook_event_name: 'beforeSubmitPrompt' })), '', 'Cursor: no such context');
  // Other agents' background waits still confirm what they printed.
  const claude = cli(['wait', '--bg', '--timeout', '4', '--no-open'], { cwd: DIR, env: { ...env, LAB_AGENT: '', CLAUDE_CODE_SESSION_ID: 'cc-1' } });
  const back = await claude;
  assert.match(back.out, /left while codex sat idle/);
  await sleep(2000);
  assert.equal((await pending()).fresh, 0);
});

// opencode 2 (seen on 2.3.2): the plugin is { id, setup(ctx) }, the shells carry OPENCODE_SESSION_ID, and an idle
// session gets the wake as a new message through ctx.session.prompt.
test('opencode 2: the plugin loads as { id, setup }, and an idle session that listened last is sent its pins', async () => {
  // The plugin runs in this process: it finds the lab by the registry the lab writes (LABIT_HOME, as an agent's shell has it).
  const was = process.env.LABIT_HOME;
  process.env.LABIT_HOME = home;
  after(() => { process.env.LABIT_HOME = was; });
  const plugin = (await import(HOOK + '?opencode')).default;
  assert.equal(plugin.id, 'labit');
  const hooks = {};
  const prompts = [];
  const ctx = {
    location: { directory: DIR },
    tool: { hook: (name, fn) => { hooks['tool.' + name] = fn; return () => {}; } },
    session: { hook: (name, fn) => { hooks['session.' + name] = fn; return () => {}; }, prompt: async (m) => { prompts.push(m); } },
  };
  const off = plugin.setup(ctx);
  assert.equal(typeof hooks['tool.execute.after'], 'function');
  const sid = 'ses_oc1';
  const out = await cli(['wait', '--timeout', '1', '--no-open'], { cwd: DIR, env: { ...env, OPENCODE: '1', OPENCODE_SESSION_ID: sid } });
  assert.doesNotMatch(out.out, /Error/i);
  assert.equal((await pending()).last, sid, 'wait signs with the id opencode puts in its shells');
  await post('left while opencode sat idle', '/index');
  await sleep(300);
  hooks['session.experimental.idle']({ sessionID: sid, background: [{ id: 'job' }] });
  await sleep(500);
  assert.equal(prompts.length, 0, 'a job still running in the background: no wake');
  hooks['session.experimental.idle']({ sessionID: 'ses_other', background: [] });
  hooks['session.experimental.idle']({ sessionID: sid, background: [] });
  for (let i = 0; i < 40 && !prompts.length; i++) await sleep(50);
  assert.equal(prompts.length, 1, 'only the session that listened last');
  assert.equal(prompts[0].sessionID, sid);
  assert.match(prompts[0].text, /^labit: .*new pin/);
  off();
  await call('/_lab/wait', { timeout: 1, pages: null }, sid); // hand it over, so later tests start clean
});

// Gemini CLI (seen on 0.72) and Antigravity: their shells carry no session id, so the before-tool hook puts the session in
// front of each labit command (LAB_SESSION_ID), and their hooks answer in their own shapes.
const gemini = (sid, extra = {}) => ({ session_id: sid, cwd: DIR, hook_event_name: 'AfterTool', tool_name: 'run_shell_command', ...extra });
const agy = (sid, extra = {}) => ({ conversationId: sid, workspacePaths: [DIR], cwd: DIR, hookEventName: 'PostToolUse', ...extra });

test('Gemini CLI and Antigravity: a labit command gets the session in front, and wait signs with it', async () => {
  const g = JSON.parse(await hook('shell', gemini('gem-1', { hook_event_name: 'BeforeTool', tool_input: { command: 'npx @leonidstern/labit@latest wait --bg' } })));
  assert.deepEqual(g, { hookSpecificOutput: { hookEventName: 'BeforeTool', tool_input: { command: 'export LAB_SESSION_ID=gem-1; npx @leonidstern/labit@latest wait --bg' } } });
  assert.equal(await hook('shell', gemini('gem-1', { hook_event_name: 'BeforeTool', tool_input: { command: 'npm test' } })), '', 'other commands stay as they are');
  assert.equal(await hook('shell', gemini('gem-1', { hook_event_name: 'BeforeTool', tool_input: { command: 'LAB_SESSION_ID=x labit wait' } })), '', 'one that says its session already');
  const a = JSON.parse(await hook('shell', agy('agy-1', { hookEventName: 'PreToolUse', toolCall: { id: 't1', name: 'run_command', args: { CommandLine: 'node ~/labit/local.mjs reply c1 --done "ok"', WaitMsBeforeAsync: 500 } } })));
  assert.deepEqual(a, { decision: 'allow', overwrite: { CommandLine: 'export LAB_SESSION_ID=agy-1; node ~/labit/local.mjs reply c1 --done "ok"' } });
  assert.deepEqual(JSON.parse(await hook('shell', agy('agy-1', { hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'ls' } } }))), {}, 'Antigravity always gets an answer');
  assert.equal(await hook('shell', codex('S1', { hook_event_name: 'PreToolUse', tool_input: { command: 'labit wait' } })), '', 'Codex has its own id');
  const out = await cli(['wait', '--timeout', '1', '--no-open'], { cwd: DIR, env: { ...env, LAB_AGENT: '', GEMINI_CLI: '1', LAB_SESSION_ID: 'gem-1' } });
  assert.doesNotMatch(out.out, /Error/i);
  assert.equal((await pending()).last, 'gem-1');
});

test('Gemini CLI: the person writes, pins come with it; the turn ends, the response is sent back with the wake', async () => {
  await call('/_lab/wait', { timeout: 1, pages: null }, 'gem-2');
  await post('left while gemini sat idle', '/other');
  assert.equal(await hook('wake', gemini('gem-other', { hook_event_name: 'AfterAgent' })), '', 'another session is not woken');
  const p = JSON.parse(await hook('prompt', gemini('gem-2', { hook_event_name: 'BeforeAgent', prompt: 'hi' })));
  assert.equal(p.hookSpecificOutput.hookEventName, 'BeforeAgent');
  assert.match(p.hookSpecificOutput.additionalContext, /^labit: A new pin .*wait --timeout 5/);
  const w = JSON.parse(await hook('wake', gemini('gem-2', { hook_event_name: 'AfterAgent', prompt: 'hi', prompt_response: 'hello', stop_hook_active: false })));
  assert.equal(w.decision, 'deny', 'AfterAgent: deny sends the reason as the next prompt');
  assert.match(w.reason, /^labit: A new pin /);
  assert.equal(await hook('prompt', gemini('gem-2', { hook_event_name: 'BeforeAgent', prompt: w.reason })), '', 'the turn the wake starts does not get it twice (seen on 0.72)');
  assert.match(JSON.parse(await hook('prompt', codex('gem-2', { hook_event_name: 'UserPromptSubmit', prompt: 'labit: look at the pins' }))).hookSpecificOutput.additionalContext, /new pin/, 'Codex: words of the person that start the same way still bring pins');
  assert.equal(await hook('progress', gemini('gem-2')), '');
  await call('/_lab/wait', { timeout: 1, pages: null }, 'gem-2');
});

test('Antigravity: wakes only a fully idle stop, brings pins once per thing the person wrote, answers every hook', async () => {
  await call('/_lab/wait', { timeout: 1, pages: null }, 'agy-2');
  await post('left while antigravity sat idle', '/other');
  assert.deepEqual(JSON.parse(await hook('progress', agy('agy-2'))), {});
  assert.deepEqual(JSON.parse(await hook('wake', agy('agy-2', { hookEventName: 'Stop', fullyIdle: false, continuationActive: false }))), {}, 'a wait --bg still running hears it');
  const w = JSON.parse(await hook('wake', agy('agy-2', { hookEventName: 'Stop', fullyIdle: true, continuationActive: false })));
  assert.equal(w.decision, 'continue');
  assert.match(w.reason, /^labit: A new pin /);
  const p = JSON.parse(await hook('prompt', agy('agy-2', { hookEventName: 'PreInvocation', invocationNum: 0, lastUserInput: 'fix the header' })));
  assert.match(p.injectSteps[0].systemMessage.systemMessage, /^labit: A new pin /);
  assert.deepEqual(JSON.parse(await hook('prompt', agy('agy-2', { hookEventName: 'PreInvocation', invocationNum: 1, lastUserInput: 'fix the header' }))), {}, 'the next model call of the same turn brings nothing');
  await post('and one more', '/other');
  const again = JSON.parse(await hook('prompt', agy('agy-2', { hookEventName: 'PreInvocation', invocationNum: 0, lastUserInput: 'fix the header' })));
  assert.match(again.injectSteps[0].systemMessage.systemMessage, /new pin/, 'the same words sent again start a turn too');
  assert.equal(fs.statSync(path.join(scratch, 'labit-hook-agy-2.json')).mode & 0o777, 0o600, 'the state file is readable by this user only');
  assert.doesNotMatch(fs.readFileSync(path.join(scratch, 'labit-hook-agy-2.json'), 'utf8'), /fix the header/, 'and holds no words of theirs');
  await call('/_lab/wait', { timeout: 1, pages: null }, 'agy-2');
});

test('the Gemini CLI extension and the Antigravity plugin point their hooks at agent.mjs', () => {
  const read = (f) => JSON.parse(fs.readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), 'utf8'));
  const g = read('hooks/hooks.json');
  assert.deepEqual(g.modules, ['./wake.ts'], "Claude Code's hook module stays (it skips the Gemini events)");
  for (const [ev, mode] of [['AfterTool', 'progress'], ['BeforeTool', 'shell'], ['BeforeAgent', 'prompt'], ['AfterAgent', 'wake']])
    assert.match(g.hooks[ev][0].hooks[0].command, new RegExp(`^node "\\$\\{extensionPath\\}\\$\\{/\\}hooks\\$\\{/\\}agent\\.mjs" ${mode}$`), ev);
  const a = read('hooks.json').labit;
  assert.equal(a.PostToolUse[0].hooks[0].command, 'node ./hooks/agent.mjs progress');
  assert.equal(a.PreToolUse[0].matcher, 'run_command');
  assert.equal(a.PreToolUse[0].hooks[0].command, 'node ./hooks/agent.mjs shell');
  assert.equal(a.PreInvocation[0].command, 'node ./hooks/agent.mjs prompt');
  assert.equal(a.Stop[0].command, 'node ./hooks/agent.mjs wake');
});
