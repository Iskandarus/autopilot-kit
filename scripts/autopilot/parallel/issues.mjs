// The GitHub side of a task: its issue, the comments and labels on it, and the pull request that closes it.

import { createHash } from 'node:crypto';
import { gh, run } from '../shell.mjs';

export const HOLD_LABEL = 'on-hold';
export const REOPENED_LABEL = 'reopened';

export function issueView(root, number) {
  return JSON.parse(gh(['issue', 'view', String(number), '--json', 'url,title'], root));
}

export function issueBody(root, number) {
  return JSON.parse(gh(['issue', 'view', String(number), '--json', 'body'], root)).body ?? '';
}

export function issueState(root, number) {
  const data = JSON.parse(gh(['issue', 'view', String(number), '--json', 'state,labels'], root));
  return { open: data.state === 'OPEN', labels: data.labels.map((label) => label.name) };
}

export function comment(root, number, text) {
  gh(['issue', 'comment', String(number), '--body-file', '-'], root, text);
}

/** Posts the comment unless the issue already carries one with the same hidden `mark`, so a retry never repeats it. */
export function commentOnce(root, number, text, mark) {
  const marker = `<!-- autopilot ${mark} -->`;
  const { comments } = JSON.parse(gh(['issue', 'view', String(number), '--json', 'comments'], root));
  if (comments.some((existing) => existing.body.includes(marker))) return false;
  comment(root, number, `${text}\n\n${marker}`);
  return true;
}

export function questionMark(question) {
  return `question ${createHash('sha256').update(question).digest('hex').slice(0, 12)}`;
}

export function addLabel(root, number, label) {
  if (label === REOPENED_LABEL) {
    run('gh', ['label', 'create', REOPENED_LABEL, '--color', 'D93F0B', '--description', 'Sent back to its author'], { cwd: root });
  }
  return run('gh', ['issue', 'edit', String(number), '--add-label', label], { cwd: root }).ok;
}

export function removeLabel(root, number, label) {
  return run('gh', ['issue', 'edit', String(number), '--remove-label', label], { cwd: root }).ok;
}

export function closingPullRequest(root, pr) {
  const data = JSON.parse(gh(['pr', 'view', String(pr), '--json', 'headRefName,closingIssuesReferences'], root));
  return { branch: data.headRefName, issues: (data.closingIssuesReferences ?? []).map((issue) => issue.number) };
}

const blockedByPath = (number) => `repos/{owner}/{repo}/issues/${number}/dependencies/blocked_by`;

export function blockersOf(root, issue) {
  return JSON.parse(gh(['api', blockedByPath(issue)], root)).map((item) => item.number);
}

export function setDependency(root, issue, blocker) {
  if (blockersOf(root, issue).includes(Number(blocker))) return { ok: true, issue: Number(issue), blockedBy: Number(blocker), already: true };
  const id = gh(['api', `repos/{owner}/{repo}/issues/${blocker}`, '--jq', '.id'], root);
  gh(['api', '--method', 'POST', blockedByPath(issue), '-F', `issue_id=${id}`], root);
  return { ok: true, issue: Number(issue), blockedBy: Number(blocker), already: false };
}
