import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { BRANCH, PR, REMOVED_ROW, mergedPull, mergedWorld } from './support.mjs';

const NEWER = PR + 1;

const EXAMPLES = [
  ['has no pull request', { pulls: {} }, 1],
  ['has a pull request closed without a merge', { pulls: { [PR]: mergedPull({ state: 'CLOSED' }) } }, 1],
  ['has an open pull request', { pulls: { [PR]: mergedPull({ state: 'OPEN' }) } }, 1],
  ['has a newer open pull request beside the merged one', { pulls: { [PR]: mergedPull(), [NEWER]: { branch: BRANCH, state: 'OPEN' } } }, 1],
  ['was never begun', { begun: false }, 0],
];

let world;

afterEach(() => world.service.close());

for (const [name, start, lists] of EXAMPLES) {
  test(`TC-merged-on-github-03 a closed issue whose branch ${name} loses only its row`, async () => {
    world = await mergedWorld(start);

    const result = await world.next();

    assert.deepEqual([result.merged, result.removed, result.failed], [[], [REMOVED_ROW], []]);
    assert.deepEqual(world.rows(), []);
    assert.equal(world.folderStays(), true);
    assert.deepEqual(world.journal.filter((line) => line.startsWith('branch deleted')), []);
    assert.equal(world.pulledMain(), 0);
    assert.deepEqual(world.card(), ['Waiting for owner', 'flutter']);
    assert.equal(world.listed(), lists);
  });
}
