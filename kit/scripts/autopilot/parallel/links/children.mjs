// Reads the parent of an issue and its sub-issues.

import { config } from '../../config/active.mjs';
import { sendGraphql } from './graphql.mjs';

const QUERY = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){parent{number} subIssues(first:100){nodes{number state}}}}}';
const FAMILY = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){parent{number repository{nameWithOwner}} subIssues(first:100){nodes{number state repository{nameWithOwner}}}}}}';

function readIssue(root, query, number) {
  const [owner, name] = config().repository.split('/');
  const issue = sendGraphql(root, query, { owner, name, number: Number(number) })?.repository?.issue;
  if (!issue) throw new Error(`Issue ${number} not found.`);
  return issue;
}

/** The issue's parent number or null, and the numbers of its open sub-issues. */
export function relativesOf(root, number) {
  const issue = readIssue(root, QUERY, number);
  return { parent: issue.parent?.number ?? null, openChildren: (issue.subIssues?.nodes ?? []).filter((child) => child.state === 'OPEN').map((child) => child.number) };
}

/** An issue GraphQL answered as `{number, repository}`, the repository as owner/name or null. */
export const linkOf = (node) => ({ number: node.number, repository: node.repository?.nameWithOwner ?? null });

/** The issue's parent and every sub-issue, each `{number, repository}` with the repository as owner/name, the sub-issues by number. */
export function familyOf(root, number) {
  const issue = readIssue(root, FAMILY, number);
  return { parent: issue.parent ? linkOf(issue.parent) : null, children: (issue.subIssues?.nodes ?? []).map(linkOf).sort((a, b) => a.number - b.number) };
}

/** True when `repository` (owner/name) is this project's own. */
export const isOwnRepository = (repository) => typeof repository === 'string' && repository.toLowerCase() === config().repository.toLowerCase();
