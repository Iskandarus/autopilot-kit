import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { coveringGate } from '../../../../checks/covers.mjs';
import { sha256 } from '../../../../checks/record.mjs';
import { useConfig } from '../../../../config/active.mjs';
import { C4, HOLDER, MINUTE, ownLines, writeJson } from '../../ready/support.mjs';
import { json } from '../../../checks/remote/support.mjs';
import { PYTEST } from '../../remote-gates/support.mjs';
import { openHistory } from '../../../../heavy/history/store.mjs';
import { runLines, runsByCheck } from '../../../resources/history/lines.mjs';
import { GATES, modeConfig, modeWorld } from '../support.mjs';
import { logsText, otherSessions, placesOf, settle, slowChecks } from '../short-support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const KEY = `${PYTEST} :: ${PYTEST}`;
const SHORT_LIMIT_LINE = `=> ${PYTEST} passed the short limit of 3 min, no verdict`;
const AGAIN_LINE = `(the short run of ${PYTEST} passed 3 min, which gives no verdict; it runs again in an exclusive place)`;

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const marked = (options = {}) => modeWorld({ runOn: 'hybrid', local: [PYTEST], short: [PYTEST], ...options });

const limit = (minutes) => ({ change: (raw) => { raw.checks.areas[0].checks[1].timeoutMinutes = minutes; } });

const storeOf = (name) => {
  const file = join(world.github.commonDir, 'autopilot', 'heavy', name);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
};

const runsOnDisk = () => runsByCheck(world.queued.dir);

const placeLines = () => ownLines(world.queued.dir).filter(({ what }) => what.endsWith(`: ${PYTEST}`));

for (const { gate, call, place } of GATES) {
  test(`TC-short-local-check-03 ${gate} runs a short check in a short place while another session holds and one waits for an exclusive one`, async () => {
    world = await marked();
    const { queued } = world;
    const others = await otherSessions(queued.queue);
    const seen = [];
    slowChecks(queued.clock, { [PYTEST]: [{ minutes: 1 }] }, { before: () => seen.push(...placesOf(queued.dir, HOLDER)) });

    const result = await call(world);
    await others.free();

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(seen.map(({ state, short, exclusive, what }) => ({ state, short, exclusive, what })), [{ state: 'holding', short: true, exclusive: false, what: place(PYTEST) }]);
    assert.deepEqual(placeLines().map(({ event }) => event), ['joined', 'admitted', 'ended']);
    assert.deepEqual(world.outcomes().slice(-1), ['done']);
    assert.equal(placeLines().at(-1).outcome, 'done');
  });

  test(`TC-short-local-check-03 ${gate} runs a check with no mark behind the exclusive places of other sessions`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [PYTEST] });
    const { queued } = world;
    const others = await otherSessions(queued.queue);
    const calls = slowChecks(queued.clock, { [PYTEST]: [{ minutes: 1 }] });

    const running = call(world);
    for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));

    assert.deepEqual(placeLines().map(({ event }) => event), ['joined']);
    assert.equal(placeLines()[0].exclusive, true);
    assert.deepEqual(calls, []);
    await others.free();
    const result = await settle(running, queued.clock);
    assert.equal(result.ok, true, result.reason);
    assert.equal(calls.length, 1);
  });

  test(`TC-short-local-check-04 ${gate} runs a short check that passes the 3 min once more in an exclusive place and is green, both runs in the history and only the second counted`, async () => {
    world = await marked(limit(15));
    const { queued } = world;
    const calls = slowChecks(queued.clock, { [PYTEST]: [{ minutes: 5 }, { minutes: 5 }] });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(calls.map(({ timeoutMs, endTree }) => [timeoutMs, endTree]), [[3 * MINUTE, true], [15 * MINUTE, true]]);
    assert.deepEqual(placeLines().filter(({ event }) => event === 'joined').map(({ short, exclusive }) => [Boolean(short), exclusive]), [[true, false], [false, true]]);
    assert.deepEqual(placeLines().filter(({ event }) => event === 'ended').map(({ outcome }) => outcome), ['failed', 'done']);
    assert.deepEqual(placesOf(queued.dir, HOLDER), []);
    const log = logsText(world.github);
    assert.ok(log.includes(`\n${SHORT_LIMIT_LINE}\n`), log);
    assert.ok(log.includes(`\n${AGAIN_LINE}\n`), log);
    const finished = runLines(queued.dir).filter(({ event, kind }) => event === 'finished' && kind === PYTEST);
    assert.deepEqual(finished.map(({ result, short: wasShort, ms }) => [result, wasShort ?? false, ms]), [['overLimit', true, 3 * MINUTE], ['passed', false, 5 * MINUTE]]);
    const history = openHistory({ dir: queued.dir, repo: finished[0].repo });
    assert.equal(history.limit({ name: PYTEST, command: 'pytest', args: ['-q'] }, 3 * MINUTE), 7 * MINUTE);
    assert.deepEqual(runsOnDisk()[KEY].map(({ outcome }) => outcome), ['passed']);
    assert.equal(Object.keys(storeOf('lessons.json')).length, 0);
  });
}

test('TC-short-local-check-04 checks N marks the row of the rerun with shortLimitPassed and its duration, and ready reuses the record', async () => {
  world = await marked(limit(15));
  slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 5 }, { minutes: 5 }] });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  const row = world.record().checks.find(({ name }) => name === PYTEST);
  assert.equal(row.shortLimitPassed, true);
  assert.equal(row.durationMs, 5 * MINUTE);
  assert.equal(row.exitCode, 0);
  const ready = await world.ready();
  assert.equal(ready.ok, true, ready.reason);
  assert.ok(ready.reused.some(({ name }) => name === PYTEST));
});

test('TC-short-local-check-04 the line of the overrun alone is never read as a green outcome by ready', async () => {
  world = await marked(limit(15));
  slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 5 }, { minutes: 5 }] });
  await world.checks();
  const record = world.record();
  const passed = `=> ${PYTEST} passed\n`;
  const log = readFileSync(record.log, 'utf8');
  assert.ok(log.includes(SHORT_LIMIT_LINE) && log.includes(passed), log);
  const cut = log.replace(passed, '');
  writeFileSync(record.log, cut);
  writeJson(world.recordFile(), { ...record, logSha256: sha256(cut) });

  const ready = await world.ready();

  assert.equal(ready.ok, true, ready.reason);
  assert.equal((ready.reused ?? []).some(({ name }) => name === PYTEST), false);
});

test('TC-short-local-check-04 a rerun that exits 1 is red as any failure', async () => {
  world = await marked(limit(15));
  const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 5 }, { minutes: 1, status: 1 }] });

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.equal(calls.length, 2);
  assert.match(result.reason, /Failed on the worktree head: .*pytest -q/);
  assert.deepEqual(placeLines().filter(({ event }) => event === 'ended').map(({ outcome }) => outcome), ['failed', 'failed']);
});

test('TC-short-local-check-04 with a usual limit of 2 min a timeout of the short run is red with no second run', async () => {
  world = await marked(limit(2));
  const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 5 }] });

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs), [2 * MINUTE]);
  assert.deepEqual(placeLines().filter(({ event }) => event === 'joined').length, 1);
  assert.deepEqual(runsOnDisk()[KEY].map(({ outcome }) => outcome), ['timedOut']);
  assert.doesNotMatch(logsText(world.github), /passed the short limit/);
});

test('TC-short-local-check-05 inside a place its caller holds a marked check takes no place and runs to its usual limit', async () => {
  world = await marked(limit(15));
  await world.holdAsParent();
  const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 5 }] });

  const result = await world.checks();

  assert.equal(result.ok, true, result.reason);
  assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs), [15 * MINUTE]);
  assert.deepEqual(placeLines(), []);
  assert.doesNotMatch(logsText(world.github), /passed the short limit/);
});

test('TC-short-local-check-05 inside a place its caller holds a marked check that outlives 15 min is red as a timeout', async () => {
  world = await marked(limit(15));
  await world.holdAsParent();
  slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 16 }] });

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.match(result.reason, /pytest -q \(timed out\)/);
  assert.deepEqual(runsOnDisk()[KEY].map(({ outcome }) => outcome), ['timedOut']);
});

test('TC-short-local-check-05 a signal during the short run stops the gate with no second place and no record', async () => {
  world = await marked(limit(15));
  const calls = slowChecks(world.queued.clock, { [PYTEST]: [{ minutes: 1, killed: true }] }, { before: () => world.fake.signals.emit('SIGINT') });

  const result = await world.checks();

  assert.equal(result.ok, false);
  assert.equal(calls.length, 1);
  assert.deepEqual(placeLines().map(({ event, outcome }) => [event, outcome ?? null]), [['joined', null], ['admitted', null], ['ended', 'stopped']]);
  assert.equal(existsSync(world.recordFile()), false);
  assert.equal(KEY in runsOnDisk(), false);
});

const NODE_LINE = 'node --test';
const cloudRefuses = { 'ecs run-task': [json({ tasks: [], failures: [{ reason: 'x' }] })] };

for (const { gate, call } of GATES) {
  test(`TC-short-local-check-05 ${gate} runs a marked check after the cloud fell back in an exclusive place, not a short one`, async () => {
    world = await modeWorld({ runOn: 'hybrid', local: [NODE_LINE], short: [NODE_LINE], change: (raw) => { raw.checks.areas[0].checks[2].timeoutMinutes = 15; } }, { script: cloudRefuses });
    const calls = slowChecks(world.queued.clock, { [NODE_LINE]: [{ minutes: 5 }] });

    const result = await call(world);

    assert.equal(result.ok, true, result.reason);
    assert.deepEqual(calls.map(({ timeoutMs }) => timeoutMs), [15 * MINUTE]);
    const joined = ownLines(world.queued.dir).filter(({ event }) => event === 'joined');
    assert.ok(joined.length > 0);
    assert.deepEqual(joined.filter(({ short }) => short), []);
    assert.doesNotMatch(logsText(world.github), /passed the short limit/);
  });
}

const RECORDS = [
  { name: 'adding short', before: { local: [PYTEST] }, after: { local: [PYTEST], short: [PYTEST] }, kept: true },
  { name: 'taking short away', before: { local: [PYTEST], short: [PYTEST] }, after: { local: [PYTEST] }, kept: true },
  { name: 'taking local and short away', before: { local: [PYTEST], short: [PYTEST] }, after: {}, kept: false },
  { name: 'adding local', before: {}, after: { local: [PYTEST] }, kept: false },
];

for (const { name, before, after, kept } of RECORDS) {
  test(`TC-short-local-check-06 ${name} ${kept ? 'keeps' : 'drops'} the record of checks N for ready and the commit a passed ready gate covers`, async () => {
    world = await modeWorld({ runOn: 'hybrid', ...before });
    const checked = await world.checks();
    assert.equal(checked.ok, true, checked.reason);
    const gated = await world.ready();
    assert.equal(gated.ok, true, gated.reason);
    assert.notEqual(coveringGate(world.context, C4), null);
    useConfig(modeConfig({ runOn: 'hybrid', ...after }));
    assert.equal(coveringGate(world.context, C4) !== null, kept);
    const ready = await world.ready();
    assert.equal(ready.ok, true, ready.reason);
    assert.equal((ready.reused ?? []).some(({ name: reused }) => reused === PYTEST), kept);
  });
}
