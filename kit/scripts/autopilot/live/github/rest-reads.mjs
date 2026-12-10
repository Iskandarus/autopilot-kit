// The kit's REST reads of issues and comments against what gh issue view gives for the same issues over GraphQL.
// Needs a signed-in gh with read access to the configured repository and the network; it writes nothing and spends about 6 REST calls and 3 GraphQL points. Run by name from the repository root:
//   node kit/scripts/autopilot/live/github/rest-reads.mjs [issue]
// The exit code is 0 only when every read matches.

import assert from 'node:assert/strict';
import { openProject } from '../../config/active.mjs';
import { issuePath, restRead, restPages } from '../../gh-rest/rest.mjs';
import { issueRead } from '../../parallel/issues.mjs';
import { gh } from '../../shell.mjs';

const root = process.cwd();
const ISSUE = Number(process.argv[2] ?? 143);

openProject(root);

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

const checks = [];
let failed = false;

function check(name, action) {
  try {
    checks.push(`ok ${name}: ${action()}`);
  } catch (error) {
    failed = true;
    checks.push(`FAILED ${name}: ${error.message.split('\n').slice(0, 12).join('\n')}`);
  }
}

let closed = null;
check(`issue ${ISSUE}`, () => {
  assert.deepEqual(issueRead(root, ISSUE), graphqlIssue(ISSUE));
  return 'the same url, title, state, labels and body';
});
check('the first closed issue', () => {
  closed = firstClosedIssue();
  assert.deepEqual(issueRead(root, closed), graphqlIssue(closed));
  return `issue ${closed}, the same url, title, state, labels and body`;
});
check(`the comments of issue ${ISSUE}`, () => `${compareComments(ISSUE)} comments, the same bodies in the same order, node_id equal to the GraphQL id`);

for (const line of checks) console.log(line);
process.exitCode = failed ? 1 : 0;
