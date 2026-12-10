import '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../../config/active.mjs';
import { BRANCH, C1, HOLDER, ISSUE, MINUTE, NODE_COMMAND, PR, arrange, configWith, historyLines, ownEntries, ownLines, seedHistory, span, testQueue, timeChecks } from '../support.mjs';

process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const ANALYZE = 'flutter analyze';
const FLUTTER_TEST = 'flutter test';
const NODE = 'node --test';
const KEYS = { [ANALYZE]: `${ANALYZE} :: ${ANALYZE}`, [FLUTTER_TEST]: `${FLUTTER_TEST} :: ${FLUTTER_TEST}`, [NODE]: `${NODE} :: ${NODE_COMMAND}` };
const DOCS = { pulls: { [PR]: { branch: BRANCH, head: C1, files: ['docs/x.md'] } }, changed: ['docs/x.md'] };
const W = { resource: 'cpu', exclusive: true, holder: 'other', agent: 'core', project: 'kit', what: 'full suite of other', minutes: 20 };
const AT = '2026-12-08T00:00:00.000Z';
const ANALYZE_PASSES = [120000, 180000, 120000];

let world;
let previous = null;

afterEach(() => {
  world?.service.close();
  world = null;
  useConfig(previous);
  previous = null;
});

const runs = (outcome, ...ms) => ms.map((each) => ({ outcome, ms: each, at: AT }));
const passes = (...ms) => runs('passed', ...ms);
const whatOf = (name) => `ready ${ISSUE} ${PR}: ${name}`;
const logOf = () => join(world.github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`);
const threeChecks = () => configWith((raw) => {
  raw.checks.areas[0].checks[0].cheap = true;
  raw.checks.areas[0].checks[1].cheap = true;
});
const placeLines = (dir, name) => ownLines(dir).filter((line) => line.what === whatOf(name));
const lineOf = (lines, event) => lines.find((line) => line.event === event);
const heavyRan = () => world.ran().filter((line) => line === FLUTTER_TEST || line === NODE_COMMAND);

/** The world of a case with a queue on a stepped clock: the three-check gate, or with `docs` a docs-only pull request whose one heavy check is node --test. */
async function arrangePlaces(options = {}, { docs = false } = {}) {
  if (!docs) previous = useConfig(threeChecks());
  world = await arrange(docs ? { ...DOCS, ...options } : options);
  const queued = testQueue({ stepped: true });
  world.context.queue = queued.queue;
  return queued;
}

test('TC-ready-check-places-01 a three-check gate takes three places in turn, each claiming its history, and lets a waiter in between them', async () => {
  const { dir, clock, queue } = await arrangePlaces();
  seedHistory(world.github, { [KEYS[ANALYZE]]: passes(...ANALYZE_PASSES), [KEYS[FLUTTER_TEST]]: passes(600000, 720000, 660000), [KEYS[NODE]]: passes(240000, 300000, 210000) });
  let waiter = null;
  timeChecks(clock, { [ANALYZE]: { minutes: 3, at: { 1: () => { waiter = queue.join(W).then((place) => queue.release(place.key)); } } } });

  const result = await world.ready();
  await waiter;

  assert.deepEqual(result, { ok: true });
  const lines = ownLines(dir);
  assert.deepEqual(lines.map(({ event, what }) => [event, what]), [ANALYZE, FLUTTER_TEST, NODE].flatMap((name) => ['joined', 'admitted', 'ended'].map((event) => [event, whatOf(name)])));
  const admitted = lines.filter(({ event }) => event === 'admitted');
  assert.deepEqual(admitted.map(span), [4 * MINUTE, 15 * MINUTE, 7 * MINUTE]);
  assert.deepEqual(lines.filter(({ event }) => event === 'ended').map(({ outcome }) => outcome), ['done', 'done', 'done']);
  const all = historyLines(dir);
  const at = (line) => all.findIndex((each) => each.key === line.key && each.event === line.event);
  const ownEnded = lines.filter(({ event }) => event === 'ended');
  const waiterAdmitted = all.findIndex((line) => line.holder === W.holder && line.event === 'admitted');
  assert.ok(waiterAdmitted > at(ownEnded[0]), 'W is admitted after the first place ended');
  assert.ok(waiterAdmitted < at(admitted[1]), 'W is admitted before the second place is');
  assert.equal(world.service.state.cards.length, 1);
  assert.deepEqual(ownEntries(dir), []);
});

const CLAIMS = [
  { name: 'no history', runs: [], minutes: 30, timeoutMs: 1800000 },
  { name: 'only a failed and a timed-out run', runs: [...runs('failed', 120000), ...runs('timedOut', 1800000)], minutes: 30, timeoutMs: 1800000 },
  { name: 'one pass of 20 s', runs: passes(20000), minutes: 1, timeoutMs: 1800000 },
  { name: 'passes of 40, then five of 10 min', runs: passes(...[40, 10, 10, 10, 10, 10].map((minutes) => minutes * MINUTE)), minutes: 13, timeoutMs: 1800000 },
  { name: 'one pass of 100 min, past the limit of 90 the history allows', runs: passes(100 * MINUTE), minutes: 90, timeoutMs: 5400000 },
];

test('TC-ready-check-places-02 a heavy check claims its history in whole minutes, the limit with none, and its runner keeps its own limit', async () => {
  for (const { name, runs: seeded, minutes, timeoutMs } of CLAIMS) {
    const { dir, clock } = await arrangePlaces({}, { docs: true });
    seedHistory(world.github, { [KEYS[NODE]]: seeded });
    const calls = timeChecks(clock, { [NODE]: {} });

    const result = await world.ready();

    assert.deepEqual(result, { ok: true }, name);
    assert.equal(span(lineOf(placeLines(dir, NODE), 'admitted')), minutes * MINUTE, name);
    assert.deepEqual(calls.map((call) => call.timeoutMs), [timeoutMs], name);
    world.service.close();
    world = null;
  }
});

test('TC-ready-check-places-03 a check that runs past its claim keeps its place and gives it back only when it ends', async () => {
  const { dir, clock, queue } = await arrangePlaces({}, { docs: true });
  seedHistory(world.github, { [KEYS[NODE]]: passes(4 * MINUTE, 5 * MINUTE, 3.5 * MINUTE) });
  let waiter = null;
  let atTen = null;
  timeChecks(clock, { [NODE]: { minutes: 12, at: { 1: () => { waiter = queue.join(W); }, 10: () => { atTen = { now: clock.now(), entries: ownEntries(dir) }; } } } });

  const result = await world.ready();
  const admittedW = await waiter;
  queue.release(admittedW.key);

  assert.deepEqual(result, { ok: true });
  const lines = placeLines(dir, NODE);
  assert.equal(span(lineOf(lines, 'admitted')), 7 * MINUTE);
  assert.deepEqual(ownLines(dir).filter(({ outcome }) => outcome === 'stale'), []);
  assert.equal(atTen.now, 10 * MINUTE);
  assert.deepEqual(atTen.entries.map(({ state }) => state), ['holding']);
  assert.ok(Date.parse(atTen.entries[0].until) > atTen.now, atTen.entries[0].until);
  const ended = lineOf(lines, 'ended');
  assert.equal(ended.outcome, 'done');
  assert.equal(Date.parse(ended.at) - Date.parse(lineOf(lines, 'admitted').since), 12 * MINUTE);
  const all = historyLines(dir);
  const endedAt = all.findIndex((line) => line.key === ended.key && line.event === 'ended');
  assert.ok(all.findIndex((line) => line.holder === W.holder && line.event === 'admitted') > endedAt, 'W is admitted only after ready ended');
});

const EARLY = [
  { name: 'passes after 2 min', step: { minutes: 2 }, ranMinutes: 2, outcome: 'done' },
  { name: 'exits 1 after 1 min', options: { failing: [ANALYZE] }, step: { minutes: 1 }, ranMinutes: 1, outcome: 'failed' },
  { name: 'the runner throws spawn EPERM', step: { throws: new Error('spawn EPERM') }, ranMinutes: 0, outcome: 'failed' },
];

test('TC-ready-check-places-04 a check that ends before its claim leaves no entry, ended at its real end', async () => {
  for (const { name, options, step, ranMinutes, outcome } of EARLY) {
    const { dir, clock } = await arrangePlaces(options);
    seedHistory(world.github, { [KEYS[ANALYZE]]: passes(...ANALYZE_PASSES) });
    const left = [];
    timeChecks(clock, { [ANALYZE]: step, [FLUTTER_TEST]: { at: { 0: () => { left.push(ownEntries(dir).filter(({ what }) => what === whatOf(ANALYZE))); } } } });

    await world.ready();

    if (outcome === 'done') assert.deepEqual(left, [[]], name);
    else assert.deepEqual(left, [], name);
    assert.deepEqual(ownEntries(dir), [], name);
    const lines = placeLines(dir, ANALYZE);
    const admitted = lineOf(lines, 'admitted');
    const ended = lineOf(lines, 'ended');
    assert.equal(span(admitted), 4 * MINUTE, name);
    assert.equal(Date.parse(ended.at) - Date.parse(admitted.since), ranMinutes * MINUTE, name);
    assert.ok(Date.parse(ended.at) < Date.parse(ended.until), `${name}: ${ended.at} ${ended.until}`);
    assert.equal(ended.outcome, outcome, name);
    world.service.close();
    world = null;
    useConfig(previous);
    previous = null;
  }
});

test('TC-ready-check-places-05 a failing first heavy check refuses with one place and no further place, check or card', async () => {
  const { dir } = await arrangePlaces({ failing: [ANALYZE] });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.equal(result.reason, `Failed on the branch head: flutter analyze. The output is in ${logOf()}. Fix on the branch and call ready again.`);
  assert.deepEqual(ownLines(dir).map(({ event, what }) => [event, what]), ['joined', 'admitted', 'ended'].map((event) => [event, whatOf(ANALYZE)]));
  assert.equal(lineOf(ownLines(dir), 'ended').outcome, 'failed');
  assert.deepEqual(heavyRan(), []);
  assert.deepEqual(world.service.state.cards, []);
});

test('TC-ready-check-places-06 a queue that breaks between checks refuses naming the check it gave no place, with no further check or card', async () => {
  const { dir, clock } = await arrangePlaces();
  timeChecks(clock, { [ANALYZE]: { minutes: 1, at: { 1: () => writeFileSync(join(dir, 'resources-in-use.json'), '{ not json') } } });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /The processor queue gave ready no place for flutter test: .*resources-in-use\.json is not JSON/);
  assert.ok(!result.reason.includes('No heavy check ran'), result.reason);
  assert.ok(world.ran().includes(ANALYZE));
  assert.deepEqual(heavyRan(), []);
  assert.deepEqual(world.service.state.cards, []);
});
