import { runNext, task } from '../../steps/next-action/support.mjs';
import { FLOW, issuesOf, LINK, project, rowOf, SOON, waiting } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const LINE = `Blocked by: ${LINK}`;
const OPEN = { state: 'open' };
const CANCELLED = { state: 'closed', reason: 'not_planned' };

for (const flow of [null, FLOW]) {
  test(`TC-outside-waits-freed-05 a Todo row with an open link cannot start, so backlog is filled, without the row that waits too, flow.next ${flow ? 'on' : 'off'}`, async () => {
    const { github, next } = await project({ issues: { 594: waiting([LINE], { status: 'Todo' }), 595: waiting([LINE], { status: 'Backlog' }), 596: waiting([], { status: 'Backlog' }) }, elsewhere: { 593: OPEN }, flow });

    const answer = await next();

    assert.deepEqual(rowOf(answer.todo, 594).waitsFor, [{ link: LINK, state: 'open' }]);
    assert.deepEqual(issuesOf(answer.backlog), [596]);
    assert.equal('waitsFor' in answer.backlog[0], false);
    assert.equal(github.board.get(594), 'Todo');
    assert.deepEqual(github.comments, []);
  });
}

test('TC-outside-waits-freed-05 a row to take is read for its waits when the board is refused', async () => {
  const { service, next } = await project({ issues: { 594: waiting([LINE], { status: 'Todo' }) }, elsewhere: { 593: OPEN }, rowsReadRefusal: 'GraphQL: API rate limit already exceeded' });
  service.state.rows[0].status = 'todo';

  assert.deepEqual(rowOf((await next()).todo, 594).waitsFor, [{ link: LINK, state: 'open' }]);
});

const ACTIONS = [
  { status: 'Todo', elsewhere: OPEN, action: { name: 'block', by: 'lead', reason: `waits for the open ${LINK}` } },
  { status: 'Todo', elsewhere: CANCELLED, action: { name: 'lead', by: 'lead', reason: `it waits for what needs a decision: ${LINK} is cancelled` } },
  { status: 'Todo', elsewhere: null, action: { name: 'lead', by: 'lead', reason: `it waits for what needs a decision: ${LINK} is unknown, gh: Not Found (HTTP 404)` } },
  { status: 'Blocked', elsewhere: OPEN, action: { name: 'wait', by: null, reason: `waits for the open ${LINK}` } },
  { status: 'Blocked', elsewhere: CANCELLED, action: { name: 'lead', by: 'lead', reason: `it waits for what needs a decision: ${LINK} is cancelled` } },
  { status: 'Blocked', elsewhere: CANCELLED, blockers: { 594: [[8198, 'closed', 'completed']] }, action: { name: 'lead', by: 'lead', reason: `it waits for what needs a decision: ${LINK} is cancelled` } },
  { status: 'Blocked', line: `Blocked until: ${SOON}`, action: { name: 'wait', by: null, reason: `waits for 2026-12-30 09:00 (${SOON})` } },
];

for (const { status, elsewhere, line = LINE, blockers, action } of ACTIONS) {
  test(`TC-outside-waits-freed-05 with flow.next on a ${status} row gets ${action.name}: ${action.reason.replace(LINK, 'the link')}${blockers ? ', a closed blocker beside it' : ''}`, async () => {
    const { next } = await project({ issues: { 594: waiting([line], { status }) }, elsewhere: elsewhere ? { 593: elsewhere } : {}, blockers, flow: FLOW });

    const answer = await next();

    assert.deepEqual(rowOf([...answer.todo, ...answer.blocked], 594).action, action);
  });
}

test('TC-outside-waits-freed-05 rows with no such line keep their keys and their actions', async () => {
  const { result, actions } = await runNext({ issues: { 8001: task(8001), 8014: { ...task(8014), status: 'Blocked' }, 8015: { ...task(8015), status: 'Blocked' } }, blockers: { 8014: [[8198, 'closed', 'not_planned']] } });

  assert.deepEqual(result.todo.map((row) => Object.keys(row).sort()), [['action', 'blockedBy', 'issue', 'overlaps', 'status', 'title']]);
  assert.deepEqual(result.blocked.map((row) => Object.keys(row).sort()), [['action', 'issue', 'status', 'title'], ['action', 'issue', 'status', 'title']]);
  assert.equal('freed' in result, false);
  assert.equal(actions[8001].name, 'begin');
  assert.deepEqual(actions[8014], { name: 'unblock', by: 'lead', reason: 'every recorded blocker is closed: 8198' });
  assert.deepEqual(actions[8015], { name: 'lead', by: 'lead', reason: 'no blocker is recorded, so what it waits for is not known' });
});
