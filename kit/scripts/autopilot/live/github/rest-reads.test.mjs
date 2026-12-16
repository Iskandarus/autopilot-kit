// The kit's REST reads of issues, comments and pull requests against what gh issue view and gh pr view give over GraphQL: the cases TC-rest-issue-calls-06 and TC-rest-pull-reads-06.
// Needs a signed-in gh with read access to the configured repository and the network; it writes nothing, and each case spends about 6 REST calls and 3 GraphQL points. Run by name from the repository root:
//   AUTOPILOT_LIVE_GITHUB=1 node --test kit/scripts/autopilot/live/github/rest-reads.test.mjs
// Without AUTOPILOT_LIVE_GITHUB the cases skip. AUTOPILOT_LIVE_ISSUE picks the open issue to compare (default 143), AUTOPILOT_LIVE_PULL the merged pull request (default 147).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config, openProject } from '../../config/active.mjs';
import { branchPulls, pullPaths, pullRead } from '../../gh-rest/pulls.mjs';
import { PER_PAGE, issuePath, restRead, restPages } from '../../gh-rest/rest.mjs';
import { closingPullRequest, issueRead } from '../../parallel/issues.mjs';
import { gh } from '../../shell.mjs';

const SKIP = process.env.AUTOPILOT_LIVE_GITHUB ? false : 'set AUTOPILOT_LIVE_GITHUB=1 to read the real repository';
const root = process.cwd();
const ISSUE = Number(process.env.AUTOPILOT_LIVE_ISSUE ?? 143);
const PULL = Number(process.env.AUTOPILOT_LIVE_PULL ?? 147);

const viewed = (number, fields) => JSON.parse(gh(['issue', 'view', String(number), '--json', fields], root));

function graphqlIssue(number) {
  const data = viewed(number, 'url,title,state,labels,body,author');
  return { url: data.url, title: data.title, open: data.state === 'OPEN', labels: data.labels.map((label) => label.name), body: data.body ?? '', author: data.author?.login ?? null };
}

const restIssue = (number) => {
  const read = { ...issueRead(root, number) };
  delete read.parts;
  delete read.association;
  return read;
};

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
  assert.deepEqual(restIssue(ISSUE), graphqlIssue(ISSUE));
  const closed = firstClosedIssue();
  assert.deepEqual(restIssue(closed), graphqlIssue(closed));
  assert.ok(compareComments(ISSUE) > 0);
});

const pullState = ({ open, merged }) => (merged ? 'MERGED' : open ? 'OPEN' : 'CLOSED');

function restPull(number) {
  const pull = pullRead(root, number);
  return { state: pullState(pull), headRefName: pull.branch, headRefOid: pull.head, paths: pullPaths(root, number), body: pull.body, url: pull.url };
}

test('TC-rest-pull-reads-06 the REST reads of a merged pull request, its branch list and its closing issues equal what gh pr view gives', { skip: SKIP }, (t) => {
  openProject(root);
  const viewedPull = JSON.parse(gh(['pr', 'view', String(PULL), '--json', 'state,headRefName,headRefOid,files,body,url,closingIssuesReferences'], root));
  const graphql = { state: viewedPull.state, headRefName: viewedPull.headRefName, headRefOid: viewedPull.headRefOid, paths: viewedPull.files.map((file) => file.path), body: viewedPull.body ?? '', url: viewedPull.url };

  const rest = restPull(PULL);
  assert.equal(rest.state, 'MERGED');
  assert.deepEqual(rest, graphql);
  assert.ok(branchPulls(root, rest.headRefName).some((pull) => pull.number === PULL), `the list with the owner's head finds ${PULL}`);
  const unqualified = restRead(root, 'repos/{owner}/{repo}/pulls', { head: rest.headRefName, state: 'all', per_page: PER_PAGE });
  t.diagnostic(`without the owner GitHub answered ${unqualified.length} pull requests, ${unqualified.filter((pull) => pull.head.ref === rest.headRefName).length} of them of ${rest.headRefName}`);
  assert.ok(Array.isArray(unqualified));
  const ownClosing = viewedPull.closingIssuesReferences.filter((issue) => `${issue.repository.owner.login}/${issue.repository.name}`.toLowerCase() === config().repository.toLowerCase());
  assert.deepEqual(closingPullRequest(root, PULL), { branch: viewedPull.headRefName, issues: ownClosing.map((issue) => issue.number) });
});
