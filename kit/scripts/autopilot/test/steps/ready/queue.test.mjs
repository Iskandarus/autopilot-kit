import { TEMP } from '../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { STATUS } from '../../../parallel/project.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { OWN_ROOT } from '../../config/support.mjs';
import { BRANCH, C1, ISSUE, NODE_COMMAND, PR, arrange } from './support.mjs';

const HOLDER = 'lead-test';
process.env.AUTOPILOT_RESOURCES_HOLDER = HOLDER;

const MINUTE = 60 * 1000;
const FORM = 'node scripts/check-repo-form.mjs';
const DART = 'dart format --output=none --set-exit-if-changed lib test integration_test';
const HEAVY_APP = ['flutter pub get', 'flutter analyze', 'flutter test'];
const TOOLS = /^(flutter|dart|node)/;
const DOCS = { [PR]: { branch: BRANCH, head: C1, files: ['docs/x.md'] } };
const OTHER = { resource: 'cpu', exclusive: true, holder: 'other', agent: 'core', project: 'kit', what: 'full suite of other', minutes: 600 };
const TABLE = '| ID | Kind | Level | Given / When / Then | Covers |\n|---|---|---|---|---|\n';
const issueWith = (body) => ({ [ISSUE]: { state: 'OPEN', labels: [], title: 'Gates', body } });
const NONE = issueWith('## Test cases\n\nNone (x)\n');

let world;
let previous = null;

afterEach(() => {
  world?.service.close();
  world = null;
  useConfig(previous);
  previous = null;
});

const readJsonLines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
const readState = (dir) => (existsSync(join(dir, 'resources-in-use.json')) ? JSON.parse(readFileSync(join(dir, 'resources-in-use.json'), 'utf8')) : []);
const ownLines = (dir) => readJsonLines(join(dir, 'resources-history.jsonl')).filter((line) => line.holder === HOLDER);
const ownEntries = (dir) => readState(dir).filter((entry) => entry.holder === HOLDER);
const span = (line) => Date.parse(line.until) - Date.parse(line.since);
const logOf = () => join(world.github.commonDir, 'autopilot', 'logs', `ready-${ISSUE}-abc1234.log`);

function testQueue() {
  const clock = fakeClock();
  const dir = mkdtempSync(join(TEMP, 'queue-'));
  return { dir, clock, queue: openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null }) };
}

async function arrangeQueued(options) {
  world = await arrange(options);
  const queued = testQueue();
  world.context.queue = queued.queue;
  return queued;
}

/** The kit's own configuration with `change` applied to its raw form. */
function configWith(change) {
  const raw = JSON.parse(readFileSync(join(OWN_ROOT, 'autopilot.config.json'), 'utf8'));
  change(raw);
  return validConfig(raw);
}

/** Notes for every check command the fake runs whether ready had been admitted to its place by then. */
function admissionAtEachCommand(dir) {
  const seen = [];
  const { commands } = world.github;
  const push = commands.push.bind(commands);
  commands.push = (line) => {
    if (TOOLS.test(line)) seen.push({ line, admitted: ownLines(dir).some(({ event }) => event === 'admitted') });
    return push(line);
  };
  return seen;
}

async function untilTrue(condition, what, limit = 2000) {
  for (let index = 0; index < limit; index += 1) {
    if (condition()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`${what} did not happen within ${limit} turns of the event loop`);
}

function assertOnePlace(dir, { minutes, outcome }) {
  const lines = ownLines(dir);
  assert.deepEqual(lines.map(({ event }) => event), ['joined', 'admitted', 'ended']);
  for (const line of lines) {
    assert.equal(line.resource, 'cpu');
    assert.equal(line.exclusive, true);
    assert.equal(line.holder, HOLDER);
    assert.match(line.what, new RegExp(`^ready ${ISSUE}`));
  }
  assert.equal(span(lines[1]), minutes * MINUTE);
  assert.equal(lines[2].outcome, outcome);
}

test('TC-ready-cheap-first-01 ready runs the form check at once, waits behind another holder, then runs node --test in one exclusive cpu place of 45 min', async () => {
  previous = useConfig(configWith((raw) => { raw.checks.always[0].timeoutMinutes = 45; }));
  const { dir, queue } = await arrangeQueued({ pulls: DOCS, changed: ['docs/x.md'], issues: NONE });
  const other = queue.enqueue(OTHER);
  const seen = admissionAtEachCommand(dir);

  const running = world.ready();
  await untilTrue(() => ownEntries(dir).length > 0, 'the place of ready');

  assert.ok(world.ran().includes(FORM));
  assert.ok(!world.ran().includes(NODE_COMMAND));
  assert.deepEqual(ownEntries(dir).map(({ state }) => state), ['waiting']);
  queue.release(other.key);
  const result = await running;

  assert.deepEqual(result, { ok: true });
  assertOnePlace(dir, { minutes: 45, outcome: 'done' });
  assert.deepEqual(seen, [{ line: FORM, admitted: false }, { line: NODE_COMMAND, admitted: true }]);
  assert.equal(world.service.state.cards.length, 1);
  assert.deepEqual(ownEntries(dir), []);
});

test('the admitted place of ready runs its until from the start of the heavy checks, one minute of margin per check', async () => {
  previous = useConfig(configWith((raw) => { raw.checks.always[0].timeoutMinutes = 45; }));
  const { dir, clock, queue } = await arrangeQueued({ pulls: DOCS, changed: ['docs/x.md'], issues: NONE });
  queue.enqueue(OTHER);
  const untilAtHeavy = [];
  const { commands } = world.github;
  const push = commands.push.bind(commands);
  commands.push = (line) => {
    if (line === NODE_COMMAND) untilAtHeavy.push(...ownEntries(dir).map(({ until }) => until));
    return push(line);
  };

  const running = world.ready();
  await untilTrue(() => ownEntries(dir).length > 0, 'the place of ready');
  writeFileSync(join(dir, 'resources-in-use.json'), JSON.stringify(readState(dir).filter(({ holder }) => holder !== OTHER.holder)));
  const result = await running;

  assert.deepEqual(result, { ok: true });
  assert.ok(clock.now() >= 30 * 1000);
  assert.deepEqual(untilAtHeavy, [new Date(clock.now() + 46 * MINUTE).toISOString()]);
  assertOnePlace(dir, { minutes: 45, outcome: 'done' });
});

const CHEAP_REFUSALS = [
  { name: 'a case with no test', options: { issues: issueWith(`## Test cases\n\n${TABLE}| TC-demo-03 | happy | unit | Given a, when b, then c | AC1 |\n`) }, reason: () => 'No test carries the ID of these unit or integration cases: TC-demo-03. ' },
  { name: 'an unticked item', options: { pulls: { [PR]: { branch: BRANCH, head: C1, files: ['app/lib/a.dart'], body: '- [ ] AC2 covered by a test\n' } } }, reason: () => 'The pull request description has unticked items: - [ ] AC2 covered by a test. ' },
  { name: 'a failing form check', options: { failing: [FORM] }, reason: () => `Failed on the branch head: check-repo-form. The output is in ${logOf()}. ` },
  { name: 'a closed pull request', options: { pulls: { [PR]: { branch: BRANCH, head: C1, files: ['app/lib/a.dart'], state: 'CLOSED' } } }, reason: () => `Pull request #${PR} is not open.`, exact: true },
  { name: 'a conflicting pull request', options: { pulls: { [PR]: { branch: BRANCH, head: C1, files: ['app/lib/a.dart'], mergeable: 'CONFLICTING' } } }, contains: ' conflicts with main' },
  { name: 'a head without origin/main', options: { containsMain: false }, ends: ' rebase on origin/main and push, then call ready again.' },
];

test('TC-ready-cheap-first-02 a refused cheap gate answers at once while another holder holds the processor, with no place, no heavy check and no card', async () => {
  for (const { name, options, reason, exact, contains, ends } of CHEAP_REFUSALS) {
    const { dir, clock, queue } = await arrangeQueued(options);
    queue.enqueue(OTHER);

    const result = await world.ready();

    assert.equal(result.ok, false, name);
    if (exact) assert.equal(result.reason, reason(), name);
    else if (reason) assert.ok(result.reason.startsWith(reason()), `${name}: ${result.reason}`);
    if (contains) assert.ok(result.reason.includes(contains), `${name}: ${result.reason}`);
    if (ends) assert.ok(result.reason.endsWith(ends), `${name}: ${result.reason}`);
    assert.deepEqual(clock.sleeps, [], name);
    assert.deepEqual(ownLines(dir), [], name);
    assert.deepEqual(world.ran().filter((line) => line === NODE_COMMAND || line.startsWith('flutter')), [], name);
    assert.deepEqual(world.service.state.cards, [], name);
    world.service.close();
    world = null;
  }
});

test('TC-ready-cheap-first-03 a failing heavy check ends the one place as failed and shares one log with the cheap checks', async () => {
  const { dir } = await arrangeQueued({ pulls: DOCS, changed: ['docs/x.md'], issues: NONE, failing: ['node --test'] });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.equal(result.reason, `Failed on the branch head: node --test. The output is in ${logOf()}. Fix on the branch and call ready again.`);
  assertOnePlace(dir, { minutes: 30, outcome: 'failed' });
  const log = readFileSync(logOf(), 'utf8');
  assert.ok(log.includes('=> check-repo-form passed'), log);
  assert.ok(log.includes('=> node --test failed with 1'), log);
  assert.deepEqual(world.service.state.cards, []);
});

test('TC-ready-cheap-first-04 ready takes no place when a green record of the same tree covers every check', async () => {
  world = await arrange({ pulls: DOCS, changed: ['docs/x.md'] });
  const checked = await world.checks();
  assert.equal(checked.ok, true, checked.reason);
  const { dir, queue } = testQueue();
  world.context.queue = queue;
  world.forget();

  const result = await world.ready();

  const log = checked.checks[0].log;
  assert.deepEqual(result, { ok: true, reused: [{ name: 'check-repo-form', commit: C1, log }, { name: 'node --test', commit: C1, log }] });
  assert.deepEqual(ownLines(dir), []);
  assert.deepEqual(world.ran(), []);
});

test('TC-ready-cheap-first-04 a ready repeated after a posted card only moves the board, with no place and no check', async () => {
  await arrangeQueued({ pulls: DOCS, changed: ['docs/x.md'] });
  world.github.writesRefused = true;
  const refused = await world.ready();
  assert.equal(refused.retry, true, refused.reason);
  world.github.writesRefused = false;
  const { dir, queue } = testQueue();
  world.context.queue = queue;
  world.forget();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(ownLines(dir), []);
  assert.deepEqual(world.ran(), []);
  assert.equal(world.service.state.cards.length, 1);
  assert.equal(world.github.board.get(ISSUE), STATUS.owner);
});

test('TC-ready-cheap-first-04 a record green only for the form check gives one place, in which only node --test runs', async () => {
  world = await arrange({ pulls: DOCS, changed: ['docs/x.md'], failing: ['node --test'] });
  const checked = await world.checks();
  assert.equal(checked.ok, false);
  world.github.failing.clear();
  const { dir, queue } = testQueue();
  world.context.queue = queue;
  world.forget();

  const result = await world.ready();

  assert.deepEqual(result, { ok: true, reused: [{ name: 'check-repo-form', commit: C1, log: checked.checks[0].log }] });
  assert.deepEqual(world.ran(), [NODE_COMMAND]);
  assertOnePlace(dir, { minutes: 30, outcome: 'done' });
});

const cheapFormat = () => configWith((raw) => { raw.checks.areas[0].checks[1].cheap = true; });

test('TC-ready-cheap-first-05 a failing cheap dart format refuses before any place or flutter check', async () => {
  previous = useConfig(cheapFormat());
  const { dir } = await arrangeQueued({ failing: ['dart format'] });

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.ok(result.reason.startsWith('Failed on the branch head: dart format. '), result.reason);
  assert.deepEqual(ownLines(dir), []);
  assert.deepEqual(world.ran().filter((line) => HEAVY_APP.includes(line)), []);
});

test('TC-ready-cheap-first-05 the cheap checks run first in config order, then the heavy ones in one place of 120 min', async () => {
  previous = useConfig(cheapFormat());
  const { dir } = await arrangeQueued();
  const seen = admissionAtEachCommand(dir);

  const result = await world.ready();

  assert.deepEqual(result, { ok: true });
  assert.deepEqual(seen, [FORM, DART, ...HEAVY_APP, NODE_COMMAND].map((line, index) => ({ line, admitted: index >= 2 })));
  assertOnePlace(dir, { minutes: 120, outcome: 'done' });
});

test('TC-ready-cheap-first-06 ready refuses at once when its parent process holds a cpu place, as resources run would', async () => {
  const { dir, clock, queue } = await arrangeQueued({ pulls: DOCS, changed: ['docs/x.md'], issues: NONE });
  queue.enqueue({ ...OTHER, holder: HOLDER, what: `node scripts/autopilot/skill.mjs ready ${ISSUE} ${PR}`, pid: process.ppid });
  const before = ownLines(dir).length;

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /ready queues its heavy checks itself and must be called without resources run/);
  assert.deepEqual(ownLines(dir).slice(before), []);
  assert.deepEqual(clock.sleeps, []);
  assert.ok(!world.ran().includes(NODE_COMMAND));
  assert.deepEqual(world.service.state.cards, []);
});

test('ready answers a queue whose state is not JSON with ok false naming it, and runs no heavy check and posts no card', async () => {
  const { dir } = await arrangeQueued({ pulls: DOCS, changed: ['docs/x.md'], issues: NONE });
  writeFileSync(join(dir, 'resources-in-use.json'), '{ not json');

  const result = await world.ready();

  assert.equal(result.ok, false);
  assert.match(result.reason, /The processor queue gave ready no place: .*resources-in-use\.json is not JSON/);
  assert.deepEqual(world.ran(), [FORM]);
  assert.deepEqual(world.service.state.cards, []);
});
