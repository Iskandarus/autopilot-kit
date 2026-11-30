import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SESSION_SCHEMA, fakeService } from '../../../support/fake-service.mjs';
import { OPUS, SONNET, at3, start } from '../../sessions/support.mjs';
import { schemaFaults } from '../schema/check.mjs';
import { R2_TASK_EVENTS, r2Tasks, sent } from './support.mjs';

let service;

afterEach(() => service.close());

const figures = (task) => ({ cost: task.cost, questions: task.questions, agents: task.agents, wake_ups: task.wake_ups, outcome: task.outcome, pr: task.pr, sent_back: task.sent_back });
const settled = (task) => [task.outcome, task.pr, task.sent_back];
const valid = (body) => assert.deepEqual(schemaFaults(body, SESSION_SCHEMA), []);

test('TC-session-task-figures-01 each task of a session carries the figures of that session', async () => {
  service = await fakeService();
  const run = r2Tasks();

  const second = (await sent(service, run, 'S2')).body;
  const first = (await sent(service, run, 'S1')).body;

  assert.deepEqual(Object.keys(second.tasks), ['7', '8']);
  assert.deepEqual(figures(second.tasks['7']), { cost: 0.045, questions: 1, agents: 1, wake_ups: 1, outcome: 'waiting', pr: 57, sent_back: 0 });
  assert.deepEqual(figures(second.tasks['8']), { cost: 0.015, questions: 0, agents: 1, wake_ups: 0, outcome: 'waiting', pr: 58, sent_back: 1 });
  assert.deepEqual(Object.keys(first.tasks), ['5']);
  assert.deepEqual(figures(first.tasks['5']), { cost: 0.135, questions: 0, agents: 1, wake_ups: 0, outcome: 'waiting', pr: null, sent_back: 0 });
  valid(second);
  valid(first);
});

test('TC-session-task-figures-02 an ask, an agent and a cost of another session are no figure of this one', async () => {
  service = await fakeService();
  const run = r2Tasks({ notices: { S1: ['a7'] }, events: [...R2_TASK_EVENTS, at3('ask', 30, { issue: 7, question: 'Early?' })] });

  const first = (await sent(service, run, 'S1')).body;
  const second = (await sent(service, run, 'S2')).body;

  assert.deepEqual(figures(first.tasks['7']), { cost: null, questions: 1, agents: 0, wake_ups: 1, outcome: null, pr: null, sent_back: 0 });
  assert.deepEqual([second.tasks['7'].questions, second.tasks['7'].wake_ups, second.tasks['7'].cost], [1, 0, 0.045]);
  valid(first);
  valid(second);
});

test('TC-session-task-figures-03 a model with no price leaves the cost of its task null and the others as they were', async () => {
  service = await fakeService();

  const { body } = await sent(service, r2Tasks({ a8Model: 'claude-haiku-9' }), 'S2');

  assert.deepEqual(figures(body.tasks['8']), { cost: null, questions: 0, agents: 1, wake_ups: 0, outcome: 'waiting', pr: 58, sent_back: 1 });
  assert.equal(body.tasks['7'].cost, 0.045);
  valid(body);
});

test('TC-session-task-figures-04 a session with no Lead transcript sends no wake-ups, neither 0 nor null', async () => {
  service = await fakeService();

  const { body } = await sent(service, r2Tasks({ leadOfS2: false }), 'S2');

  assert.equal('wake_ups' in body.tasks['7'], false);
  assert.equal('wake_ups' in body.tasks['8'], false);
  assert.deepEqual([body.tasks['7'].questions, body.tasks['7'].agents, body.tasks['7'].pr, body.tasks['7'].outcome], [1, 1, 57, 'waiting']);
  assert.deepEqual([body.tasks['8'].questions, body.tasks['8'].agents, body.tasks['8'].pr, body.tasks['8'].outcome], [0, 1, 58, 'waiting']);
  valid(body);
});

const judged = async (events, agents) => {
  service = await fakeService();
  const sessions = [{ id: 'S2', lead: [{ model: OPUS, output: 1000 }], agents: agents.map((id) => ({ id, messages: [{ model: SONNET, output: 1000 }] })) }];
  const { body } = await sent(service, r2Tasks({ sessions, events: [start('S2', 60), ...events] }), 'S2');
  await service.close();
  return body;
};

test('TC-session-task-figures-05 the outcome, the pull request and the sent-back count follow the events of the session', async () => {
  const merged = await judged([{ ts: '2026-10-20T10:10:01.000Z', event: 'ready', issue: 7 }, { ts: '2026-10-20T10:20:01.000Z', event: 'merged', issue: 7, pr: 57 }], ['a7']);
  const working = await judged([], ['a8']);
  const back = await judged([at3('sent_back', 70, { issue: 8 })], ['a8']);
  const begun = await judged([at3('begin', 62, { issue: 9, branch: 'a/9', worktree: 'w9' })], []);

  assert.deepEqual(settled(merged.tasks['7']), ['merged', 57, 0]);
  assert.deepEqual(settled(working.tasks['8']), ['in_progress', null, 0]);
  assert.deepEqual(settled(back.tasks['8']), ['sent_back', null, 1]);
  assert.deepEqual([...settled(begun.tasks['9']), begun.tasks['9'].cost], [null, null, 0, null]);
  valid(begun);
  service = await fakeService();
});
