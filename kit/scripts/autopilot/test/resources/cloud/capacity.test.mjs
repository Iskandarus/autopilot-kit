import { setup } from '../support.mjs';
import { cloudPlace, states } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

/** A queue where places of `held` vCPU hold in a cloud that takes `capacity` at once, then `joiners` join: their states. */
function joining(held, joiners, { capacity = 24 } = {}) {
  const { dir, queue } = setup();
  held.forEach((vcpu, index) => queue.enqueue(cloudPlace(`H${index + 1}`, { vcpu, capacity })));
  const keys = queue.evaluate().map(({ key }) => key);
  joiners.forEach((extra, index) => queue.enqueue(cloudPlace(`J${index + 1}`, extra)));
  return { dir, queue, keys };
}

test('TC-cloud-places-02 a place that does not fit waits, the smaller one behind it too, and both hold once the held ones end', () => {
  const { dir, queue, keys } = joining([8, 8], [{ vcpu: 16 }, { vcpu: 8 }]);
  assert.deepEqual(states(dir), { H1: 'holding', H2: 'holding', J1: 'waiting', J2: 'waiting' });

  for (const key of keys) queue.release(key);

  assert.deepEqual(states(dir), { J1: 'holding', J2: 'holding' });
});

for (const [name, held, joiner, state] of [
  ['beside 16 one of 8 is let in at exactly 24', [8, 8], { vcpu: 8 }, 'holding'],
  ['beside 24 one of 8 waits', [8, 8, 8], { vcpu: 8 }, 'waiting'],
  ['the strictest capacity holds for a joiner with a larger one', [8, 8, 8], { vcpu: 8, capacity: 32 }, 'waiting'],
  ['beside 24 one with no capacity is let in at once', [8, 8, 8], { vcpu: 8, capacity: undefined }, 'holding'],
]) {
  test(`TC-cloud-places-02 ${name}`, () => {
    const { dir } = joining(held, [joiner]);
    assert.equal(states(dir).J1, state);
  });
}

test('one with no capacity does not wait behind one that does', () => {
  const { dir } = joining([8, 8, 8], [{ vcpu: 8 }, { vcpu: 8, capacity: undefined }]);
  assert.deepEqual([states(dir).J1, states(dir).J2], ['waiting', 'holding']);
});

test('a run larger than the capacity is let in alone rather than never', () => {
  const { dir, queue, keys } = joining([8], [{ vcpu: 16 }], { capacity: 8 });
  assert.equal(states(dir).J1, 'waiting');
  queue.release(keys[0]);
  assert.equal(states(dir).J1, 'holding');
});
