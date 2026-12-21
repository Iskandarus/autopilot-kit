import { ISSUE, assertCardAndRefusal, mergeWorld } from './support.mjs';
import { afterEach, test } from 'node:test';
import { D1, PARENT, PLAN_PARTS, parentBody, planText, taskBody } from '../../plan/support.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const EXAMPLES = [
  { name: 'the config on main off', options: { autoMerge: { enabled: false, maxChangedLines: 60 } }, code: 'off', key: 'sessionMergeOff' },
  { name: 'a branch from a fork', options: { pull: { headRepo: 999 } }, code: 'notOwnBranch', key: 'sessionMergeNotOwnBranch' },
  { name: 'a pull request whose base is release/v1', options: { pull: { base: 'release/v1' } }, code: 'notOwnBranch', key: 'sessionMergeNotMain' },
  { name: 'a branch that is not <role>/<slug> of 501', options: { branch: 'core/x-other' }, code: 'notOwnBranch', key: 'sessionMergeNotOwnBranch' },
  { name: '501 in no agreed plan', options: { agreed: false }, code: 'notInPlan', key: 'sessionMergeNotInPlan' },
  {
    name: '501 linked under 500 after the agreement',
    options: { parents: { 502: PARENT } },
    change: (github) => { github.parents[ISSUE] = PARENT; },
    code: 'notInPlan',
    key: 'sessionMergeNotInPlan',
  },
  {
    name: 'the Plan edited',
    change: (github) => { github.issues[PARENT].body = parentBody(planText({ ...PLAN_PARTS, Limits: '- At most sixty changed lines in a task.' })); },
    code: 'planChanged',
    key: 'sessionMergePlanChanged',
  },
  {
    name: 'Done when changed',
    change: (github) => { github.issues[ISSUE].body = taskBody({ role: 'core', slug: 'x-one', doneWhen: `${D1}\n- [ ] AC3: the first part is fast.` }); },
    code: 'criteriaChanged',
    key: 'sessionMergeCriteriaChanged',
  },
  {
    name: 'the Slug line changed to the branch core/x-two',
    options: { branch: 'core/x-two' },
    change: (github) => { github.issues[ISSUE].body = taskBody({ role: 'core', slug: 'x-two', doneWhen: D1 }); },
    code: 'taskChanged',
    key: 'sessionMergeTaskChanged',
  },
];

for (const { name, options = {}, change = () => {}, code, key } of EXAMPLES) {
  test(`TC-merge-agreed-plan-02 with ${name} ready posts the card with the reason line and merge refuses with ${code}`, async () => {
    world = await mergeWorld(options);
    change(world.github);

    await assertCardAndRefusal(world, { code, key });
  });
}
