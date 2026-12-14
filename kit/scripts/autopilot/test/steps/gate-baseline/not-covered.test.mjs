import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { taskState } from '../../checks/remote/support.mjs';
import { BOTH, CHECKS, COVERED_BY, M, T1, T2, arrange, during, rawConfig } from './support.mjs';

const NEEDED = { baselineNeeded: true, sha: M };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const interrupted = () => {
  world.fake.signals.emit('SIGINT');
  return taskState('RUNNING');
};

const unproved = [
  { name: 'whose flutter test fails', spoil: ({ github }) => github.failing.add('flutter test'), reason: /^Failed on the branch head: flutter test\./ },
  { name: 'whose flutter test times out', spoil: ({ github }) => github.timingOut.add('flutter test'), reason: /flutter test \(timed out\)/ },
  { name: 'whose heavy part a signal stops', options: { remote: true, script: { 'ecs describe-tasks': interrupted } }, spoil: () => {}, reason: /stopped by a signal while flutter test ran remotely/ },
  { name: 'on a dirty worktree', spoil: ({ github }) => { github.dirty = ' M app/lib/a.dart'; } },
  { name: 'on a tree that is not that of the pull request head', spoil: ({ github }) => during('flutter test', () => { github.head = 'c2'.repeat(20); github.trees[github.head] = T2; }) },
];

for (const { name, options, spoil, reason } of unproved) {
  test(`TC-gate-counts-as-baseline-04 a gate ${name} writes no entry and start asks for a baseline`, async () => {
    world = await arrange(options);
    spoil(world);

    const gated = await world.ready();

    if (reason) assert.match(gated.reason, reason);
    else assert.equal(gated.ok, true, gated.reason);
    assert.equal(world.state().gates, undefined);
    world.merge();
    assert.deepEqual(await world.start(), NEEDED);
    world.merge(T2);
    assert.deepEqual(await world.start(), NEEDED);
  });
}

const LOCK = 'package-lock.json';

const beyondAreas = [
  { name: 'alone and skipped both areas', files: [LOCK], skipped: ['flutter test', 'node --test'], expected: NEEDED },
  { name: 'with a file of app and skipped tools', files: [LOCK, 'app/lib/a.dart'], skipped: ['node --test'], expected: NEEDED },
  { name: 'with files of both areas and skipped nothing', files: [LOCK, ...BOTH], skipped: [], expected: { baselineNeeded: false, sha: M, coveredBy: COVERED_BY } },
];

for (const { name, files, skipped, expected } of beyondAreas) {
  test(`TC-gate-counts-as-baseline-08 a gate on a green base that changed a root file of no area ${name} answers baselineNeeded ${expected.baselineNeeded}`, async () => {
    world = await arrange();
    assert.equal((await world.baseline()).result, 'pass');
    world.begin({ files });
    world.github.commands.length = 0;

    const gated = await world.ready();

    assert.equal(gated.ok, true, gated.reason);
    assert.deepEqual(world.ran(), CHECKS.filter((line) => !skipped.includes(line)));
    assert.equal(Boolean(world.state().gates?.[T1]), !expected.baselineNeeded);
    world.merge();
    assert.deepEqual(await world.start(), expected);
  });
}

const changedConfig = () => {
  const raw = rawConfig();
  raw.checks.always.push({ run: ['node', 'scripts/new.mjs'] });
  return validConfig(raw);
};

const stateFile = () => join(world.context.stateDir, 'service.json');

const misfits = [
  { name: 'origin/main has another tree', spoil: () => world.merge(T2) },
  { name: 'checks.always changed after the gate', spoil: () => useConfig(changedConfig()) },
  { name: 'the state file is not JSON', spoil: () => writeFileSync(stateFile(), '{"gates": {') },
  { name: 'the entry is {}', spoil: () => world.setState({ gates: { [T1]: {} } }) },
  { name: 'the entries are a string', spoil: () => world.setState({ gates: T1 }) },
  { name: 'there is no state file', spoil: () => rmSync(stateFile()) },
];

for (const { name, spoil } of misfits) {
  test(`TC-gate-counts-as-baseline-05 start asks for a baseline when ${name}`, async () => {
    world = await arrange();
    await world.ready();
    world.merge();
    assert.deepEqual((await world.start()).coveredBy, COVERED_BY);

    spoil();

    assert.deepEqual(await world.start(), NEEDED);
  });
}
