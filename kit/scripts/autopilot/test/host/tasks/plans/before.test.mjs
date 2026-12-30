import { commentsOf, planHost, planLink, waitsForPlan } from './support.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { gitIn } from '../../../owner/merge/step/support.mjs';

const BLOCKER = { link: 'https://github.com/owner/repo/issues/8199', state: 'open' };
const PASSED = '1969-12-31T00:00:00Z';
const LATER = '2026-12-22T00:00:00Z';
const waitsUntil = (world, moment) => { world.github.issues[621].body += `\nBlocked until: ${moment}\n`; };
const one = (fields = {}, options = {}) => planHost({ tasks: [[621, { parent: 620, ...fields }]], proposed: [620], ...options });

const BEFORE = [
  { name: 'an open recorded blocker is all it waits for', options: { blockers: { 621: [[8199, 'open']] } }, takeable: [], waitsFor: [BLOCKER] },
  { name: 'on-hold keeps it out of every list', fields: { labels: ['on-hold'] }, takeable: [] },
  { name: 'the label reopened leaves it to be taken', fields: { labels: ['reopened'] }, takeable: [621] },
];

for (const { name, fields, options, takeable, waitsFor } of BEFORE) {
  test(`TC-host-waits-for-plans-03 of a task of a proposed plan ${name}, and its plan is not read`, async () => {
    const { ask } = await one(fields, options);

    const { answer, reads } = await ask();

    assert.deepEqual(answer.takeable, takeable);
    assert.deepEqual(answer.waiting, waitsFor ? [{ issue: 621, title: 'Task 621', waitsFor }] : []);
    assert.deepEqual(answer.warnings, []);
    assert.equal(reads.includes(commentsOf(620)), false);
  });
}

test('a moment of its lines comes before the plan, alone, and is nextUntil', async () => {
  const world = await one();
  waitsUntil(world, LATER);

  const { answer, reads } = await world.ask();

  assert.deepEqual([answer.waiting[0].waitsFor, answer.nextUntil], [[{ until: LATER, state: 'open' }], LATER]);
  assert.equal(reads.includes(commentsOf(620)), false);
});

test('a task whose branch stands is work begun before and can be taken', async () => {
  const world = await one();
  gitIn(world.root, 'update-ref', 'refs/remotes/origin/core/t-621', 'HEAD');

  assert.deepEqual((await world.ask()).answer.takeable, [621]);
});

test('a Blocked task whose recorded blocker is closed waits for its plan', async () => {
  const { ask } = await one({ status: 'Blocked' }, { blockers: { 621: [[8198, 'closed', 'completed']] } });

  const { answer } = await ask();

  assert.deepEqual([answer.takeable, answer.waiting], [[], [waitsForPlan(621, 620)]]);
});

test('a task freed from Blocked while its plan waits is in freed once and in waiting, not in takeable', async () => {
  const world = await one({ status: 'Blocked' });
  waitsUntil(world, PASSED);

  const { answer: first } = await world.ask();
  const { answer: second, wrote } = await world.ask();

  assert.deepEqual([first.freed.map(({ issue }) => issue), second.freed], [[621], []]);
  for (const { takeable, waiting } of [first, second]) assert.deepEqual([takeable, waiting], [[], [waitsForPlan(621, 620)]]);
  assert.deepEqual(wrote, []);
});

test('under a stop the task still waits for its plan and nothing is written', async () => {
  const world = await one();
  mkdirSync(world.stateDir, { recursive: true });
  writeFileSync(join(world.stateDir, 'STOP'), '');

  const { answer, wrote } = await world.ask();

  assert.deepEqual([answer.stop, answer.takeable, answer.waiting[0].waitsFor, wrote], ['graceful', [], [planLink(620)], []]);
});
