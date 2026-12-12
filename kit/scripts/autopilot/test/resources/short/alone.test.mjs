import { request, setup } from '../support.mjs';
import { alone, shared, short, states } from './support.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('TC-short-runs-beside-heavy-02 a short run waits for the end of a place that stands alone', () => {
  const { dir, queue } = setup();
  const l = queue.enqueue(alone('L'));
  queue.enqueue(short('S1'));
  assert.deepEqual(states(dir), { L: 'holding', S1: 'waiting' });
  queue.release(l.key);
  assert.deepEqual(states(dir), { S1: 'holding' });
});

test('TC-short-runs-beside-heavy-02 a place that stands alone waits for the short run that holds and goes before the one that joined after it', () => {
  const { dir, queue } = setup();
  const s1 = queue.enqueue(short('S1'));
  const l = queue.enqueue(alone('L'));
  const s2 = queue.enqueue(short('S2'));
  assert.deepEqual(states(dir), { S1: 'holding', L: 'waiting', S2: 'waiting' });
  queue.release(s1.key);
  assert.deepEqual(states(dir), { L: 'holding', S2: 'waiting' });
  queue.release(l.key);
  assert.deepEqual(states(dir), { S2: 'holding' });
  queue.release(s2.key);
});

for (const [name, holder] of [['an exclusive', request('first')], ['a shared', shared('first')]]) {
  test(`TC-short-runs-beside-heavy-02 short runs go in before a waiting alone place only while ${name} place holds`, () => {
    const { dir, queue } = setup();
    const first = queue.enqueue(holder);
    queue.enqueue(alone('L'));
    const s1 = queue.enqueue(short('S1'));
    assert.deepEqual(states(dir), { first: 'holding', L: 'waiting', S1: 'holding' });
    queue.release(s1.key);
    const s2 = queue.enqueue(short('S2'));
    assert.deepEqual(states(dir), { first: 'holding', L: 'waiting', S2: 'holding' });

    queue.release(first.key);
    queue.enqueue(short('S3'));
    assert.deepEqual(states(dir), { L: 'waiting', S2: 'holding', S3: 'waiting' });
    queue.release(s2.key);
    assert.deepEqual(states(dir), { L: 'holding', S3: 'waiting' });
  });
}
