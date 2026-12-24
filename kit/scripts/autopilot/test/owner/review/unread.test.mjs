import { DOC, ISSUE, PR, lines, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { wrapRunner } from '../../../shell.mjs';
import { ON } from '../merge/step/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { timeChecks } from '../../steps/ready/support.mjs';

let world = null;
let lifts = [];

afterEach(async () => {
  for (const lift of lifts) lift();
  lifts = [];
  await world?.close();
  world = null;
});

const HEAVY = 'flutter test';
const BAD_GATEWAY = 'gh: Server Error (HTTP 502)';
const NO_ACCOUNT = 'the signed-in account cannot be read, so no verdict can be trusted: ';

/** Refuses the next REST read of `line` once `passed` more were answered. */
const refuseOnce = (line, passed = 0) => {
  world.github.restFailures[line] = [...Array(passed).fill(null), BAD_GATEWAY];
};

/** Fails the next git command the main folder runs whose arguments `fails` takes, as an unreachable remote or a broken read does. */
function failGitOnce(fails, stderr) {
  let failed = false;
  lifts.push(wrapRunner((next, command, args, options) => {
    if (failed || command !== 'git' || options.cwd !== world.root || !fails(args)) return next(command, args, options);
    failed = true;
    return { ok: false, status: 128, timedOut: false, stdout: '', stderr };
  }));
}

const READS = [
  { name: 'the signed-in account', unread: `${NO_ACCOUNT}.*HTTP 502.*`, fail: () => refuseOnce('gh api user') },
  { name: 'origin', unread: 'origin could not be fetched: .*unable to access.*', fail: () => failGitOnce((args) => args.join(' ') === 'fetch origin', 'fatal: unable to access the remote') },
  { name: 'the comments', unread: '.*HTTP 502.*', fail: () => refuseOnce(`gh api --method GET repos/{owner}/{repo}/issues/${PR}/comments -F per_page=100 -F page=1`) },
  { name: 'the patch of the change', unread: 'the patch of the change cannot be read: fetch the head', fail: () => failGitOnce((args) => args.includes('--full-index'), 'fatal: unable to read the object') },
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

  assert.equal((await call()).ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Waiting for owner');
}

for (const { name, unread, fail } of READS) {
  for (const { step, call } of STEPS) {
    test(`${step} asks to be called again, not for a verdict, when ${name} cannot be read at the first gate`, async () => {
      world = await reviewWorld();
      await world.verdict('pass');
      fail();

      await assertAskedAgain(await call(), { call, ran: 0, reason: `The review verdict of pull request #${PR} could not be read: ${unread}\\. Call ${step} again\\.` });
    });

    test(`${step} asks to be called again, not for a verdict, when ${name} cannot be read after the checks, and runs none again`, async () => {
      world = await reviewWorld({ files: { [DOC]: lines(3, 'new'), 'app/a.dart': 'one' } });
      await world.verdict('pass');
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
