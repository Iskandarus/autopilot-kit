import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { afterEach, test } from 'node:test';
import { runRemote } from '../../../../checks/remote/remote.mjs';
import { useConfig } from '../../../../config/active.mjs';
import { CLOUD } from '../../../resources/cloud/support.mjs';
import { openQueue } from '../../../../resources/queue.mjs';
import { readState, untilTrue } from '../../../resources/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { REMOTE, fakeAws, restoreRunner, twoCommits } from '../support.mjs';
import { SERVER, SERVER_PLACE, dropped, exited, fakeSsh, running, useServer } from './support.mjs';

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

const MINUTE = 60 * 1000;
const FROM_DAY = Date.UTC(2026, 11, 20);

/** A run with a limit of 5 min whose calls take the minutes of `takes`, with a second one that waits from its start on: the words of the calls in order, and for each of the first run how long its place was marked to live as it began and whether that place alone held as it ended. */
async function slowRun(t, takes, script = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: FROM_DAY });
  const queue = openQueue();
  const check = { ...CHECK, limitMs: 5 * MINUTE };
  const sleep = async (ms) => t.mock.timers.tick(ms);
  const begin = () => runRemote({ check, commit: a }, { root, startedIn: root, now: Date.now, sleep, signals: new EventEmitter() });
  const seen = [];
  let second = null;
  let own = null;
  const pass = (minutes) => {
    for (let passed = 0; passed < minutes; passed += 1) {
      t.mock.timers.tick(MINUTE);
      for (const { key } of places('waiting')) queue.heartbeat(key);
    }
  };
  const slow = (op, answer) => async (call, fake) => {
    if (call.name !== fake.calls[0].name) return op === 'look' ? exited()(call) : answer(call);
    if (op === 'start') {
      second = begin();
      await untilTrue(() => places('waiting').length === 1, 'the second run waiting');
    }
    own ??= places('holding')[0].key;
    const lives = (Date.parse(readState(dir).find(({ key }) => key === own)?.until) - Date.now()) / MINUTE;
    const pastLimit = op === 'look' && fake.of('look').length === 30;
    pass(op === 'look' && !pastLimit ? 0 : takes[op]);
    seen.push({ op, lives, alone: places('holding').map(({ key }) => key).join() === own });
    return answer(call);
  };
  const answers = { start: () => ({ ok: true, status: 0, timedOut: false, stdout: '', stderr: '' }), look: running, stop: exited(137), end: () => ({ ok: true, status: 0, timedOut: false, stdout: '', stderr: '' }), ...script };
  const fake = fakeSsh({ script: Object.fromEntries(Object.entries(answers).map(([op, answer]) => [op, slow(op, answer)])) });
  previous = useServer();
  const { root, a } = twoCommits();
  const first = await begin();
  return { first, second: await second, ops: fake.ops(), seen };
}

test('TC-ssh-server-06 the second run waits through a pull of 16 min, the limit of 5 min and the longest clean-up of the first', async (t) => {
  const { first, second, ops, seen } = await slowRun(t, { start: 16, look: 5, stop: 5, end: 2 });

  assert.deepEqual([first.result, second.result], ['timedOut', 'pass']);
  assert.deepEqual(seen.filter(({ alone }) => !alone), []);
  assert.deepEqual(ops, ['copy', 'start', ...Array(30).fill('look'), 'stop', 'end', 'copy', 'start', 'look', 'end']);
});

test('TC-ssh-server-06 the place of a run is marked for the pull before the start, and anew without it once the start has answered', async (t) => {
  const { seen: [start, look] } = await slowRun(t, { start: 16, look: 0, stop: 0, end: 0 });

  assert.deepEqual([start.op, start.lives, look.op], ['start', 20 + 5 + 13, 'look']);
  assert.ok(look.lives > 5 + 12 && look.lives <= 5 + 13, `${look.lives} min`);
});

test('TC-ssh-server-06 a start whose answer was lost is marked anew with the pull, which may go on', async (t) => {
  const { seen: [, look] } = await slowRun(t, { start: 19, look: 0, stop: 0, end: 0 }, { start: dropped });

  assert.ok(look.lives > 20 + 5 + 12 && look.lives <= 20 + 5 + 13, `${look.lives} min`);
});
