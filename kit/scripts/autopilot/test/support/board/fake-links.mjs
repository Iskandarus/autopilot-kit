// The sub-issue and comment side of the fake GitHub's GraphQL: issue node ids `I_<number>`, parents and comment nodes, each issue of the configured repository or of the one model.linkRepositories names for its number, one journal line per mutation, and a parent_issue_removed event in the REST timeline of an unlinked sub-issue.

import { config } from '../../../config/active.mjs';

export const issueNodeId = (number) => `I_${number}`;

const answer = (data) => ({ ok: true, status: 0, timedOut: false, stdout: JSON.stringify({ data }), stderr: '' });
const withErrors = (message) => ({ ok: true, status: 0, timedOut: false, stdout: JSON.stringify({ data: null, errors: [{ message }] }), stderr: '' });
const numberOf = (id) => Number(id.replace('I_', ''));

export function fakeLinks(model, journal) {
  const repositoryOf = (number) => model.linkRepositories?.[number] ?? config().repository;
  const linkOf = (number) => ({ number, repository: { nameWithOwner: repositoryOf(number) } });
  const unlinkedEvent = (parent) => ({ event: 'parent_issue_removed', created_at: '2026-12-15T10:00:00Z', parent_issue: { number: parent, repository: { full_name: repositoryOf(parent) } } });

  function readIssue({ number }) {
    const parent = model.parents[number];
    return answer({ repository: { issue: { id: issueNodeId(number), parent: parent ? { number: parent } : null } } });
  }

  function readRelatives({ number }) {
    const parent = model.parents[number];
    const children = Object.entries(model.parents).filter(([, of]) => of === number).map(([child]) => ({ number: Number(child), state: model.issues[child]?.state ?? 'OPEN' }));
    return answer({ repository: { issue: { parent: parent ? { number: parent } : null, subIssues: { nodes: children } } } });
  }

  function readFamily({ number }) {
    const parent = model.parents[number];
    const children = Object.entries(model.parents).filter(([, of]) => of === number).map(([child]) => ({ ...linkOf(Number(child)), state: model.issues[child]?.state ?? 'OPEN' }));
    return answer({ repository: { issue: { parent: parent ? linkOf(parent) : null, subIssues: { nodes: children } } } });
  }

  function readNode({ id }) {
    const node = model.commentNodes[id];
    if (!node) return answer({ node: null });
    if (node.type) return answer({ node: { __typename: node.type } });
    const pullRequest = node.pullRequest ? { number: node.pullRequest } : null;
    const issue = pullRequest ? null : { number: node.issue };
    return answer({ node: { __typename: 'IssueComment', isMinimized: node.hidden, issue, pullRequest, repository: { nameWithOwner: node.repository ?? 'owner/repo' } } });
  }

  function mutate(name, apply, line) {
    if (model.mutationErrors) return withErrors(model.mutationErrors);
    apply();
    journal.push(`${name} ${line}`);
    return answer({ [name]: {} });
  }

  function add({ issueId, subIssueId, replaceParent }) {
    return mutate('addSubIssue', () => { model.parents[numberOf(subIssueId)] = numberOf(issueId); }, `${issueId} ${subIssueId} replaceParent:${replaceParent}`);
  }

  function remove({ issueId, subIssueId }) {
    return mutate('removeSubIssue', () => {
      const child = numberOf(subIssueId);
      delete model.parents[child];
      model.lists ??= {};
      model.lists[`issues/${child}/timeline`] = [...(model.lists[`issues/${child}/timeline`] ?? []), unlinkedEvent(numberOf(issueId))];
    }, `${issueId} ${subIssueId}`);
  }

  function minimize({ subjectId, classifier }) {
    return mutate('minimizeComment', () => { model.commentNodes[subjectId].hidden = true; }, `${subjectId} ${classifier}`);
  }

  return function handle(query, variables) {
    if (query.includes('addSubIssue(')) return add(variables);
    if (query.includes('removeSubIssue(')) return remove(variables);
    if (query.includes('minimizeComment(')) return minimize(variables);
    if (query.includes('issue(number:$number){id parent')) return readIssue(variables);
    if (query.includes('issue(number:$number){parent{number} subIssues')) return readRelatives(variables);
    if (query.includes('issue(number:$number){parent{number repository')) return readFamily(variables);
    if (query.includes('node(id:$id){__typename')) return readNode(variables);
    return null;
  };
}
