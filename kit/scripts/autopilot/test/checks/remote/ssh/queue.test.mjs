import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, test } from 'node:test';
import { runRemote } from '../../../../checks/remote/remote.mjs';
import { useConfig } from '../../../../config/active.mjs';
import { CLOUD } from '../../../resources/cloud/support.mjs';
import { readState, untilTrue } from '../../../resources/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { REMOTE, fakeAws, restoreRunner, twoCommits } from '../support.mjs';
import { SERVER, SERVER_PLACE, exited, fakeSsh, running, useServer } from './support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;
const LOOK_S = 10;
const CHECK = { name: 'pytest -q', run: ['pytest', '-q'], folder: 'api', limitMs: 1000 * 60 * 60 * 1000 };

let previous = null;

afterEach(() => {
  restoreRunner();
  if (previous) useConfig(previous);
  previous = null;
});

/** Two sessions on one clock, each started by `start(remote)` with a section of its own, whose containers run until `finish(index)`, far inside their limit however fast the clock goes. */
function sessions() {
  const clock = fakeClock();
  const aws = fakeAws({ clock });
  const order = [];
  const finished = new Set();
  const look = (call) => {
    if (!order.includes(call.name)) order.push(call.name);
    return finished.has(order.indexOf(call.name)) ? exited()(call) : running(call);
  };
  const ssh = fakeSsh({ clock, script: { look } });
  const { root, a } = twoCommits();
  const start = (remote) => {
    const replaced = useServer(remote);
    previous ??= replaced;
    return runRemote({ check: CHECK, commit: a }, { root, startedIn: root, now: clock.now, sleep: clock.sleep, signals: new EventEmitter() });
  };
  return { clock, aws, ssh, start, finish: (index) => finished.add(index) };
}

const places = (state) => readState(dir).filter((place) => place.resource === SERVER_PLACE && place.state === state);

const ONE = { ...SERVER };
const ROOM = { ...SERVER, vcpuAtOnce: 16 };

for (const { name, first, second } of [
  { name: 'with no number of their own', first: ONE, second: ONE },
  { name: 'with 16 in the first and none in the second', first: ROOM, second: ONE },
  { name: 'with none in the first and 16 in the second', first: ONE, second: ROOM },
  { name: 'of two users of one server', first: { ...ONE, host: 'me@build-box' }, second: ONE },
]) {
  test(`TC-ssh-server-06 the second of two runs ${name} waits until the first ends, and its wait is in no seconds`, async () => {
    const { clock, ssh, start, finish } = sessions();
    const one = start(first);
    await untilTrue(() => ssh.of('look').length > 0, 'the first container running');
    const two = start(second);
    await untilTrue(() => places('waiting').length === 1, 'the second run waiting');
    const waitingFrom = clock.now();
    await untilTrue(() => clock.now() >= waitingFrom + 5 * LOOK_S * 1000, 'the first container running on');
    assert.deepEqual([ssh.of('copy').length, places('holding').length], [1, 1]);

    finish(0);
    finish(1);
    const answers = [await one, await two];

    assert.deepEqual(answers.map(({ result }) => result), ['pass', 'pass']);
    assert.deepEqual([ssh.of('copy').length, answers[1].seconds], [2, LOOK_S]);
    assert.ok(answers[0].seconds >= 5 * LOOK_S, `${answers[0].seconds} s`);
  });
}

test('TC-ssh-server-06 two runs with 16 vCPU at once hold together', async () => {
  const { ssh, start, finish } = sessions();
  const both = [start(ROOM), start(ROOM)];

  await untilTrue(() => new Set(ssh.of('look').map(({ name }) => name)).size === 2, 'both containers running');
  assert.deepEqual([places('holding').length, places('waiting').length], [2, 0]);

  finish(0);
  finish(1);
  assert.deepEqual((await Promise.all(both)).map(({ result }) => result), ['pass', 'pass']);
});

test('TC-ssh-server-06 a run on AWS beside a full server waits for none of its runs', async () => {
  const { aws, ssh, start, finish } = sessions();
  const held = start(ONE);
  await untilTrue(() => ssh.of('look').length > 0, 'the first container running');
  const waiting = start(ONE);
  await untilTrue(() => places('waiting').length === 1, 'the second run waiting');
  let cloud = null;
  const onAws = start({ ...REMOTE, vcpuAtOnce: 4 }).then((answer) => {
    cloud = readState(dir).map(({ resource }) => resource);
    return answer;
  });

  assert.equal((await onAws).result, 'pass');
  assert.deepEqual([aws.of('ecs run-task').length, cloud.includes(CLOUD), places('holding').length, places('waiting').length], [1, false, 1, 1]);

  finish(0);
  finish(1);
  assert.deepEqual((await Promise.all([held, waiting])).map(({ result }) => result), ['pass', 'pass']);
});
