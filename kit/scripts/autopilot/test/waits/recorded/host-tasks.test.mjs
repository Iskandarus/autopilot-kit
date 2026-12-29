import { hosted, task } from '../../host/tasks/support.mjs';
import { waiting } from '../next/support.mjs';
import { CLOSED_OTHERWISE, leftHere, linkOf, nameless, outside } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const PASSED = 'Blocked until: 2026-12-30T08:00:00Z';
const LINK = linkOf(600);
const TO_TAKE = [['Todo', {}], ['Backlog', {}], ['Todo', { labels: ['reopened'] }]];
const STATUSES = [...TO_TAKE, ['Blocked', {}]];
const nameOf = ([status, { labels = [] }]) => [status, ...labels].join(' ');

/** What host-tasks says of row 601 with these blockers beside a free row 600, whose number the blocker elsewhere has. */
async function answerFor(blockers, issue) {
  const { github, writes, hostTasks } = await hosted({ issues: { 600: task('Todo'), 601: issue }, blockers: { 601: blockers } });
  const answer = await hostTasks();
  assert.deepEqual(leftHere(github), []);
  return { ...answer, writes: writes() };
}

for (const row of STATUSES) {
  for (const { given, state, why } of [{ given: outside(600), state: 'open' }, ...CLOSED_OTHERWISE.map(({ reason, ...shown }) => ({ given: outside(600, 'closed', reason), ...shown }))]) {
    test(`a ${nameOf(row)} row with a blocker elsewhere that is ${state}${given[2] ? ` by ${given[2]}` : ''} waits for its link and cannot be taken`, async () => {
      const { takeable, waiting: rows, warnings, writes } = await answerFor([given], task(...row));

      assert.deepEqual(takeable, [600]);
      assert.deepEqual(rows, [{ issue: 601, title: 'Task 601', waitsFor: [{ link: LINK, state, ...(why ? { reason: why } : {}) }] }]);
      assert.deepEqual([warnings, writes], [[], []]);
    });
  }

  test(`a ${nameOf(row)} row whose blocker elsewhere is completed can be taken`, async () => {
    const { takeable, waiting: rows, warnings } = await answerFor([outside(600, 'closed', 'completed')], task(...row));

    assert.deepEqual([takeable, rows, warnings], [[600, 601], [], []]);
  });

  test(`a ${nameOf(row)} row with a blocker that names no repository is only named in warnings`, async () => {
    const { takeable, waiting: rows, warnings } = await answerFor([[8198, 'closed', 'completed'], nameless(600)], task(...row));

    assert.deepEqual([takeable, rows], [[600], []]);
    assert.deepEqual(warnings, ['issue 601 is not counted as a task that can be taken: the blockers are not readable']);
  });
}

test('open blockers here and elsewhere with one number are each named by their own link', async () => {
  const { takeable, waiting: rows } = await answerFor([[600, 'open'], outside(600)], task('Todo'));

  assert.deepEqual(takeable, [600]);
  assert.deepEqual(rows[0].waitsFor, [{ link: 'https://github.com/owner/repo/issues/600', state: 'open' }, { link: LINK, state: 'open' }]);
});

test('a Blocked row whose moment has come waits for its open blocker elsewhere and is freed once that is completed', async () => {
  const before = await answerFor([outside(600)], waiting([PASSED]));
  const after = await answerFor([outside(600, 'closed', 'completed')], waiting([PASSED]));

  assert.deepEqual([before.takeable, before.freed, before.warnings, before.writes], [[600], [], [], []]);
  assert.deepEqual(before.waiting[0].waitsFor, [{ link: LINK, state: 'open' }]);
  assert.deepEqual([after.takeable, after.freed.map(({ issue }) => issue), after.waiting], [[600, 601], [601], []]);
});

for (const [given, warning, waitsFor] of [
  [outside(600, 'closed', 'not_planned'), /^issue 601 stays in Blocked .* is cancelled$/, [{ link: LINK, state: 'cancelled' }]],
  [nameless(600), /^issue 601 stays in Blocked .*the blockers are not readable$/, undefined],
]) {
  test(`a Blocked row whose moment has come is not freed over a blocker ${given[3] ? 'elsewhere that was dropped' : 'that names no repository'}`, async () => {
    const { takeable, freed, waiting: rows, warnings, writes } = await answerFor([given], waiting([PASSED]));

    assert.deepEqual([takeable, freed, writes], [[600], [], []]);
    assert.deepEqual(rows[0]?.waitsFor, waitsFor);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], warning);
  });
}
