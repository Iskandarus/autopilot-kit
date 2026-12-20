import { ISSUE, SESSION, arrange, entryOf, ledgerEntries, merge, seed, startRun } from './support.mjs';
import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { missingHandoffNote } from '../../../run/handoff/missing.mjs';
import { steps } from '../../../skill.mjs';

let run;
let entries;

beforeEach(async () => {
  run = await arrange();
  entries = [
    entryOf('task-1', { session: SESSION, task: ISSUE }),
    entryOf('task-2', { session: 'sess-Z', task: ISSUE, keep: 'for the owner' }),
    entryOf('other-task', { session: SESSION, task: 107 }),
    entryOf('cut', { session: 'sess-cut' }),
    entryOf('current', { session: SESSION }),
    entryOf('legacy'),
    entryOf('foreign', { session: SESSION, task: ISSUE, project: 'other-project' }),
  ];
  seed(entries);
});

afterEach(() => run.close());

const stateOf = (name) => ledgerEntries().find((entry) => entry.path === entries.find((entry) => entry.path.includes(`${name}-`)).path);
const untouched = (...names) => names.forEach((name) => assert.deepEqual(stateOf(name), entries.find((entry) => entry.path.includes(`${name}-`))));

test('TC-leftovers-marks-02 the merged close of a task marks only its in-use entries left and answers the count', async () => {
  const merged = await merge(run);

  assert.deepEqual(merged.ledger, { ok: true, marked: 2 });
  assert.deepEqual(['task-1', 'task-2'].map((name) => stateOf(name).state), ['left', 'left']);
  assert.equal(stateOf('task-2').keep, 'for the owner');
  untouched('other-task', 'cut', 'current', 'legacy', 'foreign');
});

test('TC-leftovers-marks-02 status cancelled marks only the entries of that task left', async () => {
  const answer = await steps.status(run.context, [String(ISSUE), 'cancelled']);

  assert.deepEqual(answer.ledger, { ok: true, marked: 2 });
  assert.deepEqual(['task-1', 'task-2'].map((name) => stateOf(name).state), ['left', 'left']);
  untouched('other-task', 'cut', 'current', 'legacy', 'foreign');
});

test('TC-leftovers-marks-02 another status does not mark the ledger', async () => {
  const answer = await steps.status(run.context, [String(ISSUE), 'blocked']);

  assert.equal(answer.ledger, undefined);
  assert.deepEqual(ledgerEntries(), entries);
});

test('TC-leftovers-marks-02 start marks the in-use entries of a cut session left with the reason session cut, never the current session', async () => {
  process.env.CLAUDE_CODE_SESSION_ID = 'sess-cut';
  const first = await startRun(run.context);
  appendFileSync(first.journal, `\n${missingHandoffNote('sess-cut')}\n`);
  process.env.CLAUDE_CODE_SESSION_ID = SESSION;

  const second = await startRun(run.context);

  assert.deepEqual(second.handoffMissing, ['sess-cut']);
  assert.deepEqual(second.ledger, { ok: true, marked: 1 });
  assert.equal(stateOf('cut').state, 'left');
  assert.equal(stateOf('cut').leftWhy, 'session cut');
  assert.ok(Number.isFinite(Date.parse(stateOf('cut').leftAt)));
  untouched('task-1', 'task-2', 'other-task', 'current', 'legacy', 'foreign');
});

test('TC-leftovers-marks-04 the merged close and status cancelled mark the entries of this project only, never those of another project of the machine', async () => {
  seed([entryOf('mine', { task: ISSUE }), entryOf('foreign', { task: ISSUE, project: 'other-project' })]);
  const kept = ledgerEntries()[1];

  const merged = await merge(run);
  assert.deepEqual(merged.ledger, { ok: true, marked: 1 });
  assert.deepEqual(ledgerEntries().map((entry) => entry.state), ['left', 'in use']);
  assert.deepEqual(ledgerEntries()[1], kept);

  seed([entryOf('mine', { task: ISSUE }), kept]);
  const cancelled = await steps.status(run.context, [String(ISSUE), 'cancelled']);
  assert.deepEqual(cancelled.ledger, { ok: true, marked: 1 });
  assert.deepEqual(ledgerEntries().map((entry) => entry.state), ['left', 'in use']);
  assert.deepEqual(ledgerEntries()[1], kept);
});
