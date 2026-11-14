process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { clockAt, headingsOf, sandboxRun } from './support.mjs';

let run;

afterEach(() => run.close());

test('TC-journal-per-session-01 start writes the four sections in order, prints journal and decisions, and a second start leaves both files byte-identical', async () => {
  run = await sandboxRun();
  clockAt('2026-10-20T09:00:00.000Z');

  const first = await steps.start(run.context);
  const journal = readFileSync(first.journal, 'utf8');
  const decisions = first.decisions.map((path) => readFileSync(path, 'utf8'));
  const second = await steps.start(run.context);

  assert.deepEqual(headingsOf(journal), ['Open items', 'State', 'Previous session', 'This session']);
  assert.deepEqual(first.decisions, [join(run.folder, 'decisions', 'common.md'), join(run.folder, 'decisions', 'lead.md')]);
  assert.deepEqual(first.decisions.map(existsSync), [true, true]);
  assert.equal(second.journal, first.journal);
  assert.deepEqual(second.decisions, first.decisions);
  assert.equal(readFileSync(first.journal, 'utf8'), journal);
  assert.deepEqual(first.decisions.map((path) => readFileSync(path, 'utf8')), decisions);
});
