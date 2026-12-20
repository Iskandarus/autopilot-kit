import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, test } from 'node:test';
import { replaceFs } from '../../service/state/support.mjs';
import { ISSUE, M, T2, arrange } from '../gate-baseline/support.mjs';

let world;

beforeEach(async () => {
  world = await arrange();
});

afterEach(() => world.close());

function refuseWrites(t) {
  const warn = t.mock.method(console, 'warn', () => {});
  replaceFs(t, 'appendFileSync', (original) => (path, ...rest) => {
    if (String(path).endsWith('.events.jsonl')) throw Object.assign(new Error('EISDIR: illegal operation on a directory, appendfile'), { code: 'EISDIR' });
    return original(path, ...rest);
  });
  return warn;
}

const warned = (warn, pattern) => {
  assert.equal(warn.mock.calls.length, 1);
  assert.match(warn.mock.calls[0].arguments[0], pattern);
};

test('TC-small-gate-faults-01 checks answers ok with its record when only the write of the checks event is refused', async (t) => {
  const warn = refuseWrites(t);

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.ok(result.commit && result.tree);
  assert.ok(existsSync(result.log));
  assert.ok(result.checks.length > 0);
  warned(warn, new RegExp(`^The checks event of issue ${ISSUE} was not written: .*EISDIR`, 's'));
});

test('TC-small-gate-faults-01 checks with a failing check answers its usual failure naming the check, not the error of the write', async (t) => {
  const warn = refuseWrites(t);
  world.github.failing.add('node --test');

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.match(result.reason, /^Failed on the worktree head: .*node --test/);
  warned(warn, new RegExp(`^The checks event of issue ${ISSUE} was not written`));
});

test('TC-small-gate-faults-02 baseline answers pass with the commit recorded green when only the write of its event is refused', async (t) => {
  const warn = refuseWrites(t);
  world.merge(T2);

  const result = await world.baseline();

  assert.deepEqual([result.ok, result.result, result.sha], [true, 'pass', M]);
  assert.equal(world.state().baselineGreen, M);
  warned(warn, /^The baseline event was not written: .*EISDIR/s);
});

test('TC-small-gate-faults-02 baseline answers fail the same way when its event is refused', async (t) => {
  const warn = refuseWrites(t);
  world.merge(T2);
  world.github.failing.add('flutter test');

  const result = await world.baseline();

  assert.deepEqual([result.ok, result.result], [false, 'fail']);
  assert.equal(world.state().baselineRed, M);
  warned(warn, /^The baseline event was not written: .*EISDIR/s);
});
