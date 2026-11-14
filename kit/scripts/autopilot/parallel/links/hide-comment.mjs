// Hides an issue comment that is no longer current, with a reason GitHub shows.

import { repositoryOf, sendGraphql } from './graphql.mjs';

const USAGE = 'Name a comment node id: hide-comment <comment node id> [resolved|outdated|duplicate].';
const CLASSIFIERS = ['resolved', 'outdated', 'duplicate'];

const NODE_QUERY = 'query($id:ID!){node(id:$id){__typename ... on IssueComment{isMinimized pullRequest{number} repository{nameWithOwner}}}}';
const HIDE = 'mutation($subjectId:ID!,$classifier:ReportedContentClassifiers!){minimizeComment(input:{subjectId:$subjectId,classifier:$classifier}){minimizedComment{isMinimized}}}';

export function hideCommentStep(context, [id, reason = 'resolved', ...extra]) {
  if (!id || id.startsWith('--') || extra.length > 0) return { ok: false, reason: USAGE };
  if (!CLASSIFIERS.includes(reason)) return { ok: false, reason: `Unknown reason "${reason}". ${USAGE}` };
  try {
    const node = sendGraphql(context.root, NODE_QUERY, { id })?.node;
    if (node?.__typename !== 'IssueComment') return { ok: false, reason: `${id} is not an issue comment.` };
    if (node.pullRequest) return { ok: false, reason: `${id} is a comment on pull request ${node.pullRequest.number}, not on an issue.` };
    const { owner, name } = repositoryOf(context.root);
    if (node.repository?.nameWithOwner !== `${owner}/${name}`) return { ok: false, reason: `${id} belongs to ${node.repository?.nameWithOwner}, not to ${owner}/${name}.` };
    if (node.isMinimized) return { ok: true, already: true };
    sendGraphql(context.root, HIDE, { subjectId: id, classifier: reason.toUpperCase() });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}
