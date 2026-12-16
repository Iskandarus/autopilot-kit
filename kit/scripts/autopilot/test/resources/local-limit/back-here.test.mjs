import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { SHORT, fakeAws, json, logPage, removeAccounts, restoreRunner, started, stoppedTask, taskState } from '../../checks/remote/support.mjs';
import { MINUTE, children, finishedIn, fresh, limitWorld, placeLines, runHere } from './support.mjs';

afterEach(() => restoreRunner());

const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";
const NO_PYTEST = 'autopilot-entrypoint: the command "pytest" could not be started (ENOENT)';
const BACK = '; the run goes here again, to its own end';

const NO_VERDICT = [
  { name: 'the vCPU quota', script: { 'ecs run-task': [json({ tasks: [], failures: [{ reason: VCPU_LIMIT }] })] }, reason: VCPU_LIMIT, places: 1 },
  {
    name: 'an image without the program',
    script: { 'ecs describe-tasks': [stoppedTask({ exitCode: 127 })], 'logs get-log-events': [logPage(['Unpacked the archive', NO_PYTEST], 'f/2'), logPage([], 'f/2')] },
    reason: 'the image could not start "pytest"',
    places: 1,
  },
  { name: 'an accounts file that is missing', world: { remote: SHORT }, before: removeAccounts, reason: "cloud-accounts.json: the file is missing in the folder of the machine's shared files", places: 0 },
];

for (const { name, world = {}, script = {}, before = () => {}, reason, places } of NO_VERDICT) {
  test(`TC-five-minutes-here-03 ${name}: a run the cloud gave no verdict on runs here once more, in a new place and to its own end`, async () => {
    const { api } = limitWorld(world);
    before();
    const { clock, dir } = fresh();
    const fake = fakeAws({ clock, script });
    const kids = children(clock, [{ pid: 777 }, { pid: 778, exitAt: 12 * MINUTE, code: 0 }]);

    const { code, err } = await runHere(['--', 'pytest', '-q'], { cwd: api, clock, dir, kids });

    assert.equal(code, 0, err.join('\n'));
    assert.deepEqual(kids.started.map(({ pid }) => pid), [777, 778]);
    assert.deepEqual(kids.ended.map(({ pid }) => pid), [777]);
    const backLines = err.filter((line) => line.startsWith('resources run: no verdict of the cloud: '));
    assert.equal(backLines.length, 1, err.join('\n'));
    const [back] = backLines;
    assert.equal(back.slice(0, back.indexOf(BACK) + BACK.length), `resources run: no verdict of the cloud: ${reason}${BACK}`);
    assert.equal(placeLines(dir, 'cloud:').filter(({ event }) => event === 'joined').length, places);
    assert.equal(fake.uploads.size, places);
    const cpu = placeLines(dir, 'cpu').filter(({ event }) => event === 'joined');
    assert.equal(cpu.length, 2);
    assert.notEqual(cpu[0].key, cpu[1].key);
    assert.deepEqual(cpu.map(({ exclusive }) => exclusive), [true, true]);
    const second = placeLines(dir, 'cpu').find(({ event, key }) => event === 'ended' && key === cpu[1].key);
    assert.equal(second.outcome, 'done');
    const here = finishedIn(dir).filter(({ resource }) => resource === 'cpu');
    assert.deepEqual(here.map(({ result, ms }) => [result, ms]), [['overLimit', 5 * MINUTE], ['passed', 12 * MINUTE]]);
  });
}

test('TC-five-minutes-here-03 SIGINT while the cloud runs answers 130 with one stop-task and no second start here', async () => {
  const { api } = limitWorld();
  const { clock, dir } = fresh();
  const stopping = new AbortController();
  const fake = fakeAws({ clock, script: { 'ecs run-task': [started()], 'ecs describe-tasks': [taskState('RUNNING')] }, onCall: ({ op }) => { if (op === 'ecs describe-tasks') stopping.abort('SIGINT'); } });
  const kids = children(clock, [{ pid: 777 }, { pid: 778, exitAt: MINUTE, code: 0 }]);

  const { code, err } = await runHere(['--', 'pytest', '-q'], { cwd: api, clock, dir, kids, signal: stopping.signal });

  assert.equal(code, 130, err.join('\n'));
  assert.equal(fake.of('ecs stop-task').length, 1);
  assert.deepEqual(kids.started.map(({ pid }) => pid), [777]);
});
