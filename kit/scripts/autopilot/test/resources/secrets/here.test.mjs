import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { fakeAws, json, restoreRunner } from '../../checks/remote/support.mjs';
import { MINUTE, children, finishedIn, fresh, limitWorld, placeLines, runHere } from '../local-limit/support.mjs';
import { loadConfig } from '../../../config/load.mjs';
import { writeConfig } from '../../config/support.mjs';
import { NAMED, PYTEST, PYTEST_KEPT, SECRET, awsGotRaw, leaksIn, plant, watchPlace, whatByEvent, whatInHistory } from './support.mjs';

beforeEach(plant);
afterEach(() => restoreRunner());

const EXAMPLES = [
  { name: 'with no --what' },
  { name: 'with --what', options: ['--what', `db ${SECRET}`], kept: 'db <hidden>' },
  { name: 'with --short', options: ['--short'] },
  { name: 'with --alone', options: ['--alone'] },
  { name: 'with --why', options: ['--why', 'needs Windows'] },
  { name: 'in a project with no remote section', world: { remote: null } },
  { name: 'in a project whose checks run here', world: { change: (raw) => { raw.checks.runOn = 'local'; } } },
  { name: 'in a project whose kit has no limit here', world: { module: false } },
  { name: 'on an emulator', resource: 'emulator-5554' },
];

for (const { name, options = [], kept = PYTEST_KEPT, world = {}, resource = 'cpu' } of EXAMPLES) {
  test(`TC-secrets-in-the-queue-02 a run here ${name} keeps its words with the value hidden in the queue and the history`, async () => {
    const { api } = limitWorld({ project: NAMED, ...world });
    const { clock, dir } = fresh();
    const place = watchPlace({ dir, clock });
    const kids = children(clock, [{ pid: 777, exitAt: MINUTE, code: 0, onStart: place.look }]);

    const { code, err } = await runHere([...options, '--', ...PYTEST], { cwd: api, clock, dir, kids, resource });

    assert.equal(code, 0, err.join('\n'));
    const { state, list, json: listed } = await place.seen();
    assert.deepEqual([state, listed], [[kept], [kept]]);
    assert.ok(list.includes(`  ${kept}  key `), list);
    assert.deepEqual(whatByEvent(dir), [['joined', kept], ['admitted', kept], ['ended', kept]]);
    assert.deepEqual(await whatInHistory({ dir, clock }), [kept]);
    assert.deepEqual(leaksIn(dir), []);
    assert.deepEqual(kids.started.map(({ words }) => words), [PYTEST]);
  });
}

const CLOSED = [
  { name: 'its command', argv: ['--', ...PYTEST], kept: 'pytest <hidden>' },
  { name: 'its command whatever --what says', argv: ['--what', `db ${SECRET}`, '--', ...PYTEST], kept: 'pytest <hidden>' },
  { name: 'the name of its check whatever --what says', argv: ['--run', 'node --test', '--main', '--what', `db ${SECRET}`], kept: 'node --test' },
];

for (const { name, argv, kept } of CLOSED) {
  test(`a run here in a project whose names cannot be read is named by ${name}`, async () => {
    const { root } = limitWorld({ project: NAMED, change: (raw) => { raw.checks.always = [{ name: 'node --test', run: ['node', '--test'] }]; } });
    const { clock, dir } = fresh();
    const config = loadConfig(root);
    writeConfig(root, '{ "secretVariables": ["EXAMPLE_DATABASE"');

    const { code, err } = await runHere(['--cwd', root, ...argv], { cwd: root, clock, dir, kids: children(clock, [{ pid: 777, exitAt: MINUTE, code: 0 }]), deps: { config, mainRoot: root } });

    assert.equal(code, 0, err.join('\n'));
    assert.deepEqual(whatByEvent(dir), [['joined', kept], ['admitted', kept], ['ended', kept]]);
    assert.deepEqual(leaksIn(dir), []);
  });
}

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";

/** The distinct `what` of the lines of the places on `resource` in `dir`. */
const whatOn = (dir, resource) => [...new Set(placeLines(dir, resource).map(({ what }) => what))];

for (const { name, options = [], kept = PYTEST_KEPT } of [{ name: 'with no --what' }, { name: 'with --what', options: ['--what', `db ${SECRET}`], kept: 'db <hidden>' }]) {
  test(`TC-secrets-in-the-queue-03 a run ${name} that moves to the cloud at the limit hides the value on both places and keeps its kind`, async () => {
    const { api } = limitWorld({ project: NAMED });
    const { clock, dir } = fresh();
    const fake = fakeAws({ clock });
    const kids = children(clock, [{ pid: 777 }]);

    const { code, err } = await runHere([...options, '--', ...PYTEST], { cwd: api, clock, dir, kids });

    assert.equal(code, 0, err.join('\n'));
    assert.deepEqual([whatOn(dir, 'cpu'), whatOn(dir, 'cloud:')], [[kept], [kept]]);
    assert.deepEqual(finishedIn(dir).map(({ result, kind }) => [result, kind]), [['overLimit', 'run: pytest -q api/**'], ['passed', 'run: pytest -q api/**']]);
    assert.deepEqual(leaksIn(dir), []);
    assert.equal(awsGotRaw(fake), true, 'the container was not given the word as it was typed');
  });
}

test('TC-secrets-in-the-queue-03 a run that comes back from a cloud with no verdict hides the value on its second place here', async () => {
  const { api } = limitWorld({ project: NAMED });
  const { clock, dir } = fresh();
  fakeAws({ clock, script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] } });
  const kids = children(clock, [{ pid: 777 }, { pid: 778, exitAt: 12 * MINUTE, code: 0 }]);

  const { code, err } = await runHere(['--', ...PYTEST], { cwd: api, clock, dir, kids });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(placeLines(dir, 'cpu').filter(({ event }) => event === 'joined').map(({ what }) => what), [PYTEST_KEPT, PYTEST_KEPT]);
  assert.deepEqual(whatOn(dir, ''), [PYTEST_KEPT]);
  assert.deepEqual(kids.started.map(({ words }) => words), [PYTEST, PYTEST]);
  assert.deepEqual(leaksIn(dir), []);
});
