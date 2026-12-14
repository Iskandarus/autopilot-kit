import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { LOCK_HELD, busyState, heldLock } from '../../service/state/held-lock.mjs';
import { QUESTION, asSession, openIssue, questionRun } from './support.mjs';

const TITLES = { 7012: 'Pause an upload', 7013: 'Resume an upload', 7014: 'Cancel an upload' };

let run;

afterEach(async () => {
  asSession(null);
  await run.service.close();
});

async function arrange(titles = TITLES) {
  run = await questionRun({ rows: [], board: {}, issues: Object.fromEntries(Object.entries(titles).map(([issue, title]) => [issue, openIssue(title)])) });
  for (const issue of Object.keys(titles)) assert.equal((await run.ask(issue, QUESTION)).ok, true);
}

async function arrangeMoved() {
  await arrange();
  run.github.issues[7013].state = 'CLOSED';
  run.github.board.set(7014, 'In progress');
}

const statuses = ({ openQuestions }) => openQuestions.map(({ issue, status }) => [issue, status]);
const notices = () => run.service.state.notices.map((notice) => notice.text);
const noticeOf = (count, named, titles = TITLES) => `${text('startEditor')}\n${text('startOpenQuestions', { count, questions: named.map((issue) => `#${issue} ${titles[issue]}`).join('; ') })}`;

test('TC-question-outlives-session-05 start lists the open questions with their columns, forgets the one of a closed issue and names to the owner the one that waits', async () => {
  await arrangeMoved();

  const result = await steps.start(run.context);

  assert.deepEqual(statuses(result), [[7012, 'Waiting for owner'], [7014, 'In progress']]);
  assert.deepEqual(result.openQuestions.map(({ title }) => title), [TITLES[7012], TITLES[7014]]);
  assert.deepEqual(Object.keys(run.state().questions), ['7012', '7014']);
  assert.deepEqual(notices(), [noticeOf(1, [7012])]);
  assert.equal('stateNotKept' in result, false);
});

test('TC-question-outlives-session-05 a refused read of the board lists every question with no status, forgets none and names them all', async () => {
  await arrangeMoved();
  run.github.rowsReadRefusal = 'refused by the test';

  const result = await steps.start(run.context);

  assert.deepEqual(statuses(result), [[7012, null], [7013, null], [7014, null]]);
  assert.deepEqual(Object.keys(run.state().questions), ['7012', '7013', '7014']);
  assert.deepEqual(notices(), [noticeOf(3, [7012, 7013, 7014])]);
});

test('TC-question-outlives-session-05 with no open question the notice is the start line alone', async () => {
  run = await questionRun();

  const result = await steps.start(run.context);

  assert.equal('openQuestions' in result, false);
  assert.deepEqual(notices(), [text('startEditor')]);
  assert.equal(run.github.rowsReads, 0);
});

test('the notice counts every question that waits and names the five oldest, and the list keeps a question on one line', async () => {
  const titles = Object.fromEntries([1, 2, 3, 4, 5, 6].map((at) => [7020 + at, `Task ${at}`]));
  await arrange(titles);
  await run.ask('7021', `One.\n\n${'Two. '.repeat(60)}`);

  const { openQuestions } = await steps.start(run.context);

  assert.deepEqual(openQuestions.map(({ issue }) => issue), [7022, 7023, 7024, 7025, 7026, 7021]);
  assert.equal(openQuestions.at(-1).question, `One. ${'Two. '.repeat(60)}`.slice(0, 200));
  assert.deepEqual(notices(), [noticeOf(6, [7022, 7023, 7024, 7025, 7026], titles)]);
});

test('a state file that cannot be read gives the reason and no list', async (t) => {
  await arrange();
  busyState(t, run.context);

  const result = await steps.start(run.context);

  assert.match(result.openQuestionsNotRead, /service\.json could not be used: EBUSY/);
  assert.equal('openQuestions' in result, false);
  assert.deepEqual(notices(), [text('startEditor')]);
});

test('the question of a closed issue that could not be forgotten is not listed, and start says the state was not kept', async () => {
  await arrangeMoved();
  const lock = heldLock(run.context);
  run.context.stateLock = lock.clock;
  lock.hold();

  const result = await steps.start(run.context);
  lock.release();

  assert.deepEqual(statuses(result), [[7012, 'Waiting for owner'], [7014, 'In progress']]);
  assert.match(result.stateNotKept, LOCK_HELD);
  assert.ok(run.state().questions[7013]);
});
