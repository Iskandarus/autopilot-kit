import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { stateIn } from '../../../../checks/remote/providers/ssh/calls.mjs';
import { useConfig } from '../../../../config/active.mjs';
import { readState } from '../../../resources/support.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { answered, restoreRunner, runStep, tempLeft, twoCommits } from '../support.mjs';
import { CONTAINER, DROPPED, FROM, SERVER_PLACE, TO, created, dropped, exited, fakeSsh, forgetPlaces, gone, running, useServer } from './support.mjs';

const dir = process.env.AUTOPILOT_RESOURCES_DIR;
const MINUTE = 60 * 1000;
const CLEAN_UP = 13 * MINUTE;

let previous = null;

afterEach(() => {
  restoreRunner();
  useConfig(previous);
});

/** The step on a stand-in server that answers as `script` says: its line, its log, the words of the calls, the container's name and the places that stay. */
async function ranWith(script) {
  previous = useServer();
  forgetPlaces();
  const { root, a } = twoCommits();
  const clock = fakeClock();
  const from = Date.now();
  const fake = fakeSsh({ clock, script });
  const { json } = await runStep(['pytest -q', a], { root, clock });
  assert.deepEqual(tempLeft(), []);
  return { json, from, fake, ops: fake.ops(), name: fake.calls[0].name, log: readFileSync(json.log, 'utf8'), left: readState(dir) };
}

const times = (count, word) => Array(count).fill(word);

test('TC-ssh-server-03 five looks that fail and a sixth that says exited with 0 pass on one start', async () => {
  const { json, ops, left } = await ranWith({ look: [...times(5, dropped), exited()] });

  assert.deepEqual([json.result, json.exitCode, json.taskLeft], ['pass', 0, undefined]);
  assert.deepEqual(ops, ['copy', 'start', ...times(6, 'look'), 'end']);
  assert.deepEqual(left, []);
});

test('TC-ssh-server-03 a look that answers puts the count of the failed ones back', async () => {
  const { json, ops } = await ranWith({ look: [...times(5, dropped), running, ...times(5, dropped), exited()] });

  assert.deepEqual([json.result, ops.filter((op) => op === 'start').length], ['pass', 1]);
});

test('TC-ssh-server-03 six looks that fail in a row are refused with the container named, and its place stays until its time', async () => {
  const { json, ops, name, left, from } = await ranWith({ look: [dropped], end: dropped });

  assert.match(name, CONTAINER);
  assert.deepEqual([json.result, json.reason, json.taskLeft], ['refused', `The container ${name} could not be seen in 6 looks in a row: ${DROPPED}`, name]);
  assert.deepEqual(ops, ['copy', 'start', ...times(6, 'look'), 'end']);
  assert.deepEqual(left.map((place) => [place.resource, place.left, place.cloudTask]), [[SERVER_PLACE, name, name]]);
  const until = Date.parse(left[0].until);
  assert.ok(until >= from + 30 * MINUTE + CLEAN_UP && until <= Date.now() + 30 * MINUTE + CLEAN_UP, left[0].until);
});

for (const { name, seen } of [{ name: 'runs', seen: running }, { name: 'is made', seen: created }]) {
  test(`TC-ssh-server-03 a lost answer of the start goes on with one start when a look says the container ${name}`, async () => {
    const { json, ops, left } = await ranWith({ start: dropped, look: [seen, exited()] });

    assert.deepEqual([json.result, json.taskLeft, json.capacity], ['pass', undefined, 'ssh']);
    assert.deepEqual(ops, ['copy', 'start', 'look', 'look', 'end']);
    assert.deepEqual(left, []);
  });
}

test('TC-ssh-server-03 a lost answer of the start is refused and ended when a look says there is no container', async () => {
  const { json, ops, left } = await ranWith({ start: dropped, look: [gone] });

  assert.deepEqual([json.result, json.reason, json.capacity], ['refused', `The answer to the start of the container was lost, and it is not there: ${DROPPED}`, null]);
  assert.deepEqual([json.taskLeft, json.taskMayHaveStarted, left], [undefined, undefined, []]);
  assert.deepEqual(ops, ['copy', 'start', 'look', 'end']);
});

test('a start whose answer was lost is named when its folder could not be removed, since it may still come after a pull', async () => {
  const { json, name, left, from } = await ranWith({ start: dropped, look: [gone], end: dropped });

  assert.deepEqual([json.result, json.taskLeft, left.map((place) => place.left)], ['refused', name, [name]]);
  assert.ok(Date.parse(left[0].until) >= from + 50 * MINUTE + CLEAN_UP, left[0].until);
});

const SPACED = 'running 0 false 2026-12-20 12:00:00.123456789 +0000 UTC 0001-01-01 00:00:00 +0000 UTC';

test('TC-ssh-server-03 a state with moments of another form is a failed look and never the end of the container', async () => {
  const { json, ops } = await ranWith({ look: [({ name }) => answered(`\nautopilot-state ${name} ${SPACED}\n`)] });

  assert.deepEqual([json.result, json.exitCode], ['refused', null]);
  assert.match(json.reason, /could not be seen in 6 looks in a row: the server answered with no state of it$/);
  assert.equal(ops.filter((op) => op === 'look').length, 6);
});

for (const [words, seen] of [
  [SPACED, null],
  [`running 0 false ${FROM} ${TO} 0`, null],
  [`exited 0 false ${FROM} ${TO}`, null],
  [`exited <nil> false ${FROM} ${TO} 0`, null],
  [`exited  false ${FROM} ${TO} 0`, null],
  [`exited 0 false ${FROM} ${TO} none`, null],
  [`exited 0 false ${FROM} ${TO} 0 0`, null],
  ['', null],
  [`dead 1 true ${FROM} ${TO} 0`, { status: 'dead', ended: true, exitCode: 1 }],
  [`exited 0 false ${FROM} ${TO} 0`, { status: 'exited', ended: true, exitCode: 0 }],
  [`paused 0 false ${FROM} ${TO}`, { status: 'paused', ended: false, exitCode: undefined }],
]) {
  test(`TC-ssh-server-03 the state ${JSON.stringify(words)} ${seen ? `is read as ${seen.status}` : 'says nothing of the container'}`, () => {
    const state = stateIn(`\nautopilot-state x ${words}\n`, 'x');

    assert.deepEqual(state && { status: state.status, ended: state.ended, exitCode: state.exitCode }, seen);
  });
}

for (const before of ['Welcome to build-box\n', 'Welcome to build-box', 'autopilot-state autopilot-x exited 1 false\n']) {
  test(`TC-ssh-server-03 the login text ${JSON.stringify(before)} before the state changes nothing`, async () => {
    const { json, log } = await ranWith({ look: [exited(0, { before })] });

    assert.equal(json.result, 'pass', json.reason);
    assert.equal(log, '$ pytest -q\n12 passed\n=> pytest -q passed\n\n');
  });
}

test('a container that is gone from the server is refused and leaves nothing', async () => {
  const { json, name, left } = await ranWith({ look: [running, gone] });

  assert.deepEqual([json.reason, json.taskLeft, left], [`The container ${name} is no longer on the server.`, undefined, []]);
});

for (const { name, options, log } of [
  { name: 'that is empty', options: { log: '' }, log: '(the log of the task is empty)' },
  { name: 'Docker could not give', options: { log: 'half\n', logCode: 1 }, log: 'half\n(the log of the task could not be read: docker logs ended with 1)' },
]) {
  test(`a log ${name} leaves the verdict of the exit code and a line in the log`, async () => {
    const ran = await ranWith({ look: [exited(0, options)] });

    assert.deepEqual([ran.json.result, ran.log], ['pass', `$ pytest -q\n${log}\n=> pytest -q passed\n\n`]);
  });
}
