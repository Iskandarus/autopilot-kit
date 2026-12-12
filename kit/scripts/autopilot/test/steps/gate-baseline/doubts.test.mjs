import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { writeConfig, writeFiles } from '../../config/support.mjs';
import { B, M, T1, T2, arrange, entryOf, rawConfig } from './support.mjs';

const APP = ['app/lib/a.dart'];
const NEWER = 'd2'.repeat(20);

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

/** Calls `act` as the check whose line is `check` starts. */
function during(check, act) {
  const inner = replaceRunner((command, args, options) => {
    if ([command, ...args].join(' ') === check) act();
    return inner(command, args, options);
  });
}

const unrecorded = async () => {
  const gated = await world.ready();
  assert.equal(gated.ok, true, gated.reason);
  assert.equal(world.state().gates?.[T1], undefined);
};

test('a gate that skipped an area counts by the commit of main its head contains, not by a newer green one fetched while it ran', async () => {
  world = await arrange();
  world.begin({ files: APP });
  world.github.mergeBase = B;
  world.github.trees[NEWER] = T2;
  during('flutter test', () => {
    world.github.originMain = NEWER;
    world.setState({ baselineGreen: NEWER, baselineConfigHash: checksConfigHash() });
  });

  await unrecorded();
});

test('a newer commit of main fetched while the gate runs does not take the green of the one its head contains', async () => {
  world = await arrange();
  await world.baseline();
  world.begin({ files: APP });
  world.github.mergeBase = B;
  during('flutter test', () => { world.github.originMain = NEWER; });

  assert.equal((await world.ready()).ok, true);

  assert.ok(world.state().gates[T1]);
});

const TOOLS_WHEN_MARKED = { change: (raw) => { raw.checks.areas[1].baselineWhenExists = 'app/kinds/tools/'; } };

const skippedAreaDoubts = [
  {
    name: 'the base was found green under another checks configuration',
    async prepare() {
      const raw = rawConfig();
      raw.checks.areas[1].checks = [{ run: ['node', '--version'] }];
      const current = useConfig(validConfig(raw));
      await world.baseline();
      useConfig(current);
    },
  },
  {
    name: 'the green base was recorded with no checks configuration',
    prepare: () => world.setState({ baselineGreen: B }),
  },
  {
    name: 'git shows a change of the skipped area that the pull request does not list',
    prepare: () => world.baseline(),
    spoil: () => { world.github.changed = [...APP, 'tools/moved.mjs']; },
  },
  {
    name: 'git shows a change of no area that the pull request does not list',
    prepare: () => world.baseline(),
    spoil: () => { world.github.changed = [...APP, 'package-lock.json']; },
  },
  {
    name: 'git cannot compare the base with the head',
    prepare: () => world.baseline(),
    spoil: () => world.github.failing.add('git diff-tree'),
  },
  {
    name: 'the head adds the marker that brings the skipped area into the baseline',
    options: TOOLS_WHEN_MARKED,
    prepare: () => world.baseline(),
    spoil() {
      writeFiles(world.worktree, { 'app/kinds/tools/on': '' });
      world.github.changed = [...APP, 'app/kinds/tools/on'];
    },
  },
];

for (const { name, options, prepare, spoil } of skippedAreaDoubts) {
  test(`a gate that skipped an area is not recorded when ${name}`, async () => {
    world = await arrange(options);
    await prepare();
    world.begin({ files: APP });
    spoil?.();

    await unrecorded();
  });
}

test('a gate is recorded on a base with nothing recorded when the only area it skipped is not in the baseline yet', async () => {
  world = await arrange(TOOLS_WHEN_MARKED);
  world.begin({ files: APP });

  assert.equal((await world.ready()).ok, true);

  assert.ok(world.state().gates[T1]);
});

const withMoreChecks = () => {
  const raw = rawConfig();
  raw.checks.always.push({ run: ['node', 'scripts/new.mjs'] });
  return raw;
};

for (const { name, own, recorded } of [
  { name: 'the same checks', own: rawConfig(), recorded: true },
  { name: 'a check the gate did not run', own: withMoreChecks(), recorded: false },
  { name: 'no valid JSON, which changes nothing in the answer of ready', own: '{', recorded: false },
]) {
  test(`a gate whose head holds a configuration with ${name} is ${recorded ? '' : 'not '}recorded`, async () => {
    world = await arrange();
    writeConfig(world.worktree, own);

    assert.deepEqual(await world.ready(), { ok: true });

    assert.equal(Boolean(world.state().gates?.[T1]), recorded);
  });
}

for (const { name, act } of [
  { name: 'is dirty', act: () => { world.github.dirty = ' M app/lib/a.dart'; } },
  { name: 'holds another tree', act: () => { world.github.trees[world.github.head] = T2; } },
]) {
  test(`a gate whose worktree ${name} by its last check is not recorded`, async () => {
    world = await arrange();
    during('node scripts/links.mjs', act);

    await unrecorded();
  });
}

test('a card whose checks an earlier ready passed records no gate', async () => {
  world = await arrange();
  world.service.state.refused.add('card');
  assert.equal((await world.ready()).retry, true);
  assert.ok(world.state().gates[T1]);
  world.setState({ gates: {} });
  world.service.state.refused.delete('card');
  world.github.commands.length = 0;

  await unrecorded();

  assert.deepEqual(world.ran(), []);
});

test('a commit whose own baseline was red is not covered by a gate of its tree', async () => {
  world = await arrange();
  await world.ready();
  world.merge();
  world.setState({ baselineRed: M });

  assert.deepEqual(await world.start(), { baselineNeeded: true, sha: M });
  assert.equal((await world.baseline()).result, 'pass');
});

test('start asks for a baseline when the tree of origin/main cannot be read', async () => {
  world = await arrange();
  await world.ready();
  world.merge();
  Object.defineProperty(world.github.trees, M, { get() { throw new Error('git is gone'); } });

  assert.deepEqual(await world.start(), { baselineNeeded: true, sha: M });
});

for (const [name, damage] of Object.entries({
  'no issue': { issue: undefined },
  'a pull request that is a text': { pr: '40' },
  'a head that is no commit id': { head: 'main' },
  'no checks': { checks: [] },
  'a check without its command': { checks: [{ name: 'links' }] },
})) {
  test(`an entry with ${name} covers nothing`, async () => {
    world = await arrange();
    world.merge();
    world.setState({ gates: { [T1]: entryOf({ configHash: checksConfigHash(), ...damage }) } });

    assert.deepEqual(await world.start(), { baselineNeeded: true, sha: M });
  });
}

test('a gate is recorded over entries that are a string', async () => {
  world = await arrange();
  world.setState({ gates: 'damaged' });

  assert.equal((await world.ready()).ok, true);

  assert.deepEqual(Object.keys(world.state().gates), [T1]);
});
