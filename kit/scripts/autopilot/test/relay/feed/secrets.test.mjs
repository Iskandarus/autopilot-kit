import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { call, closeHarness, closing, finished, lead, runFeed } from './support.mjs';

let run;

afterEach(() => closeHarness(run));

const IDS = ['S1', 'S2', 'S3', 'S4'];
const feedOf = (events, env = {}) => runFeed({ sessions: [{ closing: closing('batch_done', 1), events }], ids: IDS, env });

const SECRETS = ['SUPABASE_OWNER_PASSWORD', 'TELEGRAM_2FA_PASSWORD', 'TELEGRAM_PHONE_NUMBER', 'AUTOPILOT_API_TOKEN'];

test('TC-relay-live-view-02 a tool call prints its description and nothing of its command, input, output or thinking', async () => {
  run = await feedOf([
    call('Bash', { command: 'curl -H "Authorization: SECRET-A" $TOKEN', description: 'Call the service' }),
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'SECRET-B' }] }, tool_use_result: 'SECRET-B' },
    call('Read', { file_path: 'D:\\x\\app\\dart_defines.json' }),
    { type: 'assistant', message: { content: [{ type: 'thinking', thinking: 'SECRET-C' }] } },
    { type: 'system', subtype: 'init', env: { TOKEN: 'SECRET-D' }, tools: ['Bash'] },
    call('Bash', { command: 'curl -H "Authorization: SECRET-A" $TOKEN' }),
    call('Edit', { file_path: 'D:\\x\\app\\dart_defines.json', old_string: 'SECRET-A', new_string: 'SECRET-B' }),
    call('Grep', { pattern: 'SECRET-D', path: 'D:\\x' }),
    call('mcp__github__get_issue', { arguments: { token: 'SECRET-A', description: 'SECRET-B' } }),
    call('Agent', { description: 'Check the form', prompt: 'SECRET-C', model: 'opus' }),
  ]);
  assert.match(run.text, /Call the service/);
  for (const hidden of ['SECRET-A', 'SECRET-B', 'SECRET-C', 'SECRET-D', 'curl', '$TOKEN', 'dart_defines']) assert.equal(run.text.includes(hidden), false, hidden);
  const lines = run.lines.map((line) => line.trim());
  for (const name of ['Bash', 'Read', 'Edit', 'Grep', 'mcp__github__get_issue']) assert.ok(lines.includes(name), name);
  assert.ok(lines.includes('agent: Check the form (opus)'));
});

test('TC-relay-live-view-02 the text of a sub-agent is not printed, the text of the Lead is', async () => {
  run = await feedOf([
    lead('Lead speaks'),
    { ...lead('Agent speaks'), parent_tool_use_id: 'toolu_1' },
    { ...lead('Agent speaks again'), agent_id: 'a1' },
    call('Bash', { description: 'Agent step' }, { agent_id: 'a1' }),
  ]);
  assert.match(run.text, /Lead speaks/);
  assert.equal(run.text.includes('Agent speaks'), false);
  assert.equal(run.text.includes('Agent step'), false);
});

for (const name of SECRETS) {
  test(`TC-relay-live-view-07 the value of ${name} is masked in the Lead text and in a tool description`, async () => {
    const value = `value-of-${name.toLowerCase()}`;
    run = await feedOf(
      [lead(`The secret is ${value}, again ${value}`), call('Bash', { description: `Send ${value} out` }), call('Agent', { description: `Used ${value}` }, {}, 'toolu_A'), finished('unused', 'completed', 'toolu_A')],
      { [name]: value },
    );
    assert.equal(run.text.includes(value), false);
    assert.match(run.text, /The secret is \*\*\*, again \*\*\*/);
    assert.match(run.text, /Bash: Send \*\*\* out/);
    assert.match(run.text, /agent finished \(completed\): Used \*\*\*/);
  });
}

test('TC-relay-live-view-07 a secret with runs of whitespace is masked once the line has collapsed them', async () => {
  run = await feedOf([lead('Say it: two\tword   here ok'), call('Bash', { description: 'Send two  word\nhere out' })], { TELEGRAM_2FA_PASSWORD: 'two  word\n here' });
  assert.equal(run.text.includes('two word here'), false);
  assert.match(run.text, /Bash: Send \*\*\* out/);
});

test('TC-relay-live-view-07 control characters are stripped so they cannot split a secret or move the cursor', async () => {
  run = await feedOf([lead('Pass\u0007word is sec\u001bret-value and\u0085 done')], { SUPABASE_OWNER_PASSWORD: 'secret-value' });
  assert.equal(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/.test(run.text.replace(/\n/g, '')), false);
  assert.equal(run.text.includes('secret-value'), false);
  assert.match(run.text, /Password is \*\*\* and done/);
});

test('TC-relay-live-view-07 an unset or empty name masks nothing', async () => {
  run = await feedOf([lead('Plain words stay: , and more')], { SUPABASE_OWNER_PASSWORD: '', TELEGRAM_2FA_PASSWORD: '  ' });
  assert.match(run.text, /Plain words stay: , and more/);
  assert.equal(run.text.includes('***'), false);
});

test('TC-relay-live-view-07 the reason a session was cut is masked in the footer and in the session event line', async () => {
  run = await runFeed({ sessions: [{ closing: null, exit: 1, stderr: 'refused for hunter2-pass' }], ids: IDS, env: { SUPABASE_OWNER_PASSWORD: 'hunter2-pass' } });
  assert.equal(run.text.includes('hunter2-pass'), false);
  const event = JSON.parse(run.lines.find((line) => line.startsWith('{"event":"session"')));
  assert.match(event.cut, /exited with code 1 and no closing line \(refused for \*\*\*\)/);
});
