import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { ensureDecisions } from '../../../run/decisions/files.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { LOCK_HELD, busyState, heldLock } from '../../service/state/held-lock.mjs';
import { ASK_NEW, MADE, OPTIONS, QUESTION, TASK, TITLE, questionRun } from './support.mjs';

const BOTH = 'Name an issue or use --new "<title>", not both. Nothing was posted.';
const NO_ISSUE = 'Name the issue by its number, or ask a question that belongs to no task with --new "<title>". Nothing was posted.';
const NO_WORDS = '--new needs a title and a question. Nothing was posted.';

let run;

beforeEach(async () => {
  run = await questionRun();
});

afterEach(() => run.service.close());

function assertNothingDone(result) {
  assert.equal(result.ok, false);
  assert.equal('issue' in result, false);
  assert.deepEqual(run.counts(), [0, 0, 0]);
  assert.deepEqual([...run.github.board], [[TASK, 'In progress']]);
}

const REFUSED = [
  ['an issue and --new', [String(TASK), '--new', 'T', 'Q?'], BOTH],
  ['--new and an issue after it', ['--new', 'T', String(TASK), 'Q?'], BOTH],
  ['no issue and no --new', [QUESTION, OPTIONS[0]], NO_ISSUE],
  ['--new with a title and no question', ['--new', 'T'], NO_WORDS],
  ['--new alone', ['--new'], NO_WORDS],
  ['--new with a blank title', ['--new', ' ', QUESTION], NO_WORDS],
  ['--new with a flag where its title goes', ['--new', '--decisions-read', 'T', QUESTION], NO_WORDS],
  ['--new twice', ['--new', 'T', '--new', QUESTION], NO_WORDS],
];

for (const [name, args, reason] of REFUSED) {
  test(`TC-question-outlives-session-04 ask with ${name} is refused and posts nothing`, async () => {
    const result = await run.ask(...args);

    assertNothingDone(result);
    assert.equal(result.reason, reason);
  });
}

test('TC-question-outlives-session-04 ask --new whose first option is not the recommended one is refused and posts nothing', async () => {
  const result = await run.ask('--new', TITLE, QUESTION, 'Keep it open', 'Close it (recommended)');

  assertNothingDone(result);
  assert.match(result.reason, /^The English side is wrong/);
});

test('TC-question-outlives-session-04 ask --new over a decision with the same words is refused, and asks once it was read', async () => {
  const entry = 'A finished parent issue is closed without a question';
  const args = ['--new', TITLE, 'May the finished parent issue be closed?', ...OPTIONS];
  startJournal(run.context.root);
  writeFileSync(ensureDecisions(run.context.root), `- ${entry}\n`);

  const result = await run.ask(...args);

  assertNothingDone(result);
  assert.deepEqual(result.decisions, [entry]);

  assert.deepEqual(await run.ask(...args, '--decisions-read'), { ok: true, issue: MADE });
  assert.deepEqual(run.counts(), [1, 1, 1]);
});

test('TC-question-outlives-session-04 ask --new while the lock of the state file is held is refused to be called again, and asks once it is free', async () => {
  const lock = heldLock(run.context);
  run.context.stateLock = lock.clock;
  lock.hold();

  const result = await run.ask(...ASK_NEW);

  assertNothingDone(result);
  assert.equal(result.retry, true);
  assert.match(result.reason, /^This call sent nothing to the owner/);
  assert.match(result.reason, LOCK_HELD);

  lock.release();
  assert.deepEqual(await run.ask(...ASK_NEW), { ok: true, issue: MADE });
});

test('ask --new while the state file cannot be read makes no issue', async (t) => {
  busyState(t, run.context);

  const result = await run.ask(...ASK_NEW);

  assertNothingDone(result);
  assert.equal(result.retry, true);
});

test('ask --new makes no issue when the open ones cannot be listed', async () => {
  run.github.restRefusal = 'refused by the test';

  const result = await run.ask(...ASK_NEW);

  assertNothingDone(result);
  assert.equal(result.retry, true);
  assert.match(result.reason, /refused by the test.*Nothing was sent to the owner/);
});
