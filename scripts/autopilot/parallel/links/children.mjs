// Reads the parent of an issue and how many of its sub-issues are open.

import { config } from '../../config/active.mjs';
import { sendGraphql } from './graphql.mjs';

const QUERY = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){parent{number} subIssues(first:100){nodes{number state}}}}}';

/** The issue's parent number or null, and the numbers of its open sub-issues. */
export function relativesOf(root, number) {
  const [owner, name] = config().repository.split('/');
  const issue = sendGraphql(root, QUERY, { owner, name, number: Number(number) })?.repository?.issue;
  if (!issue) throw new Error(`Issue ${number} not found.`);
  return { parent: issue.parent?.number ?? null, openChildren: (issue.subIssues?.nodes ?? []).filter((child) => child.state === 'OPEN').map((child) => child.number) };
}
