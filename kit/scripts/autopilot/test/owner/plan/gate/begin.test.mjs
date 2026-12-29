import { BRANCH, ISSUE, ON, commitAll, gitIn } from '../../merge/step/support.mjs';
import { D1, PARENT, PLAN_PARTS, parentBody, planText, taskBody } from '../support.mjs';
import { COMMENTS_READ, LOCAL, NOTHING, ON_ORIGIN, todoWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const BEGUN = { worktrees: 1, branches: [LOCAL], card: 'In progress', begun: 1 };
const NO_PLAN = { ok: false, unplanned: { code: 'noPlan' }, reason: 'Issue 501 is in no plan the owner agreed, so it was not begun and nothing changed. Put it under a parent with a Plan section and send that with plan <parent> --propose: it begins once the owner agrees.' };
const inVersion1 = (code, reason) => ({ ok: false, unplanned: { code, plan: PARENT, version: 1 }, reason });
const body501 = ({ slug = 'x-one', doneWhen = D1 } = {}) => taskBody({ role: 'core', slug, doneWhen });

test('TC-begin-needs-plan-01 a task of the newest agreed version begins as before', async () => {
  world = await todoWorld();

  const answer = await world.begin();

  assert.equal(answer.ok, true, answer.reason);
  assert.ok(existsSync(answer.path));
  assert.equal('unplanned' in answer, false);
  assert.deepEqual(world.made(), BEGUN);
});

const OUTSIDE = [
  { name: 'with no record on 500', options: { agreed: false }, answer: NO_PLAN },
  { name: 'with no parent', change: ({ github }) => { delete github.parents[ISSUE]; }, answer: NO_PLAN },
  {
    name: 'linked after version 1',
    options: { parents: { 502: PARENT } },
    change: ({ github }) => { github.parents[ISSUE] = PARENT; },
    answer: inVersion1('notInPlan', 'Issue 501 is not in version 1 of plan 500, the newest the owner agreed, so it was not begun and nothing changed. Send plan 500 --propose again, or put the issue into another plan.'),
  },
  {
    name: 'under a parent whose Plan was edited',
    change: ({ setBody }) => setBody(PARENT, parentBody(planText({ ...PLAN_PARTS, Limits: '- No limit.' }))),
    answer: inVersion1('planChanged', 'The Plan of issue 500 changed after version 1 was agreed, so issue 501 was not begun and nothing changed. Put the agreed text back, or send plan 500 --propose again.'),
  },
  {
    name: 'whose Done when was edited',
    change: ({ setBody }) => setBody(ISSUE, body501({ doneWhen: `${D1}\n- [ ] AC3: the first part is fast.` })),
    answer: inVersion1('criteriaChanged', 'The Done when of issue 501 changed after version 1 of plan 500 was agreed, so it was not begun and nothing changed. Record a more exact wording with plan 500 --refined, put the agreed text back, or send plan 500 --propose again.'),
  },
  {
    name: 'whose Slug was edited',
    change: ({ setBody }) => setBody(ISSUE, body501({ slug: 'x-two' })),
    answer: inVersion1('taskChanged', 'The Role, Slug or Owner paths line of issue 501 changed after version 1 of plan 500 was agreed, so it was not begun and nothing changed. Put the agreed line back, or send plan 500 --propose again.'),
  },
];

for (const { name, options, change = () => {}, answer } of OUTSIDE) {
  test(`TC-begin-needs-plan-02 a task ${name} is refused with ${answer.unplanned.code} and nothing is made`, async () => {
    world = await todoWorld(options);
    change(world);

    assert.deepEqual(await world.begin(), answer);

    assert.deepEqual(world.made(), NOTHING);
  });
}

const BEGUN_BEFORE = [
  { name: 'whose branch stands locally', options: { standing: [LOCAL] } },
  { name: 'whose branch stands only on origin, with an open pull request', options: { standing: [ON_ORIGIN] } },
  { name: 'with the label reopened and no branch', change: ({ github }) => { github.issues[ISSUE].labels = ['reopened']; } },
];

for (const { name, options, change = () => {} } of BEGUN_BEFORE) {
  test(`TC-begin-needs-plan-03 a task in no plan ${name} goes on`, async () => {
    world = await todoWorld({ agreed: false, ...options });
    change(world);

    const answer = await world.begin();

    assert.equal(answer.ok, true, answer.reason);
    assert.deepEqual(world.made(), BEGUN);
  });
}

function turnOnInWorkingFile({ root }) {
  const file = join(root, 'autopilot.config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), autoMerge: ON }, null, 2));
  useConfig({ ...config(), autoMerge: { ...config().autoMerge, ...ON } });
}

function breakMergedConfig({ root }) {
  commitAll(root, { 'autopilot.config.json': '{' }, 'Break the configuration');
  gitIn(root, 'push', '-q', 'origin', 'main');
}

const NOT_ON = [
  { name: 'no autoMerge section', autoMerge: null },
  { name: 'enabled false', autoMerge: { ...ON, enabled: false } },
  { name: 'enabled true only in the working file of the main folder', autoMerge: null, change: turnOnInWorkingFile },
  { name: 'a configuration on origin/main that is no JSON', autoMerge: ON, change: breakMergedConfig },
];

for (const { name, autoMerge, change = () => {} } of NOT_ON) {
  test(`TC-begin-needs-plan-04 with ${name} a task in no plan begins and nothing is read about a plan`, async () => {
    world = await todoWorld({ autoMerge, agreed: false });
    change(world);

    const answer = await world.begin();

    assert.equal(answer.ok, true, answer.reason);
    assert.deepEqual(world.planReads, []);
    assert.deepEqual(world.made(), BEGUN);
  });
}

test('TC-begin-needs-plan-05 begin --here in the main folder begins a task in no plan and reads nothing about a plan', async () => {
  world = await todoWorld({ agreed: false });

  const answer = await world.begin(BRANCH, '--here');

  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.here, true);
  assert.deepEqual(world.planReads, []);
});

const REFUSED_READS = [
  { name: 'the comments of 500', refusal: /Forbidden/, refuse: ({ github }) => { github.restFailures[COMMENTS_READ] = Array(10).fill('gh: Forbidden (HTTP 403)'); } },
  { name: 'the parent of 501', refusal: /rate limit/i, refuse: ({ github }) => { github.limitOut = true; } },
];

for (const { name, refusal, refuse } of REFUSED_READS) {
  test(`TC-begin-needs-plan-06 when GitHub refuses ${name} begin answers retry and nothing is made`, async () => {
    world = await todoWorld();
    refuse(world);

    const answer = await world.begin();

    assert.deepEqual({ ...answer, reason: null }, { ok: false, retry: true, reason: null });
    assert.match(answer.reason, /^Whether issue 501 is in a plan the owner agreed could not be read, so it was not begun and nothing changed: .+\. Call begin again\.$/);
    assert.match(answer.reason, refusal);
    world.github.limitOut = false;
    assert.deepEqual(world.made(), NOTHING);
  });
}

test('when git cannot list the branches of a task in no plan begin answers retry and nothing is made', async () => {
  world = await todoWorld({ agreed: false, branchesUnread: true });

  assert.deepEqual(await world.begin(), {
    ok: false,
    retry: true,
    reason: 'Whether issue 501 is in a plan the owner agreed could not be read, so it was not begun and nothing changed: the branches named core/x-one cannot be read: fatal: not a git repository. Call begin again.',
  });

  assert.deepEqual(world.made(), NOTHING);
});

test('a refusal of GitHub that ends with a full stop is followed by one full stop', async () => {
  world = await todoWorld();
  world.github.restFailures[COMMENTS_READ] = Array(10).fill('gh: Must have admin rights to Repository.');

  const answer = await world.begin();

  assert.equal(answer.retry, true);
  assert.match(answer.reason, /: gh: Must have admin rights to Repository\. Call begin again\.$/);
});

test('a held author is named before the plan is read', async () => {
  world = await todoWorld({ agreed: false });
  Object.assign(world.github.issues[ISSUE], { author: 'outsider', association: 'NONE' });

  const answer = await world.begin();

  assert.equal(answer.held, true);
  assert.equal('unplanned' in answer, false);
  assert.deepEqual(world.planReads.filter((line) => line !== 'gh api user'), []);
  assert.deepEqual(world.made(), NOTHING);
});

test('the plan is judged before the places are counted', async () => {
  world = await todoWorld({ agreed: false });
  world.service.state.requests.length = 0;

  assert.deepEqual(await world.begin(), NO_PLAN);

  assert.deepEqual(world.service.state.requests, []);
});

for (const branch of ['core', `${BRANCH}~0`, 'core/*']) {
  test(`${branch} names no branch of begun work while ${BRANCH} stands`, async () => {
    world = await todoWorld({ agreed: false, standing: [LOCAL, ON_ORIGIN] });

    assert.deepEqual(await world.begin(branch), NO_PLAN);
  });
}
