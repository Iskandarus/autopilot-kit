import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { checksConfigHash } from '../../../checks/record.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { text } from '../../../service/texts.mjs';
import { M, T1, T2, arrange, during, entryOf } from './support.mjs';

const G = 'a1'.repeat(20);
const C1 = 'b1'.repeat(20);
const C2 = 'b2'.repeat(20);
const T3 = '3a'.repeat(20);
const LOG = [[M, 'Add c'], [C2, 'Fix b'], [C1, 'Add a'], [G, 'Start']];
const LOG_LINE = `log --first-parent --max-count=51 --format=%H %s ${M}`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

function logging(entries) {
  const inner = replaceRunner((command, args, options) => {
    if (command === 'git' && args.join(' ') === LOG_LINE && !world.github.failing.has('git log')) {
      return { ok: true, status: 0, timedOut: false, stdout: entries.map(([sha, subject]) => `${sha} ${subject}`).join('\n') + '\n', stderr: '' };
    }
    return inner(command, args, options);
  });
}

async function redWorld(entries = LOG) {
  world = await arrange();
  world.merge();
  logging(entries);
  world.github.failing.add('flutter test');
  return world;
}

const commitsOf = (entries) => entries.map(([sha, subject]) => ({ sha, subject }));

test('TC-red-baseline-merges-01 a red baseline after 3 merges names them and the green commit, and the owner text and later answers are unchanged', async () => {
  await redWorld();
  world.setState({ baselineGreen: G, baselineConfigHash: checksConfigHash() });

  const red = await world.baseline();

  assert.equal(red.result, 'fail');
  assert.deepEqual(red.failures, ['flutter test']);
  assert.deepEqual(red.since, { green: G, merges: commitsOf(LOG.slice(0, 3)) });
  assert.equal(world.service.state.notices.length, 1);
  assert.equal(world.service.state.notices[0].text, text('baselineRed', { sha: M.slice(0, 7), failures: 'flutter test', log: red.log }));
  world.github.failing.delete('flutter test');
  const passed = await world.baseline();
  assert.equal(passed.result, 'pass');
  assert.equal('since' in passed, false);
  const skipped = await world.baseline();
  assert.equal(skipped.result, 'skipped');
  assert.equal('since' in skipped, false);
});

test('TC-red-baseline-merges-02 a commit that a gate covers ends the list', async () => {
  await redWorld();
  world.setState({ gates: { [T1]: entryOf({ configHash: checksConfigHash() }) } });
  Object.assign(world.github.trees, { [C1]: T1, [C2]: T2, [M]: T3 });

  const red = await world.baseline();

  assert.deepEqual(red.since, { green: C1, merges: commitsOf(LOG.slice(0, 2)) });
});

const hex = (n) => n.toString(16).padStart(40, '0');
const long = Array.from({ length: 51 }, (_, index) => [index === 0 ? M : hex(index), `Commit ${index}`]);

const unknownGreen = [
  { name: 'a history of 2 commits has no more key', entries: [[M, 'Add c'], [C1, 'Add a']], expected: { green: null, merges: commitsOf([[M, 'Add c'], [C1, 'Add a']]) } },
  { name: 'a history past 50 holds the 50 newest and more', entries: long, expected: { green: null, merges: commitsOf(long.slice(0, 50)), more: true } },
];

for (const { name, entries, expected } of unknownGreen) {
  test(`TC-red-baseline-merges-03 with no green commit ${name}`, async () => {
    await redWorld(entries);

    const red = await world.baseline();

    assert.equal(red.result, 'fail');
    assert.deepEqual(red.since, expected);
  });
}

test('TC-red-baseline-merges-04 a refused git log keeps the answer fail and names why in since.unread', async () => {
  await redWorld();
  world.github.failing.add('git log');

  const red = await world.baseline();

  assert.equal(red.result, 'fail');
  assert.deepEqual(red.failures, ['flutter test']);
  assert.equal(red.since.green, null);
  assert.deepEqual(red.since.merges, []);
  assert.ok(red.since.unread.length > 0);
  assert.equal(world.service.state.notices.length, 1);
});

const edge = [
  { name: 'on the 50th line of the log ends the list with no more key', at: 49, expected: { green: hex(49), merges: commitsOf(long.slice(0, 49)) } },
  { name: 'on the 51st line is out of reach and the list says more', at: 50, expected: { green: null, merges: commitsOf(long.slice(0, 50)), more: true } },
];

for (const { name, at, expected } of edge) {
  test(`TC-red-baseline-merges-05 a known green commit ${name}`, async () => {
    await redWorld(long);
    world.setState({ baselineGreen: hex(at), baselineConfigHash: checksConfigHash() });

    const red = await world.baseline();

    assert.equal(red.result, 'fail');
    assert.deepEqual(red.since, expected);
  });
}

test('TC-red-baseline-merges-06 a state that cannot be read when the list is made keeps the answer fail and counts no commit green', async () => {
  await redWorld();
  world.setState({ baselineGreen: G, baselineConfigHash: checksConfigHash() });
  during(`git ${LOG_LINE}`, () => { rmSync(join(world.context.stateDir, 'service.json')); mkdirSync(join(world.context.stateDir, 'service.json')); });

  const red = await world.baseline();

  assert.equal(red.result, 'fail');
  assert.deepEqual(red.failures, ['flutter test']);
  assert.deepEqual(red.since, { green: null, merges: commitsOf(LOG) });
});
