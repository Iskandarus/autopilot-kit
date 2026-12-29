import { hosted, task } from './support.mjs';
import { FLOW, issuesOf, LINK, rowOf, waiting } from '../../waits/next/support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const TEN = '2026-12-30T10:00:00Z';
const FIRST = [601, 602, 603, 604, 605];
const OPEN = { 593: { state: 'open' } };
const each = (make) => Object.fromEntries(FIRST.map((number) => [number, make(number)]));

const HELD = [
  { name: 'open links', issues: each(() => waiting([`Blocked by: ${LINK}`], { status: 'Todo' })) },
  { name: 'open recorded blockers', issues: each(() => task('Todo')), blockers: each(() => [[8199, 'open']]) },
];

for (const { name, issues, blockers } of HELD) {
  for (const flow of [null, FLOW]) {
    test(`a task host-tasks freed is shown by the next after it behind five Todo rows held by ${name}, flow.next ${flow ? 'on' : 'off'}`, async () => {
      const { context, next, hostTasks } = await hosted({ issues: { ...issues, 606: waiting([`Blocked until: ${TEN}`]) }, blockers, elsewhere: OPEN, flow });
      const answer = await hostTasks(TEN);
      assert.deepEqual([answer.takeable, issuesOf(answer.freed)], [[606], [606]]);
      assert.equal(context.clock.now(), Date.parse(TEN));

      const { todo, freed } = await next();

      assert.deepEqual(issuesOf(todo), [...FIRST, 606]);
      assert.equal(freed, undefined);
      assert.deepEqual(rowOf(todo, 606).blockedBy, []);
      assert.equal('waitsFor' in rowOf(todo, 606), false);
    });
  }
}
