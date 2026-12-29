import { hosted, task } from './support.mjs';
import { LINK, project, waiting } from '../../waits/next/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const NINE = '2026-12-30T09:00:00Z';
const TEN = '2026-12-30T10:00:00Z';
const OPEN = { 593: { state: 'open' } };
const LINK_WAITS = { issue: 594, title: 'Task 594', waitsFor: [{ link: LINK, state: 'open' }] };
const twoWaiting = () => ({ issues: { 594: waiting([`Blocked by: ${LINK}`]), 600: waiting([`Blocked until: ${TEN}`]) }, elsewhere: OPEN });

test('TC-host-waits-for-tasks-01 while both tasks wait every answer names what they wait for and nothing is written', async () => {
  const { writes, hostTasks } = await hosted(twoWaiting());
  const expected = { ok: true, takeable: [], freed: [], waiting: [LINK_WAITS, { issue: 600, title: 'Task 600', waitsFor: [{ until: TEN, state: 'open' }] }], nextUntil: TEN, warnings: [] };

  assert.deepEqual(await hostTasks(NINE), expected);
  assert.deepEqual(await hostTasks(NINE), expected);
  assert.deepEqual(writes(), []);
});

test('TC-host-waits-for-tasks-01 at the moment the task is freed as next frees it and can be taken', async () => {
  const { github, rowStatus, hostTasks } = await hosted(twoWaiting());
  await hostTasks(NINE);

  const answer = await hostTasks(TEN);

  assert.deepEqual(answer, { ok: true, takeable: [600], freed: [{ issue: 600, title: 'Task 600', why: `2026-12-30 10:00 (${TEN}) has come.` }], waiting: [LINK_WAITS], nextUntil: null, warnings: [] });
  assert.equal(github.board.get(600), 'Todo');
  assert.equal(rowStatus(600), 'todo');
  assert.equal(github.board.get(594), 'Blocked');

  const byNext = await project(twoWaiting());
  byNext.context.clock = { now: () => Date.parse(TEN) };
  assert.deepEqual(answer.freed, (await byNext.next()).freed);
  assert.deepEqual(github.comments.map(({ issue, text }) => [issue, text]), byNext.github.comments.map(({ issue, text }) => [issue, text]));
  assert.equal(github.issues[600].body, byNext.github.issues[600].body);
});

test('nextUntil is the nearest moment of all rows, and a freed task stays in takeable without being freed again', async () => {
  const { hostTasks } = await hosted({ issues: { 600: waiting([`Blocked until: ${TEN}`]), 601: waiting(['Blocked until: 2026-12-30T09:30:00Z'], { status: 'Todo' }), 602: waiting([`Blocked until: ${NINE}`]) } });

  assert.equal((await hostTasks(NINE)).nextUntil, '2026-12-30T09:30:00Z');
  const second = await hostTasks(NINE);

  assert.deepEqual(second.takeable, [602]);
  assert.deepEqual(second.freed, []);
});

test('open recorded blockers of this repository are named by their links', async () => {
  const { hostTasks } = await hosted({ issues: { 594: task('Blocked') }, blockers: { 594: [[8198, 'closed', 'completed'], [8199, 'open']] } });

  const { takeable, waiting: rows } = await hostTasks();

  assert.deepEqual(takeable, []);
  assert.deepEqual(rows, [{ issue: 594, title: 'Task 594', waitsFor: [{ link: 'https://github.com/owner/repo/issues/8199', state: 'open' }] }]);
});
