import { mainFolder } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';

const settled = (shift) => steps.settled(mainFolder(), [`shift=${shift}`]);

test('TC-finish-in-flight-01 a shift of Done, Cancelled and a task Blocked only by an outside task is settled', async () => {
  fakeGitHub({ board: { 10: 'Done', 11: 'Cancelled', 12: 'Blocked' }, blockers: { 12: [[99, 'open']] } });

  assert.deepEqual(await settled('10,11,12'), { ok: true, settled: true, open: [] });
});

test('TC-finish-in-flight-01 a one-task shift that is Done is settled, and an empty shift is settled', async () => {
  fakeGitHub({ board: { 10: 'Done' } });

  assert.deepEqual(await settled('10'), { ok: true, settled: true, open: [] });
  assert.deepEqual(await settled(''), { ok: true, settled: true, open: [] });
});

const OPEN_CASES = [
  ['a', 'In review', 'in_review', 10, {}],
  ['b', 'In progress', 'in_progress', 10, {}],
  ['c', 'In test', 'in_test', 10, {}],
  ['d', 'Waiting for owner', 'waiting_owner', 10, {}],
  ['e', 'Todo', 'todo', 10, {}],
  ['f', 'Blocked', 'blocked_by_shift', 12, { 12: [[11, 'closed']] }],
  ['g', 'Blocked', 'blocked_by_shift', 12, { 12: [[11, 'open'], [99, 'open']] }],
  ['h', 'Blocked', 'blocked_without_blocker', 12, {}],
];

for (const [label, status, reason, issue, blockers] of OPEN_CASES) {
  test(`TC-finish-in-flight-02 (${label}) ${issue} ${status} keeps the shift open as ${reason}`, async () => {
    fakeGitHub({ board: { 10: 'Done', 11: 'Done', 12: 'Done', [issue]: status }, blockers });

    assert.deepEqual(await settled('10,11,12'), { ok: true, settled: false, open: [{ issue, status, reason }] });
  });
}

test('TC-finish-in-flight-02 a task missing from the board keeps the shift open', async () => {
  fakeGitHub({ board: { 10: 'Done' } });

  const result = await settled('10,11');

  assert.deepEqual(result.open, [{ issue: 11, status: '', reason: 'no_status' }]);
});

test('TC-finish-in-flight-03 a task released from the shift is ignored while it waits for the owner', async () => {
  fakeGitHub({ board: { 10: 'Done', 11: 'Waiting for owner', 12: 'Cancelled' } });

  assert.deepEqual(await settled('10,12'), { ok: true, settled: true, open: [] });
});

test('settled is read-only and refuses a missing or malformed shift', async () => {
  const github = fakeGitHub({ board: { 10: 'Done' } });

  for (const args of [[], ['shift=a,b'], ['shift=0']]) {
    const result = await steps.settled(mainFolder(), args);
    assert.equal(result.ok, false);
    assert.match(result.reason, /shift/);
  }
  assert.deepEqual(github.commands.filter((line) => /edit|--method|item-edit/.test(line)), []);
});
