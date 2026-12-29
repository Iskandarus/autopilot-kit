import { cardMoves, DONE, editsOf, FLOW, issuesOf, LINK, linkOf, otherReads, project, readOf, rowOf, SOON, waiting } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const LINE = `Blocked by: ${LINK}`;
const SECOND = linkOf(600);
const LIMIT = 'gh: API rate limit already exceeded (HTTP 403)';

function assertUntouched(github, body, issue = 594) {
  assert.equal(github.board.get(issue), 'Blocked');
  assert.deepEqual(github.comments, []);
  assert.deepEqual(cardMoves(github), []);
  assert.deepEqual(editsOf(github, issue), []);
  assert.equal(github.issues[issue].body, body);
}

const OPEN = [
  { name: 'a second link still open', lines: [LINE, `Blocked by: ${SECOND}`], waitsFor: [{ link: SECOND, state: 'open' }], end: ({ github }) => { github.elsewhere['other-owner/other-repo#600'] = DONE; } },
  { name: 'a moment one second ahead', lines: [LINE, `Blocked until: ${SOON}`], waitsFor: [{ until: SOON, state: 'open' }], end: ({ context }) => { context.clock = { now: () => Date.parse(SOON) }; } },
  { name: 'a recorded blocker still open', lines: [LINE], blockers: { 594: [[8199, 'open']] }, end: ({ github }) => { github.blockers[594] = [[8199, 'closed', 'completed']]; } },
];

for (const { name, lines, blockers, waitsFor, end } of OPEN) {
  test(`TC-outside-waits-freed-02 a task with a done link and ${name} stays in Blocked until that is done too`, async () => {
    const set = await project({ issues: { 594: waiting(lines) }, elsewhere: { 593: DONE, 600: { state: 'open' } }, blockers });
    const { body } = set.github.issues[594];

    const before = await set.next();

    assert.deepEqual(rowOf(before.blocked, 594), { issue: 594, title: 'Task 594', status: 'Blocked', ...(waitsFor ? { waitsFor } : {}) });
    assert.equal('freed' in before, false);
    assertUntouched(set.github, body);

    end(set);
    assert.deepEqual(issuesOf((await set.next()).freed), [594]);
    assert.equal(set.github.board.get(594), 'Todo');
  });
}

test('TC-outside-waits-freed-02 with flow.next on the open recorded blocker is the reason to wait', async () => {
  const { next } = await project({ issues: { 594: waiting([LINE]) }, blockers: { 594: [[8199, 'open']] }, flow: FLOW });

  const row = rowOf((await next()).blocked, 594);

  assert.deepEqual(row.action, { name: 'wait', by: null, reason: 'blocked by the open 8199' });
  assert.equal('waitsFor' in row, false);
});

const LOST = [
  { name: 'closed as not planned', elsewhere: { state: 'closed', reason: 'not_planned' }, state: 'cancelled' },
  { name: 'closed as a duplicate', elsewhere: { state: 'closed', reason: 'duplicate' }, state: 'cancelled' },
  { name: 'answered 404', elsewhere: null, state: 'unknown', reason: /404/ },
  { name: 'refused by a spent limit', failure: LIMIT, state: 'unknown', reason: /API rate limit already exceeded/ },
  { name: 'timed out', timesOut: true, state: 'unknown', reason: /did not answer in time/ },
  { name: 'closed with no reason', elsewhere: { state: 'closed' }, state: 'unknown', reason: /closed with no reason/ },
  { name: 'a pull request', elsewhere: { state: 'closed', reason: 'completed', pull: true }, state: 'unknown', reason: /pull request/ },
];

for (const { name, elsewhere, failure, timesOut, state, reason } of LOST) {
  for (const beside of [[], [`Blocked by: ${SECOND}`]]) {
    test(`TC-outside-waits-freed-03 a link ${name}, ${beside.length > 0 ? 'beside a done one' : 'alone'}, frees nothing, is named and is asked once for two rows`, async () => {
      const lines = [...beside, LINE];
      const { github, next, pauses } = await project({
        issues: { 594: waiting(lines), 595: waiting([LINE]), 596: waiting([], { status: 'Todo' }) },
        elsewhere: { 600: DONE, ...(elsewhere ? { 593: elsewhere } : {}) },
        ...(failure ? { restFailures: { [readOf(593)]: Array(3).fill(failure) } } : {}),
      });
      if (timesOut) github.timingOut.add(readOf(593));
      const { body } = github.issues[594];

      const answer = await next();

      for (const issue of [594, 595]) {
        const { waitsFor, ...row } = rowOf(answer.blocked, issue);
        assert.deepEqual(row, { issue, title: `Task ${issue}`, status: 'Blocked' });
        assert.deepEqual(waitsFor.map((wait) => [wait.link, wait.state]), [[LINK, state]]);
        if (reason) assert.match(waitsFor[0].reason, reason);
        else assert.equal('reason' in waitsFor[0], false);
      }
      assert.deepEqual(answer.todo, [{ issue: 596, title: 'Task 596', status: 'Todo', overlaps: [], blockedBy: [] }]);
      assert.equal('freed' in answer, false);
      assert.equal(github.commands.filter((line) => line === readOf(593)).length, 1);
      assert.deepEqual(pauses, []);
      assertUntouched(github, body);
    });
  }
}

const UNREADABLE = [
  { line: 'Blocked by: https://example.org/T-1', shown: { link: 'https://example.org/T-1', state: 'unknown', reason: 'it is no address of a GitHub issue' } },
  { line: 'Blocked until: 2026-12-31 09:00', shown: { until: '2026-12-31 09:00', state: 'unknown' } },
];

for (const { line, shown } of UNREADABLE) {
  test(`TC-outside-waits-freed-03 "${line}" frees nothing, is unknown and causes no request`, async () => {
    const { github, next } = await project({ issues: { 594: waiting([line]) } });
    const { body } = github.issues[594];

    const answer = await next();

    assert.deepEqual(rowOf(answer.blocked, 594).waitsFor, [shown]);
    assert.deepEqual(otherReads(github), []);
    assertUntouched(github, body);
  });
}
