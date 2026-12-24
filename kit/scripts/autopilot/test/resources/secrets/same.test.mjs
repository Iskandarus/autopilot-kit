import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { entriesOf, kindsWorld, seed } from '../kinds/support.mjs';
import { MINUTE, children, fresh, limitWorld, placeLines, runHere } from '../local-limit/support.mjs';
import { NAMED, PYTEST, SECRET, plant } from './support.mjs';

beforeEach(plant);

const KIND = 'run: pytest -q api/**';

test('TC-secrets-in-the-queue-04 a command with the value is counted with the earlier runs of its kind', async () => {
  const world = kindsWorld({ project: NAMED });
  seed(world, [2, 4].map((minutes) => ({ kind: KIND, ago: 60 * MINUTE, result: 'passed', ms: minutes * MINUTE })));
  const kids = children(world.clock, [{ pid: 777, exitAt: 3 * MINUTE, code: 0 }]);

  const { code, err } = await runHere(['--', ...PYTEST], { cwd: world.api, ...world, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(err, [`resources run: the last 2 runs of "${KIND}" here took 3 min`]);
  assert.deepEqual(await entriesOf({ cwd: world.api, ...world }), [
    { kind: KIND, here: { runs: 3, medianMinutes: 3, overLimit: 0 }, cloud: null, hereOnly: null, propose: 'cloud' },
  ]);
});

const EXAMPLES = [
  { name: 'only the start of the value', words: ['pytest', '-q', '--db=planted'] },
  { name: 'double spaces and brackets', words: ['pytest', '-q', 'a  b', '<x>'] },
  { name: 'the value of a variable that is not set', words: PYTEST, value: null },
  { name: 'the value of a variable that holds only spaces', words: PYTEST, value: '   ' },
  { name: 'a --what with no value in it', words: PYTEST, options: ['--what', 'the tests  of <api>'], kept: 'the tests  of <api>' },
];

for (const { name, words, options = [], kept = words.join(' '), value = SECRET } of EXAMPLES) {
  test(`TC-secrets-in-the-queue-04 a run with ${name} keeps its words letter for letter`, async () => {
    if (value === null) delete process.env.EXAMPLE_DATABASE;
    else process.env.EXAMPLE_DATABASE = value;
    const { api } = limitWorld({ project: NAMED });
    const { clock, dir } = fresh();
    const kids = children(clock, [{ pid: 777, exitAt: MINUTE, code: 0 }]);

    const { code, err } = await runHere([...options, '--', ...words], { cwd: api, clock, dir, kids });

    assert.equal(code, 0, err.join('\n'));
    assert.deepEqual(placeLines(dir, 'cpu').map(({ event, what }) => [event, what]), [['joined', kept], ['admitted', kept], ['ended', kept]]);
  });
}
