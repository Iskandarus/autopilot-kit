// The GitHub side of a task: its issue, the comments and labels on it, and the pull request that closes it.

import { createHash } from 'node:crypto';
import { isNotFound, issuePath, restPages, restRead, restSend, restWrite } from '../gh-rest/rest.mjs';
import { config } from '../config/active.mjs';
import { authorOf } from '../issues/authors.mjs';
import { gh } from '../shell.mjs';
import { graphql } from './fields/graphql.mjs';
import { recordedIn } from './waits/recorded.mjs';

export const HOLD_LABEL = 'on-hold';
export const REOPENED_LABEL = 'reopened';

/** The issue as `{url, title, open, labels, body, author, association, parts}` from one REST read; `parts` is `{total, completed}` of its sub-issues. */
export function issueRead(root, number) {
  const data = restRead(root, issuePath(number));
  return { url: data.html_url, title: data.title, open: data.state === 'open', labels: (data.labels ?? []).map((label) => label.name), body: data.body ?? '', ...authorOf(data), parts: { total: data.sub_issues_summary?.total ?? 0, completed: data.sub_issues_summary?.completed ?? 0 } };
}

/** True when the number is a pull request, which GitHub lists among the issues. */
export const isPullRequest = (root, number) => Boolean(restRead(root, issuePath(number)).pull_request);

export function issueView(root, number) {
  const { url, title } = issueRead(root, number);
  return { url, title };
}

export const issueBody = (root, number) => issueRead(root, number).body;

export function issueState(root, number) {
  const { open, labels } = issueRead(root, number);
  return { open, labels };
}

export function comment(root, number, text) {
  restWrite(root, 'POST', issuePath(number, '/comments'), { body: text });
}

/** Posts the comment unless the issue already carries one with the same hidden `mark` that `counts`, so a retry never repeats it. */
export function commentOnce(root, number, text, mark, counts = () => true) {
  const marker = `<!-- autopilot ${mark} -->`;
  const comments = restPages(root, issuePath(number, '/comments'));
  if (comments.some((existing) => (existing.body ?? '').includes(marker) && counts(existing))) return false;
  comment(root, number, `${text}\n\n${marker}`);
  return true;
}

/** Closes the issue as completed; throws when GitHub refuses. */
export const closeIssue = (root, number) => restWrite(root, 'PATCH', issuePath(number), { state: 'closed', state_reason: 'completed' });

/** Opens the closed issue again; throws when GitHub refuses. */
export const reopenIssue = (root, number) => restWrite(root, 'PATCH', issuePath(number), { state: 'open', state_reason: 'reopened' });

export const questionHash = (question) => createHash('sha256').update(question).digest('hex').slice(0, 12);

export const questionMark = (question) => `question ${questionHash(question)}`;

export function addLabel(root, number, label) {
  if (label === REOPENED_LABEL) {
    restSend(root, 'POST', 'repos/{owner}/{repo}/labels', { name: REOPENED_LABEL, color: 'D93F0B', description: 'Sent back to its author' });
  }
  return restSend(root, 'POST', issuePath(number, '/labels'), { labels: [label] }).ok;
}

export function removeLabel(root, number, label) {
  const result = restSend(root, 'DELETE', issuePath(number, `/labels/${encodeURIComponent(label)}`));
  return result.ok || isNotFound(result);
}

const CLOSING_READ = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){headRefName closingIssuesReferences(first:10){nodes{number repository{nameWithOwner}}}}}}';

/** The branch of the pull request and the issues of this repository it closes, from one small GraphQL query, since REST lists no closing issues. */
export function closingPullRequest(root, pr) {
  const [owner, name] = config().repository.split('/');
  const pull = graphql(root, CLOSING_READ, { owner, name, number: Number(pr) }).data?.repository?.pullRequest;
  if (!pull) throw new Error(`GitHub has no pull request ${pr} in ${config().repository}`);
  const own = pull.closingIssuesReferences.nodes.filter((issue) => issue.repository.nameWithOwner.toLowerCase() === config().repository.toLowerCase());
  return { branch: pull.headRefName, issues: own.map((issue) => issue.number) };
}

const CLOSER_READ = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){timelineItems(itemTypes:[CLOSED_EVENT],last:1){nodes{... on ClosedEvent{closer{__typename ... on PullRequest{number}}}}}}}}';

/** The pull request that closed the issue last, or null when a person or a commit did, from one small GraphQL query, since REST does not name it. */
export function closingPullOf(root, number) {
  const [owner, name] = config().repository.split('/');
  const issue = graphql(root, CLOSER_READ, { owner, name, number: Number(number) }).data?.repository?.issue;
  if (!issue) throw new Error(`GitHub has no issue ${number} in ${config().repository}`);
  const closer = issue.timelineItems.nodes.at(-1)?.closer;
  return closer?.__typename === 'PullRequest' ? closer.number : null;
}

const blockedByPath = (number) => `repos/{owner}/{repo}/issues/${number}/dependencies/blocked_by`;

/** The first page of the recorded blockers of the issue, as `recordedIn` answers them; throws when one cannot be read. */
export const blockersOf = (root, issue) => recordedIn(JSON.parse(gh(['api', blockedByPath(issue)], root)));

export function setDependency(root, issue, blocker) {
  if (blockersOf(root, issue).own.some(({ number }) => number === Number(blocker))) return { ok: true, issue: Number(issue), blockedBy: Number(blocker), already: true };
  const id = gh(['api', `repos/{owner}/{repo}/issues/${blocker}`, '--jq', '.id'], root);
  gh(['api', '--method', 'POST', blockedByPath(issue), '-F', `issue_id=${id}`], root);
  return { ok: true, issue: Number(issue), blockedBy: Number(blocker), already: false };
}
