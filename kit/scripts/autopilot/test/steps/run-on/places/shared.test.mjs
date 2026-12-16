import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HOLDER, MINUTE, historyLines, ownLines, untilTrue } from '../../ready/support.mjs';
import { json } from '../../../checks/remote/support.mjs';
import { PYTEST } from '../../remote-gates/support.mjs';
import { runLines } from '../../../resources/history/lines.mjs';
import { GATES, modeWorld } from '../support.mjs';
import { OTHER, otherSessions, placesOf, settle, slowChecks } from '../short-support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const LIMIT_MINUTES = 15;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const sharedWorld = () => modeWorld({
  runOn: 'hybrid',
  local: [PYTEST],
  change: (raw) => Object.assign(raw.checks.areas[0].checks[1], { shared: true, timeoutMinutes: LIMIT_MINUTES }),
});

const placeLines = () => ownLines(world.queued.dir).filter(({ what }) => what.endsWith(`: ${PYTEST}`));

const SIDE = { resource: 'cpu', exclusive: false, holder: 'other', agent: 'core', project: 'kit', minutes: 10 };

/** Another session's shared place and its short one, both holding; `free()` gives them back. */
async function sharedAndShortOfOthers(queue) {
  const shared = await queue.join({ ...SIDE, what: 'a few files of other' });
  const short = await queue.join({ ...SIDE, short: true, minutes: 3, what: 'one file of other' });
  return {
    free() {
      for (const { key } of [shared, short]) {
        try {
          queue.release(key);
        } catch {}
      }
    },
  };
}

/** Answers `running` once its place is let in beside the places of `others`; when it is not, frees them, lets the gate end and fails, so a place that waits behind them never hangs the test. */
async function letInBeside(running, others) {
  try {
    await untilTrue(() => placeLines().some(({ event }) => event === 'admitted'), 'the admission of the shared place beside other sessions');
  } catch (error) {
    others.free();
    await running;
    throw error;
  }
  return running;
}

/** Runs `check` while `running` waits; when it fails, frees `others` and lets the gate end on `clock` before the failure is thrown. */
async function whileWaiting(running, others, clock, check) {
  try {
    check();
  } catch (error) {
    await others.free();
    await settle(running, clock);
    throw error;
  }
}

for (const { gate, call, place } of GATES) {
  for (const minutes of [1, 4, 7]) {
    test(`TC-shared-local-check-01 ${gate} runs a shared check of ${minutes} min once in a shared place beside other shared and short places, with no cap of 3 min`, async () => {
      world = await sharedWorld();
      const { queued } = world;
      const others = await sharedAndShortOfOthers(queued.queue);
      const seen = [];
      const calls = slowChecks(queued.clock, { [PYTEST]: [{ minutes }] }, { before: () => seen.push(...placesOf(queued.dir, HOLDER)) });

      const result = await letInBeside(call(world), others);
      others.free();

      assert.equal(result.ok, true, result.reason);
      assert.deepEqual(seen.map(({ state, exclusive, what }) => ({ state, exclusive, what })), [{ state: 'holding', exclusive: false, what: place(PYTEST) }]);
      assert.equal(Object.hasOwn(seen[0], 'short'), false);
      assert.equal(seen[0].minutes, LIMIT_MINUTES);
      assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs), [LIMIT_MINUTES * MINUTE]);
      const finished = runLines(queued.dir).filter(({ event, kind }) => event === 'finished' && kind === PYTEST);
      assert.deepEqual(finished.map(({ result: outcome, ms }) => [outcome, ms]), [['passed', minutes * MINUTE]]);
      assert.equal(Object.hasOwn(finished[0], 'short'), false);
      if (gate === 'checks N') assert.equal(Object.hasOwn(world.record().checks.find(({ name }) => name === PYTEST), 'shortLimitPassed'), false);
      assert.deepEqual(placeLines().map(({ event }) => event), ['joined', 'admitted', 'ended']);
      assert.equal(placeLines().at(-1).outcome, 'done');
      if (minutes === 7) assert.deepEqual(result.overLocalLimit, [{ check: PYTEST, minutes: 7 }]);
      else assert.equal('overLocalLimit' in result, false);
    });
  }

  test(`TC-shared-local-check-02 ${gate} runs a shared check only after the exclusive places queued before it, and holds back an exclusive one that comes after`, async () => {
    world = await sharedWorld();
    const { queued } = world;
    const others = await otherSessions(queued.queue);
    let late = null;
    const calls = slowChecks(queued.clock, { [PYTEST]: [{ minutes: 1 }] }, { before: () => { late = queued.queue.join({ ...OTHER, holder: 'late' }); } });

    const running = call(world);
    for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));

    await whileWaiting(running, others, queued.clock, () => {
      assert.deepEqual(placeLines().map(({ event }) => event), ['joined']);
      assert.equal(placeLines()[0].exclusive, false);
      assert.deepEqual(calls, []);
    });
    await others.free();
    const result = await settle(running, queued.clock);
    assert.equal(result.ok, true, result.reason);
    assert.equal(calls.length, 1);
    queued.queue.release((await settle(late, queued.clock)).key);
    const lines = historyLines(queued.dir);
    const ownEnd = lines.findIndex(({ holder, event, what }) => holder === HOLDER && event === 'ended' && what.endsWith(`: ${PYTEST}`));
    const lateIn = lines.findIndex(({ holder, event }) => holder === 'late' && event === 'admitted');
    assert.ok(ownEnd >= 0 && lateIn > ownEnd, JSON.stringify(lines.map(({ holder, event }) => [holder, event])));
  });
}

const cloudRefuses = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };

/** The world of `sharedWorld` with `node --test` moved before PYTEST and refused by the cloud, so the gate falls back before the shared check. */
const fellBackWorld = () => modeWorld({
  runOn: 'hybrid',
  local: [PYTEST],
  change: (raw) => {
    const [ruff, pytest, node] = raw.checks.areas[0].checks;
    raw.checks.areas[0].checks = [ruff, node, Object.assign(pytest, { shared: true, timeoutMinutes: LIMIT_MINUTES })];
  },
}, { script: cloudRefuses });

/** Answers what `running` gives; once the gate holds or waits for a shared place, gives back its exclusive ones, so a shared place queued behind the gate's own place fails the test instead of hanging it. */
async function freedIfShared(running, { queue, dir }) {
  let ended = false;
  const watched = running.finally(() => { ended = true; });
  while (!ended) {
    const own = placesOf(dir, HOLDER);
    if (own.some(({ exclusive }) => !exclusive)) {
      for (const { key } of own.filter(({ exclusive }) => exclusive)) {
        try {
          queue.release(key);
        } catch {}
      }
    }
    await new Promise((resolve) => setImmediate(resolve));
  }
  return watched;
}

for (const { gate, call } of GATES) {
  test(`TC-shared-local-check-04 ${gate} runs a shared check after the cloud fell back in an exclusive place with its usual limit, not a shared one`, async () => {
    world = await fellBackWorld();
    const { queued } = world;
    const seen = [];
    const calls = slowChecks(queued.clock, { [PYTEST]: [{ minutes: 5 }] }, { before: () => seen.push(...placesOf(queued.dir, HOLDER)) });

    const result = await freedIfShared(call(world), queued);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(result.remote.fellBack.map(({ check }) => check), ['node --test']);
    assert.deepEqual(seen.map(({ resource, state, exclusive }) => ({ resource, state, exclusive })), [{ resource: 'cpu', state: 'holding', exclusive: true }]);
    assert.equal(Object.hasOwn(seen[0], 'short'), false);
    assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs), [LIMIT_MINUTES * MINUTE]);
    const joined = ownLines(queued.dir).filter(({ event }) => event === 'joined');
    assert.ok(joined.length > 0);
    assert.deepEqual(joined.filter(({ exclusive, short }) => !exclusive || short), []);
  });
}
