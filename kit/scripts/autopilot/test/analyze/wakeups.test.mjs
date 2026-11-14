import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { text as ru } from '../../service/texts.mjs';
import { analyzeBuilt, buildRun } from './attribution-support.mjs';

const begin = (issue, worktree, branch) => ({ event: 'begin', issue, branch, worktree });
const body = (id) => `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n<summary>Agent "Work" finished</summary>\n</task-notification>`;
const marked = (id) => ({ type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: body(id) } });
const listed = (id) => ({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: body(id) }] } });
const quoted = (id) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: body(id) }] } });
const reply = { type: 'assistant', message: { id: 'msg-lead', model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } };
const events = [begin(7501, 'D:/wt/ops-a', 'ops/a'), begin(7502, 'D:/wt/ops-b', 'ops/b')];
const agents = [
  { id: 'a1', folders: { 'D:/wt/ops-a': 2 } },
  { id: 'a2', folders: { 'D:/wt/ops-a/scripts': 1 } },
  { id: 'a3', folders: { 'D:/wt/ops-b': 1 } },
];

const rowOf = (report, task) => report.split('\n').find((line) => line.startsWith(`| ${task} |`)).split(' | ').map((cell) => cell.replace(/^\| | \|$/g, ''));

test('TC-lighter-small-tasks-01 every notification of an agent counts as a Lead wake-up of its task, beside the agents of the task', () => {
  const run = buildRun({ events, agents, lead: [{ type: 'user', message: { role: 'user', content: 'Run.' } }, reply, marked('a1'), listed('a1'), marked('a2'), listed('a3')] });

  const { metrics, md, html } = analyzeBuilt(run);

  assert.equal(metrics.tasks['7501'].agents, 2);
  assert.equal(metrics.tasks['7501'].wakeUps, 3);
  assert.equal(metrics.tasks['7502'].agents, 1);
  assert.equal(metrics.tasks['7502'].wakeUps, 1);
  assert.deepEqual(metrics.wakeUps, { agents: 4, other: 0 });
  const head = md.split('\n').find((line) => line.startsWith('| Task |')).split(' | ');
  assert.equal(head.at(-1), 'Lead wake-ups |');
  assert.deepEqual(rowOf(md, '7501').slice(-2), ['2', '3']);
  assert.deepEqual(rowOf(md, '7502').slice(-2), ['1', '1']);
  assert.match(html, new RegExp(`<th>${ru('reportColAgents')}</th><th>${ru('reportColWakeUps')}</th></tr><tr><td>7501</td>(?:<td>[^<]*</td>)*<td>2</td><td>3</td></tr>`));
  assert.match(md, /- Lead wake-ups by agents, by other background tasks: 4, 0\n/);
});

test('TC-lighter-small-tasks-02 a background command, an unclaimed agent and a quoted notification are no wake-up of a task', () => {
  const run = buildRun({
    events,
    agents: [...agents, { id: 'a9', prompt: 'Look around.', folders: { 'd:/programming/main': 1 } }],
    lead: [marked('b5d65wnun'), marked('a9'), quoted('a1')],
  });

  const { metrics, md } = analyzeBuilt(run);

  assert.equal(metrics.tasks['7501'].wakeUps, 0);
  assert.equal(metrics.tasks.unassigned.wakeUps, 1);
  assert.deepEqual(metrics.wakeUps, { agents: 1, other: 1 });
  assert.match(md, /- Lead wake-ups by agents, by other background tasks: 1, 1\n/);
});

for (const [example, content] of [
  ['two text blocks', [{ type: 'text', text: body('a1') }, { type: 'text', text: body('a3') }]],
  ['one text block', `${body('a1')}\n${body('a3')}`],
]) {
  test(`TC-lighter-small-tasks-03 one line carrying two notifications counts a wake-up for each agent: ${example}`, () => {
    const run = buildRun({ events, agents, lead: [{ type: 'user', message: { role: 'user', content } }] });

    const { metrics } = analyzeBuilt(run);

    assert.equal(metrics.tasks['7501'].wakeUps, 1);
    assert.equal(metrics.tasks['7502'].wakeUps, 1);
    assert.deepEqual(metrics.wakeUps, { agents: 2, other: 0 });
  });
}

test('TC-lighter-small-tasks-04 a hand-back as a peer message wakes the Lead, and a notification queued while it works does not', () => {
  const handBack = { type: 'user', origin: { kind: 'peer' }, message: { role: 'user', content: 'Another Claude session sent a message:\n<agent-message from="a2">\n[Subagent hand-back] Done.\n</agent-message>' } };
  const queued = { type: 'attachment', attachment: { type: 'queued_command', prompt: body('a3') } };
  const run = buildRun({ events, agents, lead: [handBack, reply, queued] });

  const { metrics } = analyzeBuilt(run);

  assert.equal(metrics.tasks['7501'].wakeUps, 1);
  assert.equal(metrics.tasks['7502'].wakeUps, 0);
  assert.deepEqual(metrics.wakeUps, { agents: 1, other: 0 });
});
