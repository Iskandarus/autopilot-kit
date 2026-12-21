import '../../support/sandbox.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { MINUTE, children, finishedIn, fresh, limitWorld, runHere } from '../local-limit/support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

afterEach(() => restoreRunner());

test('a run in a whole place stays on this computer past the limit of a run here, to its own end', async () => {
  const { api } = limitWorld();
  const { clock, dir } = fresh();
  const fake = fakeAws({ clock });
  const kids = children(clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 7 }]);

  const { code, err } = await runHere(['--whole', '--', 'pytest', '-q'], { cwd: api, clock, dir, kids });

  assert.equal(code, 7, err.join('\n'));
  assert.deepEqual([kids.ended, fake.calls, err], [[], [], []]);
  assert.deepEqual(finishedIn(dir).map(({ result, ms }) => [result, ms]), [['failed', 12 * MINUTE]]);
});
