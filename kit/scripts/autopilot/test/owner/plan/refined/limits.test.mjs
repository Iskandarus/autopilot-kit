process.env.TZ = 'Asia/Tashkent';
import { MAY_AGREE, SVC, body501 as withPaths, pathsWorld } from '../paths/support.mjs';
import { D1, PLAN_PARTS, PARENT, parentBody, planText, sha256 } from '../support.mjs';
import { D1R, assertNothingRecorded, body501, judgedFile, outside, refineWith, refinedWorld, russianFile } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

let world = null;

afterEach(async () => {
  await (world?.close ?? world?.service.close)?.();
  world = null;
});

const [ONE] = D1R.split('\n');
const only = (doneWhen) => ({ judged: judgedFile({ to: sha256(doneWhen) }), russian: russianFile({ to: sha256(doneWhen) }) });

const EXAMPLES = [
  { name: 'the Plan of 500 was edited', change: () => world.setBody(PARENT, parentBody(planText({ ...PLAN_PARTS, Limits: '- None.' }))), reason: /The Plan of issue 500 changed/, standing: outside('planChanged') },
  { name: 'the Slug of 501 changed', change: () => world.setBody(501, body501(D1R, { slug: 'x-two' })), reason: /The Role, Slug or Owner paths line of issue 501 changed/ },
  { name: 'an Owner paths line was added to 501', change: () => world.setBody(501, body501(D1R, { ownerPaths: 'kit/docs/' })), reason: /The Role, Slug or Owner paths line of issue 501 changed/ },
  { name: '501 has one criterion fewer', change: () => world.setBody(501, body501(ONE)), files: () => only(ONE), reason: /Issue 501 has 1 criteria where the owner agreed 2/ },
  { name: 'the branch core/x-one exists here', change: () => world.realBranch('refs/heads/core/x-one'), reason: /The work on issue 501 has begun \(the branch core\/x-one exists\)/ },
  { name: 'the branch core/x-one exists on origin alone', change: () => world.realBranch('refs/remotes/origin/core/x-one'), reason: /The work on issue 501 has begun \(the branch core\/x-one exists\)/ },
];

for (const { name, change, files = () => ({}), reason, standing } of EXAMPLES) {
  test(`TC-refined-plan-tasks-03 a judged rewording of 501 is not recorded when ${name}`, async () => {
    world = await refinedWorld();
    change();

    await assertNothingRecorded(world, await world.refine(files()), reason, standing);
  });
}

const FENCED = `${ONE}\n\`\`\`text\n- [ ] AC2: the first part refuses a bad input.\n\`\`\``;

const MORE = [
  { name: 'a criterion was moved into a fenced block', change: () => world.setBody(501, body501(FENCED)), files: () => only(FENCED), reason: /1 criteria where the owner agreed 2/ },
  { name: 'a merged pull request came from its branch', change: () => { world.github.pulls[7] = { branch: 'core/x-one', state: 'MERGED' }; }, reason: /has begun \(pull request .7 comes from core\/x-one\)/ },
  { name: 'its branch was pushed from another computer and nothing here has it', change: () => world.pushedElsewhere('core/x-one'), reason: /has begun \(the branch core\/x-one exists on the remote\)/ },
  { name: 'the remote refuses to list its branch', change: () => { world.github.lsRemote = { status: 128 }; }, reason: /cannot be told, as the branch core\/x-one on the remote cannot be read/ },
  { name: 'the remote does not answer in time', change: () => { world.github.lsRemote = { timedOut: true }; }, reason: /cannot be told, as the branch core\/x-one on the remote cannot be read/ },
  { name: 'the branches cannot be read', change: () => world.github.failing.add('git for-each-ref'), reason: /cannot be told, as the branches named core\/x-one cannot be read/ },
  { name: 'the pull requests cannot be read', change: () => world.github.failing.add('gh api --method GET repos/{owner}/{repo}/pulls'), reason: /cannot be told, as the pull requests of core\/x-one cannot be read/ },
  { name: 'the role of 501 changed though its Done when is the agreed one', change: () => world.setBody(501, body501(D1, { role: 'docs' })), reason: /The Role, Slug or Owner paths line/, standing: outside('taskChanged') },
];

for (const { name, change, files = () => ({}), reason, standing } of MORE) {
  test(`a judged rewording of 501 is not recorded when ${name}`, async () => {
    world = await refinedWorld();
    change();

    await assertNothingRecorded(world, await world.refine(files()), reason, standing);
  });
}

test('the remote is asked for the branch with no prompt and a time limit', async () => {
  world = await refinedWorld();
  world.github.lsRemote = { stdout: '' };

  assert.equal((await world.refine()).ok, true);

  assert.deepEqual(world.github.lsRemoteCalls, [{ env: { GIT_TERMINAL_PROMPT: '0' }, timeoutMs: 30_000 }]);
  assert.ok(world.github.commands.includes('git ls-remote origin refs/heads/core/x-one'));
});

test('a plan nobody agreed and a plan that reads as agreed have nothing to refine', async () => {
  world = await refinedWorld({ doneWhen: D1 });
  assert.match((await world.refine()).reason, /there is nothing to record/);
  world.github.comments.splice(0);
  assert.match((await world.refine()).reason, /Issue 500 has no agreed plan to refine/);
});

test('a closed task that reads otherwise stays out of the plan and holds nobody up', async () => {
  world = await refinedWorld();
  world.github.issues[501].state = 'CLOSED';

  assert.match((await world.refine()).reason, /there is nothing to record/);
  assert.deepEqual(await world.task(), outside('criteriaChanged'));
});

test('a refined task keeps the paths of its agreement and no other, and a security path counts as the version that holds it showed it', async () => {
  const line = `kit/.claude/skills/, ${SVC}`;
  world = await pathsWorld({ setting: MAY_AGREE, line, branch: 'core/another' });
  world.setBody(501, withPaths(line).replace(D1, D1R));

  assert.equal((await refineWith(world.plan)).ok, true);

  const answer = await world.plan('--task', 501);
  assert.deepEqual([answer.change, answer.ownerPaths, answer.securityPaths], [1, ['kit/.claude/skills/', SVC], [SVC]]);
  world.setBody(501, withPaths(`${line}, kit/.github/`).replace(D1, D1R));
  assert.equal((await world.plan('--task', 501)).reason, 'taskChanged');
});
