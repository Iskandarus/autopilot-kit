import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { NODE_COMMAND, SIX, SIX_COMMANDS, arrange, readJson, writeJson } from '../support.mjs';

let world;

afterEach(() => world?.service.close());

const reds = [
  { name: 'fails with 1', make: (github) => github.failing.add('node --test'), reason: 'Failed on the worktree head: node --test.' },
  { name: 'times out', make: (github) => github.timingOut.add('node --test'), reason: 'Failed on the worktree head: node --test (timed out).' },
  { name: 'passes but leaves a file in its temp folder', make: (github) => github.leaving.add('node --test'), reason: 'Failed on the worktree head: node --test.' },
];

const heal = (github) => {
  github.failing.clear();
  github.timingOut.clear();
  github.leaving.clear();
};

for (const red of reds) {
  test(`TC-reuse-green-checks-03 checks records a run where node --test ${red.name}, and ready runs only node --test again`, async () => {
    world = await arrange();
    red.make(world.github);

    const checked = await world.checks();

    assert.equal(checked.ok, false);
    assert.ok(checked.reason.startsWith(red.reason), checked.reason);
    assert.ok(existsSync(world.recordFile()));
    assert.equal(world.events('checks')[0].result, 'fail');

    heal(world.github);
    world.forget();
    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(world.ran(), [NODE_COMMAND]);
    assert.deepEqual(result.reused.map(({ name }) => name), SIX.slice(0, 5));
  });
}

for (const status of [' M app/lib/main.dart', '?? notes.txt']) {
  test(`TC-reuse-green-checks-04 checks refuses a worktree with "${status}", runs nothing and writes no record`, async () => {
    world = await arrange({ dirty: status });

    const checked = await world.checks();

    assert.equal(checked.ok, false);
    assert.match(checked.reason, /uncommitted changes/);
    assert.deepEqual(world.ran(), []);
    assert.equal(existsSync(world.recordFile()), false);
  });

  test(`TC-reuse-green-checks-04 ready runs all six checks over a green record when the worktree has "${status}"`, async () => {
    world = await arrange();
    await world.checks();
    world.forget();
    world.github.dirty = status;

    const result = await world.ready();

    assert.deepEqual(result, { ok: true });
    assert.deepEqual(world.ran(), SIX_COMMANDS);
  });
}

function forgeExitCode(world) {
  const record = readJson(world.recordFile());
  const node = record.checks.find((check) => check.name === 'node --test');
  assert.equal(node.exitCode, 1);
  assert.match(readFileSync(node.log, 'utf8'), /=> node --test failed with 1/);
  node.exitCode = 0;
  writeJson(world.recordFile(), record);
}

const untrusted = [
  {
    name: 'the exitCode of node --test edited from 1 to 0 while its log says it failed',
    red: (github) => github.failing.add('node --test'),
    spoil: forgeExitCode,
    commands: [NODE_COMMAND],
    reused: SIX.slice(0, 5),
  },
  {
    name: 'the log file of the record deleted',
    spoil: (world) => rmSync(readJson(world.recordFile()).log),
    commands: SIX_COMMANDS,
    reused: [],
  },
  {
    name: 'a record written by checks 7013 in the worktree of core/other with the same tree',
    other: true,
    spoil: (world) => copyFileSync(world.recordFile(7013), world.recordFile()),
    commands: SIX_COMMANDS,
    reused: [],
  },
  {
    name: 'a record file holding {',
    spoil: (world) => writeFileSync(world.recordFile(), '{'),
    commands: SIX_COMMANDS,
    reused: [],
  },
];

for (const example of untrusted) {
  test(`TC-reuse-green-checks-06 ready runs the checks of a record it cannot trust: ${example.name}`, async () => {
    world = await arrange();
    example.red?.(world.github);
    if (example.other) {
      world.begin(7013, 'core/other');
      assert.equal((await world.checks(7013)).ok, true);
    } else {
      await world.checks();
    }
    heal(world.github);
    example.spoil(world);
    world.forget();

    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(world.ran(), example.commands);
    assert.deepEqual((result.reused ?? []).map(({ name }) => name), example.reused);
    if (example.reused.length === 0) assert.equal('reused' in result, false);
  });
}

test('ready runs every check when the log of a record was edited after the run, even with the record edited to agree', async () => {
  world = await arrange();
  world.github.failing.add('node --test');
  await world.checks();
  heal(world.github);
  forgeExitCode(world);
  const { log } = readJson(world.recordFile());
  writeFileSync(log, readFileSync(log, 'utf8').replace('=> node --test failed with 1', '=> node --test passed'));
  world.forget();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});
