// Links a child issue under a parent issue as a GitHub sub-issue, or unlinks it.

import { isNumber, repositoryOf, sendGraphql, splitArguments } from './graphql.mjs';

const USAGE = 'Name two different issues: subissue <parent> <child> [--remove | --replace].';

const ISSUE_QUERY = 'query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){id parent{number}}}}';
const ADD = 'mutation($issueId:ID!,$subIssueId:ID!,$replaceParent:Boolean){addSubIssue(input:{issueId:$issueId,subIssueId:$subIssueId,replaceParent:$replaceParent}){issue{number}}}';
const REMOVE = 'mutation($issueId:ID!,$subIssueId:ID!){removeSubIssue(input:{issueId:$issueId,subIssueId:$subIssueId}){issue{number}}}';

function readIssue(root, repository, number) {
  const issue = sendGraphql(root, ISSUE_QUERY, { ...repository, number })?.repository?.issue;
  if (!issue) throw new Error(`Issue ${number} not found.`);
  return { id: issue.id, parent: issue.parent?.number ?? null };
}

function parse(args) {
  const { flags, unknown, positional } = splitArguments(args, ['--remove', '--replace']);
  if (unknown) return { reason: `Unknown flag ${unknown}. ${USAGE}` };
  const [parent, child] = positional;
  if (positional.length !== 2 || !isNumber(parent) || !isNumber(child) || parent === child) return { reason: USAGE };
  const remove = flags.includes('--remove');
  const replace = flags.includes('--replace');
  if (remove && replace) return { reason: '--remove and --replace cannot go together.' };
  return { parent: Number(parent), child: Number(child), remove, replace };
}

export function subissueStep(context, args) {
  const wanted = parse(args);
  if (wanted.reason) return { ok: false, reason: wanted.reason };
  const { parent, child, remove, replace } = wanted;
  try {
    const repository = repositoryOf(context.root);
    const parentIssue = readIssue(context.root, repository, parent);
    const childIssue = readIssue(context.root, repository, child);
    const linked = childIssue.parent === parent;
    if (remove) {
      if (!linked) return { ok: true, parent, child, already: true };
      sendGraphql(context.root, REMOVE, { issueId: parentIssue.id, subIssueId: childIssue.id });
      return { ok: true, parent, child };
    }
    if (linked) return { ok: true, parent, child, already: true };
    if (childIssue.parent !== null && !replace) return { ok: false, reason: `Issue ${child} already has the parent ${childIssue.parent}; use --replace to move it.` };
    sendGraphql(context.root, ADD, { issueId: parentIssue.id, subIssueId: childIssue.id, replaceParent: replace });
    return { ok: true, parent, child };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
