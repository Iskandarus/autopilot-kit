import { NO_PLAN, marksOf, numbersOf, planWorld, rowOf } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gitIn } from '../../owner/merge/step/support.mjs';

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, at) => from + at);

test('TC-plan-marks-in-next-01 the rows that wait for a plan say why, and toPlan lists those whose plan was not sent', async () => {
  const world = await planWorld({ tasks: [[501, { parent: 500 }], [601, {}], [611, { parent: 610 }], [621, { parent: 620 }]], agreed: { 500: [501, 502] } });
  assert.equal((await world.propose(620)).ok, true);

  const answer = await world.next();

  assert.equal(answer.ok, undefined, answer.reason);
  assert.equal('unplanned' in rowOf(answer, 501), false);
  assert.deepEqual(marksOf(answer), { 501: undefined, 601: NO_PLAN, 611: NO_PLAN, 621: { code: 'noPlan', state: 'proposed', plan: 620 } });
  assert.deepEqual(answer.toPlan, [{ issue: 601, code: 'noPlan' }, { issue: 611, code: 'noPlan', parent: 610 }]);
  assert.equal('toPlanLeft' in answer, false);
  assert.equal(answer.warning, null);
});

test('TC-plan-marks-in-next-02 toPlan holds the first 20 in the order of the roadmap without the on-hold, the held and the one of sub-issues alone', async () => {
  const special = { 705: { labels: ['on-hold'] }, 709: { author: 'outsider', association: 'NONE' }, 713: { parts: { doneWhen: '- Every sub-issue is closed.' } } };
  const todo = range(701, 723).map((number) => [number, special[number] ?? {}]);
  const tasks = todo.toSpliced(2, 0, [730, { status: 'Blocked' }]);
  const world = await planWorld({ tasks, blockers: { 730: [[8199, 'open']] } });

  const answer = await world.next();

  const wanted = [701, 702, 730, ...range(703, 723)].filter((number) => !(number in special));
  assert.equal(wanted.length, 21);
  assert.deepEqual(answer.toPlan, wanted.slice(0, 20).map((issue) => ({ issue, code: 'noPlan' })));
  assert.equal(answer.toPlanLeft, 1);
  assert.deepEqual(numbersOf(answer.held), [709]);
  assert.deepEqual([rowOf(answer, 705).unplanned, rowOf(answer, 730).unplanned], [NO_PLAN, NO_PLAN]);
});

test('TC-plan-marks-in-next-02 a row with the label reopened and one whose branch exists wait for no plan', async () => {
  const world = await planWorld({ tasks: [[601, {}], [602, { labels: ['reopened'] }], [603, {}], [604, {}], [605, { status: 'Blocked' }], [606, { parts: { slug: '`t-606` (branch `core/t-606`)' } }]], blockers: { 605: [[8199, 'open']] } });
  for (const ref of ['refs/heads/core/t-603', 'refs/remotes/origin/core/t-604', 'refs/heads/core/t-605', 'refs/heads/core/t-606']) gitIn(world.root, 'update-ref', ref, 'HEAD');

  const answer = await world.next();

  assert.deepEqual(marksOf(answer), { 601: NO_PLAN, 602: undefined, 603: undefined, 604: undefined, 605: undefined, 606: undefined });
  assert.deepEqual(answer.toPlan, [{ issue: 601, code: 'noPlan' }]);
});

test('a task of an agreed plan linked, reworded or renamed since carries the code, the plan and the version of plan --task', async () => {
  const world = await planWorld({
    tasks: [[501, { parent: 500 }], [502, { parent: 500, parts: { doneWhen: 'Another end.' } }], [503, { parent: 500, parts: { slug: 'other' } }], [504, { parent: 500 }]],
    agreed: { 500: [501, 502, 503] },
  });

  const { toPlan, ...answer } = await world.next();

  const outside = (code) => ({ code, plan: 500, version: 1, state: 'open' });
  assert.deepEqual(marksOf(answer), { 501: undefined, 502: outside('criteriaChanged'), 503: outside('taskChanged'), 504: outside('notInPlan') });
  assert.deepEqual(toPlan, [{ issue: 502, code: 'criteriaChanged', parent: 500 }, { issue: 503, code: 'taskChanged', parent: 500 }, { issue: 504, code: 'notInPlan', parent: 500 }]);
});

test('a task under a parent of another repository is in no plan, and toPlan names no parent', async () => {
  const world = await planWorld({ tasks: [[611, { parent: 610 }]], agreed: { 610: [611] } });
  world.github.linkRepositories = { 610: 'other-owner/other-repo' };

  const answer = await world.next();

  assert.deepEqual([marksOf(answer), answer.toPlan], [{ 611: NO_PLAN }, [{ issue: 611, code: 'noPlan' }]]);
});

test('a Blocked row of an outside author waits for the word of the owner on it and not for a plan', async () => {
  const world = await planWorld({ tasks: [[601, { status: 'Blocked', author: 'outsider', association: 'NONE' }]], blockers: { 601: [[8199, 'open']] } });

  const answer = await world.next();

  assert.deepEqual([marksOf(answer), 'toPlan' in answer], [{ 601: undefined }, false]);
});
