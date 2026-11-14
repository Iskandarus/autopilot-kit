import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agentChunks, agentPrompt, reportedSession, waitingAt } from '../../../live/session.mjs';

const ID = '123e4567-e89b-42d3-a456-426614174000';
const OTHER = '99999999-9999-4999-8999-999999999999';

const line = (at, entry) => ({ at, entry });
const assistant = (at, ...blocks) => line(at, { type: 'assistant', message: { content: blocks } });
const user = (at, ...blocks) => line(at, { type: 'user', message: { content: blocks } });
const bash = (id, command) => ({ type: 'tool_use', id, name: 'Bash', input: { command } });
const STEP_ONE = 'node -e "console.log(\'SESSION=\' + process.env.CLAUDE_CODE_SESSION_ID)"';

test('the session id is read from the result of the step 1 command, not from other text', () => {
  const lines = [
    assistant(1, { type: 'text', text: `I will print SESSION=${OTHER}` }),
    assistant(2, bash('t1', STEP_ONE)),
    user(3, { type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: `SESSION=${ID}\n` }] }),
  ];

  assert.equal(reportedSession(lines), ID);
});

test('the session id is null when the step 1 command never ran, even if the id appears in the stream', () => {
  const lines = [assistant(1, { type: 'text', text: `SESSION=${ID}` }), assistant(2, bash('t2', 'echo hi')), user(3, { type: 'tool_result', tool_use_id: 't2', content: `SESSION=${ID}` })];

  assert.equal(reportedSession(lines), null);
});

test('the waiting turn is the last main-thread assistant message whose last line is waiting', () => {
  const lines = [
    assistant(10, { type: 'text', text: 'waiting' }),
    assistant(20, { type: 'text', text: 'Started the agent.' }),
    assistant(30, { type: 'text', text: ' Waiting. ' }),
    assistant(40, { type: 'text', text: 'Done. {"status":"batch_done"}' }),
  ];

  assert.equal(waitingAt(lines), 30);
  assert.equal(waitingAt(lines.slice(3)), null);
});

test('the waiting turn is found after other text in the same block, and never in a sub-agent message', () => {
  const lines = [
    assistant(10, { type: 'text', text: `SESSION=${ID}\n\nwaiting` }),
    line(20, { type: 'assistant', parent_tool_use_id: 'toolu_1', message: { content: [{ type: 'text', text: 'waiting' }] } }),
  ];

  assert.equal(waitingAt(lines), 10);
});

test('the agent runs chunks of at most 5 minutes that add up to its minutes', () => {
  assert.deepEqual(agentChunks(15), { count: 3, minutes: 5 });
  assert.deepEqual(agentChunks(3), { count: 1, minutes: 3 });
  assert.match(agentPrompt(15), /exactly 3 times[^]*setTimeout\(\(\) => \{\}, 300000\)[^]*timeout parameter set to 600000/);
});
