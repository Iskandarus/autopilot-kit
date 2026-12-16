import { mainFolder } from '../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steps } from '../../skill.mjs';
import { fakeGitHub } from '../support/fake-github.mjs';

const ISSUE = 7012;
const pageRead = (number, page) => `gh api --method GET repos/{owner}/{repo}/issues/${number}/comments -F per_page=100 -F page=${page}`;

function arrange(issues, comments = []) {
  const github = fakeGitHub({ issues });
  for (const [index, body] of comments.entries()) github.comments.push({ issue: ISSUE, id: index + 1, body, text: body });
  return { github, context: mainFolder() };
}

const withoutIds = (comments) => comments.map(({ body }) => ({ body }));

test('TC-issue-rest-steps-01 issue answers the title, state, labels, body and comments in one read of each', async () => {
  const { github, context } = arrange({ [ISSUE]: { state: 'OPEN', title: 'Pause an upload', labels: ['reopened', 'on-hold'], body: 'Goal: pause' } }, ['first', 'second']);

  const result = await steps.issue(context, [String(ISSUE)]);

  assert.deepEqual({ ...result, comments: withoutIds(result.comments) }, {
    ok: true, number: ISSUE, title: 'Pause an upload', state: 'open', labels: ['reopened', 'on-hold'], author: 'the-owner', association: 'OWNER', trusted: true, body: 'Goal: pause', comments: [{ body: 'first' }, { body: 'second' }], heldComments: [],
  });
  assert.deepEqual(github.commands, [`gh api repos/{owner}/{repo}/issues/${ISSUE}`, pageRead(ISSUE, 1)]);
  assert.equal(github.commands.some((line) => line.startsWith('gh issue')), false);
});

test('TC-issue-rest-steps-02 issue of a closed issue with no body and 130 comments reads two pages with -F fields', async () => {
  const bodies = Array.from({ length: 130 }, (_, index) => `note ${index + 1}`);
  const { github, context } = arrange({ [ISSUE]: { state: 'CLOSED', title: 'Done', labels: [], body: null } }, bodies);

  const result = await steps.issue(context, [String(ISSUE)]);

  assert.equal(result.state, 'closed');
  assert.equal(result.body, '');
  assert.deepEqual(withoutIds(result.comments).map(({ body }) => body), bodies);
  assert.deepEqual(github.commands.filter((line) => line.includes('/comments')), [pageRead(ISSUE, 1), pageRead(ISSUE, 2)]);
  assert.equal(github.commands.some((line) => line.includes('?page=')), false);
});

for (const argument of [[], ['abc'], ['0'], [String(ISSUE), 'extra']]) {
  test(`TC-issue-rest-steps-03 issue ${JSON.stringify(argument)} answers the usage and makes no REST call`, async () => {
    const { github, context } = arrange({});

    const result = await steps.issue(context, argument);

    assert.equal(result.ok, false);
    assert.match(result.reason, /issue <issue>/);
    assert.deepEqual(github.restCalls, []);
  });
}

test('TC-issue-rest-steps-03 issue of an issue that does not exist answers ok false with HTTP 404', async () => {
  const { github, context } = arrange({});
  github.restFailures['gh api repos/{owner}/{repo}/issues/9999'] = ['gh: Not Found (HTTP 404)'];

  const result = await steps.issue(context, ['9999']);

  assert.equal(result.ok, false);
  assert.match(result.reason, /HTTP 404/);
});

test('TC-issue-rest-steps-03 issue refused for the rate limit answers ok false with that text', async () => {
  const { github, context } = arrange({ [ISSUE]: { state: 'OPEN', labels: [] } });
  github.restRefusal = 'gh: API rate limit already exceeded for user ID 1. (HTTP 403)';

  const result = await steps.issue(context, [String(ISSUE)]);

  assert.equal(result.ok, false);
  assert.match(result.reason, /API rate limit already exceeded/);
});
