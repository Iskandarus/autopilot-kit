import { plantQuestion, runNext, task } from './support.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const X = { files: ['app/lib/x.dart'] };
const inProgress = (number, parts) => ({ ...task(number, parts), status: 'In progress' });
const AGENTS = (...lines) => ({ state: ['### 8001', '', ...lines.map((line) => `- agent: ${line}`)] });

test('TC-next-action-02 an open blocker is named and the Lead blocks the row', async () => {
  const { actions } = await runNext({ issues: { 8001: task(8001) }, blockers: { 8001: [[8199, 'open'], [8198, 'closed']] } });
  assert.deepEqual(actions[8001], { name: 'block', by: 'lead', reason: 'blocked by the open 8199' });
});

test('TC-next-action-02 a file shared with a task in flight is a wait that names both', async () => {
  const { actions } = await runNext({ issues: { 8001: task(8001, X), 8010: inProgress(8010, X) } });
  assert.deepEqual(actions[8001], { name: 'wait', by: null, reason: 'shares app/lib/x.dart with 8010, in flight' });
});

test('TC-next-action-02 with 2 of 3 places held the first free row begins and the second waits with the count', async () => {
  const { actions } = await runNext({ issues: { 8001: task(8001), 8002: task(8002), 8010: inProgress(8010), 8011: inProgress(8011) } });
  assert.equal(actions[8001].name, 'begin');
  assert.deepEqual(actions[8002], { name: 'wait', by: null, reason: 'no free place: 3 taken, 1 by rows above, the limit is 3' });
});

test('TC-next-action-02 of two rows that share a file the first begins and the second waits for it', async () => {
  const { actions } = await runNext({ atOnce: 2, issues: { 8001: task(8001, X), 8002: task(8002, X) } });
  assert.equal(actions[8001].name, 'begin');
  assert.deepEqual(actions[8002], { name: 'wait', by: null, reason: 'shares app/lib/x.dart with 8001, which begins first' });
});

test('a row given design takes no place and no file from the rows after it', async () => {
  const { actions } = await runNext({ atOnce: 1, issues: { 8001: task(8001, { files: ['app/lib/'], cases: null }), 8002: task(8002) } });
  assert.deepEqual([actions[8001].name, actions[8002].name], ['design', 'begin']);
});

test('a Backlog row gets its action when no Todo row can start', async () => {
  const { result, actions } = await runNext({ issues: { 8001: task(8001), 8002: { ...task(8002), status: 'Backlog' } }, blockers: { 8001: [[8199, 'open']] } });
  assert.deepEqual(result.backlog.map(({ issue }) => issue), [8002]);
  assert.deepEqual([actions[8001].name, actions[8002].name], ['block', 'begin']);
});

const QUESTIONS = [
  ['waits for the owner while it is unanswered', {}, { name: 'wait', by: 'owner', reason: 'the owner has not answered its question' }],
  ['goes to the Lead while it was not asked', { asked: false }, { name: 'lead', by: 'lead', reason: 'its question was not asked yet: the owner has not seen it' }],
];

for (const [name, extra, expected] of QUESTIONS) {
  test(`a question of a row to take and of a blocked one ${name}`, async () => {
    const { actions } = await runNext({
      issues: { 8001: task(8001), 8014: { ...task(8014), status: 'Blocked' } },
      blockers: { 8014: [[8198, 'closed']] },
      prepare: ({ context }) => [8001, 8014].forEach((issue) => plantQuestion(context, issue, extra)),
    });
    assert.deepEqual(actions, { 8001: expected, 8014: expected });
  });
}

test('an answered question holds no row', async () => {
  const { actions } = await runNext({ issues: { 8001: task(8001) }, prepare: ({ context }) => plantQuestion(context, 8001, { answeredBy: 7 }) });
  assert.equal(actions[8001].name, 'begin');
});

const AT_WORK = [
  [['a1 | core 8001 | sonnet | 09:10 | 5000'], 'wait', 'core'],
  [['a1 | test-designer | opus', 'a2 | core | sonnet | 09:10 | 5000 | ended'], 'wait', 'test-designer'],
  [['a1 | qa-desktop | sonnet', 'a2 | qa-mobile | sonnet'], 'wait', 'desktop, mobile'],
  [['a1 | opus high'], 'lead', 'lead'],
  [['a1 | core | sonnet | 09:10 | 5000 | ended'], 'begin', 'core'],
];

for (const [lines, name, by] of AT_WORK) {
  test(`the agent line ${lines.join(' and ')} gives ${name}, ${by}`, async () => {
    const { actions } = await runNext({ issues: { 8001: task(8001) }, run: AGENTS(...lines) });
    assert.deepEqual([actions[8001].name, actions[8001].by], [name, by]);
    if (name === 'wait') assert.match(actions[8001].reason, /a1/);
  });
}

const TO_LEAD = [
  ['Files / modules with no path in a folder', { files: ['README.md'] }, 'its Files / modules name no path in a folder, so what it overlaps is not known'],
  ['only its sub-issues as the criterion', { doneWhen: '- Every sub-issue is closed.' }, 'its only criterion names its sub-issues'],
];

for (const [name, parts, reason] of TO_LEAD) {
  test(`a row with ${name} goes to the Lead`, async () => {
    const { actions } = await runNext({ issues: { 8001: task(8001, parts) } });
    assert.deepEqual(actions[8001], { name: 'lead', by: 'lead', reason });
  });
}

test('dependencies and a journal that cannot be read give the Lead the row with the reason', async () => {
  const dependencies = await runNext({ issues: { 8001: task(8001) }, failing: ['gh api repos/{owner}/{repo}/issues/8001/dependencies'] });
  const journal = await runNext({ issues: { 8001: task(8001) }, prepare: ({ model }) => writeFileSync(join(model.commonDir, 'autopilot', 'run-2026-12-01-0900.events.jsonl'), 'null\n{"event":"round","issue":8001}\n') });

  assert.deepEqual(dependencies.actions[8001], { name: 'lead', by: 'lead', reason: 'the dependencies are not readable' });
  assert.equal(journal.actions[8001].name, 'lead');
  assert.match(journal.actions[8001].reason, /^its state could not be read: /);
});
