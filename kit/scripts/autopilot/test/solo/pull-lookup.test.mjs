import '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';
import { answerLiterally } from '../support/rest/literal.mjs';
import { BRANCH, ISSUE, contextOf, serviceWithRow } from './support.mjs';

const LIST = `gh api --method GET repos/{owner}/{repo}/pulls -F head=example-owner:${BRANCH} -F state=all -F per_page=100`;
const OPEN_PR = 7211;
const BRANCH_HEAD = 'b4a7c0de00000000000000000000000000000042';
const MERGED_7210 = { number: 7210, state: 'closed', merged_at: '2026-12-09T10:00:00Z', head: { sha: BRANCH_HEAD } };
const OPEN_7211 = { number: OPEN_PR, state: 'open', merged_at: null, created_at: '2026-12-10T09:00:00Z', head: { sha: BRANCH_HEAD } };
const OLDER_7210 = { ...MERGED_7210, created_at: '2026-12-01T09:00:00Z' };
const NO_PULL = `Not brought back: ${BRANCH} has no pull request, so deleting it could lose its work. Open one, or switch to main by hand.`;
const STILL_OPEN = `Not brought back: pull request #${OPEN_PR} of ${BRANCH} is still open. Wait for the owner's merge.`;
const DENIED = 'gh: Resource not accessible by personal access token (HTTP 403)';
const MOVES_THE_FOLDER = /^git (switch|pull|branch -D)/;

let service;

afterEach(() => service.close());

/** The solo fixture with no main-folder task recorded: the main folder on ops/demo-here, pull request 7210 closing 42 in the fake, and the REST list answering `listed`. */
async function arrange({ listed, restFailures = {} }) {
  service = await serviceWithRow('owner');
  const github = fakeGitHub({
    branch: BRANCH,
    head: BRANCH_HEAD,
    issues: { [ISSUE]: { state: 'CLOSED', labels: [] } },
    board: { [ISSUE]: 'Waiting for owner' },
    pulls: { 7210: { branch: BRANCH, closes: [ISSUE], state: 'MERGED', head: BRANCH_HEAD } },
    restFailures,
  });
  if (listed) answerLiterally({ [LIST]: listed });
  return { github, context: contextOf(service) };
}

test('TC-rest-pull-reads-04 done-here takes the merged pull request the REST list answers and its closing issue 42', async () => {
  const { github, context } = await arrange({ listed: [MERGED_7210] });

  const result = await steps['done-here'](context);

  assert.equal(result.ok, true);
  assert.deepEqual({ pr: result.pr, issue: result.issue, deleted: result.deleted, card: result.card }, { pr: 7210, issue: ISSUE, deleted: true, card: 'moved' });
  assert.ok(github.commands.includes(`git branch -D ${BRANCH}`));
  assert.equal(github.board.get(ISSUE), 'Done');
  assert.equal(github.commands.filter((line) => line === LIST).length, 1);
});

for (const [order, listed] of [['open first', [OPEN_7211, OLDER_7210]], ['merged first', [OLDER_7210, OPEN_7211]]]) {
  test(`TC-rest-pull-reads-04 done-here refuses while the branch has an open pull request beside a merged one (${order})`, async () => {
    const { github, context } = await arrange({ listed });

    const result = await steps['done-here'](context);

    assert.deepEqual(result, { ok: false, reason: STILL_OPEN });
    assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), []);
  });
}

for (const [name, setup] of [['an empty list', { listed: [] }], ['a list refused with a 403 that is not a burst', { restFailures: { [LIST]: [DENIED] } }]]) {
  test(`TC-rest-pull-reads-04 done-here refuses with no pull request for ${name}`, async () => {
    const { github, context } = await arrange(setup);

    const result = await steps['done-here'](context);

    assert.deepEqual(result, { ok: false, reason: NO_PULL });
    assert.deepEqual(github.commands.filter((line) => MOVES_THE_FOLDER.test(line)), []);
  });
}
