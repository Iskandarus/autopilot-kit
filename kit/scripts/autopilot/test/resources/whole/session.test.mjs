import { cloudPlace } from '../cloud/support.mjs';
import { short, states } from '../short/support.mjs';
import { readState, request, setup, turns } from '../support.mjs';
import { DEVICE, device, joining, queueInside, steppedSetup, whole } from './support.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const keyOf = (dir, holder, resource = 'cpu') => readState(dir).find((place) => place.holder === holder && place.resource === resource).key;

/** Takes the place of `key` out of the state, as a writer outside the command does. */
const dropEntry = (dir, key) => writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify(readState(dir).filter((place) => place.key !== key)));

test('TC-whole-machine-place-02 a session that holds a device is let in before the whole place that waits for it, one that holds nothing waits behind', async () => {
  const parts = steppedSetup();
  const { dir, queue } = parts;
  queue.enqueue(device('A'));
  const w = await joining(parts, 'W', ['cpu', '--whole']);
  const a = await joining(parts, 'A', ['cpu']);
  const b = await joining(parts, 'B', ['cpu']);
  assert.deepEqual([a.done, w.done, b.done], [true, false, false]);

  queue.release(keyOf(dir, 'A'));
  await turns(3);
  assert.deepEqual([w.done, b.done], [false, false]);
  queue.release(keyOf(dir, 'A', DEVICE));
  await turns(3);
  assert.deepEqual([w.done, b.done], [true, false]);
  assert.deepEqual(states(dir), { W: 'holding', B: 'waiting' });
});

test('a session let past a whole place goes before one that joined its resource earlier and waits behind that whole place', () => {
  const { dir, queue } = setup();
  queue.enqueue(device('A'));
  queue.enqueue(whole('W'));
  queue.enqueue(request('B'));
  const own = queue.enqueue(request('A'));
  assert.equal(own.state, 'holding');
  assert.deepEqual([states(dir).W, states(dir).B], ['waiting', 'waiting']);
});

test('a session let past a whole place still waits its turn behind the places that joined before that whole place', () => {
  const { queue } = setup();
  const c = queue.enqueue(request('C'));
  const x = queue.enqueue(request('X'));
  queue.enqueue(device('A'));
  queue.enqueue(whole('W'));
  const a = queue.enqueue(request('A'));
  const stateOf = ({ key }) => queue.evaluate().find((place) => place.key === key)?.state;
  assert.deepEqual([stateOf(x), stateOf(a)], ['waiting', 'waiting']);
  queue.release(c.key);
  assert.deepEqual([stateOf(x), stateOf(a)], ['holding', 'waiting']);
  queue.release(x.key);
  assert.equal(stateOf(a), 'holding');
});

test('a place asked for inside a place that holds is let in before a whole one whatever name it is asked with', () => {
  const parts = setup();
  const parent = parts.queue.enqueue(request('A'));
  parts.queue.enqueue(whole('W'));

  assert.equal(queueInside(parts, parent.key).enqueue(device('unnamed')).state, 'holding');
  assert.equal(queueInside(parts, 'cpu|gone|key').enqueue(device('stranger', { resource: 'port:1' })).state, 'waiting');
});

test('a whole place lets in what runs inside it, at any depth, and no other place of its session', () => {
  const parts = setup();
  const w = parts.queue.enqueue(whole('W'));
  const sibling = parts.queue.enqueue(device('W'));
  assert.equal(sibling.state, 'waiting');

  const child = queueInside(parts, w.key).enqueue(request('W'));
  const grandchild = queueInside(parts, child.key).enqueue(request('W', { resource: 'port:8080' }));

  assert.deepEqual([child.state, grandchild.state], ['holding', 'holding']);
  assert.deepEqual([child.within, grandchild.within], [w.key, w.key]);
});

test('a place of a cloud lets no session past a whole place of this computer, nor the other way round', () => {
  const { queue } = setup();
  queue.enqueue(cloudPlace('A'));
  queue.enqueue(device('H'));
  queue.enqueue(whole('W'));
  assert.equal(queue.enqueue(short('A')).state, 'waiting');
  assert.equal(queue.enqueue(cloudPlace('H')).state, 'holding');
});

test('a waiter that joined before a whole place and lost its entry comes back before it', async () => {
  const { dir, clock, queue } = steppedSetup();
  const held = queue.enqueue(device('A'));
  const early = queue.enqueue(device('early'));
  const waiting = queue.wait(early.key);
  await turns(3);
  clock.wait(1000);
  queue.enqueue(whole('W'));
  dropEntry(dir, early.key);
  clock.advance(30 * 1000);
  await turns(3);
  assert.deepEqual(readState(dir).map(({ holder }) => holder), ['A', 'early', 'W']);
  queue.release(held.key);
  assert.equal((await waiting).state, 'holding');
  assert.equal(states(dir).W, 'waiting');
});
