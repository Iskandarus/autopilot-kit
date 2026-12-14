import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { C2, HOLDER, ownEntries, untilTrue } from '../ready/support.mjs';
import { NODE_TEST, PYTEST } from '../remote-gates/support.mjs';
import { modeWorld } from '../run-on/support.mjs';
import { catchStderr, onRuff } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const NOT_CLEAN = "the worktree is not clean, or its tree is not the pull request head's";
const OTHER = { resource: 'cpu', exclusive: true, holder: 'other', agent: 'core', project: 'kit', what: 'full suite of other', minutes: 600 };
const SEVEN = Array.from({ length: 7 }, (_, index) => `api/f${index + 1}.py`);
const ON_HERE = 'every heavy check runs on this machine';
const edited = (...paths) => paths.map((path) => ` M ${path}\0`).join('');

let world = null;
let putBack = null;

afterEach(async () => {
  putBack?.();
  putBack = null;
  await world?.close();
  world = null;
});

const changedOnRuff = (changes) => {
  putBack = onRuff(() => Object.assign(world.github, changes));
};

const dirtyOnRuff = (dirty) => changedOnRuff({ dirty });

const count = (chunks, line) => chunks.filter((chunk) => chunk === `${line}\n`).length;
const awsCalls = () => world.github.commands.filter((line) => line.startsWith('aws '));

const EXAMPLES = [
  { name: 'two files', dirty: `${edited('api/x.py')}?? notes.txt\0`, line: `(nothing goes to the cloud, as the worktree has changes: api/x.py, notes.txt; ${ON_HERE})` },
  { name: 'seven files', dirty: edited(...SEVEN), line: `(nothing goes to the cloud, as the worktree has changes: ${SEVEN.slice(0, 5).join(', ')} and 2 more; ${ON_HERE})` },
  { name: 'a clean worktree at another tree than the head', dirty: '', head: C2, line: `(nothing goes to the cloud, as the tree of the worktree is not the pull request head's; ${ON_HERE})` },
  { name: 'both heavy checks marked local', dirty: edited('api/x.py'), local: [PYTEST, NODE_TEST], line: null },
];

for (const { name, dirty, head, local, line } of EXAMPLES) {
  test(`TC-line-ends-and-cloud-04 ready in hybrid says once, before it waits for the processor, why nothing goes to the cloud: ${name}`, async (t) => {
    world = await modeWorld({ runOn: 'hybrid', ...(local ? { local } : {}) });
    const stderr = catchStderr(t);
    changedOnRuff({ dirty, ...(head ? { head } : {}) });
    const other = world.queued.queue.enqueue(OTHER);

    const running = world.ready();
    await untilTrue(() => ownEntries(world.queued.dir).length > 0, 'the place of ready');

    assert.deepEqual(world.localRuns(), []);
    assert.equal(count(stderr, line), line ? 1 : 0);
    assert.equal(world.logText().split(`${line}\n\n`).length - 1, line ? 1 : 0);
    if (!line) assert.doesNotMatch(stderr.join(''), /nothing goes to the cloud/);
    world.queued.queue.release(other.key);
    const result = await running;

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote, { skipped: NOT_CLEAN });
    assert.deepEqual(awsCalls(), []);
  });
}

test('TC-line-ends-and-cloud-05 ready in cloud says why nothing goes to the cloud and runs no heavy check', async (t) => {
  world = await modeWorld({ runOn: 'cloud' });
  const stderr = catchStderr(t);
  dirtyOnRuff(edited('api/x.py'));
  const line = '(nothing goes to the cloud, as the worktree has changes: api/x.py; checks.runOn is "cloud", so no heavy check runs)';

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.equal(result.reason, `The cloud gave no verdict on ${PYTEST}: ${NOT_CLEAN}. checks.runOn is "cloud", so nothing ran on this machine.`);
  assert.equal(count(stderr, line), 1);
  assert.equal(world.logText().split(`${line}\n\n`).length - 1, 1);
  assert.deepEqual(world.localRuns(), []);
  assert.deepEqual(world.lines(), []);
  assert.deepEqual(awsCalls(), []);
  assert.deepEqual(world.service.state.cards, []);
});

const LINE = '(the worktree has changes: api/x.py; the checks go on, but no record of this run will be written)';

for (const runOn of ['hybrid', 'local']) {
  test(`TC-line-ends-and-cloud-06 checks N in ${runOn} says before its first heavy check that no record will be written`, async (t) => {
    world = await modeWorld({ runOn });
    const order = [];
    t.mock.method(process.stderr, 'write', (chunk) => order.push(String(chunk)));
    const { commands } = world.github;
    const push = commands.push.bind(commands);
    commands.push = (command) => {
      if (/^(aws |pytest|node --test)/.test(command)) order.push(`heavy: ${command}`);
      return push(command);
    };
    dirtyOnRuff(edited('api/x.py'));

    const result = await world.checks();

    const said = order.indexOf(`${LINE}\n`);
    assert.ok(said >= 0 && said < order.findIndex((entry) => entry.startsWith('heavy: ')), order.join('|'));
    assert.equal(order.filter((entry) => entry === `${LINE}\n`).length, 1);
    assert.equal(result.ok, false);
    assert.ok(result.reason.startsWith(`The worktree ${world.worktree} changed while the checks ran (api/x.py), so no record was written.`), result.reason);
    const log = /The output is in (.+?)\. Commit or drop/.exec(result.reason)[1];
    assert.equal(readFileSync(log, 'utf8').split(`${LINE}\n\n`).length - 1, 1);
    assert.equal(existsSync(world.recordFile()), false);
    if (runOn === 'hybrid') assert.deepEqual(result.remote, { ran: [PYTEST, NODE_TEST], fellBack: [] });
    else assert.deepEqual(world.localRuns(), [PYTEST, NODE_TEST]);
  });
}
