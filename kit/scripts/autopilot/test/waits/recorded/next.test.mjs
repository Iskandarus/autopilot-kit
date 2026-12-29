import { inBlocked, runNext, task } from '../../steps/next-action/support.mjs';
import { issuesOf, rowOf } from '../next/support.mjs';
import { CLOSED_OTHERWISE, leftHere, linkOf, nameless, outside } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const LINK = linkOf(8199);
const OPEN = [{ link: LINK, state: 'open' }];
const OFF = { review: false, next: false };

async function nextOver({ prepare = () => {}, ...options }) {
  let github;
  const answer = await runNext({
    ...options,
    prepare: (parts) => {
      github = parts.model;
      github.issues[8199] = { state: 'CLOSED', labels: [] };
      prepare(parts);
    },
  });
  assert.deepEqual(leftHere(github), []);
  return { ...answer, github };
}

const backlogRow = (number) => ({ ...task(number), status: 'Backlog' });
const rows = () => ({
  issues: { 8001: task(8001), 8014: inBlocked(8014), 8020: backlogRow(8020), 8021: backlogRow(8021) },
  blockers: { 8001: [outside(8199)], 8014: [outside(8199)], 8020: [outside(8199)] },
});

test('TC-outside-blockers-named-01 an open blocker of another repository is named by its link, blocks the Todo row and keeps the Blocked one', async () => {
  const { result, actions } = await nextOver(rows());

  const [todo, blocked] = [rowOf(result.todo, 8001), rowOf(result.blocked, 8014)];
  assert.deepEqual([todo.waitsFor, blocked.waitsFor], [OPEN, OPEN]);
  assert.deepEqual(todo.blockedBy, []);
  assert.equal('blockedBy' in blocked, false);
  assert.deepEqual(actions[8001], { name: 'block', by: 'lead', reason: `waits for the open ${LINK}` });
  assert.deepEqual(actions[8014], { name: 'wait', by: null, reason: `waits for the open ${LINK}` });
  assert.deepEqual(issuesOf(result.backlog), [8021]);
});

test('TC-outside-blockers-named-01 with flow.next off the row to take has the same waitsFor and does not count as one that can start', async () => {
  const { result } = await nextOver({ ...rows(), flow: OFF });

  const { waitsFor, blockedBy } = rowOf(result.todo, 8001);
  assert.deepEqual({ waitsFor, blockedBy }, { waitsFor: OPEN, blockedBy: [] });
  assert.deepEqual(issuesOf(result.backlog), [8021]);
});

const inBlockedBy = (...blockers) => nextOver({ issues: { 8014: inBlocked(8014) }, blockers: { 8014: blockers } });

function assertStays({ result, github }) {
  assert.equal(github.board.get(8014), 'Blocked');
  assert.deepEqual(github.comments, []);
  assert.equal('freed' in result, false);
}

test('TC-outside-blockers-named-04 a Blocked row whose only blocker is closed as completed elsewhere gets unblock with the link', async () => {
  const answer = await inBlockedBy(outside(5, 'closed', 'completed'));

  assert.deepEqual(answer.actions[8014], { name: 'unblock', by: 'lead', reason: `every recorded blocker is closed: ${linkOf(5)}` });
  assert.equal('waitsFor' in rowOf(answer.result.blocked, 8014), false);
  assertStays(answer);
});

for (const { reason, state, why } of CLOSED_OTHERWISE) {
  test(`TC-outside-blockers-named-04 one closed elsewhere with the reason ${reason} goes to the Lead as ${state}`, async () => {
    const answer = await inBlockedBy(outside(5, 'closed', reason));

    assert.deepEqual(rowOf(answer.result.blocked, 8014).waitsFor, [{ link: linkOf(5), state, ...(why ? { reason: why } : {}) }]);
    assert.deepEqual(answer.actions[8014], { name: 'lead', by: 'lead', reason: `it waits for what needs a decision: ${linkOf(5)} is ${state}${why ? `, ${why}` : ''}` });
    assertStays(answer);
  });
}

test('a blocker elsewhere that is neither open nor closed is unknown', async () => {
  const { result, actions } = await inBlockedBy(outside(5, 'moved', 'completed'));

  assert.deepEqual(rowOf(result.blocked, 8014).waitsFor, [{ link: linkOf(5), state: 'unknown', reason: 'it is neither open nor closed' }]);
  assert.equal(actions[8014].name, 'lead');
});

test('closed blockers here and elsewhere are both named in the reason to unblock', async () => {
  const { actions } = await inBlockedBy([8198, 'closed', 'completed'], outside(5, 'closed', 'completed'));

  assert.equal(actions[8014].reason, `every recorded blocker is closed: 8198, ${linkOf(5)}`);
});

test('one blocker that names no repository makes the blockers of its row unreadable, whatever the others say', async () => {
  const blockers = [[8198, 'closed', 'completed'], nameless(8197)];
  const { result, actions } = await nextOver({ issues: { 8001: task(8001), 8014: inBlocked(8014) }, blockers: { 8001: blockers, 8014: blockers } });

  const expected = { name: 'lead', by: 'lead', reason: 'the blockers are not readable' };
  assert.deepEqual(actions, { 8001: expected, 8014: expected });
  assert.equal('blockedBy' in rowOf(result.todo, 8001), false);
  assert.match(result.warning, /dependencies of issue 8001 not readable/);
});

test('blockers here and elsewhere are counted together against the page that is read', async () => {
  const closed = Array.from({ length: 29 }, (none, index) => [8100 + index, 'closed', 'completed']);

  const { actions } = await inBlockedBy(...closed, outside(5, 'closed', 'completed'));

  assert.equal(actions[8014].reason, 'the blockers are not readable past the first 30');
});
