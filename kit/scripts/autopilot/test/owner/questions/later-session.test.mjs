import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { logEvent } from '../../../run/events.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { DECIDE } from '../../../service/events.mjs';
import { steps } from '../../../skill.mjs';
import { clockAt } from '../../journal/support.mjs';
import { LOCK_HELD, heldLock } from '../../service/state/held-lock.mjs';
import { ASK_NEW, MADE, OPTIONS, QUESTION, TASK, TITLE, asSession, openIssue, questionRun } from './support.mjs';

const ASKED_AT = '2026-10-20T09:00:00.000Z';
const ASKED = [
  { name: 'of no task', args: ASK_NEW, issue: MADE, title: TITLE, noTask: { noTask: true } },
  { name: 'of a task', args: [String(TASK), QUESTION, ...OPTIONS], issue: TASK, title: 'Pause an upload', noTask: {} },
];

let run;

beforeEach(async () => {
  run = await questionRun();
});

afterEach(async () => {
  mock.timers.reset();
  asSession(null);
  await run.service.close();
});

const press = (issue, option, text) => run.service.addEvent('answer', { issue, data: { kind: 'option', option, text } });

for (const { name, args, issue, title, noTask } of ASKED) {
  test(`TC-question-outlives-session-02 a question ${name} asked by a run that ended is listed by the next one and answered there with its words and options`, async () => {
    clockAt(ASKED_AT);
    asSession('S1');
    const first = await steps.start(run.context);
    assert.equal((await run.ask(...args)).ok, true);
    assert.equal((await steps.log(run.context, ['run_finished'])).ok, true);
    mock.timers.reset();
    clockAt('2026-10-21T09:00:00.000Z');
    asSession('S2');

    const later = await steps.start(run.context);

    assert.notEqual(later.journal, first.journal);
    assert.deepEqual(later.openQuestions, [{ issue, title, question: QUESTION, options: OPTIONS, at: ASKED_AT, session: 'S1', status: 'Waiting for owner' }]);

    press(issue, 1, OPTIONS[1]);
    const { answered, failed } = await steps.next(run.context);

    assert.deepEqual(failed, []);
    assert.deepEqual(answered, [{ issue, answer: OPTIONS[1], question: QUESTION, options: OPTIONS, ...noTask, decide: DECIDE }]);
    assert.deepEqual(run.github.comments.filter((comment) => comment.issue === issue).map(({ text }) => text), [QUESTION, `Owner's answer:\n\n${OPTIONS[1]}`]);
    assert.equal(run.github.board.get(issue), 'Todo');
    assert.equal('openQuestions' in await steps.start(run.context), false);
    assert.equal('questions' in run.state(), false);
  });
}

test('an answer comes with the question of this run and no options when the state file holds an older question', async () => {
  startJournal(run.context.root);
  await run.ask(String(TASK), QUESTION, ...OPTIONS);
  logEvent(run.context.root, 'ask', { issue: TASK, question: 'Which name?' });
  press(TASK, 0, 'First');

  const { answered } = await steps.next(run.context);

  assert.deepEqual(answered, [{ issue: TASK, answer: 'First', question: 'Which name?', decide: DECIDE }]);
  assert.equal('questions' in run.state(), false);
});

test('a long question over several lines comes back whole with its answer', async () => {
  startJournal(run.context.root);
  const long = `The parent is finished.\n\n${'It has many parts. '.repeat(20)}\n\nClose it now?`;
  await run.ask('--new', TITLE, long, ...OPTIONS);
  press(MADE, 0, OPTIONS[0]);

  const { answered: [answer] } = await steps.next(run.context);

  assert.equal(answer.question, long);
  assert.deepEqual(answer.options, OPTIONS);
});

test('an answer whose acknowledgement fails keeps the question, and the next one brings it again with its options', async () => {
  await run.ask(...ASK_NEW);
  press(MADE, 1, OPTIONS[1]);
  run.service.state.failingAcks = 1;

  const { failed } = await steps.next(run.context);

  assert.equal(failed.length, 1);
  assert.equal(run.state().questions[MADE].question, QUESTION);

  const { answered } = await steps.next(run.context);

  assert.deepEqual(answered.map(({ options, noTask }) => [options, noTask]), [[OPTIONS, true]]);
  assert.equal('questions' in run.state(), false);
});

test('an answered question that could not be taken out of the state file leaves it with the next next', async () => {
  const lock = heldLock(run.context);
  run.context.stateLock = lock.clock;
  await run.ask(...ASK_NEW);
  press(MADE, 1, OPTIONS[1]);
  const { ack } = run.context.service;
  run.context.service.ack = async (id) => {
    await ack(id);
    lock.hold();
  };

  const result = await steps.next(run.context);

  assert.equal(result.answered.length, 1);
  assert.match(result.stateNotKept, LOCK_HELD);
  lock.release();
  assert.equal(run.state().questions[MADE].question, QUESTION);

  await steps.next(run.context);

  assert.equal('questions' in run.state(), false);
});

test('an answer takes out only the question of its own issue', async () => {
  run.github.issues[MADE] = openIssue('Resume an upload');
  await run.ask(String(TASK), QUESTION, ...OPTIONS);
  await run.ask(String(MADE), 'Which name?');
  press(TASK, 0, OPTIONS[0]);

  await steps.next(run.context);

  assert.deepEqual(Object.keys(run.state().questions), [String(MADE)]);
});

test('a press on an older question of the issue comes without the words of the newer one, which stays open', async () => {
  startJournal(run.context.root);
  await run.ask(String(TASK), QUESTION, ...OPTIONS);
  await run.ask(String(TASK), 'Which name?', 'First (recommended)', 'Second');
  press(TASK, 1, OPTIONS[1]);

  const older = await steps.next(run.context);

  assert.deepEqual(older.answered, [{ issue: TASK, answer: OPTIONS[1], decide: DECIDE }]);
  assert.equal(run.state().questions[TASK].question, 'Which name?');

  press(TASK, 1, 'Second');
  const { answered } = await steps.next(run.context);

  assert.deepEqual(answered, [{ issue: TASK, answer: 'Second', question: 'Which name?', options: ['First (recommended)', 'Second'], decide: DECIDE }]);
  assert.equal('questions' in run.state(), false);
});

test('a typed answer is for the newest question of the issue', async () => {
  await run.ask(String(TASK), QUESTION, ...OPTIONS);
  await run.ask(String(TASK), 'Which name?', 'First (recommended)', 'Second');
  run.service.addEvent('answer', { issue: TASK, data: { kind: 'text', text: 'Neither' } });

  const { answered } = await steps.next(run.context);

  assert.equal(answered[0].question, 'Which name?');
  assert.equal('questions' in run.state(), false);
});
