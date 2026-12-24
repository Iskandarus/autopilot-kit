import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { REMOTE, fakeAws, git, restoreRunner } from '../../checks/remote/support.mjs';
import { kinds, seed } from '../kinds/support.mjs';
import { runCloud } from '../in-cloud/support.mjs';
import { MINUTE, children, finishedIn, fresh, runHere } from '../local-limit/support.mjs';
import { request } from '../support.mjs';
import { checkIgnoreCalls, unsentWorld } from './support.mjs';

let caught = null;
afterEach(() => {
  caught?.restore();
  caught = null;
  restoreRunner();
});

const RUN = ['--', 'bash', '.scratch/an.sh'];
const KIND = 'run: bash .scratch/an.sh';
const REFUSAL = 'resources run: the run cannot go to the cloud: .scratch/an.sh is a file git ignores, which is not sent';
const STAYS = `${REFUSAL}; the run stays here with no limit`;

const child = (clock, minutes) => children(clock, [{ pid: 601, exitAt: minutes * MINUTE, code: 0 }]);

test('TC-ignored-script-stays-here-03 a run past the limit of an ignored script is not refused and ends here', async () => {
  const world = unsentWorld();
  const { clock, dir } = fresh();
  seed({ dir, clock, root: world.root }, Array.from({ length: 5 }, () => ({ kind: KIND, result: 'passed', ms: 6 * MINUTE })));
  const fake = fakeAws();
  const kids = child(clock, 10);

  const { code, err } = await runHere(RUN, { cwd: world.root, clock, dir, kids });

  assert.deepEqual([code, err], [0, [STAYS]]);
  assert.deepEqual(kids.ended, []);
  assert.deepEqual(fake.calls, []);
  const line = finishedIn(dir).at(-1);
  assert.equal(line.unsent, true);
  assert.equal('why' in line, false);
});

for (const [options, minutes] of [[[], 6], [['--short'], 2]]) {
  test(`TC-ignored-script-stays-here-04 kinds proposes here after ${['run cpu', ...options].join(' ')} of an ignored script, and cloud once git tracks it`, async () => {
    const { root } = unsentWorld();
    const { clock, dir } = fresh();
    const queue = openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
    const view = { cwd: root, dir, clock };
    const fill = () => queue.enqueue(request('another', { minutes: 170 }));
    await runHere([...options, ...RUN], { cwd: root, clock, dir, kids: child(clock, minutes) });
    const other = fill();

    const { stdout } = await kinds([], view);
    const [entry] = JSON.parse((await kinds(['--json'], view)).stdout);

    assert.equal(stdout, `${KIND}: here 1 run, median ${minutes} min; cloud no run; now a place is expected in 170 min here and in 0 min in the cloud; proposal: here`);
    assert.equal(entry.propose, 'here');

    queue.release(other.key, 'done');
    git(root, 'add', '-f', '.scratch/an.sh');
    await runHere(['--short', ...RUN], { cwd: root, clock, dir, kids: child(clock, 2) });
    fill();

    assert.match((await kinds([], view)).stdout, /; proposal: cloud$/);
    assert.equal(finishedIn(dir).at(-1).unsent, undefined);
  });
}

test('TC-ignored-script-stays-here-06 with remote.before the run goes with --why, and run cpu keeps it here past the limit', async () => {
  const { root } = unsentWorld({ remote: { ...REMOTE, before: [['npm', 'ci']] } });
  const fake = fakeAws();
  const { clock, dir } = fresh();

  const refused = await runCloud(['--cwd', root, ...RUN]);
  assert.deepEqual([refused.code, refused.stderr], [2, [`${REFUSAL}; send it with --why "<reason>" when a step of remote.before brings it`]]);
  assert.deepEqual(fake.calls, []);

  const sent = await runCloud(['--cwd', root, '--why', 'a step brings it', ...RUN]);
  assert.equal(sent.code, 0, sent.stderr.join('\n'));
  assert.equal(fake.of('ecs run-task').length, 1);

  const kids = child(clock, 10);
  const here = await runHere(RUN, { cwd: root, clock, dir, kids });
  assert.deepEqual([here.code, here.err], [0, [STAYS]]);
  assert.deepEqual(kids.ended, []);
});

test('TC-ignored-script-stays-here-06 a project that sends nothing to the cloud asks git nothing and writes no mark', async () => {
  const { root } = unsentWorld({ change: (raw) => { raw.checks.runOn = 'local'; } });
  const { clock, dir } = fresh();
  caught = checkIgnoreCalls();

  const { code, err } = await runHere(RUN, { cwd: root, clock, dir, kids: child(clock, 1) });

  assert.deepEqual([code, err], [0, []]);
  assert.deepEqual(caught.calls, []);
  assert.equal('unsent' in finishedIn(dir).at(-1), false);
});
