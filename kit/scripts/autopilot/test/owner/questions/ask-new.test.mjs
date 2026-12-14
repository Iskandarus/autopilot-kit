import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { currentJournal, eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { RECOMMENDED_RU } from '../../../service/texts.mjs';
import { steps } from '../../../skill.mjs';
import { LOCK_HELD, heldLock } from '../../service/state/held-lock.mjs';
import { issueUrl } from '../../support/fake-github.mjs';
import { ASK_NEW, MADE, MARKER, OPTIONS, QUESTION, TASK, TITLE, asSession, openIssue, questionRun } from './support.mjs';

const asksOf = (root) => readEvents(eventsPathOf(currentJournal(root))).events.filter((event) => event.event === 'ask');
const RU_QUESTION = '\u0417\u0430\u043a\u0440\u044b\u0442\u044c?';
const RU_TITLE = '\u0418\u043c\u044f';
const RU_LABELS = [`\u0414\u0430 ${RECOMMENDED_RU}`, '\u041d\u0435\u0442'];
const RU_FLAGS = ['--ru-question', RU_QUESTION, '--ru-option', RU_LABELS[0], '--ru-option', RU_LABELS[1], '--ru-title', RU_TITLE];
const CREATE = 'gh api --method POST repos/{owner}/{repo}/issues --input -';
const COMMENT = `gh api --method POST repos/{owner}/{repo}/issues/${MADE}/comments --input -`;

let run;

beforeEach(async () => {
  run = await questionRun();
  startJournal(run.context.root);
});

afterEach(async () => {
  asSession(null);
  await run.service.close();
});

test('TC-question-outlives-session-01 a question of no task gets its own issue, reaches the bot with buttons and waits for the owner with no roadmap row', async () => {
  const result = await run.ask(...ASK_NEW);

  assert.deepEqual(result, { ok: true, issue: MADE });
  const { state, title, body } = run.github.issues[MADE];
  assert.deepEqual([state, title], ['OPEN', TITLE]);
  assert.match(body, /<!-- autopilot question-issue [0-9a-f]{12} -->$/);
  assert.ok(body.endsWith(MARKER));
  assert.deepEqual(run.github.comments.map((comment) => [comment.issue, comment.text]), [[MADE, QUESTION]]);
  assert.deepEqual(run.service.state.questions, [{ issue: MADE, title: TITLE, question: QUESTION, options: OPTIONS, url: issueUrl(MADE) }]);
  assert.equal(run.github.board.get(MADE), 'Waiting for owner');
  assert.deepEqual(run.service.state.rows.map(({ issue }) => issue), [TASK]);
  assert.deepEqual(run.service.state.added, []);
});

test('TC-no-task-ask-01 a question of no task logs its ask with noTask and its session, and a question on a task logs none', async () => {
  asSession('S1');

  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE });
  assert.deepEqual(asksOf(run.context.root).map(({ issue, noTask, session }) => ({ issue, noTask, session })), [{ issue: MADE, noTask: true, session: 'S1' }]);

  assert.equal((await run.ask(String(TASK), QUESTION, ...OPTIONS)).ok, true);
  const [, onTask] = asksOf(run.context.root);
  assert.equal(onTask.issue, TASK);
  assert.equal('noTask' in onTask, false);
});

test('TC-question-outlives-session-01 with the Russian flags the bot gets the Russian words and the issue none of them', async () => {
  const result = await run.ask(...ASK_NEW, ...RU_FLAGS);

  assert.deepEqual(result, { ok: true, issue: MADE });
  assert.deepEqual(run.service.state.questions, [{ issue: MADE, title: RU_TITLE, question: RU_QUESTION, options: OPTIONS.map((text, index) => ({ label: RU_LABELS[index], text })), url: issueUrl(MADE) }]);
  assert.doesNotMatch(JSON.stringify([run.github.issues[MADE], run.github.comments]), /[^\x20-\x7e]/);
  assert.equal(run.state().questions[MADE].title, RU_TITLE);
});

test('TC-question-outlives-session-03 a refused question is asked once by the repeat, and a later session is told it was asked already', async () => {
  run.service.state.refused.add('question');

  const refused = await run.ask(...ASK_NEW);

  assert.deepEqual([refused.ok, refused.retry, refused.issue], [false, true, MADE]);
  assert.deepEqual(run.counts(), [1, 1, 0]);

  run.service.state.refused.clear();
  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE });
  assert.deepEqual(run.counts(), [1, 1, 1]);

  asSession('S2');
  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE, already: true });
  assert.deepEqual(run.counts(), [1, 1, 1]);
});

const CUTS = [
  { name: 'the issue was not made', spoil: () => { run.github.restFailures[CREATE] = ['refused by the test']; }, after: [0, 0, 0], issue: undefined },
  { name: 'the comment was not posted', spoil: () => { run.github.restFailures[COMMENT] = ['refused by the test']; }, after: [1, 0, 0], issue: MADE },
  { name: 'the card did not move', spoil: () => { run.github.writesRefused = true; }, mend: () => { run.github.writesRefused = false; }, after: [1, 1, 1], issue: MADE },
];

for (const { name, spoil, mend = () => {}, after, issue } of CUTS) {
  test(`the same ask --new goes on from where it stopped when ${name}`, async () => {
    spoil();

    const stopped = await run.ask(...ASK_NEW);

    assert.deepEqual([stopped.ok, stopped.retry, stopped.issue], [false, true, issue]);
    assert.deepEqual(run.counts(), after);

    mend();
    assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE });
    assert.deepEqual(run.counts(), [1, 1, 1]);
    assert.equal(run.github.board.get(MADE), 'Waiting for owner');
    assert.deepEqual(run.state().posted, {});
  });
}

test('a question whose mark was lost after it reached the owner is not asked again, and is kept again', async () => {
  const lock = heldLock(run.context);
  const { postQuestion } = run.context.service;
  run.context.stateLock = lock.clock;
  run.context.service.postQuestion = async (body) => {
    await postQuestion(body);
    lock.hold();
  };

  const lost = await run.ask(...ASK_NEW);

  assert.deepEqual([lost.ok, lost.issue], [true, MADE]);
  assert.match(lost.stateNotKept, LOCK_HELD);
  lock.release();
  assert.equal(run.state().questions[MADE].asked, false);
  const [listed] = (await steps.start(run.context)).openQuestions;
  assert.deepEqual(['asked' in listed, listed.status], [false, 'Waiting for owner']);

  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE, already: true });
  assert.deepEqual(run.counts(), [1, 1, 1]);
  assert.equal('asked' in run.state().questions[MADE], false);
});

test('an issue of somebody else that carries the marker, or only quotes it, is never taken for the question', async () => {
  run.github.issues[7001] = openIssue('Not ours', { body: `Hello.\n\n${MARKER}`, author: 'a-stranger' });
  run.github.issues[7002] = openIssue('Quotes it', { body: `The marker ${MARKER} is in the middle.` });

  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE });
  assert.equal(run.github.issues[MADE].title, TITLE);
  assert.deepEqual(run.github.comments.map(({ issue }) => issue), [MADE]);
});

test('a question whose issue was closed gets a new issue when it is asked again', async () => {
  await run.ask(...ASK_NEW);
  run.github.issues[MADE].state = 'CLOSED';

  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE + 1 });
  assert.equal(run.service.state.questions.length, 2);
});
