import { DOC, ISSUE, PR, lines, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { wrapRunner } from '../../../shell.mjs';
import { ON } from '../merge/step/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { timeChecks } from '../../steps/ready/support.mjs';

let world = null;
let lifts = [];

function liftFailures() {
  for (const lift of lifts) lift();
  lifts = [];
}

afterEach(async () => {
  liftFailures();
  await world?.close();
  world = null;
});

const HEAVY = 'flutter test';
const BAD_GATEWAY = 'gh: Server Error (HTTP 502)';
const NO_ACCOUNT = 'the signed-in account cannot be read, so no verdict can be trusted: ';

const COMMENTS = `gh api --method GET repos/{owner}/{repo}/issues/${PR}/comments -F per_page=100 -F page=1`;
const LIGHT = { 'docs/new.md': lines(12) };
const SETTING = 'autopilot\\.config\\.json on origin/main cannot be read, so whether it sets flow\\.review cannot be told';

const isMergedConfig = (args) => args[0] === 'show' && args[1].endsWith(':autopilot.config.json');

const turnOffHere = () => useConfig({ ...config(), flow: { review: false } });

/** Refuses the next REST read of `line` once `passed` more were answered. */
const refuseOnce = (line, passed = 0) => {
  world.github.restFailures[line] = [...Array(passed).fill(null), BAD_GATEWAY];
};

/** Fails the git commands the main folder runs whose arguments `fails` takes, the next `times` of them, as an unreachable remote or a broken read does. */
function failGit(fails, stderr, times = Infinity) {
  let left = times;
  lifts.push(wrapRunner((next, command, args, options) => {
    if (left === 0 || command !== 'git' || options.cwd !== world.root || !fails(args)) return next(command, args, options);
    left -= 1;
    return { ok: false, status: 128, timedOut: false, stdout: '', stderr };
  }));
}

/** Throws an error without a text at the next read of the comments. */
function throwEmptyOnce() {
  let thrown = false;
  lifts.push(wrapRunner((next, command, args, options) => {
    if (thrown || [command, ...args].join(' ') !== COMMENTS) return next(command, args, options);
    thrown = true;
    throw new Error('');
  }));
}

const failGitOnce = (fails, stderr) => failGit(fails, stderr, 1);

const READS = [
  { name: 'the signed-in account', unread: `${NO_ACCOUNT}.*HTTP 502.*`, fail: () => refuseOnce('gh api user') },
  { name: 'origin', unread: 'origin could not be fetched: .*unable to access.*', fail: () => failGitOnce((args) => args.join(' ') === 'fetch origin', 'fatal: unable to access the remote') },
  { name: 'the comments', unread: '.*HTTP 502.*', fail: () => refuseOnce(COMMENTS) },
  { name: 'the comments, by an error with no text,', unread: 'the error carries no text', fail: throwEmptyOnce },
  { name: 'the patch of the change', unread: 'the patch of the change cannot be read: fetch the head', fail: () => failGitOnce((args) => args.includes('--full-index'), 'fatal: unable to read the object') },
  { name: 'the change behind a pass of the Lead', files: LIGHT, by: ['--by', 'lead'], unread: 'The change of [0-9a-f]{40} cannot be read here: fatal: unable to read the object\\. Fetch it and call again', fail: () => failGitOnce((args) => args.includes('--numstat'), 'fatal: unable to read the object') },
  { name: 'the configuration on origin/main, the one that has flow.review on,', here: turnOffHere, unread: SETTING, fail: () => failGit(isMergedConfig, 'fatal: unable to read the object') },
];

const STEPS = [
  { step: 'ready', call: () => world.ready() },
  { step: 'ready --solo', call: () => world.solo() },
];

async function assertAskedAgain(answer, { call, reason, ran }) {
  assert.deepEqual(Object.keys(answer).sort(), ['ok', 'reason', 'retry']);
  assert.deepEqual({ ok: answer.ok, retry: answer.retry }, { ok: false, retry: true });
  assert.match(answer.reason, new RegExp(`^${reason}$`, 's'));
  assert.doesNotMatch(answer.reason, /Review it|post verdict/);
  assert.equal(world.checksRun().length, ran);
  world.assertNothingSent();

  liftFailures();
  assert.equal((await call()).ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Waiting for owner');
}

for (const { name, unread, fail, files = { [DOC]: lines(3, 'new') }, by = [], here = () => {} } of READS) {
  for (const { step, call } of STEPS) {
    test(`${step} asks to be called again, not for a verdict, when ${name} cannot be read at the first gate`, async () => {
      world = await reviewWorld({ files });
      await world.verdict('pass', ...by);
      here();
      fail();

      await assertAskedAgain(await call(), { call, ran: 0, reason: `The review verdict of pull request #${PR} could not be read: ${unread}\\. Call ${step} again\\.` });
    });

    test(`${step} asks to be called again, not for a verdict, when ${name} cannot be read after the checks, and runs none again`, async () => {
      world = await reviewWorld({ files: { ...files, 'app/a.dart': 'one' } });
      await world.verdict('pass', ...by);
      here();
      timeChecks(fakeClock(), { [HEAVY]: { at: [fail] } });

      const answer = await call();
      const ran = world.checksRun().filter((line) => line === HEAVY).length;

      assert.equal(ran, 1);
      await assertAskedAgain(answer, { call, ran: world.checksRun().length, reason: `The checks passed, but the review verdict of pull request #${PR} could not be read again: ${unread}\\. Call ${step} again\\.` });
      assert.equal(world.checksRun().filter((line) => line === HEAVY).length, ran);
    });
  }
}

test('a change emptied after its pass is refused for want of a verdict, with no retry', async () => {
  world = await reviewWorld({ mainFiles: { 'docs/a.md': 'one' }, files: { 'docs/a.md': 'two' } });
  await world.verdict('pass');
  world.change({ 'docs/a.md': 'one' });

  const answer = await world.ready();

  assert.equal(answer.retry, undefined);
  assert.match(answer.reason, /has no pass verdict for its current change: the patch of the change cannot be read: fetch the head\./);
  world.assertNothingSent();
});

test('ready asks to be called again when no verdict is there and who reviews the change cannot be told', async () => {
  world = await reviewWorld();
  failGitOnce((args) => args.includes('--numstat'), 'fatal: unable to read the object');

  const answer = await world.ready();

  assert.equal(answer.retry, true);
  assert.match(answer.reason, /could not be read: The change of [0-9a-f]{40} cannot be read here: /);
  world.assertNothingSent();
});

test('reviewer names the reviewer on strong when the change cannot be read', async () => {
  world = await reviewWorld({ files: LIGHT });
  failGitOnce((args) => args.includes('--numstat'), 'fatal: unable to read the object');

  assert.deepEqual(await world.reviewer(), { ok: true, issue: ISSUE, head: world.headNow(), by: 'reviewer', tier: 'strong', reason: `the change of ${world.headNow()} cannot be read` });
});

test('ready asks to be called again when the configuration on origin/main is not JSON and the one here has flow.review off', async () => {
  world = await reviewWorld();
  world.moveMain({ 'autopilot.config.json': '{' });
  world.rebase();
  await world.verdict('pass');
  turnOffHere();

  const answer = await world.ready();

  assert.equal(answer.retry, true);
  assert.match(answer.reason, new RegExp(`could not be read: ${SETTING}\\. Call ready again\\.$`));
  world.assertNothingSent();
});

test('a fail of the Lead is read as a fail when the configuration on origin/main cannot be read after the gate was found on', async () => {
  world = await reviewWorld();
  await world.verdict('fail', '--by', 'lead');
  turnOffHere();
  let reads = 0;
  failGit((args) => isMergedConfig(args) && (reads += 1) > 1, 'fatal: unable to read the object');

  assert.match((await world.ready()).reason, /: the newest verdict is fail: fix it and review it again\./);
  world.assertNothingSent();
});

test('merge still answers notReviewed, with no retry, when the signed-in account cannot be read', async () => {
  world = await reviewWorld({ autoMerge: ON });
  await world.verdict('pass');
  const readsOfThePlan = 1;
  refuseOnce('gh api user', readsOfThePlan);

  const answer = await world.merge();

  assert.deepEqual(Object.keys(answer), ['ok', 'code', 'reason']);
  assert.deepEqual({ ok: answer.ok, code: answer.code }, { ok: false, code: 'notReviewed' });
  assert.match(answer.reason, new RegExp(`^${NO_ACCOUNT}`));
  assert.deepEqual(world.puts(), []);
});
