import { DOC, ISSUE, NO_VERDICT, PR, lines, refusalOf, reviewWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { timeChecks } from '../../steps/ready/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const FAILED = 'the newest verdict is fail: fix it and review it again';
const HEAVY = 'flutter test';
const WITH_HEAVY = { files: { [DOC]: lines(3, 'new'), 'app/a.dart': 'one' } };

const duringTheLastCheck = (act) => timeChecks(fakeClock(), { [HEAVY]: { at: [act] } });

test('TC-review-by-code-05 a fail posted after the service refused the card stops the repeat of ready', async () => {
  world = await reviewWorld();
  await world.verdict('pass');
  world.service.state.cardAnswers.push([502, { detail: 'refused by the test' }]);
  assert.equal((await world.ready()).retry, true);
  const posts = world.cardPosts().length;
  const ran = world.checksRun().length;

  await world.verdict('fail');

  assert.deepEqual(await world.ready(), refusalOf(world.headNow(), FAILED));
  assert.equal(world.cardPosts().length, posts);
  assert.equal(world.checksRun().length, ran);
  assert.deepEqual(world.cards(), []);
});

test('TC-review-by-code-05 a fail posted while the last check runs keeps the card back', async () => {
  world = await reviewWorld(WITH_HEAVY);
  await world.verdict('pass');
  const calls = duringTheLastCheck(() => world.verdict('fail'));

  assert.deepEqual(await world.ready(), refusalOf(world.headNow(), FAILED));
  assert.equal(calls.length, 1);
  world.assertNothingSent();
});

test('TC-review-by-code-05 a fail posted while the last check of ready --solo runs moves no card', async () => {
  world = await reviewWorld(WITH_HEAVY);
  await world.verdict('pass');
  const calls = duringTheLastCheck(() => world.verdict('fail'));

  assert.deepEqual(await world.solo(), refusalOf(world.headNow(), FAILED));
  assert.equal(calls.length, 1);
  world.assertNothingSent();
});

test("TC-review-by-code-05 the Lead's pass stops counting after a rebase on a main that made its path a security path", async () => {
  world = await reviewWorld({ files: { 'docs/new.md': lines(12) } });
  await world.verdict('pass', '--by', 'lead');
  world.moveMain(world.configFile(world.root, { securityPaths: [{ name: 'the docs', paths: ['docs/'] }] }));
  const head = world.rebase();

  assert.deepEqual(await world.ready(), refusalOf(head, "the newest pass is the Lead's, and this change needs the reviewer", { who: 'the reviewer on the tier strong', reason: 'docs/new.md is a security path (the docs)' }));
  world.assertNothingSent();
});

test('TC-review-by-code-05 ready --solo with no verdict refuses and moves no card', async () => {
  world = await reviewWorld();

  assert.deepEqual(await world.solo(), refusalOf(world.headNow(), NO_VERDICT));
  world.assertNothingSent();
});

test('a verdict that cannot be read again before the card asks for ready again and posts nothing', async () => {
  world = await reviewWorld(WITH_HEAVY);
  await world.verdict('pass');
  const comments = world.github.restCalls.map(({ line }) => line).findLast((line) => line.includes(`/issues/${PR}/comments`));
  assert.ok(comments);
  duringTheLastCheck(() => {
    const read = world.github.restCalls.map(({ line }) => line).findLast((line) => line.includes(`/issues/${PR}/comments`) && !line.includes('POST'));
    world.github.restFailures[read] = ['gh: Server Error (HTTP 502)'];
  });

  const answer = await world.ready();

  assert.deepEqual({ ok: answer.ok, retry: answer.retry }, { ok: false, retry: true });
  assert.match(answer.reason, new RegExp(`^The checks passed, but the review verdict of pull request #${PR} could not be read again: .*Call ready again\\.$`, 's'));
  world.assertNothingSent();
  assert.equal((await world.ready()).ok, true);
  assert.equal(world.github.board.get(ISSUE), 'Waiting for owner');
});
