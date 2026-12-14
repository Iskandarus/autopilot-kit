import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { steps } from '../../../skill.mjs';
import { HOLDER } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { FILE, FORM, RUFF, catchStderr, gitIn, onRuff, realWorld, rewriteAndProve, rewriteWithLf, statusOf } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const ALL = [FORM, RUFF, PYTEST, NODE_TEST];
const NO_LINE = /nothing goes to the cloud|has changes/;

let world = null;
let putBack = null;

afterEach(async () => {
  putBack?.();
  putBack = null;
  await world?.close();
  world = null;
});

function assertSentToCloud(result, stderr) {
  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.remote, { ran: [PYTEST, NODE_TEST], fellBack: [] });
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.lines(), []);
  assert.doesNotMatch(stderr.join(''), NO_LINE);
  assert.doesNotMatch(world.logs(), NO_LINE);
}

const recordedNames = () => JSON.parse(readFileSync(world.recordFile(), 'utf8')).checks.map(({ name }) => name);

test('TC-line-ends-and-cloud-01 ready sends both heavy checks to the cloud when the cheap check rewrites a file with other line ends', async (t) => {
  world = await realWorld();
  const stderr = catchStderr(t);
  putBack = onRuff(() => rewriteWithLf(world.worktree));
  assert.equal(statusOf(world.worktree).length, 0);

  const result = await world.ready();

  assert.deepEqual(statusOf(world.worktree), [` M ${FILE}`]);
  assertSentToCloud(result, stderr);
});

test('TC-line-ends-and-cloud-01 checks N records its run when the cheap check rewrites a file with other line ends', async (t) => {
  world = await realWorld();
  const stderr = catchStderr(t);
  putBack = onRuff(() => rewriteWithLf(world.worktree));

  const result = await world.checks();

  assert.deepEqual(statusOf(world.worktree), [` M ${FILE}`]);
  assertSentToCloud(result, stderr);
  assert.deepEqual(recordedNames(), ALL);
});

test('TC-line-ends-and-cloud-01 checks N runs and records when the file was rewritten before the call', async (t) => {
  world = await realWorld();
  const stderr = catchStderr(t);
  rewriteAndProve(world.worktree);

  const result = await world.checks();

  assertSentToCloud(result, stderr);
  assert.deepEqual(recordedNames(), ALL);
});

test('TC-line-ends-and-cloud-01 checks N records its run when core.autocrlf=true of the repository made the CRLF', async (t) => {
  world = await realWorld({ attributes: '', autocrlf: 'true' });
  const stderr = catchStderr(t);
  rewriteAndProve(world.worktree);

  const result = await world.checks();

  assertSentToCloud(result, stderr);
  assert.deepEqual(recordedNames(), ALL);
});

test('TC-line-ends-and-cloud-01 baseline checks origin/main in the cloud when the main folder holds a file rewritten with other line ends', async (t) => {
  world = await realWorld();
  const stderr = catchStderr(t);
  rewriteAndProve(world.main);

  const result = await steps.baseline(world.context);

  assert.equal(result.ok, true, result.reason);
  assert.equal(result.result, 'pass');
  assertSentToCloud(result, stderr);
});

test('TC-line-ends-and-cloud-02 ready reuses the checks of the recorded run while the file is still rewritten', async () => {
  world = await realWorld();
  rewriteAndProve(world.worktree);
  const checked = await world.checks();
  assert.equal(checked.ok, true, checked.reason);
  world.forget();

  const result = await world.ready();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(result.reused.map(({ name }) => name), ALL);
  assert.deepEqual(world.ran(), []);
  assert.deepEqual(world.github.commands.filter((line) => line.startsWith('aws ')), []);
  assert.deepEqual(Object.keys(world.state().gates), [gitIn(world.worktree, 'rev-parse', 'HEAD^{tree}')]);
});

const edit = (folder, text) => writeFileSync(join(folder, 'api/x.py'), text);

const REAL_CHANGES = [
  { name: 'an edited file', file: 'api/x.py', change: (folder) => edit(folder, 'A = 2\n') },
  { name: 'an edited and staged file', file: 'api/x.py', change: (folder) => { edit(folder, 'A = 2\n'); gitIn(folder, 'add', 'api/x.py'); } },
  { name: 'a file staged and put back in the worktree only', file: 'api/x.py', change: (folder) => { edit(folder, 'A = 2\n'); gitIn(folder, 'add', 'api/x.py'); edit(folder, 'A = 1\n'); } },
  { name: 'a deleted file', file: 'api/x.py', change: (folder) => rmSync(join(folder, 'api/x.py')) },
  { name: 'a file with another mode', file: 'api/x.py', change: (folder) => gitIn(folder, 'update-index', '--chmod=+x', 'api/x.py') },
  { name: 'a new file', file: 'notes.txt', change: (folder) => writeFileSync(join(folder, 'notes.txt'), 'notes\n') },
  { name: 'a file marked -text with other line ends', file: 'raw.txt', change: (folder) => writeFileSync(join(folder, 'raw.txt'), 'one\r\ntwo\r\n') },
];

for (const { name, file, change } of REAL_CHANGES) {
  test(`TC-line-ends-and-cloud-03 ${name} beside a rewritten file still counts as a change`, async (t) => {
    world = await realWorld();
    const stderr = catchStderr(t);
    rewriteAndProve(world.worktree);
    change(world.worktree);

    const checked = await world.checks();

    assert.equal(checked.ok, false);
    assert.equal(checked.reason, `The worktree ${world.worktree} has uncommitted changes: commit them and run checks again (ignored files do not count).`);
    assert.deepEqual(world.github.commands.filter((line) => /^(ruff|pytest|node|aws)/.test(line)), []);
    assert.equal(existsSync(world.recordFile()), false);

    const result = await world.ready();

    const line = `(nothing goes to the cloud, as the worktree has changes: ${file}; every heavy check runs on this machine)`;
    assert.equal(result.ok, true, result.reason);
    assert.ok(result.remote.skipped);
    assert.deepEqual(stderr.filter((text) => text.includes('nothing goes')), [`${line}\n`]);
    assert.ok(world.logs().includes(`${line}\n\n`));
    assert.ok(!stderr.join('').includes(FILE));
  });
}
