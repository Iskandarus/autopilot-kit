import { AWS, CLOUD, cloudPlace } from '../cloud/support.mjs';
import { command } from '../short/support.mjs';
import { readHistory, readState, request, setup } from '../support.mjs';
import { DEVICE, device, whole } from './support.mjs';
import { cli } from '../../heavy/run/cli.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const KIND = 'a whole place is not --shared, --short or --alone';
const COMMAND = ['--', 'node', '-e', '1'];

/** Calls the command with `argv` on the queue of `parts` and checks that it exits 2 with `reason`, starts nothing and leaves the queue as it was. */
async function refused(argv, reason, parts = setup()) {
  const before = [readState(parts.dir), readHistory(parts.dir)];
  let started = 0;
  const { code, err } = await command(argv, parts, { launch: () => { started += 1; } });
  assert.deepEqual([code, err], [2, `resources ${argv[0]}: ${reason}`]);
  assert.equal(started, 0);
  assert.deepEqual([readState(parts.dir), readHistory(parts.dir)], before);
}

for (const [line, reason] of [
  ['cpu --whole --shared', KIND],
  ['cpu --whole --short', KIND],
  ['cpu --whole --alone', KIND],
  [`${DEVICE} --whole`, `only cpu and cloud:<machine> are taken whole, not ${DEVICE}`],
]) {
  for (const [name, tail] of [['join', []], ['run', COMMAND]]) {
    test(`TC-whole-machine-place-03 ${name} ${line} is refused with exit 2 and joins nothing`, () => refused([name, ...line.split(' '), ...tail], reason));
  }
}

for (const [resource, place] of [[DEVICE, device('A')], ['cpu', request('A', { exclusive: false })]]) {
  for (const [name, tail] of [['join', []], ['run', COMMAND]]) {
    test(`TC-whole-machine-place-03 ${name} cpu --whole of a session that holds ${resource} is refused with exit 2, names it and joins nothing`, () => {
      const parts = setup();
      parts.queue.enqueue(place);
      return refused([name, 'cpu', '--whole', '--holder', 'A', ...tail], `a whole place would wait for ever for the place on ${resource} that A already holds: give that one back first`, parts);
    });
  }
}

test('TC-whole-machine-place-03 join of a whole cloud by a session that holds a place there is refused with exit 2, names it and joins nothing', () => {
  const parts = setup();
  parts.queue.enqueue(cloudPlace('A'));
  return refused(['join', CLOUD, '--whole', '--holder', 'A'], `a whole place would wait for ever for the place on ${CLOUD} that A already holds: give that one back first`, parts);
});

test('a whole place asked for inside a place of another name is refused, as it would wait for that one for ever', async () => {
  const parts = setup();
  const { key } = parts.queue.enqueue(request('outer'));
  const { code, err } = await command(['join', 'cpu', '--whole', '--holder', 'inner'], parts, { env: { AUTOPILOT_RESOURCES_PLACE: key } });
  assert.equal(code, 2);
  assert.match(err, /the place on cpu that outer already holds/);
  assert.equal(readState(parts.dir).length, 1);
});

for (const [argv, reason] of [
  [['run', CLOUD, '--whole', ...COMMAND], 'a whole cloud is taken with join, not with run'],
  [['run', 'cloud', '--whole', ...COMMAND], 'only cpu and cloud:<machine> are taken whole, not cloud'],
  [['join', 'cloud:aws', '--whole'], 'name the cloud as list shows it, for example cloud:aws/<account>/<region>, not cloud:aws'],
]) {
  test(`${argv.slice(0, 3).join(' ')} is refused with exit 2 and joins nothing`, () => refused(argv, reason));
}

test('a session that holds only on another machine, or only waits, takes a whole place', async () => {
  const { dir, queue } = setup();
  queue.enqueue(request('first'));
  queue.enqueue(request('A'));
  queue.enqueue(cloudPlace('A'));
  queue.enqueue(whole('A'));
  assert.equal(readState(dir).length, 4);
});

test('run cpu --whole stores the place of the command, gives the command its key and takes --exclusive beside it', async () => {
  let seen = null;
  const run = cli(['run', 'cpu', '--whole', '--exclusive', '--minutes', '7', '--holder', 'W', ...COMMAND], {
    deps: {
      launch: (program, args, { env }) => {
        const [place] = readState(run.dir);
        seen = { given: env.AUTOPILOT_RESOURCES_PLACE === place.key, whole: place.whole, exclusive: place.exclusive, minutes: place.minutes, machine: place.machine === AWS };
        setImmediate(() => run.child.emit('exit', 0));
        return run.child;
      },
    },
  });
  assert.equal(await run.run(), 0);
  assert.deepEqual(seen, { given: true, whole: true, exclusive: true, minutes: 7, machine: false });
});
