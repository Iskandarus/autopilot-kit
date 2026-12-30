import { NEXT_ON, NO_CASES, NO_PLAN, numbersOf, planWorld, rowOf } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const UNPLANNED = [601, 602, 603, 604, 605].map((number) => [number, {}]);
const agreedTask = (number, status = 'Todo') => [number, { parent: 500, status }];
const AGREED = { 500: [506, 507, 508] };

test('TC-plan-marks-in-next-03 agreed Todo rows behind five in no plan are shown', async () => {
  const world = await planWorld({ tasks: [...UNPLANNED, agreedTask(506), agreedTask(507)], agreed: AGREED });

  assert.deepEqual(numbersOf((await world.next()).todo), [601, 602, 603, 604, 605, 506, 507]);
});

test('TC-plan-marks-in-next-03 with only Todo rows in no plan backlog holds the agreed row, and toPlan the one it leaves out', async () => {
  const world = await planWorld({ tasks: [...UNPLANNED, [609, { status: 'Backlog' }], agreedTask(508, 'Backlog')], agreed: AGREED });

  const { backlog, toPlan } = await world.next();

  assert.deepEqual(numbersOf(backlog), [508]);
  assert.deepEqual(numbersOf(toPlan), [601, 602, 603, 604, 605, 609]);
});

test('TC-plan-marks-in-next-03 with flow.next on the design of a row whose card waits does not keep the backlog closed', async () => {
  const world = await planWorld({ flow: NEXT_ON, tasks: [[621, { parent: 620, parts: NO_CASES }], agreedTask(508, 'Backlog')], agreed: AGREED });
  await world.propose(620);

  const answer = await world.next();

  assert.equal(rowOf(answer, 621).action.name, 'design');
  assert.deepEqual(answer.backlog.map(({ issue, action }) => [issue, action.name]), [[508, 'begin']]);
});

test('the design of an agreed row still keeps the backlog closed', async () => {
  const world = await planWorld({ flow: NEXT_ON, tasks: [[506, { parent: 500, parts: NO_CASES }], agreedTask(508, 'Backlog')], agreed: AGREED });

  const answer = await world.next();

  assert.equal(rowOf(answer, 506).action.name, 'design');
  assert.deepEqual(answer.backlog, []);
});

test('a task next frees from Blocked is marked in the same answer', async () => {
  const world = await planWorld({ tasks: [[601, { status: 'Blocked' }]] });
  world.github.issues[601].body += '\nBlocked until: 1969-12-31T00:00:00Z\n';

  const answer = await world.next();

  assert.deepEqual([numbersOf(answer.freed), rowOf(answer, 601).unplanned], [[601], NO_PLAN]);
  assert.deepEqual(numbersOf(answer.todo), [601]);
});
