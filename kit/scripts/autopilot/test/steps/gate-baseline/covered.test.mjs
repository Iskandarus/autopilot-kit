import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { B, CHECKS, COVERED_BY, HEAD, M, T0, T1, arrange, entryOf } from './support.mjs';

const COVERED = { baselineNeeded: false, sha: M, coveredBy: COVERED_BY };
const APP = ['app/lib/a.dart'];

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

for (const step of ['ready', 'solo']) {
  test(`TC-gate-counts-as-baseline-01 a green ${step} gate of every check covers a new commit of main with its tree, for start and for baseline`, async () => {
    world = await arrange();
    world.setState({ baselineGreen: 'older' });

    const gated = await world[step]();

    assert.equal(gated.ok, true, gated.reason);
    assert.deepEqual(world.ran(), CHECKS);
    world.merge();
    assert.deepEqual(await world.start(), COVERED);
    assert.deepEqual(await world.baseline(), { ok: true, result: 'skipped', sha: M, coveredBy: COVERED_BY });
    assert.deepEqual(world.ran(), []);
    assert.equal(world.state().baselineGreen, 'older');
  });
}

const provedBy = [
  { name: 'every check ran locally', prove: () => {}, shows: (gated) => assert.deepEqual(gated, { ok: true }) },
  { name: 'its checks were reused from a green record of checks', prove: () => world.checks(), shows: ({ reused }) => assert.equal(reused.length, 4) },
  { name: 'its heavy checks ran in the cloud', options: { remote: true }, prove: () => {}, shows: ({ remote }) => assert.deepEqual(remote, { ran: ['flutter test', 'node --test', 'links'], fellBack: [] }) },
];

for (const { name, options, prove, shows } of provedBy) {
  test(`TC-gate-counts-as-baseline-02 a gate covers main with its worktree removed and its head unknown to git when ${name}`, async () => {
    world = await arrange(options);
    await prove();
    const gated = await world.ready();
    assert.equal(gated.ok, true, gated.reason);
    shows(gated);

    world.merge();
    rmSync(world.worktree, { recursive: true });
    delete world.github.trees[HEAD];
    world.github.head = null;

    assert.deepEqual(await world.start(), COVERED);
  });
}

const bases = [
  { name: 'had a green baseline', prepare: async () => assert.equal((await world.baseline()).result, 'pass'), expected: COVERED },
  {
    name: 'was itself covered by a gate',
    async prepare() {
      world.begin({ issue: 11, pr: 39, head: 'c0'.repeat(20), tree: T0 });
      const gated = await world.ready(11, 39);
      assert.equal(gated.ok, true, gated.reason);
      assert.deepEqual(Object.keys(world.state().gates), [T0]);
    },
    expected: COVERED,
  },
  { name: 'had neither', prepare: () => {}, expected: { baselineNeeded: true, sha: M } },
];

for (const { name, prepare, expected } of bases) {
  test(`TC-gate-counts-as-baseline-03 a gate that skipped tools answers baselineNeeded ${expected.baselineNeeded} when the commit of main it was rebased on ${name}`, async () => {
    world = await arrange();
    await prepare();
    world.begin({ files: APP });
    world.github.commands.length = 0;

    const gated = await world.ready();

    assert.equal(gated.ok, true, gated.reason);
    assert.deepEqual(world.ran(), CHECKS.filter((line) => line !== 'node --test'));
    assert.equal(Boolean(world.state().gates?.[T1]), !expected.baselineNeeded);
    world.merge();
    assert.deepEqual(await world.start(), expected);
  });
}

test('TC-gate-counts-as-baseline-06 start answers false without coveredBy on a green baseline and true with nothing recorded', async () => {
  world = await arrange();

  assert.deepEqual(await world.start(), { baselineNeeded: true, sha: B });
  assert.equal((await world.baseline()).result, 'pass');
  assert.deepEqual(await world.start(), { baselineNeeded: false, sha: B });
});

test('TC-gate-counts-as-baseline-07 the last 20 gates are kept, the new one among them and the oldest gone', async () => {
  world = await arrange();
  const trees = Array.from({ length: 20 }, (_, index) => String(index + 10).repeat(20));
  world.setState({ gates: Object.fromEntries(trees.map((tree) => [tree, entryOf()])) });

  await world.ready();

  assert.deepEqual(Object.keys(world.state().gates), [...trees.slice(1), T1]);
  world.merge();
  assert.deepEqual(await world.start(), COVERED);
});

test('an entry names the checks configuration, the issue, the pull request, the head and every check of the gate', async () => {
  world = await arrange();

  await world.ready();

  const checks = [['check-repo-form', CHECKS[0]], ['flutter test', CHECKS[1]], ['node --test', CHECKS[2]], ['links', CHECKS[3]]].map(([name, command]) => ({ name, command }));
  assert.deepEqual(world.state().gates, { [T1]: { configHash: checksConfigHash(), issue: 12, pr: 40, head: HEAD, checks } });
});
