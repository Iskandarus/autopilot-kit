import { MINUTE, eventsOf, readHistory, readState, request, setup, settled, untilTrue } from '../support.mjs';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { runQueued } from '../../../resources/run.mjs';

function fakeLaunch() {
  const launched = [];
  const launch = () => {
    const child = Object.assign(new EventEmitter(), { pid: 4242 });
    launched.push(child);
    return child;
  };
  return { launch, launched, exit: (code) => launched.at(-1).emit('exit', code) };
}

test('TC-one-attempt-01 a failed run releases its place at once and the same agent joining again goes behind the places that waited', async () => {
  const { dir, queue } = setup();
  const fake = fakeLaunch();
  const run = settled(runQueued({ place: request('A', { what: 'npm test' }), command: 'npm' }, { queue, launch: fake.launch, heartbeatMs: 60000 }));
  await untilTrue(() => fake.launched.length === 1, 'the command of A started');
  const [a1] = readState(dir);
  const b = queue.enqueue(request('B'));
  const c = queue.enqueue(request('C'));

  fake.exit(1);
  assert.equal(await run.promise, 1);
  const a2 = queue.enqueue(request('A', { what: 'npm test' }));

  assert.deepEqual(readState(dir).map((place) => [place.holder, place.state]), [['B', 'holding'], ['C', 'waiting'], ['A', 'waiting']]);
  assert.deepEqual(queue.list().map((row) => [row.holder, row.position]), [['B', 1], ['C', 2], ['A', 3]]);
  assert.equal(eventsOf(dir, a1.key).at(-1).outcome, 'failed');
  queue.release(b.key);
  assert.deepEqual(readState(dir).map((place) => [place.holder, place.state]), [['C', 'holding'], ['A', 'waiting']]);
  queue.release(c.key);
  assert.deepEqual(readState(dir).map((place) => [place.holder, place.state]), [['A', 'holding']]);

  const order = readHistory(dir).filter((line) => ['admitted', 'ended'].includes(line.event)).map((line) => `${line.event} ${line.holder}${line.outcome ? ` ${line.outcome}` : ''}`);
  assert.deepEqual(order, ['admitted A', 'ended A failed', 'admitted B', 'ended B done', 'admitted C', 'ended C done', 'admitted A']);
  assert.equal(eventsOf(dir, a2.key).at(-1).event, 'admitted');
  queue.release(a2.key);
});

const RETRY_CASES = [
  { name: 'the earlier end was done', earlier: 'done', later: {}, gapMs: MINUTE, retry: false },
  { name: 'the earlier end was stopped', earlier: 'stopped', later: {}, gapMs: MINUTE, retry: false },
  { name: 'the earlier end was stale', earlier: 'stale', later: {}, gapMs: MINUTE, retry: false },
  { name: 'another holder joins', earlier: 'failed', later: { holder: 'other' }, gapMs: MINUTE, retry: false },
  { name: 'another what', earlier: 'failed', later: { what: 'npm run lint' }, gapMs: MINUTE, retry: false },
  { name: 'the re-join is over 60 min later', earlier: 'failed', later: {}, gapMs: 60 * MINUTE + 1, retry: false },
  { name: 'the same holder and what rejoin within 60 min of a failed end', earlier: 'failed', later: {}, gapMs: 59 * MINUTE, retry: true },
];

for (const { name, earlier, later, gapMs, retry } of RETRY_CASES) {
  test(`TC-one-attempt-05 the joined line ${retry ? 'carries retryOf when' : 'has no retryOf when'} ${name}`, async () => {
    const { dir, clock, dead, queue } = setup();
    const first = await queue.join(request('h', { what: 'npm test', minutes: 1, pid: 7001 }));
    assert.equal(eventsOf(dir, first.key)[0].retryOf, undefined);
    if (earlier === 'stale') {
      dead.add(7001);
      queue.evaluate();
    } else queue.release(first.key, earlier);
    assert.equal(eventsOf(dir, first.key).at(-1).outcome, earlier);
    await clock.sleep(gapMs);
    const again = queue.enqueue(request(later.holder ?? 'h', { what: later.what ?? 'npm test' }));
    const joined = eventsOf(dir, again.key)[0];
    assert.equal(joined.retryOf, retry ? first.key : undefined);
    queue.leave(again.key);
  });
}

test('TC-one-attempt-05 a retry that ends done leaves failed then done in the history of both places', async () => {
  const { dir, queue } = setup();
  const first = await queue.join(request('h', { what: 'npm test' }));
  queue.release(first.key, 'failed');
  const second = await queue.join(request('h', { what: 'npm test' }));
  queue.release(second.key, 'done');
  assert.deepEqual(eventsOf(dir, first.key).map((line) => line.outcome ?? line.event), ['joined', 'admitted', 'failed']);
  assert.deepEqual(eventsOf(dir, second.key).map((line) => line.outcome ?? line.event), ['joined', 'admitted', 'done']);
  assert.equal(eventsOf(dir, second.key)[0].retryOf, first.key);
});

test('TC-one-attempt-01 a run on emulator-5554 without --what names its place by the command line', async () => {
  const { dir, queue } = setup();
  const fake = fakeLaunch();
  const place = { ...request('A', { resource: 'emulator-5554' }), what: undefined };
  const run = settled(runQueued({ place, command: 'command', args: ['args'] }, { queue, launch: fake.launch, heartbeatMs: 60000 }));
  await untilTrue(() => fake.launched.length === 1, 'the command on emulator-5554 started');
  assert.deepEqual(readState(dir).map((entry) => entry.what), ['command args']);
  fake.exit(0);
  assert.equal(await run.promise, 0);
});
