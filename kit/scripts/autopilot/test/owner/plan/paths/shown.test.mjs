import { ISSUE } from '../../merge/step/support.mjs';
import { T1, T2, W1, W2, planShown } from '../card/support.mjs';
import { agreedShown, russianFor } from '../chat/support.mjs';
import { PARENT } from '../support.mjs';
import { HASHES, LINE, PATHS, SOURCE, pathsWorld, taskLine } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { text } from '../../../../service/texts.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const PATHS_LINE = text('planTaskOwnerPaths', { paths: `${text('planOwnerFolder', { path: PATHS[0] })}, ${text('planOwnerFile', { path: PATHS[1] })}` });
const SHOWN_501 = `${T1}\n${PATHS_LINE}\n${W1}`;
const SHOWN = `\n\n#501 core/x-one: ${SHOWN_501}\n\n#502 docs/x-docs: ${T2}\n${W2}`;

test('TC-agreed-owner-paths-05 a proposed plan shows the owner paths of 501 between its title and its Done when in the notices and on the card, and the press records them', async () => {
  world = await pathsWorld({ agreed: false });

  const proposed = await world.withFile('--propose', russianFor(SOURCE));

  assert.equal(proposed.ok, true, proposed.reason);
  assert.ok(planShown(world.notices()).endsWith(SHOWN));
  assert.deepEqual(world.service.state.plans.at(-1).tasks.map(({ issue, doneWhen }) => [issue, doneWhen]), [[501, SHOWN_501], [502, `${T2}\n${W2}`]]);

  assert.deepEqual((await world.press()).plansAgreed, [{ plan: PARENT, version: 1, serviceVersion: 1 }]);
  const [record] = world.records();
  assert.equal(record.split('\n')[1], 'By: the owner in the bot, version 1 of the service');
  assert.equal(taskLine(record, 501), `Task: 501 core/x-one ${HASHES.tasks[501]} ${LINE}`);
  assert.equal(taskLine(record, 502), `Task: 502 docs/x-docs ${HASHES.tasks[502]}`);
  assert.deepEqual(await world.plan('--task', ISSUE), { ok: true, inPlan: true, plan: PARENT, version: 1, by: 'bot', ownerPaths: PATHS });
});

test('TC-agreed-owner-paths-05 the notices of an agreement in the chat carry the same text of the owner paths', async () => {
  world = await pathsWorld();

  assert.ok(agreedShown(world.notices()).endsWith(SHOWN));
});

const incomplete = 'The Russian text of plan 500 is not complete, so nothing was sent. Missing: tasks.501.ownerPaths.';
const otherVersion = (field) => `The Russian text was made for another version of ${field}, so nothing was sent: translate the changed text again and take its hash from source.`;
const with501 = (ownerPaths) => russianFor(SOURCE, { tasks: { 501: { ownerPaths } } });

const FILES = [
  { name: 'no file', reason: 'Plan 500 goes to the bot in Russian, so nothing was sent: give its text with --ru-file <file>. Missing: title, plan.hash, plan.Implementation, plan.Limits, plan.Decisions, plan.Trade-offs, tasks.501.hash, tasks.501.title, tasks.501.doneWhen, tasks.501.ownerPaths, tasks.502.hash, tasks.502.title, tasks.502.doneWhen.' },
  { name: 'a file without the key', given: russianFor(HASHES), reason: incomplete },
  { name: 'one entry fewer', given: with501(PATHS.slice(0, 1)), reason: otherVersion('tasks.501.ownerPaths') },
  { name: 'the order swapped', given: with501(PATHS.toReversed()), reason: otherVersion('tasks.501.ownerPaths') },
  { name: 'the entries as one string', given: with501(LINE), reason: otherVersion('tasks.501.ownerPaths') },
  { name: 'ownerPaths given for 502, which has no line', given: russianFor({ ...SOURCE, ownerPaths: { ...SOURCE.ownerPaths, 502: PATHS } }), reason: otherVersion('tasks.502.ownerPaths') },
];

for (const { name, given, reason } of FILES) {
  test(`TC-agreed-owner-paths-06 ${name} is refused both ways with the owner paths in source, and nothing goes out`, async () => {
    world = await pathsWorld({ agreed: false });

    for (const way of ['--propose', '--agreed-in-chat']) {
      const answer = given ? await world.withFile(way, given) : await world.plan(PARENT, way);

      assert.deepEqual(answer, { ok: false, reason, source: { ...HASHES, ownerPaths: { 501: ['kit/.claude/skills/', 'kit/.github/pr.md'] } } }, way);
    }
    assert.deepEqual(world.sent(), []);
    assert.deepEqual(world.records(), []);
  });
}
