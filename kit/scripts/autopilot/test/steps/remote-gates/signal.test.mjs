import '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { answered, failed, json } from '../../checks/remote/support.mjs';
import { HOLDER, ISSUE, timeChecks, untilTrue } from '../ready/support.mjs';
import { PYTEST, readyWorld } from './support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const QUOTA = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

async function begin(script) {
  world = await readyWorld({ config: { extra: true }, script });
  return world;
}

const interrupt = () => world.fake.signals.emit('SIGINT');
const interruptThen = (answer) => () => {
  interrupt();
  return answer;
};

function assertStopped(result, ran) {
  assert.equal(result.ok, false);
  assert.match(result.reason, new RegExp(`stopped by a signal while ${ran}, and started nothing more`));
  assert.deepEqual(world.service.state.cards, []);
  assert.equal(world.fake.signals.listenerCount('SIGINT'), 0);
}

for (const [when, op, answer] of [
  ['its log is read', 'logs get-log-events', json({ events: [], nextForwardToken: null })],
  ['its archive is removed', 's3 rm', answered()],
]) {
  test(`TC-remote-gates-08 a SIGINT while ${when} after the first check passed starts no second check and hands nothing over`, async () => {
    const { fake, ready, localRuns, places } = await begin({ [op]: interruptThen(answer) });

    const result = await ready();

    assertStopped(result, 'pytest -q ran remotely');
    assert.deepEqual(result.remote, { ran: [PYTEST], fellBack: [] });
    assert.equal(fake.of('ecs run-task').length, 1);
    assert.deepEqual(localRuns(), []);
    assert.deepEqual(places(), []);
  });
}

test('a SIGINT while the upload is presigned starts no task and hands nothing over', async () => {
  const { fake, ready, localRuns } = await begin({ 's3 presign': interruptThen(answered('https://example.test/upload')) });

  const result = await ready();

  assertStopped(result, 'pytest -q ran remotely');
  assert.deepEqual([fake.of('ecs run-task').length, fake.of('ecs stop-task').length], [0, 0]);
  assert.deepEqual(localRuns(), []);
});

test('TC-remote-gates-08 a SIGINT followed by an unexpected error at the end of the run runs nothing locally', async () => {
  const { fake, ready, localRuns, places, github } = await begin({ 's3 rm': () => {
    const log = join(github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`);
    rmSync(log);
    mkdirSync(log);
    interrupt();
    return answered();
  } });

  const result = await ready();

  assertStopped(result, 'pytest -q ran remotely');
  assert.deepEqual(result.remote, { ran: [], fellBack: [] });
  assert.equal(fake.of('ecs run-task').length, 1);
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places(), []);
});

for (const [name, step] of [['passes', {}], ['fails', { throws: new Error('ended by the signal') }]]) {
  test(`a SIGINT during the local run of a fallback that ${name} starts no second check and hands nothing over`, async () => {
    const { ready, queued, localRuns, places } = await begin(QUOTA);
    const calls = timeChecks(queued.clock, { [PYTEST]: { at: [interrupt], ...step }, 'node --test': {} });

    const result = await ready();

    assertStopped(result, 'pytest -q ran locally');
    assert.deepEqual(result.remote.fellBack, [{ check: PYTEST, reason: 'x' }]);
    assert.deepEqual(calls.map(({ line }) => line), [PYTEST]);
    assert.equal(places().at(-1).outcome, name === 'passes' ? 'done' : 'stopped');
    if (name === 'fails') {
      assert.deepEqual(localRuns(), []);
      assert.match(world.logText().trimEnd(), /=> pytest -q stopped by a signal$/);
    }
  });
}

test('a SIGINT while a fallback waits for its place ends the wait and runs nothing', async () => {
  const { ready, queued, localRuns, places } = await begin(QUOTA);
  queued.queue.enqueue({ resource: 'cpu', exclusive: true, holder: 'another', agent: 'core', project: 'kit', what: 'a full suite', minutes: 20, pid: 4242 });

  const waiting = ready();
  await untilTrue(() => places().some(({ event }) => event === 'joined'), 'joining the queue');
  interrupt();
  const result = await waiting;

  assertStopped(result, 'pytest -q waited for a place');
  assert.deepEqual(localRuns(), []);
  assert.deepEqual(places().map(({ event, outcome }) => [event, outcome]), [['joined', undefined], ['ended', 'stopped']]);
});

test('a SIGINT during a run whose run-task answer was lost twice names the task that may run in left', async () => {
  const { fake, ready, localRuns } = await begin({ 'ecs run-task': [answered(''), interruptThen(failed(255, 'x'))] });

  const result = await ready();

  assertStopped(result, 'pytest -q ran remotely');
  assert.deepEqual(result.remote, { ran: [], fellBack: [], left: [{ check: PYTEST, taskMayHaveStarted: true, startedBy: 'autopilot-example-sandbox' }] });
  assert.equal(fake.of('ecs run-task').length, 2);
  assert.deepEqual(localRuns(), []);
});
