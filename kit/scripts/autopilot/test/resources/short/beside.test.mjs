import { request, setup } from '../support.mjs';
import { shared, short, states } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

for (const [name, second] of [['an exclusive', request('second')], ['a shared', shared('second')]]) {
  test(`TC-short-runs-beside-heavy-01 short runs go in one at a time beside an exclusive holder and ${name} place behind it does not wait for them`, () => {
    const { dir, clock, queue } = setup();
    const h1 = queue.enqueue(request('H1'));
    queue.enqueue(second);
    const s1 = queue.enqueue(short('S1'));
    const s2 = queue.enqueue(short('S2'));
    assert.deepEqual(states(dir), { H1: 'holding', second: 'waiting', S1: 'holding', S2: 'waiting' });

    queue.release(s1.key);
    assert.deepEqual(states(dir), { H1: 'holding', second: 'waiting', S2: 'holding' });

    queue.release(h1.key);
    assert.deepEqual(states(dir), { second: 'holding', S2: 'holding' });
    assert.equal(clock.now(), 0);
    assert.equal(queue.release(s2.key), true);
  });
}

for (const [name, before] of [['on a free processor', []], ['beside a shared holder', [shared('R')]], ['beside two shared holders and an exclusive waiter', [shared('R1'), shared('R2'), request('H')]]]) {
  test(`TC-short-runs-beside-heavy-01 a short run holds at once ${name}`, () => {
    const { dir, clock, queue } = setup();
    before.forEach((place) => queue.enqueue(place));
    queue.enqueue(short('S1'));
    assert.equal(states(dir).S1, 'holding');
    assert.equal(clock.now(), 0);
  });
}
