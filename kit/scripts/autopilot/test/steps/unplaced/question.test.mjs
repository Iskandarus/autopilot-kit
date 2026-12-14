import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { busyState } from '../../service/state/held-lock.mjs';
import { ASK_NEW, MADE, OPTIONS, TASK, TITLE, questionRun } from '../../owner/questions/support.mjs';

let run;

beforeEach(async () => {
  run = await questionRun();
});

afterEach(() => run.service.close());

const answerIt = async () => {
  run.service.addEvent('answer', { issue: MADE, data: { kind: 'option', option: 0, text: OPTIONS[0] } });
  assert.deepEqual((await steps.next(run.context)).failed, []);
};

test('TC-question-outlives-session-06 a question of no task is skipped while it waits for the owner', async () => {
  await run.ask(...ASK_NEW);

  const result = await steps.unplaced(run.context);

  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.skipped, [{ issue: MADE, title: TITLE, reason: 'question' }]);
  assert.deepEqual(result.warnings, []);
});

test('TC-question-outlives-session-06 an answered question of no task is missing a row until its issue is closed', async () => {
  await run.ask(...ASK_NEW);
  await answerIt();

  const answered = await steps.unplaced(run.context);

  assert.deepEqual(answered.missing.map(({ issue, rowStatus }) => [issue, rowStatus]), [[MADE, 'todo']]);
  assert.deepEqual(answered.skipped, []);

  run.github.issues[MADE].state = 'CLOSED';
  const closed = await steps.unplaced(run.context);

  assert.deepEqual(closed.missing, []);
  assert.deepEqual(closed.skipped, [{ issue: MADE, title: TITLE, reason: 'closed' }]);
});

test('TC-question-outlives-session-06 a task that waits for the owner with no row is still missing', async () => {
  run.service.state.rows = [];
  await run.ask(String(TASK), 'Which name?');

  const { missing, skipped } = await steps.unplaced(run.context);

  assert.deepEqual(missing.map(({ issue, status }) => [issue, status]), [[TASK, 'Waiting for owner']]);
  assert.deepEqual(skipped, []);
});

test('a state file that cannot be read hides no card and is named in the warnings', async (t) => {
  await run.ask(...ASK_NEW);
  busyState(t, run.context);

  const { missing, warnings } = await steps.unplaced(run.context);

  assert.deepEqual(missing.map(({ issue }) => issue), [MADE]);
  assert.match(warnings.join('\n'), /open questions are not readable.*EBUSY/);
});

test('a question of no task whose card has moved on is missing a row though the state file still holds it', async () => {
  await run.ask(...ASK_NEW);
  run.github.board.set(MADE, 'Todo');

  const { missing, skipped } = await steps.unplaced(run.context);

  assert.ok(run.state().questions[MADE]);
  assert.deepEqual(missing.map(({ issue }) => issue), [MADE]);
  assert.deepEqual(skipped, []);
});

for (const { name, arrange } of [
  { name: 'the marker in its body says so', arrange: answerIt },
  { name: 'the question before it says so', arrange: () => { run.github.issues[MADE].body = 'Rewritten by hand.'; } },
]) {
  test(`a question asked by number on an issue of ask --new belongs to no task either when ${name}`, async () => {
    await run.ask(...ASK_NEW);
    await arrange();

    assert.deepEqual(await run.ask(String(MADE), 'Close its parts too?'), { ok: true });

    const { missing, skipped } = await steps.unplaced(run.context);
    assert.deepEqual(missing, []);
    assert.deepEqual(skipped, [{ issue: MADE, title: TITLE, reason: 'question' }]);
    run.service.addEvent('answer', { issue: MADE, data: { kind: 'text', text: 'No' } });
    const { answered: [answer] } = await steps.next(run.context);
    assert.deepEqual([answer.question, answer.noTask], ['Close its parts too?', true]);
  });
}
