import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { DECIDE } from '../../../../owner/questions/answer.mjs';
import { steps } from '../../../../skill.mjs';
import { LOCK_HELD, heldLock } from '../../../service/state/held-lock.mjs';
import { ASK_NEW, MADE, OPTIONS, QUESTION, TASK } from '../support.mjs';
import { NAMES, NAME_QUESTION, chatRun } from './support.mjs';

const USAGE = 'Name the issue and the owner\'s words: answered <issue> "<answer>".';
const NOTHING_OPEN = `Issue ${TASK} has no open question, so nothing was recorded. Put a word of the owner on a task with comment.`;
const ASK_NAME = [String(TASK), NAME_QUESTION, ...NAMES];

let run;

beforeEach(async () => {
  run = await chatRun();
});

afterEach(() => run.service.close());

const ASKED = [
  { of: 'of no task', args: ASK_NEW, issue: MADE, noTask: { noTask: true } },
  { of: 'of a task', args: [String(TASK), QUESTION, ...OPTIONS], issue: TASK, noTask: {} },
];
const SAID = [
  { words: OPTIONS[1], heading: "Owner's answer:" },
  { words: 'Only after the release', heading: "Owner's answer (in Russian):" },
];

for (const { of, args, issue, noTask } of ASKED) {
  for (const { words, heading } of SAID) {
    test(`TC-answer-in-chat-01 "${words}" said in the chat closes the question ${of}`, async () => {
      assert.equal((await run.ask(...args)).ok, true);

      assert.deepEqual(await run.answered(String(issue), words), { ok: true, issue, answer: words, question: QUESTION, options: OPTIONS, ...noTask, decide: DECIDE });

      assert.deepEqual(run.commentsOf(issue), [QUESTION, `${heading}\n\n${words}`]);
      assert.equal(run.github.board.get(issue), 'Todo');
      assert.deepEqual(run.logged().map(({ ts, ...event }) => event), [{ event: 'answered', issue, via: 'chat' }]);
      assert.equal('openQuestions' in await steps.start(run.context), false);
    });
  }
}

test('TC-answer-in-chat-02 the card of a task in work stays in In progress', async () => {
  await run.ask(...ASK_NAME);
  await run.moveTo('progress');

  assert.deepEqual(await run.answered(String(TASK), 'Rename'), { ok: true, issue: TASK, answer: 'Rename', question: NAME_QUESTION, options: NAMES, decide: DECIDE });

  assert.deepEqual(run.commentsOf(TASK), [NAME_QUESTION, "Owner's answer:\n\nRename"]);
  assert.equal(run.github.board.get(TASK), 'In progress');
  assert.equal(run.service.state.rows[0].status, 'progress');
  assert.equal('questions' in run.state(), false);
});

test('TC-answer-in-chat-04 an issue with no open question is refused with the step for a word of the owner', async () => {
  assert.deepEqual(await run.answered(String(TASK), 'Rename'), { ok: false, reason: NOTHING_OPEN });
  assert.deepEqual([run.github.comments, run.github.board.get(TASK)], [[], 'In progress']);
});

for (const args of [[], [String(TASK)], [String(TASK), '  '], ['Rename'], ['0', 'Rename'], [String(TASK), 'Rename', 'it']]) {
  test(`TC-answer-in-chat-04 answered with ${JSON.stringify(args)} is refused with its usage`, async () => {
    await run.ask(...ASK_NAME);

    assert.deepEqual(await run.answered(...args), { ok: false, reason: USAGE });

    assert.deepEqual(run.commentsOf(TASK), [NAME_QUESTION]);
    assert.equal(run.github.board.get(TASK), 'Waiting for owner');
  });
}

test('TC-answer-in-chat-04 a held lock of the state file posts nothing, and the same call posts one comment once it is free', async () => {
  const lock = heldLock(run.context);
  run.context.stateLock = lock.clock;
  await run.ask(...ASK_NAME);
  lock.hold();

  const refused = await run.answered(String(TASK), 'Rename');
  lock.release();

  assert.deepEqual([refused.ok, refused.retry], [false, true]);
  assert.match(refused.reason, LOCK_HELD);
  assert.deepEqual(run.commentsOf(TASK), [NAME_QUESTION]);
  assert.equal(run.github.board.get(TASK), 'Waiting for owner');

  assert.equal((await run.answered(String(TASK), 'Rename')).ok, true);
  assert.deepEqual(run.commentsOf(TASK), [NAME_QUESTION, "Owner's answer:\n\nRename"]);
});

test('a card that did not move leaves the question open, and the same call finishes without a second comment or event', async () => {
  await run.ask(...ASK_NAME);
  run.github.writesRefused = true;

  const refused = await run.answered(String(TASK), 'Rename');

  assert.deepEqual([refused.ok, refused.retry], [false, true]);
  assert.equal(run.state().questions[TASK].question, NAME_QUESTION);

  run.github.writesRefused = false;
  assert.equal((await run.answered(String(TASK), 'Rename')).ok, true);
  assert.deepEqual(run.commentsOf(TASK), [NAME_QUESTION, "Owner's answer:\n\nRename"]);
  assert.equal(run.github.board.get(TASK), 'Todo');
  assert.equal(run.logged().length, 1);
});

test('a repeated call records nothing and names the answer it finds', async () => {
  await run.ask(...ASK_NAME);
  await run.answered(String(TASK), 'Rename');
  await run.moveTo('progress');

  const { ok, reason, lastAnswer } = await run.answered(String(TASK), 'Rename');

  assert.deepEqual([ok, reason], [false, NOTHING_OPEN]);
  assert.deepEqual([lastAnswer.question, lastAnswer.answer], [NAME_QUESTION, 'Rename']);
  assert.equal(run.commentsOf(TASK).length, 2);
  assert.equal(run.github.board.get(TASK), 'In progress');
});

test('the same words answer the same question asked anew', async () => {
  await run.ask(...ASK_NAME);
  await run.answered(String(TASK), 'Rename');
  await run.ask(...ASK_NAME);

  assert.equal((await run.answered(String(TASK), 'Rename')).ok, true);

  assert.deepEqual(run.commentsOf(TASK).filter((text) => text.startsWith("Owner's answer")).length, 2);
  assert.equal(run.github.board.get(TASK), 'Todo');
});

test('a question the bot never got is closed by an answer in the chat', async () => {
  run.service.state.refused.add('question');
  assert.equal((await run.ask(...ASK_NEW)).ok, false);

  assert.equal((await run.answered(String(MADE), OPTIONS[1])).ok, true);

  assert.equal('openQuestions' in await steps.start(run.context), false);
});

test('the memory keeps the last 20 questions answered in the chat', async () => {
  for (let at = 1; at <= 21; at += 1) {
    await run.ask(String(TASK), `Which name, ${at}?`, ...NAMES);
    assert.equal((await run.answered(String(TASK), 'Rename')).ok, true);
  }

  const kept = run.state().answeredInChat.map(({ question }) => question);

  assert.deepEqual([kept.length, kept[0], kept.at(-1)], [20, 'Which name, 2?', 'Which name, 21?']);
});
