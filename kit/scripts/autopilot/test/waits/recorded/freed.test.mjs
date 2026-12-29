import { cardMoves, DONE, editsOf, issuesOf, project, rowOf, waiting } from '../next/support.mjs';
import { linkOf, nameless, outside } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const PASSED = 'Blocked until: 2026-12-30T08:00:00Z';
const LINK = linkOf(8199);
const LINE = `Blocked by: ${LINK}`;

function assertUntouched(github, body) {
  assert.equal(github.board.get(594), 'Blocked');
  assert.deepEqual([github.comments, cardMoves(github), editsOf(github, 594)], [[], [], []]);
  assert.equal(github.issues[594].body, body);
}

const STAYING = [
  { name: 'open', blocker: outside(8199), waitsFor: [{ link: LINK, state: 'open' }], warning: null },
  { name: 'closed as not planned', blocker: outside(8199, 'closed', 'not_planned'), waitsFor: [{ link: LINK, state: 'cancelled' }], warning: `issue 594 stays in Blocked though what its lines name is done: it waits for what needs a decision: ${LINK} is cancelled` },
  { name: 'recorded with no repository', blocker: nameless(8199), waitsFor: undefined, warning: 'issue 594 stays in Blocked though what its lines name is done: the blockers are not readable' },
];

for (const { name, blocker, waitsFor, warning } of STAYING) {
  test(`TC-outside-blockers-named-05 a passed moment frees nothing while a blocker elsewhere is ${name}, and frees once that is completed`, async () => {
    const { github, next } = await project({ issues: { 594: waiting([PASSED]) }, blockers: { 594: [blocker] } });
    const { body } = github.issues[594];

    const before = await next();

    assert.deepEqual(rowOf(before.blocked, 594).waitsFor, waitsFor);
    assert.equal(before.warning, warning);
    assert.equal('freed' in before, false);
    assertUntouched(github, body);

    github.blockers[594] = [outside(8199, 'closed', 'completed')];
    const after = await next();

    assert.deepEqual(issuesOf(after.freed), [594]);
    assert.equal('waitsFor' in rowOf(after.todo, 594), false);
    assert.equal(github.board.get(594), 'Todo');
    assert.equal(github.comments.length, 1);
  });
}

for (const status of ['Blocked', 'Todo']) {
  test(`TC-outside-blockers-named-05 an open issue that a line and a blocker of a ${status} row both name is in waitsFor once`, async () => {
    const blocker = [8199, 'open', null, 'Other-Owner/other-repo'];
    const { next } = await project({ issues: { 594: waiting([PASSED, LINE], { status }) }, blockers: { 594: [blocker] }, elsewhere: { 8199: { state: 'open' } }, flow: { review: false, next: true } });

    const answer = await next();

    const { waitsFor } = rowOf([...answer.blocked, ...answer.todo], 594);
    assert.deepEqual(waitsFor, [{ link: LINK, state: 'open' }]);
  });
}

test('of a line that is done and a blocker for the same issue that is not, the one not done holds the card', async () => {
  const { github, next } = await project({ issues: { 594: waiting([LINE]) }, blockers: { 594: [outside(8199)] }, elsewhere: { 8199: DONE } });
  const { body } = github.issues[594];

  const answer = await next();

  assert.deepEqual(rowOf(answer.blocked, 594).waitsFor, [{ link: LINK, state: 'open' }]);
  assertUntouched(github, body);
});
