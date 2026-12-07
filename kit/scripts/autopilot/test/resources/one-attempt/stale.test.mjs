import { MINUTE, eventsOf, readState, request, setup } from '../support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { main } from '../../../resources/resources.mjs';

const holders = (dir) => readState(dir).map((place) => [place.holder, place.state]);

async function cli(dir, clock, argv) {
  const out = [];
  const code = await main(argv, { dir, now: clock.now, sleep: clock.sleep, watch: null, out: (text) => out.push(text), err: () => {} });
  return { code, out: out.join('\n') };
}

test('TC-one-attempt-04 a plain exclusive cpu join with no heartbeat is dropped as stale 1 ms after its expected end and the waiter is let in', async () => {
  const { dir, clock, queue } = setup();
  const held = await queue.join(request('C', { minutes: 30 }));
  const waiting = queue.enqueue(request('D'));
  await clock.sleep(30 * MINUTE);
  queue.evaluate();
  assert.deepEqual(holders(dir), [['C', 'holding'], ['D', 'waiting']]);

  await clock.sleep(1);
  queue.evaluate();
  assert.deepEqual(holders(dir), [['D', 'holding']]);
  assert.equal(eventsOf(dir, held.key).at(-1).outcome, 'stale');
  assert.equal(eventsOf(dir, waiting.key).at(-1).event, 'admitted');
  assert.equal(queue.release(held.key), false);
  assert.equal((await cli(dir, clock, ['release', '--key', held.key])).code, 1);
});

test('TC-one-attempt-04 a heartbeat of 10 minutes at minute 29 keeps the place to minute 39 and it is dropped 1 ms after', async () => {
  const { dir, clock, queue } = setup();
  const held = await queue.join(request('C', { minutes: 30 }));
  queue.enqueue(request('D'));
  await clock.sleep(29 * MINUTE);
  assert.equal((await cli(dir, clock, ['heartbeat', '--key', held.key, '--minutes', '10'])).code, 0);
  await clock.sleep(10 * MINUTE);
  queue.evaluate();
  assert.deepEqual(holders(dir), [['C', 'holding'], ['D', 'waiting']]);
  await clock.sleep(1);
  queue.evaluate();
  assert.deepEqual(holders(dir), [['D', 'holding']]);
  assert.equal(eventsOf(dir, held.key).at(-1).outcome, 'stale');
});

for (const [name, extra] of [['a shared cpu place', { exclusive: false }], ['an exclusive place on emulator-5554', { resource: 'emulator-5554' }]]) {
  test(`TC-one-attempt-04 ${name} is held at minute 31 and keeps the 15 minute grace`, async () => {
    const { dir, clock, queue } = setup();
    const held = await queue.join(request('C', { minutes: 30, ...extra }));
    await clock.sleep(31 * MINUTE);
    queue.evaluate();
    assert.deepEqual(holders(dir), [['C', 'holding']]);
    await clock.sleep(14 * MINUTE);
    queue.evaluate();
    assert.deepEqual(holders(dir), [['C', 'holding']]);
    await clock.sleep(1);
    queue.evaluate();
    assert.deepEqual(holders(dir), []);
    assert.equal(eventsOf(dir, held.key).at(-1).outcome, 'stale');
  });
}
