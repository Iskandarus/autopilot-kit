// The step `issue N`: an issue with its labels and the comments of trusted authors, read through REST; the body of an issue not released, or edited since its release by an editor not trusted, and the other comments are held.

import { issuePath, restPages, restRead } from '../gh-rest/rest.mjs';
import { issueWithFlag, reasonOf } from './args.mjs';
import { authorJudge, authorOf } from './authors.mjs';
import { cardOf } from './card.mjs';
import { holdOf } from './release.mjs';

const USAGE = 'issue <issue> [--card]';

function splitComments(judge, comments) {
  const shown = [];
  const held = [];
  for (const item of comments) {
    const { author, association } = authorOf(item);
    if (judge.trusts({ author, association })) shown.push({ id: item.id, author, association, body: item.body });
    else held.push({ id: item.id, author, association });
  }
  return { comments: shown, heldComments: held };
}

function answerOf(root, number) {
  const issue = restRead(root, issuePath(number));
  const comments = restPages(root, issuePath(number, '/comments'));
  const judge = authorJudge(root);
  const labels = issue.labels.map(({ name }) => name);
  const { author, association } = authorOf(issue);
  const trusted = judge.trusts({ author, association });
  const { held: bodyHeld, warning: holdWarning } = holdOf(root, judge, number, { author, association, labels });
  const split = splitComments(judge, comments);
  const warning = [judge.warning(), holdWarning].filter(Boolean).join(' ');
  return {
    ok: true, number, title: issue.title, state: issue.state, labels, author, association, trusted,
    body: bodyHeld ? '' : issue.body ?? '', ...(bodyHeld ? { bodyHeld } : {}), ...split, ...(warning ? { warning } : {}),
  };
}

export function issueStep(context, args) {
  const { number, flagged, reason } = issueWithFlag(args, USAGE, '--card');
  if (reason) return { ok: false, reason };
  try {
    const answer = answerOf(context.root, number);
    return flagged ? { ...answer, card: cardOf(context.root, number) } : answer;
  } catch (error) {
    return { ok: false, reason: reasonOf(error) };
  }
}
