// The step `issue N`: an issue with its labels and comments, read through REST.

import { issuePath, restPages, restRead } from '../gh-rest/rest.mjs';
import { issueWithFlag, reasonOf } from './args.mjs';
import { cardOf } from './card.mjs';

const USAGE = 'issue <issue> [--card]';

export function issueStep(context, args) {
  const { number, flagged, reason } = issueWithFlag(args, USAGE, '--card');
  if (reason) return { ok: false, reason };
  try {
    const issue = restRead(context.root, issuePath(number));
    const comments = restPages(context.root, issuePath(number, '/comments'));
    const answer = {
      ok: true,
      number,
      title: issue.title,
      state: issue.state,
      labels: issue.labels.map(({ name }) => name),
      body: issue.body ?? '',
      comments: comments.map(({ id, body }) => ({ id, body })),
    };
    return flagged ? { ...answer, card: cardOf(context.root, number) } : answer;
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
