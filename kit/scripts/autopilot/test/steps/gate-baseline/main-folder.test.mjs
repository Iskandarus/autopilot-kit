import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { B, COVERED_BY, M, arrange, during } from './support.mjs';

const COVERED = { baselineNeeded: false, sha: M, coveredBy: COVERED_BY };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const { name, refuse, expected } of [
  { name: 'fast-forwards the main folder to it', refuse: () => {}, expected: COVERED },
  { name: 'answers the same with pulled false when git refuses the fast-forward', refuse: () => world.github.failing.add('git pull --ff-only'), expected: { ...COVERED, pulled: false } },
]) {
  test(`TC-gate-counts-as-baseline-09 start on a covered commit ${name}`, async () => {
    world = await arrange();
    await world.ready();
    world.merge();
    world.github.folders.length = 0;
    refuse();

    assert.deepEqual(await world.start(), expected);

    assert.deepEqual(world.github.folders.filter(({ line }) => line.startsWith('git pull')), [{ line: 'git pull --ff-only', cwd: world.context.root }]);
  });
}

for (const { name, spoil } of [
  { name: 'has uncommitted changes', spoil: () => { world.github.dirty = ' M README.md'; } },
  { name: 'cannot be read by git', spoil: () => during('git fetch origin', () => world.github.failing.add('git status --porcelain')) },
]) {
  test(`start on a covered commit leaves a main folder that ${name} as it is and says so`, async () => {
    world = await arrange();
    await world.ready();
    world.merge();
    spoil();

    assert.deepEqual(await world.start(), { ...COVERED, pulled: false });
    assert.ok(!world.github.commands.includes('git pull --ff-only'));
  });
}

test('start leaves pulling to baseline when no gate covers origin/main', async () => {
  world = await arrange();

  assert.deepEqual(await world.start(), { baselineNeeded: true, sha: B });

  assert.ok(!world.github.commands.includes('git pull --ff-only'));
});
