// A feature plan as it reads now: the parent issue with its Plan section and every sub-issue as a task, or the reason it is not a complete plan.

import { issuePath, restRead } from '../../gh-rest/rest.mjs';
import { familyOf, isOwnRepository } from '../../parallel/links/children.mjs';
import { planOf, taskOf } from './sections.mjs';

/** The issue `number` as REST reads it; throws when it is a pull request. */
export function issueOf(root, number) {
  const issue = restRead(root, issuePath(number));
  if (issue.pull_request) throw new Error(`${number} is a pull request, not an issue.`);
  return issue;
}

/** `{number, title, url, milestone, plan: {text, hash}, tasks: [{number, open, role, slug, hash, doneWhen, ownerPaths}]}` of the parent `number`, or `{reason}` when it is not a complete plan. */
export function snapshotOf(root, number) {
  const parent = issueOf(root, number);
  const plan = planOf(number, parent.body);
  if (plan.reason) return plan;
  const { children } = familyOf(root, number);
  if (children.length === 0) return { reason: `Issue ${number} has no sub-issues: a plan holds its tasks as sub-issues` };
  const foreign = children.find((child) => !isOwnRepository(child.repository));
  if (foreign) return { reason: `Issue ${number} has the sub-issue ${foreign.number} of ${foreign.repository ?? 'an unknown repository'}: a plan holds tasks of this repository only` };
  const tasks = [];
  for (const child of children) {
    const issue = issueOf(root, child.number);
    const task = taskOf(child.number, issue.body);
    if (task.reason) return task;
    tasks.push({ number: child.number, open: issue.state === 'open', ...task });
  }
  return { number, title: parent.title, url: parent.html_url, milestone: parent.milestone?.title ?? null, plan, tasks };
}
