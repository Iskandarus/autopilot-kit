import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import fs, { mkdirSync, rmSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { afterEach, beforeEach, test } from 'node:test';
import { eventsPathOf, currentJournal } from '../../../../run/journal.mjs';
import { TASK } from '../support.mjs';
import { NAMES, NAME_QUESTION, chatRun } from './support.mjs';

const WORDS = 'Keep the old name.';
let run;

beforeEach(async () => {
  run = await chatRun();
  assert.equal((await run.ask(String(TASK), NAME_QUESTION, ...NAMES)).ok, true);
});

afterEach(() => run.service.close());

const eventsPath = () => eventsPathOf(currentJournal(run.context.root));

test('TC-event-log-write-never-fails-press-11 an answer in the chat is recorded while the events file is a folder', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  rmSync(eventsPath());
  mkdirSync(eventsPath());

  const answered = await run.answered(String(TASK), WORDS);

  assert.equal(warn.mock.calls.length, 1);
  assert.equal(answered.ok, true);
  assert.equal(answered.answer, WORDS);
  assert.equal(answered.question, NAME_QUESTION);
  assert.equal('questions' in run.state(), false);
  assert.equal(run.commentsOf(TASK).filter((text) => text.includes(WORDS)).length, 1);
});

test('TC-event-log-write-never-fails-press-11 a read of the events file that fails with EBUSY answers retry and records nothing', async (t) => {
  const path = eventsPath();
  const read = fs.readFileSync;
  const busy = t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (file === path) throw Object.assign(new Error('resource busy'), { code: 'EBUSY' });
    return read(file, ...rest);
  });
  syncBuiltinESMExports();
  t.after(() => {
    busy.mock.restore();
    syncBuiltinESMExports();
  });
  const before = run.state();

  const answered = await run.answered(String(TASK), WORDS);

  assert.equal(answered.ok, false);
  assert.equal(answered.retry, true);
  assert.match(answered.reason, /EBUSY|resource busy/);
  assert.equal(run.commentsOf(TASK).filter((text) => text.includes(WORDS)).length, 0);
  assert.deepEqual(run.state(), before);
});
