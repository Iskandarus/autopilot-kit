process.env.TZ = 'Asia/Tashkent';
import { BRANCH, ISSUE, PR, gitIn, mergeWorld } from '../../merge/step/support.mjs';
import { fileOf, T } from '../card/support.mjs';
import { D1, D2, PARENT, sha256 } from '../support.mjs';
import { D1R, JUDGED, NOW, RECORD, RUSSIAN, SOURCE, body501, inPlan, judgedFile, noticeOf, refineWith, refinedWorld, russianFile } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { hostOfRun } from '../../../../run/launch.mjs';

let world = null;

afterEach(async () => {
  await (world?.close ?? world?.service.close)?.();
  world = null;
});

const DONE = { ok: true, plan: 500, version: 1, change: 1, reworded: [501], split: [], told: true };
const COMMENT = `gh api --method POST repos/{owner}/{repo}/issues/${PARENT}/comments --input -`;

for (const host of ['', '4242']) {
  test(`TC-refined-plan-tasks-01 a reworded 501 the reviewer found the same stays in the plan by the exact record, after the bot got both texts and the reason${host ? ', in a hosted session too' : ''}`, async () => {
    world = await refinedWorld();
    world.context.host = hostOfRun({ AUTOPILOT_HOST: host });
    const atNotice = [];
    const { notify } = world.context.service;
    world.context.service.notify = (...args) => {
      atNotice.push(world.recorded().length);
      return notify(...args);
    };

    assert.deepEqual(await world.refine(), DONE);

    assert.deepEqual(world.sent(), [noticeOf()]);
    assert.deepEqual(atNotice, [0]);
    assert.deepEqual(world.recorded(), [RECORD]);
    assert.deepEqual(await world.task(501), inPlan({ change: 1 }));
    assert.deepEqual(await world.task(502), inPlan());
  });
}

test('TC-refined-plan-tasks-01 with the branch made after the record ready answers merge session', async () => {
  world = await mergeWorld();
  const { root, origin, worktree, github, head } = world;
  const pull = github.pulls[PR];
  delete github.pulls[PR];
  gitIn(worktree, 'checkout', '-q', '--detach');
  gitIn(root, 'branch', '-q', '-D', BRANCH);
  gitIn(root, 'update-ref', '-d', `refs/remotes/origin/${BRANCH}`);
  gitIn(origin, 'update-ref', '-d', `refs/heads/${BRANCH}`);
  github.issues[ISSUE].body = body501(D1R);

  assert.deepEqual(await refineWith((...args) => world.call('plan', ...args)), DONE);
  gitIn(worktree, 'checkout', '-q', '-b', BRANCH);
  gitIn(worktree, 'push', '-q', '-u', 'origin', BRANCH);
  github.pulls[PR] = pull;

  assert.deepEqual(await world.ready(), { ok: true, merge: 'session', head });
  assert.equal((await world.merge()).merged, true);
});

test('a second rewording judged against the agreed text is change 2, and the first text no longer counts', async () => {
  world = await refinedWorld();
  assert.deepEqual(await world.refine(), DONE);
  const later = `${D1R}\n- [ ] AC3: the refusal has exit code 1.`;
  world.setBody(501, body501(later));

  const answer = await world.refine({ judged: judgedFile({ to: sha256(later) }), russian: russianFile({ to: sha256(later) }) });

  assert.deepEqual(answer, { ...DONE, change: 2 });
  assert.equal(world.recorded()[1], RECORD.replace('change 1', 'change 2').replace(sha256(D1R), sha256(later)));
  assert.deepEqual(world.sent()[1], noticeOf(2));
  assert.deepEqual(await world.task(), inPlan({ change: 2 }));
  world.setBody(501, body501(D1R));
  assert.equal((await world.task()).reason, 'criteriaChanged');
});

test('a task refined and begun needs no new judgement when another task is refined later', async () => {
  world = await refinedWorld();
  assert.equal((await world.refine()).ok, true);
  world.github.pulls[7] = { branch: 'core/x-one' };
  const now = '- [ ] AC1: the page x.md names the first part.';
  world.setBody(502, world.github.issues[502].body.replace(D2, now));

  const answer = await world.refine({
    judged: fileOf({ tasks: { 502: { ...JUDGED, was: D2, to: sha256(now) } } }),
    russian: fileOf({ title: T, tasks: { 502: { ...RUSSIAN, agreed: sha256(D2), to: sha256(now) } } }),
  });

  assert.deepEqual(answer, { ...DONE, change: 2, reworded: [502] });
  assert.deepEqual([await world.task(501), await world.task(502)], [inPlan({ change: 1 }), inPlan({ change: 2 })]);
});

test('a text past the limit of one notice goes in parts that joined are the whole text, before the one comment', async () => {
  world = await refinedWorld();
  const long = `${NOW}\n${NOW.repeat(90)}`;

  assert.equal((await world.refine({ russian: russianFile({ doneWhen: long }) })).ok, true);

  const parts = world.sent();
  assert.ok(parts.length > 1);
  const whole = noticeOf(1, { doneWhen: long });
  const bodyOf = (notice) => notice.slice(notice.indexOf('\n\n') + 2);
  assert.equal(parts.map(bodyOf).join(''), bodyOf(whole));
  assert.equal(world.github.restCalls.filter(({ line }) => line === COMMENT).length, 2);
});

test('the refusal over a missing file names the hashes both files need', async () => {
  world = await refinedWorld();

  const unjudged = await world.refine({ judged: null, russian: null });
  const untold = await world.refine({ russian: null });

  assert.deepEqual([unjudged.source, untold.source], [SOURCE, SOURCE]);
  assert.equal(SOURCE.tasks[501].agreed, sha256(D1));
  assert.match(untold.reason, /Missing: title, tasks\.501\.agreed, tasks\.501\.to, tasks\.501\.title, tasks\.501\.was, tasks\.501\.doneWhen, tasks\.501\.why\.$/);
});
