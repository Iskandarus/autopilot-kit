import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { kindsOf } from '../../../heavy/history/kinds.mjs';
import { lookNow } from '../../../resources/cloud/choice.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { fakeAws, restoreRunner } from '../../checks/remote/support.mjs';
import { AWS, CLOUD, cloudPlace } from '../cloud/support.mjs';
import { runCloud } from '../in-cloud/support.mjs';
import { children, placeLines, runHere } from '../local-limit/support.mjs';
import { breakable, request } from '../support.mjs';
import { DAY, FLUTTER, MINUTE, entriesOf, kinds, kindsWorld, seed } from './support.mjs';

afterEach(() => restoreRunner());

const RUN = ['--', 'flutter', 'test', 'app/test/'];
const full = (raw) => { raw.remote.vcpuAtOnce = 8; };
const HOUR = 60 * MINUTE;

const passed = (count, ms, extra = {}) => Array.from({ length: count }, (_, at) => ({ kind: FLUTTER, ago: HOUR + at * MINUTE, result: 'passed', ms, ...extra }));
const inCloud = (count, ms) => passed(count, ms, { cloud: true });

/** A world with the history `runs`, its cloud full at one place of 8 vCPU. */
function worldWith(runs, change = () => {}) {
  const world = kindsWorld({ change: (raw) => { full(raw); change(raw); } });
  seed(world, runs);
  return world;
}

const queueOf = ({ dir, clock }) => openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });

/** Another session's places for `here` minutes on this computer and `cloud` minutes in the cloud, none for 0; answers what gives them back once `after` min passed, as the `sleep` of a run. */
function busy(world, { here = 0, cloud = 0, shared = false } = {}) {
  const queue = queueOf(world);
  const places = [];
  if (here > 0) places.push(queue.enqueue(request('another', { minutes: here, exclusive: !shared })));
  if (cloud > 0) places.push(queue.enqueue(cloudPlace('another', { vcpu: 8, capacity: 8, minutes: cloud, runnerPid: process.pid })));
  const start = world.clock.now();
  return (after) => async (ms, signal) => {
    await world.clock.sleep(ms, signal);
    if (world.clock.now() - start >= after * MINUTE) places.splice(0).forEach((place) => queue.release(place.key));
  };
}

const here = (world, argv, { sleep, exitAt = MINUTE } = {}) => {
  const kids = children(world.clock, [{ pid: 777, exitAt, code: 0 }]);
  return runHere(argv, { cwd: world.root, ...world, kids, ...(sleep ? { deps: { sleep } } : {}) }).then((answer) => ({ ...answer, kids }));
};

const cloud = (world, argv, sleep = world.clock.sleep) => runCloud([...argv.slice(0, -RUN.length), '--cwd', world.root, ...RUN], { clock: world.clock, dir: world.dir, now: world.clock.now, sleep, alive: () => true, watch: null });

const toCloud = (waitHere) => `resources run: the last 5 runs of "${FLUTTER}" here took 0.3 min; in the cloud it has no run yet; now a place is expected in ${waitHere} min here and in 0 min in the cloud. Run it in the cloud with run cloud, or keep it here with --why "<reason>", which keeps the kind here for 14 days`;

test('TC-kinds-weigh-waits-01 a kind of 18 s behind 170 min here is proposed to the cloud and run cpu is refused with both waits', async () => {
  const world = worldWith(passed(5, 18 * 1000));
  busy(world, { here: 170 });

  const { stdout } = await kinds([], { cwd: world.root, ...world });
  const [entry] = await entriesOf({ cwd: world.root, ...world });
  const before = placeLines(world.dir, '').length;
  const { code, err, kids } = await here(world, RUN);

  assert.ok(stdout.endsWith('; now a place is expected in 170 min here and in 0 min in the cloud; proposal: cloud'), stdout);
  assert.equal(entry.propose, 'cloud');
  assert.deepEqual(entry.wait, { here: 170, cloud: 0 });
  assert.equal(code, 2, err.join('\n'));
  assert.deepEqual(err, [toCloud(170)]);
  assert.deepEqual(kids.started, []);
  assert.equal(placeLines(world.dir, '').length, before);
});

const EXAMPLES = [
  [1, 3, 0, 0, 'here'], [1, 3, 10, 0, 'cloud'], [3, 3, 0, 0, 'cloud'], [4, 1, 0, 12, 'here'], [2, null, 0, 0, 'cloud'], [2, null, 12, 20, 'here'],
  [null, 3, 12, 12, 'cloud'], [null, 3, 12, 20, 'here'], [5, 3, 0, 600, 'cloud'], [2, null, 20, 0, 'here', 'needs Windows'],
];

for (const [timeHere, timeCloud, waitHere, waitCloud, propose, why] of EXAMPLES) {
  test(`TC-kinds-weigh-waits-02 medians ${timeHere ?? 'none'} here and ${timeCloud ?? 'none'} in the cloud with waits ${waitHere} and ${waitCloud}${why ? ' and a reason' : ''} propose ${propose}`, async () => {
    const world = worldWith([
      ...(timeHere === null ? [] : passed(1, timeHere * MINUTE, why ? { ago: DAY, why } : {})),
      ...(timeCloud === null ? [] : inCloud(1, timeCloud * MINUTE)),
    ]);
    busy(world, { here: waitHere, cloud: waitCloud });

    const [entry] = await entriesOf({ cwd: world.root, ...world });

    assert.equal(entry.propose, propose);
  });
}

const TWO_IN_BOTH = [...passed(3, 2 * MINUTE), ...inCloud(3, 2 * MINUTE)];
const toHere = `resources run: the last 3 runs of "${FLUTTER}" here took 2 min; in the cloud the last 3 took 2 min; now a place is expected in 0 min here and in 3 min in the cloud; an end is expected in 2 min here and in 5 min in the cloud. Run it here with run cpu, or send it to the cloud with --why "<reason>"`;

test('TC-kinds-weigh-waits-03 run cpu that would end 2 min later than in the cloud waits and runs here with one line', async () => {
  const world = worldWith(TWO_IN_BOTH);
  const release = busy(world, { here: 2 });

  const { code, err, kids } = await here(world, RUN, { sleep: release(2) });

  assert.equal(code, 0, err.join('\n'));
  assert.equal(kids.started.length, 1);
  assert.deepEqual(err, [`resources run: the last 3 runs of "${FLUTTER}" here took 2 min; in the cloud the last 3 took 2 min`]);
});

test('TC-kinds-weigh-waits-03 run cpu that would end 3 min later than in the cloud exits 2 and joins nothing', async () => {
  const world = worldWith(TWO_IN_BOTH);
  busy(world, { here: 3 });
  const before = placeLines(world.dir, '').length;

  const { code, err } = await here(world, RUN);

  assert.equal(code, 2, err.join('\n'));
  assert.ok(err[0].includes('an end is expected in 5 min here and in 2 min in the cloud'), err[0]);
  assert.equal(placeLines(world.dir, '').length, before);
});

test('TC-kinds-weigh-waits-03 run cloud that would end 2 min later than here goes', async () => {
  const world = worldWith(TWO_IN_BOTH);
  const release = busy(world, { cloud: 2 });
  fakeAws({ clock: world.clock });

  const sent = await cloud(world, RUN, release(2));

  assert.equal(sent.code, 0, sent.stderr.join('\n'));
});

test('TC-kinds-weigh-waits-03 run cloud that would end 3 min later than here exits 2 with no call, and goes with --why', async () => {
  const world = worldWith(TWO_IN_BOTH);
  const release = busy(world, { cloud: 3 });
  const fake = fakeAws({ clock: world.clock });
  const before = placeLines(world.dir, '').length;

  const refused = await cloud(world, RUN);

  assert.equal(refused.code, 2, refused.stderr.join('\n'));
  assert.deepEqual(refused.stderr, [toHere]);
  assert.deepEqual(fake.calls, []);
  assert.equal(placeLines(world.dir, '').length, before);

  const sent = await cloud(world, ['--why', 'the owner works here', ...RUN], release(3));

  assert.equal(sent.code, 0, sent.stderr.join('\n'));
});

const behindShared = () => {
  const world = worldWith(passed(3, 2 * MINUTE));
  return { world, release: busy(world, { here: 20, shared: true }) };
};
const RECORD = `resources run: the last 3 runs of "${FLUTTER}" here took 2 min`;

test('TC-kinds-weigh-waits-04 run cpu --shared weighs the wait of a shared place and starts at once with one line', async () => {
  const { world } = behindShared();
  const start = world.clock.now();

  const { code, err, kids } = await here(world, ['--shared', ...RUN]);

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(err, [RECORD]);
  assert.equal(kids.started[0].at, start);
});

test('TC-kinds-weigh-waits-04 run cpu --short is not asked and starts at once', async () => {
  const { world } = behindShared();
  const start = world.clock.now();

  const { code, err, kids } = await here(world, ['--short', ...RUN]);

  assert.deepEqual([code, err], [0, []]);
  assert.equal(kids.started[0].at, start);
});

test('TC-kinds-weigh-waits-04 run cpu with neither exits 2 naming the 20 min here', async () => {
  const { world } = behindShared();

  const { code, err } = await here(world, RUN);

  assert.equal(code, 2, err.join('\n'));
  assert.ok(err[0].includes('20 min here'), err[0]);
});

test('TC-kinds-weigh-waits-04 a kind with no record prints nothing and starts once the place is given back', async () => {
  const { world, release } = behindShared();
  const start = world.clock.now();

  const { code, err, kids } = await here(world, ['--', 'pytest', '-q', 'api/'], { sleep: release(20) });

  assert.deepEqual([code, err], [0, []]);
  assert.ok(kids.started[0].at - start >= 20 * MINUTE, String(kids.started[0].at - start));
});

test('TC-kinds-weigh-waits-05 a kind recorded as here only is not refused however long the queue here is', async () => {
  const world = worldWith([...passed(1, 2 * MINUTE, { ago: DAY, why: 'needs Windows' }), ...inCloud(1, MINUTE).map((line) => ({ ...line, result: 'noVerdict' }))]);
  const release = busy(world, { here: 20 });

  const { code, err, kids } = await here(world, RUN, { sleep: release(20) });

  assert.equal(code, 0, err.join('\n'));
  assert.equal(kids.started.length, 1);
  assert.deepEqual(err, [`resources run: "${FLUTTER}" is recorded as here only: needs Windows (1 day ago); it runs here to its own end`]);
});

const noRoom = (ago) => ({ kind: 'run: other', ago, result: 'noVerdict', ms: MINUTE, cloud: true, machine: AWS, noRoom: 'no capacity' });
const AS_TODAY = [
  { name: 'checks.runOn local', change: (raw) => { raw.checks.runOn = 'local'; } },
  { name: 'no remote section', change: (raw) => { delete raw.remote; } },
  { name: 'localLimitMinutes false', change: (raw) => { raw.checks.localLimitMinutes = false; } },
  { name: 'an account entry that cannot be read', change: (raw) => { const { image, cpu, memory } = raw.remote; raw.remote = { account: 'main', image: image.slice(image.indexOf('/') + 1), cpu, memory }; }, says: 'in the cloud it is not known' },
  { name: 'a refusal for want of room 10 min ago', runs: [noRoom(10 * MINUTE)] },
];

for (const { name, change = () => {}, runs = [], says = '' } of AS_TODAY) {
  test(`TC-kinds-weigh-waits-06 with ${name} the proposal stays here and run cpu is not refused`, async () => {
    const world = kindsWorld({ change });
    seed(world, [...passed(3, 2 * MINUTE), ...runs]);
    const release = busy(world, { here: 20 });

    const { stdout } = await kinds(['--kind', 'flutter'], { cwd: world.root, ...world });
    const { code, err } = await here(world, RUN, { sleep: release(20) });

    assert.ok(stdout.includes(says) && stdout.endsWith('proposal: here'), stdout);
    assert.equal(code, 0, err.join('\n'));
  });
}

test('TC-kinds-weigh-waits-06 a refusal for want of room 10 min and 1 s old is weighed past: cloud', async () => {
  const world = kindsWorld();
  seed(world, [...passed(3, 2 * MINUTE), noRoom(10 * MINUTE + 1000)]);
  busy(world, { here: 20 });

  const [entry] = (await entriesOf({ cwd: world.root, ...world })).filter(({ kind }) => kind === FLUTTER);

  assert.equal(entry.propose, 'cloud');
});

test('TC-kinds-weigh-waits-06 with a queue that cannot be read the limit alone proposes', () => {
  const { queue, clock, breakFor } = breakable();
  breakFor();
  const line = (ms) => ({ kind: FLUTTER, at: new Date(clock.now()).toISOString(), result: 'passed', ms, machine: 'm', resource: 'cpu' });

  const { queues } = lookNow(queue, { region: 'us-east-1' }, 'example');
  const proposed = [2, 5].map((minutes) => kindsOf([line(minutes * MINUTE)], { limitMs: 5 * MINUTE, now: clock.now(), queues })[0].propose);

  assert.equal(queues, null);
  assert.deepEqual(proposed, ['here', 'cloud']);
});

test('a run inside a held whole place is not told to wait for the place it runs in', async () => {
  const world = worldWith(passed(3, 2 * MINUTE));
  const whole = queueOf(world).enqueue(request('session-a', { minutes: 40, alone: true, whole: true }));
  const kids = children(world.clock, [{ pid: 777, exitAt: MINUTE, code: 0 }]);
  const env = { ...process.env, AUTOPILOT_RESOURCES_PLACE: whole.key };

  const { code, err } = await runHere(RUN, { cwd: world.root, ...world, kids, deps: { env } });

  assert.equal(code, 0, err.join('\n'));
  assert.deepEqual(err, [RECORD]);
  assert.equal(kids.started.length, 1);
});

test('a session that holds a place of the cloud is weighed past the whole place that waits there, as its join is', async () => {
  const world = kindsWorld();
  seed(world, passed(3, 2 * MINUTE));
  const queue = queueOf(world);
  queue.enqueue(cloudPlace('session-a', { minutes: 40, runnerPid: process.pid }));
  queue.enqueue({ resource: CLOUD, machine: AWS, whole: true, holder: 'another', minutes: 40 });
  busy(world, { here: 20 });

  const { code, err } = await here(world, RUN);

  assert.equal(code, 2, err.join('\n'));
  assert.ok(err[0].includes('20 min here and in 0 min in the cloud'), err[0]);
});

test('run cloud by a session that holds a place of the cloud is weighed past the whole place that waits there', async () => {
  const world = worldWith(TWO_IN_BOTH, (raw) => { raw.remote.vcpuAtOnce = 24; });
  const queue = queueOf(world);
  queue.enqueue(cloudPlace('session-a', { minutes: 40, runnerPid: process.pid }));
  queue.enqueue({ resource: CLOUD, machine: AWS, whole: true, holder: 'another', minutes: 40 });
  fakeAws({ clock: world.clock });

  const sent = await cloud(world, RUN);

  assert.equal(sent.code, 0, sent.stderr.join('\n'));
});

test('a run the limit sends to the cloud, where it would end later, says that the limit decided', async () => {
  const world = worldWith([...passed(3, 5 * MINUTE), ...inCloud(3, 5 * MINUTE)]);
  busy(world, { cloud: 600 });

  const { code, err } = await here(world, RUN);

  assert.equal(code, 2, err.join('\n'));
  assert.deepEqual(err, [`resources run: the last 3 runs of "${FLUTTER}" here took 5 min; in the cloud the last 3 took 5 min; now a place is expected in 0 min here and in 600 min in the cloud; an end is expected in 5 min here and in 605 min in the cloud; the run usually takes the limit of this computer (5 min) or more. Run it in the cloud with run cloud, or keep it here with --why "<reason>", which keeps the kind here for 14 days`]);
});

test('a run the limit sends to the cloud, which has no run of the kind yet, says that the limit decided', async () => {
  const world = worldWith(passed(3, 5 * MINUTE));
  busy(world, { cloud: 600 });

  const { code, err } = await here(world, RUN);

  assert.equal(code, 2, err.join('\n'));
  assert.deepEqual(err, [`resources run: the last 3 runs of "${FLUTTER}" here took 5 min; in the cloud it has no run yet; now a place is expected in 0 min here and in 600 min in the cloud; the run usually takes the limit of this computer (5 min) or more. Run it in the cloud with run cloud, or keep it here with --why "<reason>", which keeps the kind here for 14 days`]);
});
