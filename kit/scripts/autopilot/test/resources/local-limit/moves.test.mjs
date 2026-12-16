import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { openQueue } from '../../../resources/queue.mjs';
import { fakeAws, restoreRunner, untar } from '../../checks/remote/support.mjs';
import { writeFiles } from '../../config/support.mjs';
import { readState, request } from '../support.mjs';
import { MINUTE, changeConfig, children, finishedIn, fresh, limitWorld, placeLines, runHere } from './support.mjs';

afterEach(() => restoreRunner());

/** Holds the processor for another session until `minutes` of `clock` passed. */
async function heldBy(dir, clock, minutes) {
  const other = openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });
  const held = await other.join(request('other-session', { pid: 4001 }));
  const poll = () => (clock.now() >= minutes * MINUTE ? other.release(held.key) : setImmediate(poll));
  setImmediate(poll);
}

test('TC-five-minutes-here-01 a run here past 5 min is ended with its tree, gives its place back as stopped and passes in the cloud on the worktree as it stood at its start', async () => {
  const { root, api } = limitWorld();
  const { clock, dir } = fresh();
  const fake = fakeAws({ clock });
  await heldBy(dir, clock, 20);
  const kids = children(clock, [{ pid: 777, onStart: () => setImmediate(() => writeFiles(root, { 'api/app.py': 'edited after the start' })) }]);

  const { code, err } = await runHere(['--cwd', api, '--', 'pytest', '-q', 'tests/'], { cwd: api, clock, dir, kids });

  assert.equal(code, 0, err.join('\n'));
  const [{ at: startedAt }] = kids.started;
  assert.ok(startedAt >= 20 * MINUTE, `started at ${startedAt}`);
  assert.deepEqual(kids.ended, [{ pid: 777, at: startedAt + 5 * MINUTE }]);
  const lines = placeLines(dir, '');
  const stoppedAt = lines.findIndex((line) => line.event === 'ended' && line.resource === 'cpu' && line.outcome === 'stopped' && line.holder === 'session-a');
  const cloudJoinedAt = lines.findIndex((line) => line.event === 'joined' && line.resource.startsWith('cloud:'));
  assert.ok(stoppedAt >= 0 && cloudJoinedAt > stoppedAt, JSON.stringify(lines.map(({ event, resource, outcome }) => [event, resource, outcome])));
  assert.equal(untar([...fake.uploads.values()].at(-1)).get('api/app.py'), 'uncommitted');
  assert.ok(err.includes('resources run: ended here after 5 min (limit 5 min); the same run goes to the cloud'), err.join('\n'));
  assert.ok(err.some((line) => line.startsWith('resources run: passed in the cloud')), err.join('\n'));
  const finished = finishedIn(dir);
  assert.deepEqual(finished.map(({ result, ms, limitMs, resource }) => ({ result, ms: result === 'overLimit' ? ms : undefined, limitMs: result === 'overLimit' ? limitMs : undefined, cloud: resource.startsWith('cloud:') })), [
    { result: 'overLimit', ms: 5 * MINUTE, limitMs: 5 * MINUTE, cloud: false },
    { result: 'passed', ms: undefined, limitMs: undefined, cloud: true },
  ]);
  assert.equal(finished[0].kind, 'run: pytest -q api/**');
  assert.equal(finished[1].kind, finished[0].kind);
  assert.deepEqual(readState(dir), []);
});

test('TC-five-minutes-here-04 the limit is read at every run: with the file changed from 5 to 10 between two runs, the first is stopped at 5 min and the second at 10', async () => {
  const { root, api } = limitWorld({ change: (raw) => { raw.checks.localLimitMinutes = 5; } });
  const { clock, dir } = fresh();
  fakeAws({ clock });

  const first = children(clock, [{ pid: 777 }]);
  const one = await runHere(['--cwd', api, '--', 'pytest', '-q'], { cwd: api, clock, dir, kids: first });
  changeConfig(root, (raw) => { raw.checks.localLimitMinutes = 10; });
  const second = children(clock, [{ pid: 778 }]);
  const two = await runHere(['--cwd', api, '--', 'pytest', '-q'], { cwd: api, clock, dir, kids: second });

  assert.deepEqual([one.code, two.code], [0, 0], [...one.err, ...two.err].join('\n'));
  assert.deepEqual(first.ended.map(({ pid, at }) => [pid, at - first.started[0].at]), [[777, 5 * MINUTE]]);
  assert.deepEqual(second.ended.map(({ pid, at }) => [pid, at - second.started[0].at]), [[778, 10 * MINUTE]]);
  assert.ok(two.err.includes('resources run: ended here after 10 min (limit 10 min); the same run goes to the cloud'), two.err.join('\n'));
});
