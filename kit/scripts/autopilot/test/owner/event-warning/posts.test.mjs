import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { startJournal } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { failure, replaceFs } from '../../service/state/support.mjs';
import { NAMES, NAME_QUESTION, chatRun } from '../questions/chat/support.mjs';
import { TASK } from '../questions/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';
import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';

const HELD = 'EBUSY: the file is held by another process';
const PR = 7205;
const BRANCH = 'flutter/pause-upload';
let run;

beforeEach(async () => {
  run = await chatRun();
});

afterEach(() => run.service.close());

function holdLog(t) {
  const warn = t.mock.method(console, 'warn', () => {});
  replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('.events.jsonl')) throw failure('EBUSY');
    return original(path, ...rest);
  });
  return () => warn.mock.calls.map((call) => call.arguments[0]);
}

test('TC-one-event-log-guard-05 ask answers as with a writable log and warns once with its text', async (t) => {
  const warnings = holdLog(t);

  const asked = await run.ask(String(TASK), NAME_QUESTION, ...NAMES);

  assert.deepEqual(asked, { ok: true });
  assert.deepEqual(warnings(), [`The ask event of issue ${TASK} was not written: ${HELD}. The owner has the post all the same; the figures of the run miss it, and the answer may come back with an older question.`]);
});

test('TC-one-event-log-guard-05 an answer given in the chat is recorded and warns once with its text', async (t) => {
  assert.equal((await run.ask(String(TASK), NAME_QUESTION, ...NAMES)).ok, true);
  const warnings = holdLog(t);

  const answered = await run.answered(String(TASK), 'Keep the old name.');

  assert.equal(answered.ok, true);
  assert.equal(answered.answer, 'Keep the old name.');
  assert.deepEqual(warnings(), [`The answered event of issue ${TASK} was not written: ${HELD}. The answer is recorded all the same; the figures of the run miss it.`]);
});

test('TC-one-event-log-guard-05 ready hands the task over and warns once with its text', async (t) => {
  const service = await fakeService({ rows: [{ issue: TASK, title: 'Pause an upload', status: 'review' }] });
  t.after(() => service.close());
  const github = fakeGitHub({ issues: { [TASK]: { state: 'OPEN', labels: [], title: 'Pause an upload' } }, board: { [TASK]: 'In review' }, pulls: { [PR]: { branch: BRANCH } } });
  const context = { ...mainFolder(), service: service.client() };
  worktreeFolder(context.root, BRANCH);
  startJournal(context.root);
  const warnings = holdLog(t);

  const ready = await steps.ready(context, [String(TASK), String(PR), 'Adds pause.']);

  assert.deepEqual(ready, { ok: true });
  assert.deepEqual(warnings(), [`The ready event of issue ${TASK} was not written: ${HELD}. The owner has the post all the same; the figures of the run miss it.`]);
});
