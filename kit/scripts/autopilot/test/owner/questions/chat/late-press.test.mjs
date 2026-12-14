import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { DECIDE } from '../../../../owner/questions/answer.mjs';
import { markPosted, wasPosted } from '../../../../service/state.mjs';
import { TASK } from '../support.mjs';
import { NAMES, NAME_QUESTION, chatRun } from './support.mjs';

const KEEP = 'Keep the name';
const LATE = { issue: TASK, answer: 'Rename', question: NAME_QUESTION, options: NAMES, before: KEEP, decide: DECIDE };
const PLACE_QUESTION = 'Which place?';
const PLACES = ['The top (recommended)', 'The end'];

let run;

beforeEach(async () => {
  run = await chatRun();
  await run.ask(String(TASK), NAME_QUESTION, ...NAMES);
  assert.equal((await run.answered(String(TASK), KEEP)).ok, true);
  await run.moveTo('progress');
});

afterEach(() => run.service.close());

const askPlace = () => run.ask(String(TASK), PLACE_QUESTION, ...PLACES);
const column = () => run.github.board.get(TASK);

test('TC-answer-in-chat-03 a press after the answer of the chat is put on the issue and reported with it, and the card stays', async () => {
  const event = run.press(2, 'Rename');

  const { answered, failed } = await run.next();

  assert.deepEqual([answered, failed], [[LATE], []]);
  assert.deepEqual(run.commentsOf(TASK), [NAME_QUESTION, `Owner's answer:\n\n${KEEP}`, "Owner's answer:\n\nRename"]);
  assert.equal(event.acked, true);
  assert.equal(column(), 'In progress');
  assert.equal(run.service.state.rows[0].status, 'progress');
});

test('a late press whose acknowledgement failed comes again and still moves nothing', async () => {
  run.press(2, 'Rename');
  run.service.state.failingAcks = 1;

  const first = await run.next();
  const second = await run.next();

  assert.deepEqual(first.answered, [LATE]);
  assert.deepEqual(second.answered, [{ ...LATE, again: true }]);
  assert.equal(run.commentsOf(TASK).length, 3);
  assert.equal(column(), 'In progress');
});

test('a late press keeps the mark of a card that waits for its repeat', async () => {
  const key = `card ${TASK} abc`;
  markPosted(run.context.stateDir, key);
  run.press(2, 'Rename');

  await run.next();

  assert.equal(wasPosted(run.context.stateDir, key), true);
});

test('words typed in the bot after the answer of the chat are reported with it, and the card stays', async () => {
  run.type('Neither');

  const { answered } = await run.next();

  assert.deepEqual(answered, [{ ...LATE, answer: 'Neither' }]);
  assert.equal(run.commentsOf(TASK).at(-1), "Owner's answer (in Russian):\n\nNeither");
  assert.equal(column(), 'In progress');
});

test('a press the bot had before the answer of the chat was recorded is marked as crossed', async () => {
  run.press(2, 'Rename', { at: '2026-01-01T09:00:00.000Z' });

  const { answered } = await run.next();

  assert.deepEqual(answered, [{ ...LATE, crossed: true }]);
  assert.equal(column(), 'In progress');
});

test('a press on the question answered in the chat leaves a newer one of the issue open', async () => {
  await askPlace();
  run.press(2, 'Rename');

  const { answered } = await run.next();

  assert.deepEqual(answered, [LATE]);
  assert.equal(run.state().questions[TASK].question, PLACE_QUESTION);
  assert.equal(column(), 'Waiting for owner');

  run.press(1, PLACES[1]);
  const later = await run.next();

  assert.deepEqual(later.answered, [{ issue: TASK, answer: PLACES[1], question: PLACE_QUESTION, options: PLACES, decide: DECIDE }]);
  assert.equal(column(), 'Todo');
});

test('a press on the question answered in the chat moves nothing after a newer one was answered in the bot', async () => {
  await askPlace();
  run.press(1, PLACES[1]);
  await run.next();
  await run.moveTo('progress');
  run.press(2, 'Rename');

  const { answered } = await run.next();

  assert.deepEqual(answered, [LATE]);
  assert.equal(column(), 'In progress');
});

test('a press on an option no question of the chat has comes with the last answer of the chat alone', async () => {
  run.press(0, 'Something else');

  const { answered } = await run.next();

  assert.deepEqual(answered, [{ issue: TASK, answer: 'Something else', before: KEEP, decide: DECIDE }]);
  assert.equal(column(), 'In progress');
});
