import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { DECIDE } from '../../../service/events.mjs';
import { steps } from '../../../skill.mjs';
import { REST_CARD_WRITE } from '../../support/board/card-writes.mjs';
import { LOCK_HELD, heldLock } from '../state/held-lock.mjs';
import { failure, replaceFs } from '../state/support.mjs';
import { ACK_FAILED, ISSUE, NOTE, listedIn, ownerWorld } from './support.mjs';

const ANSWER = { issue: ISSUE, data: { kind: 'option', option: 1, text: 'Rename' } };
const ANSWERED = { issue: ISSUE, answer: 'Rename', decide: DECIDE };
const TWO_WAITS_MS = 170_000;

let world;
let lock;

beforeEach(async () => {
  world = await ownerWorld();
  lock = heldLock(world.context);
  world.context.stateLock = lock.clock;
});

afterEach(() => world.service.close());

const addNote = () => world.service.addEvent('note', { data: { text: NOTE } });
const noteOf = ({ at }) => ({ at, issue: null, text: NOTE });

function unreadableState(t) {
  let failing = true;
  replaceFs(t, 'readFileSync', (original) => (path, ...rest) => {
    if (failing && path === world.file) throw failure('EBUSY');
    return original(path, ...rest);
  });
  return () => { failing = false; };
}

test('TC-ack-once-04 a note neither noted nor acknowledged while the lock is held is said to be so and comes again once it is free', async () => {
  const event = addNote();
  world.service.state.failingAcks = 1;
  lock.hold();

  const held = await steps.next(world.context);

  assert.deepEqual(listedIn(held), { notes: [noteOf(event)] });
  assert.deepEqual(held.failed, [{ id: 1, kind: 'note', issue: null, reason: ACK_FAILED, carriedOut: true }]);
  assert.match(held.stateNotKept, LOCK_HELD);

  lock.release();
  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { notes: [noteOf(event)] });
  assert.deepEqual(result.failed, []);
  assert.equal(event.acked, true);
});

test('TC-ack-once-04 an answer whose entry met a held lock is noted by the closing write and not carried out again', async () => {
  const event = world.service.addEvent('answer', ANSWER);
  world.service.state.failingAcks = 1;
  const { service } = world.context;
  const setRowStatus = (...args) => service.setRowStatus(...args).finally(lock.hold);
  const ack = (id) => {
    lock.release();
    return service.ack(id);
  };

  const first = await steps.next({ ...world.context, service: { ...service, setRowStatus, ack } });

  assert.deepEqual(first.answered, [ANSWERED]);
  assert.deepEqual(first.failed, [{ id: 1, kind: 'answer', issue: ISSUE, reason: ACK_FAILED, carriedOut: true }]);
  assert.equal('stateNotKept' in first, false);

  await world.beginTask();
  const result = await steps.next(world.context);

  assert.deepEqual(world.card(), ['In progress', 'progress']);
  assert.deepEqual(listedIn(result), { answered: [{ ...ANSWERED, again: true }] });
  assert.equal(event.acked, true);
});

test('TC-ack-once-04 with a state file that cannot be read only a stop is carried out, and an answer carried out before waits for the next next', async (t) => {
  const event = world.service.addEvent('answer', ANSWER);
  world.service.state.failingAcks = 1;
  await steps.next(world.context);
  await world.beginTask();
  const stop = world.service.addEvent('stop', { data: { mode: 'graceful' } });
  const mend = unreadableState(t);

  const unread = await steps.next(world.context);

  assert.deepEqual(unread.notReached, [{ id: 1, kind: 'answer', issue: ISSUE }]);
  assert.match(unread.stateNotKept, /service\.json could not be used/);
  assert.deepEqual([listedIn(unread), unread.failed], [{}, []]);
  assert.deepEqual(world.card(), ['In progress', 'progress']);
  assert.deepEqual([event.acked, stop.acked], [false, true]);
  assert.ok(existsSync(join(world.context.stateDir, 'STOP')));

  mend();
  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { answered: [{ ...ANSWERED, again: true }] });
  assert.equal('notReached' in result, false);
  assert.equal(event.acked, true);
  assert.deepEqual(world.card(), ['In progress', 'progress']);
});

test('seven notes under a held lock cost one wait for an entry and one for the closing write', async () => {
  const notes = Array.from({ length: 7 }, addNote);
  const started = lock.clock.now();
  lock.hold();

  const result = await steps.next(world.context);

  assert.ok(lock.clock.now() - started < TWO_WAITS_MS, `waited ${lock.clock.now() - started} ms`);
  assert.deepEqual(result.notes, notes.map(noteOf));
  assert.deepEqual([result.failed, 'notReached' in result], [[], false]);
  assert.ok(notes.every(({ acked }) => acked));
});

test('a note carried out before is acknowledged though answers before it used up the waits of the step', async () => {
  const answers = Array.from({ length: 4 }, () => world.service.addEvent('answer', ANSWER));
  const note = addNote();
  const { service } = world.context;
  const refuseAck = () => Promise.reject(new Error('Not acknowledged in the test.'));
  world.github.failing.add(REST_CARD_WRITE);
  await steps.next({ ...world.context, service: { ...service, ack: refuseAck } });
  world.github.failing.clear();
  lock.hold();

  const result = await steps.next(world.context);

  assert.deepEqual(listedIn(result), { notes: [{ ...noteOf(note), again: true }] });
  assert.deepEqual(result.notReached.map(({ id }) => id), [answers.at(-1).id]);
  assert.equal(note.acked, true);
});

test('a broken state file forgets what was carried out, and the warning says an event of the owner can be carried out twice', async (t) => {
  const event = world.service.addEvent('answer', ANSWER);
  world.service.state.failingAcks = 1;
  await steps.next(world.context);
  await world.beginTask();
  writeFileSync(world.file, 'cut');
  const warned = t.mock.method(console, 'warn', () => {});

  const result = await steps.next(world.context);

  assert.match(warned.mock.calls[0].arguments[0], /An event of the owner that is not acknowledged yet can be carried out twice\./);
  assert.deepEqual(result.answered, [ANSWERED]);
  assert.deepEqual(world.card(), ['Todo', 'todo']);
  assert.equal(event.acked, true);
});
