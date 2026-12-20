import '../../support/temp.mjs';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { joinSooner, standingRefusal } from '../../../resources/cloud/choice.mjs';
import { cloudRequest } from '../../../resources/cloud/place.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { AWS, CLOUD, cloudPlace, isoAt } from '../cloud/support.mjs';
import { MINUTE, eventsOf, readState, request, setup } from '../support.mjs';

const SIZE = { machine: AWS, vcpu: 4, capacity: 4 };
const NO_TIMES = { hereMs: null, cloudMs: null };

/** One more queue on the files of `made`, as another session opens it. */
const sessionOn = ({ dir, clock }) => openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null });

function choose(queue, holder, { hereTaken = false, parentIn = () => null, joinsParent = true } = {}) {
  const { resource, exclusive, ...fields } = request(holder);
  return joinSooner(queue, { size: SIZE, word: null, refusal: null, times: NO_TIMES, limitMs: null }, {
    requests: { cloud: cloudRequest(SIZE, fields), here: request(holder) }, parentIn, joinsParent, hereTaken,
  });
}

test('two sessions that choose at the same moment do not both take the last place of the cloud', () => {
  const made = setup();

  const first = choose(made.queue, 'one');
  const second = choose(sessionOn(made), 'two');

  assert.deepEqual([first.to, second.to], ['cloud', 'here']);
  assert.deepEqual(readState(made.dir).map(({ holder, resource, state }) => [holder, resource, state]), [['one', CLOUD, 'holding'], ['two', 'cpu', 'holding']]);
});

test('the look at the queues and the join stand under one lock, after the stale places are gone', () => {
  const { queue, dir, dead } = setup();
  const gone = queue.enqueue(request('gone', { pid: 4001 }));
  dead.add(4001);
  let seen = null;

  const place = queue.enqueueChosen((entries) => {
    seen = { locked: existsSync(join(dir, 'resources-in-use.json.lock')), entries };
    return request('next');
  });

  assert.deepEqual(seen, { locked: true, entries: [] });
  assert.equal(place.state, 'holding');
  assert.deepEqual(eventsOf(dir, gone.key).map(({ event, outcome }) => [event, outcome]), [['joined', undefined], ['admitted', undefined], ['ended', 'stale']]);
  assert.deepEqual(eventsOf(dir, place.key).map(({ event }) => event), ['joined', 'admitted']);
});

test('a place joined by a choice holds the fields of one joined without it and no other', () => {
  const { queue, dir } = setup();
  queue.enqueue(request('plain'));
  queue.enqueue(cloudPlace('plain'));
  choose(queue, 'chosen');
  const keysOf = (entry) => Object.keys(entry).filter((key) => !['waiterPid', 'pid'].includes(key)).sort();
  const places = readState(dir);

  assert.deepEqual(places.map(({ holder }) => holder), ['plain', 'plain', 'chosen']);
  const chosen = places.at(-1);
  assert.deepEqual(keysOf(chosen), keysOf(places.find(({ resource }) => resource === chosen.resource)));
});

test('a choice that names no place joins none and leaves the state as it was', () => {
  const { queue, dir } = setup();
  queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4 }));
  const before = readState(dir);

  const choice = choose(queue, 'one', { hereTaken: true });

  assert.deepEqual([choice.to, choice.later, choice.place], ['here', true, null]);
  assert.deepEqual(readState(dir), before);
});

test('a gate that cannot run in the place of its parent is sent to the cloud, however long its queue is', () => {
  const { queue } = setup();
  queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4 }));
  const parent = queue.enqueue(request('parent'));

  const choice = choose(queue, 'one', { parentIn: () => parent, joinsParent: false });

  assert.deepEqual([choice.to, choice.told, choice.place.resource], ['cloud', false, CLOUD]);
});

test('a refusal stands to 10 min of age on its own cloud alone, and a later container there ends it', () => {
  const refused = { at: isoAt(0), machine: AWS, noRoom: 'full' };
  const ran = (minute, machine = AWS) => ({ at: isoAt(minute * MINUTE), machine, containerMs: 1000 });

  assert.deepEqual(standingRefusal([refused], AWS, 10 * MINUTE), { text: 'full', until: 10 * MINUTE });
  assert.equal(standingRefusal([refused], AWS, 10 * MINUTE + 1), null);
  assert.equal(standingRefusal([refused], 'aws/210987654321/us-east-1', MINUTE), null);
  assert.equal(standingRefusal([refused, ran(2)], AWS, 3 * MINUTE), null);
  assert.deepEqual(standingRefusal([ran(0), refused, ran(2, 'fake/one')], AWS, 3 * MINUTE)?.text, 'full');
});
