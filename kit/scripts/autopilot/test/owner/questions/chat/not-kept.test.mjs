import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { DECIDE } from '../../../../owner/questions/answer.mjs';
import { eventsPathOf, startJournal } from '../../../../run/journal.mjs';
import { LOCK_HELD, heldLock } from '../../../service/state/held-lock.mjs';
import { TASK } from '../support.mjs';
import { NAMES, NAME_QUESTION, chatRun } from './support.mjs';

const KEEP = 'Keep the name';
const FOLDER_QUESTION = 'What about the folder?';
const FOLDER_ITEM = { issue: TASK, answer: 'Rename', question: FOLDER_QUESTION, decide: DECIDE };

let run;

beforeEach(async () => {
  run = await chatRun();
});

afterEach(() => run.service.close());

const column = () => run.github.board.get(TASK);

async function answerName() {
  await run.ask(String(TASK), NAME_QUESTION, ...NAMES);
  assert.equal((await run.answered(String(TASK), KEEP)).ok, true);
  await run.moveTo('progress');
}

async function askUnkept() {
  const lock = heldLock(run.context);
  const { postQuestion } = run.context.service;
  run.context.stateLock = lock.clock;
  run.context.service.postQuestion = async (body) => {
    await postQuestion(body);
    lock.hold();
  };
  const asked = await run.ask(String(TASK), FOLDER_QUESTION, 'Leave it (recommended)', 'Rename');
  lock.release();
  run.context.service.postQuestion = postQuestion;
  assert.equal(asked.ok, true);
  assert.match(asked.stateNotKept, LOCK_HELD);
  assert.equal('questions' in run.state(), false);
  assert.equal(column(), 'Waiting for owner');
}

function loseAnsweredEvent() {
  const path = eventsPathOf(startJournal(run.context.root));
  writeFileSync(path, readFileSync(path, 'utf8').split('\n').filter((line) => !line.includes('"event":"answered"')).join('\n'));
  assert.deepEqual(run.logged(), []);
}

test('a press on an option two questions share answers the newer one of the log when the state did not keep it', async () => {
  await answerName();
  await askUnkept();
  run.press(1, 'Rename');

  const { answered } = await run.next();

  assert.deepEqual(answered, [FOLDER_ITEM]);
  assert.equal(column(), 'Todo');
});

test('a press on the question of the chat moves nothing once the question the state did not keep is answered', async () => {
  await answerName();
  await askUnkept();
  run.press(1, 'Rename');
  await run.next();
  await run.moveTo('progress');
  run.press(2, 'Rename');

  const { answered } = await run.next();

  assert.deepEqual(answered, [{ issue: TASK, answer: 'Rename', question: NAME_QUESTION, options: NAMES, before: KEEP, decide: DECIDE }]);
  assert.equal(column(), 'In progress');
});

for (const { when, before } of [{ when: 'the first of its issue', before: async () => {} }, { when: 'asked after one the chat has answered', before: answerName }]) {
  test(`an answer in the chat closes a question the state did not keep, ${when}`, async () => {
    await before();
    await askUnkept();

    assert.deepEqual(await run.answered(String(TASK), 'Rename'), { ok: true, ...FOLDER_ITEM });

    assert.equal(run.commentsOf(TASK).at(-1), "Owner's answer (in Russian):\n\nRename");
    assert.equal(column(), 'Todo');
    const { ok, lastAnswer } = await run.answered(String(TASK), 'Rename');
    assert.deepEqual([ok, lastAnswer.question, lastAnswer.answer], [false, FOLDER_QUESTION, 'Rename']);
  });
}

test('a question answered in the chat is not open again when its answered event is missing from the log', async () => {
  await answerName();
  loseAnsweredEvent();
  run.press(2, 'Rename');

  const { answered } = await run.next();
  loseAnsweredEvent();

  assert.deepEqual(answered.map(({ before }) => before), [KEEP]);
  assert.equal(column(), 'In progress');
  assert.equal((await run.answered(String(TASK), 'Rename')).ok, false);
});
