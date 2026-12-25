import { BRANCH, ISSUE, launchWorld } from '../support.mjs';
import assert from 'node:assert/strict';
import { renameSync } from 'node:fs';
import { afterEach, test } from 'node:test';
import { allEvents } from '../../../../parallel/testing/verdicts.mjs';
import { eventsPathOf, startJournal } from '../../../../run/journal.mjs';

const HOUR = 3_600_000;
const EARLIER = new Date(Date.now() - HOUR).toISOString();
const LATER = new Date(Date.now() + HOUR).toISOString();

let world;

afterEach(() => world.close());

const kinds = () => allEvents(world.root).filter(({ event }) => event === 'round').map(({ kind }) => kind);

async function nextName() {
  const answer = await world.call('next');
  return [...(answer.reopened ?? []), ...(answer.todo ?? [])].find(({ issue }) => Number(issue) === ISSUE)?.action.name;
}

/** A task begun before the setting was on: the agent h1 by hand with `time` in its line, `rounds` recorded by hand, and a fail of the testers that recorded a qa round. */
async function inFlight({ rounds = [], time = EARLIER } = {}) {
  world = await launchWorld({ flow: { launch: true, next: true } });
  for (const kind of rounds) await world.call('round', ISSUE, kind);
  world.edit((text) => text.replace(/^(- worktree: .*)$/m, `$1\n- agent: h1 | ops | sonnet | ${time} | 100`));
  world.commit();
  await world.sentBackByTester();
}

test('the end of an agent by hand that began before the qa round leaves it to the next launch', async () => {
  await inFlight();
  await world.call('begin', ISSUE, BRANCH);
  assert.match((await world.launch('ops')).reason, /--ended/);

  await world.launch('--ended', 'h1', 'done');

  assert.deepEqual((await world.launch('ops')).round, { kind: 'qa', rounds: 1, left: 2, recorded: false });
  assert.deepEqual(kinds(), ['qa']);
});

test('the same qa round as the third: next begins the task and launch gives the brief', async () => {
  await inFlight({ rounds: ['review', 'review'] });
  await world.launch('--ended', 'h1', 'done');

  assert.equal(await nextName(), 'begin');
  const { round, brief } = await world.launch('ops', '--round', 'qa');

  assert.deepEqual(round, { kind: 'qa', rounds: 3, left: 0, recorded: false });
  assert.ok(brief.length > 0);
  assert.deepEqual(kinds(), ['review', 'review', 'qa']);
  assert.equal(await nextName(), 'begin');
});

for (const [name, time] of [['later than the round', LATER], ['missing', ''], ['a date alone', EARLIER.slice(0, 10)], ['with no zone', EARLIER.slice(0, 19)], ['with no seconds', `${EARLIER.slice(0, 16)}Z`], ['words', 'this morning']]) {
  test(`a time of the agent by hand that does not show it began before the third round opens no pass: ${name}`, async () => {
    await inFlight({ rounds: ['review', 'review'], time });
    await world.launch('--ended', 'h1', 'done');

    assert.equal(await nextName(), 'ask');
    const before = world.bytes();
    for (const args of [['ops'], ['ops', '--round', 'qa'], ['fixer']]) assert.equal((await world.launch(...args)).capped, true, args.join(' '));
    assert.deepEqual(world.bytes(), before);
  });
}

const toTheMinute = (time, seconds) => `${time.slice(0, 16)}:${seconds}Z`;

/** The third round is a qa one after two passes of launch, and the agent h3 is started by hand for it, with a time made of that of the round. */
async function thirdByHand(timeFrom) {
  world = await launchWorld({ flow: { launch: true, next: true } });
  for (const [agent, kind] of [['a1', null], ['a2', 'review'], ['a3', 'review']]) world.plantPass(agent, { kind });
  await world.sentBackByTester();
  const { ts } = world.events().findLast(({ event }) => event === 'round');
  world.edit((text) => text.replace(/^(- worktree: .*)$/m, `$1\n- agent: h3 | ops | sonnet | ${timeFrom(ts)} | 100`));
  world.commit();
  await world.launch('--ended', 'h3', 'done');
}

for (const seconds of ['00', '00.000']) {
  test(`an agent by hand whose time is typed to the minute of the third round used it, and no pass opens: ${seconds}`, async () => {
    await thirdByHand((ts) => toTheMinute(ts, seconds));

    assert.equal(await nextName(), 'ask');
    for (const args of [['ops'], ['ops', '--round', 'qa']]) assert.equal((await world.launch(...args)).capped, true, args.join(' '));
    assert.deepEqual(kinds(), ['review', 'review', 'qa']);
  });
}

test('an agent by hand whose time is typed to an earlier minute leaves the third round to the next launch', async () => {
  await thirdByHand(() => toTheMinute(EARLIER, '00'));

  assert.equal(await nextName(), 'begin');
  assert.deepEqual((await world.launch('ops')).round, { kind: 'qa', rounds: 3, left: 0, recorded: false });
});

test('an agent by hand whose time has a part of a second after a whole minute leaves the third round to the next launch', async () => {
  await thirdByHand(() => toTheMinute(EARLIER, '00.123'));

  assert.ok(world.events().at(-1).began.endsWith(':00.123Z'));
  assert.equal(await nextName(), 'begin');
  assert.deepEqual((await world.launch('ops')).round, { kind: 'qa', rounds: 3, left: 0, recorded: false });
});

/** Finishes the run and starts the next one, whatever minute their names are made of. */
async function nextRun() {
  await world.call('log', 'run_finished');
  const finished = world.journal.replace(/run-[\d-]+\.md$/, 'run-2026-01-01-0000.md');
  renameSync(world.journal, finished);
  renameSync(eventsPathOf(world.journal), eventsPathOf(finished));
  startJournal(world.root);
}

test('a finished run is over with its rounds, but not with the hand-back: the first launch of the next run names a round', async () => {
  world = await launchWorld();
  for (const [agent, kind] of [['a1', null], ['a2', 'review'], ['a3', 'review'], ['a4', 'qa']]) world.plantPass(agent, { kind });
  await nextRun();

  assert.match((await world.launch('ops')).reason, /--round <review\|fixer\|qa\|owner\|conflict>/);
});

test('an agent of a finished run ended in the next one leaves the round of that run to its launch', async () => {
  world = await launchWorld({ flow: { launch: true, next: true } });
  await world.launch('ops');
  await world.launch('ops', '--started', 'a1');
  await nextRun();
  await world.call('round', ISSUE, 'review');
  await world.launch('--ended', 'a1', 'done');

  const { round } = await world.launch('ops', '--round', 'review');

  assert.deepEqual(round, { kind: 'review', rounds: 1, left: 2, recorded: false });
  assert.deepEqual(kinds(), ['review']);
});
