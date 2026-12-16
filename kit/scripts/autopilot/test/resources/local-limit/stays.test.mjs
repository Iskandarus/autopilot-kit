import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { loadConfig } from '../../../config/load.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { writeConfig } from '../../config/support.mjs';
import { MINUTE, children, finishedIn, fresh, limitWorld, runHere } from './support.mjs';

afterEach(() => restoreRunner());

const PYTEST = ['--', 'pytest', '-q'];

const STAYS = [
  { name: 'no remote section', world: { remote: null } },
  { name: 'runOn "local"', world: { change: (raw) => { raw.checks.runOn = 'local'; } } },
  { name: 'localLimitMinutes false', world: { change: (raw) => { raw.checks.localLimitMinutes = false; } } },
  { name: '--alone', argv: ['--alone', ...PYTEST] },
  { name: '--why "needs Windows"', argv: ['--why', 'needs Windows', ...PYTEST], why: 'needs Windows' },
  {
    name: '--run of a check marked local',
    world: { change: (raw) => { raw.checks.areas[0].checks[1].local = true; } },
    argv: (root) => ['--run', 'pytest -q', '--cwd', root, '--main'],
    deps: (root) => ({ config: loadConfig(root), mainRoot: root }),
  },
  { name: 'pytest D:/x/a_test.py', argv: ['--', 'pytest', 'D:/x/a_test.py'], lines: ['resources run: the run cannot go to the cloud: D:/x/a_test.py is a path of this computer; the run stays here with no limit'] },
  { name: 'a main folder without the kit\'s module of the limit', world: { module: false } },
  { name: 'a configuration that does not load', broken: true, lines: ['resources run: autopilot.config.json: the file is not valid JSON; the run stays here with no limit'] },
];

for (const { name, world = {}, argv = PYTEST, why, deps = () => ({}), broken = false, lines = [] } of STAYS) {
  test(`TC-five-minutes-here-02 ${name}: a run here past 5 min is not ended, answers 7 and calls no aws`, async () => {
    const { root, api } = limitWorld(world);
    if (broken) writeConfig(root, '{ "checks": ');
    const { clock, dir } = fresh();
    const fake = fakeAws({ clock });
    const kids = children(clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 7 }]);

    const { code, err } = await runHere(typeof argv === 'function' ? argv(root) : argv, { cwd: api, clock, dir, kids, deps: deps(root) });

    assert.equal(code, 7, err.join('\n'));
    assert.deepEqual(kids.ended, []);
    assert.deepEqual(fake.calls, []);
    assert.deepEqual(err, lines);
    const [finished] = finishedIn(dir);
    assert.deepEqual([finished.result, finished.exitCode, finished.ms], ['failed', 7, 12 * MINUTE]);
    if (why) assert.equal(finished.why, why);
    else assert.equal('why' in finished, false);
  });
}

test('TC-five-minutes-here-02 a --short run ends at 3 min with 124 and goes nowhere', async () => {
  const { api } = limitWorld();
  const { clock, dir } = fresh();
  const fake = fakeAws({ clock });
  const kids = children(clock, [{ pid: 777, exitAt: 12 * MINUTE, code: 7 }]);

  const { code, err } = await runHere(['--short', ...PYTEST], { cwd: api, clock, dir, kids });

  assert.equal(code, 124, err.join('\n'));
  assert.deepEqual(kids.ended.map(({ pid, at }) => [pid, at - kids.started[0].at]), [[777, 3 * MINUTE]]);
  assert.deepEqual(fake.calls, []);
  assert.equal(kids.started.length, 1);
});

test('TC-five-minutes-here-08 a run in a hybrid cloud project that ends by itself at 2 min is not ended, answers 7 and runs under the limit of 5 min', async () => {
  const { api } = limitWorld({ change: (raw) => { raw.checks.runOn = 'hybrid'; delete raw.checks.localLimitMinutes; } });
  const { clock, dir } = fresh();
  const fake = fakeAws({ clock });
  const kids = children(clock, [{ pid: 777, exitAt: 2 * MINUTE, code: 7 }]);

  const { code, err } = await runHere(PYTEST, { cwd: api, clock, dir, kids });

  assert.equal(code, 7, err.join('\n'));
  assert.deepEqual(kids.ended, []);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(err.filter((line) => /limit/.test(line)), []);
  const [finished] = finishedIn(dir);
  assert.deepEqual([finished.result, finished.exitCode, finished.ms, finished.limitMs], ['failed', 7, 2 * MINUTE, 5 * MINUTE]);
  assert.equal('overLimit' in finished, false);
});
