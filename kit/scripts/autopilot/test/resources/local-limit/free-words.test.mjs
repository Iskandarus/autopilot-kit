import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { MINUTE, children, fresh, limitWorld, runHere } from './support.mjs';

afterEach(() => restoreRunner());

/** The world in hybrid whose check `pytest -q` is marked local. */
const localPytest = () => limitWorld({ change: (raw) => { raw.checks.runOn = 'hybrid'; raw.checks.areas[0].checks[1].local = true; } });

test('TC-five-minutes-here-09 the free words of a check marked local stay here to their own end as --run of the check does', async () => {
  const { api } = localPytest();
  const { clock, dir } = fresh();
  const fake = fakeAws({ clock });
  const kids = children(clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 0 }]);

  const { code, err } = await runHere(['--', 'pytest', '-q'], { cwd: api, clock, dir, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(kids.ended, []);
  assert.deepEqual(fake.calls, []);
});

test('TC-five-minutes-here-09 free words that differ from the check marked local, pytest -q tests/a.py, are moved as any other run', async () => {
  const { api } = localPytest();
  const { clock, dir } = fresh();
  const fake = fakeAws({ clock });
  const kids = children(clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 0 }]);

  const { code, err } = await runHere(['--', 'pytest', '-q', 'tests/a.py'], { cwd: api, clock, dir, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(kids.ended.map(({ pid, at }) => [pid, at - kids.started[0].at]), [[777, 5 * MINUTE]]);
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.ok(err.includes('resources run: ended here after 5 min (limit 5 min); the same run goes to the cloud'), err.join('\n'));
});
