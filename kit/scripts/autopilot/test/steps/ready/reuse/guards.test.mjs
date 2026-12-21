import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';
import { logEvent } from '../../../../run/events.mjs';
import { BRANCH, C1, ISSUE, NODE_COMMAND, PR, SIX, SIX_COMMANDS, T1, TREES, arrange, notCommitRefusal, readJson, writeJson } from '../support.mjs';

let world;

afterEach(() => world?.service.close());

const reusedNames = (result) => (result.reused ?? []).map(({ name }) => name);

for (const head of ['HEAD', BRANCH, C1.slice(0, 7)]) {
  test(`TC-reuse-green-checks-06 ready sends a pull request head "${head}" that is not an object id to no git command and runs no check`, async () => {
    world = await arrange({ trees: { ...TREES, [BRANCH]: T1, [C1.slice(0, 7)]: T1 } });
    await world.checks();
    world.forget();
    world.github.pulls[PR].head = head;

    const result = await world.ready();

    assert.deepEqual(result, { ok: false, reason: notCommitRefusal(head) });
    assert.deepEqual(world.ran(), []);
    assert.deepEqual(world.github.commands.filter((line) => line.startsWith('git ')), []);
  });
}

test('TC-reuse-green-checks-06 ready runs all six checks when the record points at a copy of its log outside the logs folder with the same SHA-256 and header', async () => {
  world = await arrange();
  await world.checks();
  const record = readJson(world.recordFile());
  const copy = join(world.worktree, '.scratch', basename(record.log));
  mkdirSync(join(world.worktree, '.scratch'), { recursive: true });
  copyFileSync(record.log, copy);
  writeJson(world.recordFile(), { ...record, log: copy, checks: record.checks.map((check) => ({ ...check, log: copy })) });
  world.forget();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(world.ran(), SIX_COMMANDS);
});

test('TC-reuse-green-checks-06 ready never reuses a check the record names twice', async () => {
  world = await arrange();
  await world.checks();
  const record = readJson(world.recordFile());
  record.checks.push({ ...record.checks.find(({ name }) => name === 'node --test') });
  writeJson(world.recordFile(), record);
  world.forget();

  const result = await world.ready();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(world.ran(), [NODE_COMMAND]);
  assert.deepEqual(reusedNames(result), SIX.slice(0, 5));
});

test('TC-reuse-green-checks-06 ready never reuses a check its plan names twice, even when the record names it once', async () => {
  const original = config();
  const doubled = structuredClone(original);
  const other = 'node --test other/**/*.test.mjs';
  doubled.checks.always.push({ ...doubled.checks.always[0], run: other.split(' ') });
  useConfig(doubled);
  try {
    world = await arrange();
    await world.checks();
    const record = readJson(world.recordFile());
    assert.deepEqual(record.checks.filter(({ name }) => name === 'node --test').map(({ command }) => command), [NODE_COMMAND, other]);
    record.checks = record.checks.filter(({ command }) => command !== other);
    writeJson(world.recordFile(), record);
    world.forget();

    const result = await world.ready();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(world.ran(), [NODE_COMMAND, other]);
    assert.deepEqual(reusedNames(result), SIX.slice(0, 5));
  } finally {
    useConfig(original);
  }
});

const swapCase = (path) => path.replace(/[a-z]/gi, (letter) => (letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase()));

test('TC-reuse-green-checks-01 ready reuses a record whose worktree path differs from its own only in case', { skip: process.platform !== 'win32' && 'only Windows paths ignore case' }, async () => {
  world = await arrange({ begun: false });
  const swapped = swapCase(world.worktree);
  world.github.branches[resolve(swapped)] = BRANCH;
  logEvent(world.context.root, 'begin', { issue: ISSUE, branch: BRANCH, worktree: swapped }, world.journal);
  const checked = await world.checks();
  assert.equal(checked.ok, true, checked.reason);
  assert.equal(readJson(world.recordFile()).worktree, swapped);
  world.forget();

  const result = await world.ready();

  assert.deepEqual(reusedNames(result), SIX);
  assert.deepEqual(world.ran(), []);
});
