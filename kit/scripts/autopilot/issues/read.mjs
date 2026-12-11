// The step `issue N`: an issue with its labels and comments, read through REST.

import { issuePath, restPages, restRead } from '../gh-rest/rest.mjs';
import { issueNumber, reasonOf } from './args.mjs';

const USAGE = 'issue <issue>';

export function issueStep(context, args) {
  const { number, reason } = issueNumber(args, USAGE);
  if (reason) return { ok: false, reason };
  try {
    const issue = restRead(context.root, issuePath(number));
    const comments = restPages(context.root, issuePath(number, '/comments'));
    return {
      ok: true,
      number,
      title: issue.title,
      state: issue.state,
      labels: issue.labels.map(({ name }) => name),
      body: issue.body ?? '',
      comments: comments.map(({ id, body }) => ({ id, body })),
    };
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
