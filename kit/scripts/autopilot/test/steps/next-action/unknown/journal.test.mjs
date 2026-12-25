import { at, runNext, task } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const TORN = '{"ts":"2026-12-01T09:04:00.000Z","event":"round","issue":8001,"ki';
const round = (minute, issue = 8001) => at(minute, 'round', { issue, kind: 'review' });
const actionsWith = async (run) => (await runNext({ issues: { 8001: task(8001), 8002: task(8002) }, run })).actions;
const isLead = ({ name, by }) => assert.deepEqual([name, by], ['lead', 'lead']);

test('TC-next-action-07 with the third round line of the journal torn the row with rounds goes to the Lead and another row begins', async () => {
  const actions = await actionsWith({ events: [round(1), round(2), TORN] });
  assert.deepEqual(actions[8001], { name: 'lead', by: 'lead', reason: 'one line of run-2026-12-01-0900.events.jsonl cannot be read, so its rounds are not known' });
  assert.equal(actions[8002].name, 'begin');
});

test('two torn lines are counted, and a begin alone shows that the row was worked on', async () => {
  const actions = await actionsWith({ events: [at(1, 'begin', { issue: 8001 }), TORN, TORN] });
  isLead(actions[8001]);
  assert.match(actions[8001].reason, /^2 lines of /);
});

const ODD_AGENTS = ['  - agent: a1 | core | sonnet', '* agent: a1 | core', '- Agent: a1 | core', '- agent a1 | core | sonnet', '- **agent:** a1 | core', '- agent: | core',
  '1. agent: a1 | core | sonnet', '- 2 agents: a1 | core', '- agents: a1 | core | ended, a2 | docs', '- agents: a1 | core | ended, a2'];

for (const line of ODD_AGENTS) {
  test(`TC-next-action-07 the agent line "${line}" gives the Lead its row with the line`, async () => {
    const actions = await actionsWith({ state: ['### 8001', '', line] });
    isLead(actions[8001]);
    assert.ok(actions[8001].reason.endsWith(line.trim()), actions[8001].reason);
    assert.equal(actions[8002].name, 'begin');
  });
}

const HASH = '#';
const ODD_HEADINGS = [`### ${HASH}8002`, '### Task 8002', '#### 8002', '## 8002', ' ### 8002 Pause', `### Pause (${HASH}8002)`];

for (const line of ODD_HEADINGS) {
  test(`the heading "${line}" under State gives the Lead the row it names`, async () => {
    const actions = await actionsWith({ state: [line, '', '- agent: a1 | core | sonnet'] });
    isLead(actions[8002]);
    assert.ok(actions[8002].reason.endsWith(line.trim()), actions[8002].reason);
    assert.equal(actions[8001].name, 'begin');
  });
}

test('a heading whose date holds the number of a row and one under This session name no row', async () => {
  const state = ['### Notes of 2026-12-24 08:02', '', '## This session', '', `### ${HASH}8001`, '- agent: a1 | core'];
  assert.deepEqual(Object.values(await actionsWith({ state })).map(({ name }) => name), ['begin', 'begin']);
});

const SEVERAL = ['### 8002 and 8001', '### 8002, 8001', `### 8002, ${HASH}8001 and 8003 Pause`, '### 8002 / 8001', '### 8002 (8001)', '### 8002 8001'];

for (const line of SEVERAL) {
  test(`the heading "${line}" gives the Lead every task it names, whatever agent stands under it`, async () => {
    const actions = await actionsWith({ state: [line, '', '- agent: a1 | core | sonnet'] });
    for (const number of [8001, 8002]) {
      isLead(actions[number]);
      assert.ok(actions[number].reason.endsWith(line), actions[number].reason);
    }
  });
}

test('a heading of one task with a number or a date in its title names that task alone', async () => {
  for (const title of ['Show 3 rows', '(2026-12-24 08:02)', 'Pause, 10 seconds', '404 page']) {
    const actions = await actionsWith({ state: [`### 8002 ${title}`, '', '- agent: a1 | core | sonnet'] });
    assert.deepEqual([actions[8001].name, actions[8002].name], ['begin', 'wait'], title);
  }
});

const NO_STATE = ['## state', '## State:', '## State of the run', '### State', '##  State', ''];

for (const heading of NO_STATE) {
  test(`TC-next-action-07 a journal with "${heading}" in place of the State heading is not readable`, async () => {
    const actions = await actionsWith({ heading, state: ['### 8001', '', '- agent: a1 | core | sonnet'] });
    assert.deepEqual(Object.values(actions), Array(2).fill({ name: 'lead', by: 'lead', reason: 'the run journal is not readable' }));
  });
}

test('an empty run journal is not readable, and one with the older heading of State is', async () => {
  const empty = await actionsWith({ text: '' });
  assert.deepEqual(empty[8001], { name: 'lead', by: 'lead', reason: 'the run journal is not readable' });
  assert.equal((await actionsWith({ heading: '## Tasks in flight' }))[8001].name, 'begin');
});

test('an agent whose line goes on after ended with another field is at work', async () => {
  const actions = await actionsWith({ state: ['### 8001', '- agent: a1 | core | ended | restarted 10:00'] });
  assert.deepEqual(actions[8001], { name: 'wait', by: 'core', reason: 'an agent of the task is not ended in the run journal: a1' });
});

const ENDED = ['- agent: a1 | core | sonnet | 09:10 | 5000 | ended (9 lines, passed)', '- agent: a1 | core | ended: pass', '  - agent: a1 | core | ended'];

for (const line of ENDED) {
  test(`the agent of "${line}" has ended`, async () => {
    assert.equal((await actionsWith({ state: ['### 8001', line] }))[8001].name, 'begin');
  });
}

const TWO_AGENTS = ['- agent: a1 | core | sonnet, agent: a2 | docs | sonnet | ended', '- agent: a1 | core | agent: a2 | ended', '- agent: a1 | core | sonnet; a2 | docs | ended', '- agent: a1 | core | sonnet, a2 | ended'];

for (const line of TWO_AGENTS) {
  test(`the line "${line}" of two agents gives the Lead its row, since it tells the end of one`, async () => {
    const actions = await actionsWith({ state: ['### 8001', '', line] });
    isLead(actions[8001]);
    assert.ok(actions[8001].reason.endsWith(line), actions[8001].reason);
    assert.equal(actions[8002].name, 'begin');
  });
}

test('the ended line of one agent on several tasks, or with a note that names another agent, is the end of that agent', async () => {
  for (const line of ['- agent: a1 | core 8001, 8002 | sonnet | ended', '- agent: a1 | core | 8001, 8002 | ended', '- agent: a1 | core | sonnet | ended (8001; review a2, agent: a3 ended)']) {
    assert.equal((await actionsWith({ state: ['### 8001', line] }))[8001].name, 'begin', line);
  }
});
