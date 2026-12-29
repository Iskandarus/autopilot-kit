import { CASES, DOC, ISSUE, PR, assertCardAndRefusal, docChange, mergeWorld } from './support.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { config, useConfig } from '../../../../config/active.mjs';
import { updateState } from '../../../../service/state.mjs';
import { keepQuestion } from '../../../../service/state/questions.mjs';

let world = null;

afterEach(async () => {
  await world?.close();
  world = null;
});

const OTHER_PATCH = '0'.repeat(40);

const EXAMPLES = [
  { name: 'CLAUDE.md changed', options: { files: { [DOC]: docChange(), 'CLAUDE.md': '# Rules of the work' } }, code: 'ownerPath', key: 'sessionMergeOwnerPath', values: { path: 'CLAUDE.md' } },
  { name: 'docs/x.md changed on a core/ branch', options: { files: { [DOC]: docChange(), 'docs/x.md': '# X of the docs' } }, code: 'outsideRole', key: 'sessionMergeOutsideRole', values: { path: 'docs/x.md', role: 'core' } },
  { name: '61 changed lines', options: { files: { [DOC]: docChange(53) } }, code: 'tooLarge', key: 'sessionMergeTooLarge', values: { code: 61, limit: 60, other: 0 }, reason: 'the change has 61 changed lines of code, over the limit of 60, and 0 lines of tests, documents and generated files, which do not count' },
  {
    name: 'a question of 501 open',
    change: (world) => updateState(world.context.stateDir, (data) => keepQuestion(data, { issue: ISSUE, title: 'X one', question: 'Which way?', options: ['A', 'B'], at: new Date().toISOString() })),
    code: 'openQuestion',
    key: 'sessionMergeOpenQuestion',
  },
  {
    name: '3 rounds',
    change: async (world) => {
      for (const kind of ['review', 'fixer', 'review']) assert.equal((await world.call('round', ISSUE, kind)).ok, true);
    },
    code: 'rounds',
    key: 'sessionMergeRounds',
    values: { rounds: 3 },
  },
  { name: 'no verdict', options: { reviewed: false }, code: 'notReviewed', key: 'sessionMergeNotReviewed', reason: 'no review verdict on the pull request: review it' },
  {
    name: 'a pass on another patch',
    options: { reviewed: false },
    change: (world) => world.github.comments.push({ issue: PR, body: `Review verdict: pass\nHead: ${'1'.repeat(40)}\nPatch: ${OTHER_PATCH}\nBy: reviewer` }),
    code: 'notReviewed',
    key: 'sessionMergeNotReviewed',
    reason: 'the change differs from the reviewed one: review it again',
  },
  { name: 'TC-x-one-02 in the tests of the base but gone at the head', options: { files: { [DOC]: docChange(), [CASES]: null } }, code: 'caseRemoved', key: 'sessionMergeCaseRemoved', values: { ids: 'TC-x-one-02' } },
  {
    name: 'TC-x-one-02 gone at the head while the working copy names other test folders than origin/main',
    options: { files: { [DOC]: docChange(), [CASES]: null } },
    change: () => useConfig({ ...config(), testCases: { ...config().testCases, folders: ['kit/docs/'] } }),
    code: 'caseRemoved',
    key: 'sessionMergeCaseRemoved',
    values: { ids: 'TC-x-one-02' },
  },
];

for (const { name, options = {}, change = () => {}, code, key, values, reason } of EXAMPLES) {
  test(`TC-merge-agreed-plan-02 with ${name} ready posts the card with the reason line and merge refuses with ${code}`, async () => {
    world = await mergeWorld(options);
    await change(world);

    const refused = await assertCardAndRefusal(world, { code, key, values });

    if (reason) assert.equal(refused, reason);
  });
}
