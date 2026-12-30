import { AGREED, THREE, commentsOf, dropMergesSection, planHost, planLink, waitsForPlan } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bodyFor, marksOf } from '../../../steps/next-plan/support.mjs';

const WAITING = [waitsForPlan(621, 620)];
const answerOf = (takeable, waiting) => ({ ok: true, takeable, freed: [], waiting, nextUntil: null, warnings: [] });
const threeTasks = (options = {}) => planHost({ tasks: THREE, agreed: AGREED, proposed: [620], ...options });

test('TC-host-waits-for-plans-01 a task whose plan waits for the owner is in waiting with its plan, one in no plan can be taken', async () => {
  const { ask } = await threeTasks();

  const { answer } = await ask();

  assert.deepEqual(answer.takeable, [501, 601]);
  assert.deepEqual(answer.waiting, [{ issue: 621, title: 'Task 621', waitsFor: [{ link: 'https://github.com/owner/repo/issues/620', state: 'open', plan: 620 }] }]);
  assert.deepEqual(answer.warnings, []);
});

test('TC-host-waits-for-plans-02 three asks answer the same and write nothing, and after Agree and one next the task can be taken', async () => {
  const { ask, agree, next } = await planHost({ tasks: [[621, { parent: 620 }]], proposed: [620] });

  for (const { answer, wrote } of [await ask(), await ask(), await ask()]) {
    assert.deepEqual(answer, answerOf([], WAITING));
    assert.deepEqual(wrote, []);
  }

  agree(620);
  await next();
  assert.deepEqual((await ask()).answer, answerOf([621], []));
});

test('TC-host-waits-for-plans-02 after Not yet and one next the task still waits', async () => {
  const { ask, decline, next } = await planHost({ tasks: [[621, { parent: 620 }]], proposed: [620] });
  decline(620);
  await next();

  assert.deepEqual((await ask()).answer, answerOf([], WAITING));
  assert.deepEqual((await ask()).answer, answerOf([], WAITING));
});

for (const [name, merges, prepare] of [['off', false, () => {}], ['in no section', true, dropMergesSection]]) {
  test(`TC-host-waits-for-plans-05 with merges ${name} every row can be taken and no parent is read`, async () => {
    const world = await threeTasks({ merges });
    prepare(world);

    const { answer, reads } = await world.ask();

    assert.deepEqual(answer, answerOf([501, 601, 621], []));
    assert.deepEqual(reads.filter((line) => /issues\/(?:500|620)\b/.test(line) || line === 'gh api user'), []);
  });
}

test('merges on add to an ask one read of the account and, for each parent, one of its comments and one of its issue', async () => {
  const tasks = [...THREE, [502, { parent: 500 }], [622, { parent: 620 }], [623, { parent: 620 }]];
  const on = await (await threeTasks({ tasks })).ask();
  const off = await (await threeTasks({ tasks, merges: false })).ask();

  assert.deepEqual(on.answer.waiting, [621, 622, 623].map((issue) => waitsForPlan(issue, 620)));
  assert.deepEqual(on.reads.filter((line) => !off.reads.includes(line)).toSorted(), ['gh api user', 'gh api repos/{owner}/{repo}/issues/500', 'gh api repos/{owner}/{repo}/issues/620', commentsOf(500), commentsOf(620)].toSorted());
  assert.equal(on.reads.length, off.reads.length + 5);
});

test('a task waits by the same rule next marks its row with, and one edited since its card was sent can be taken for the next plan', async () => {
  const world = await planHost({ tasks: [...THREE, [622, { parent: 620 }]], agreed: AGREED, proposed: [620] });
  world.github.issues[622].body = bodyFor(622, { doneWhen: '- [ ] AC1: another end.' });

  const { answer } = await world.ask();
  const marks = marksOf(await world.next());

  assert.deepEqual([answer.takeable, answer.waiting], [[501, 601, 622], WAITING]);
  assert.deepEqual(Object.keys(marks).filter((number) => marks[number]?.state === 'proposed'), ['621']);
  assert.deepEqual(answer.waiting[0].waitsFor, [planLink(marks[621].plan)]);
});
