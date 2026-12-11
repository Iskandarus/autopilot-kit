// The kit's REST reads of issues and comments against what gh issue view gives for the same issues over GraphQL: the case TC-rest-issue-calls-06.
// Needs a signed-in gh with read access to the configured repository and the network; it writes nothing and spends about 6 REST calls and 3 GraphQL points. Run by name from the repository root:
//   AUTOPILOT_LIVE_GITHUB=1 node --test kit/scripts/autopilot/live/github/rest-reads.test.mjs
// Without AUTOPILOT_LIVE_GITHUB the case skips. AUTOPILOT_LIVE_ISSUE picks the open issue to compare (default 143).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openProject } from '../../config/active.mjs';
import { issuePath, restRead, restPages } from '../../gh-rest/rest.mjs';
import { issueRead } from '../../parallel/issues.mjs';
import { gh } from '../../shell.mjs';

const SKIP = process.env.AUTOPILOT_LIVE_GITHUB ? false : 'set AUTOPILOT_LIVE_GITHUB=1 to read the real repository';
const root = process.cwd();
const ISSUE = Number(process.env.AUTOPILOT_LIVE_ISSUE ?? 143);

const viewed = (number, fields) => JSON.parse(gh(['issue', 'view', String(number), '--json', fields], root));

function graphqlIssue(number) {
  const data = viewed(number, 'url,title,state,labels,body');
  return { url: data.url, title: data.title, open: data.state === 'OPEN', labels: data.labels.map((label) => label.name), body: data.body ?? '' };
}

function firstClosedIssue() {
  const listed = restRead(root, 'repos/{owner}/{repo}/issues', { state: 'closed', per_page: 30 });
  const found = listed.find((item) => !item.pull_request);
  if (!found) throw new Error('no closed issue among the 30 last closed items');
  return found.number;
}

function compareComments(number) {
  const rest = restPages(root, issuePath(number, '/comments')).map((item) => ({ id: item.node_id, body: item.body }));
  const graphql = viewed(number, 'comments').comments.map((item) => ({ id: item.id, body: item.body }));
  assert.ok(rest.length > 0, `issue ${number} has no comments to compare`);
  assert.deepEqual(rest, graphql);
  return rest.length;
}

test('TC-rest-issue-calls-06 the REST reads of an open issue, a closed issue and the comments equal what gh issue view gives', { skip: SKIP }, () => {
  openProject(root);
  assert.deepEqual(issueRead(root, ISSUE), graphqlIssue(ISSUE));
  const closed = firstClosedIssue();
  assert.deepEqual(issueRead(root, closed), graphqlIssue(closed));
  assert.ok(compareComments(ISSUE) > 0);
});
