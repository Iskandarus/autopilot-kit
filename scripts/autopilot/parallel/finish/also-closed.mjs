// The other issues a merged pull request closes beside its task's own: each one closed, of this repository and with a card not yet in Done has the card moved there, the way the task's own card is.

import { readCardOrThrow } from '../card/open.mjs';
import { closingPullRequest, issueState } from '../issues.mjs';
import { STATUS } from '../project.mjs';
import { finishCard } from '../tasks.mjs';

const MENTION = /(?:#|\/issues\/)(\d+)/g;

const mentionedBesides = (body, issue) => [...new Set([...(body ?? '').matchAll(MENTION)].map(([, number]) => Number(number)))].filter((number) => number !== issue);

const reasonOf = (error) => error.message.replace(/\s+/g, ' ').slice(0, 300);

function moveToDone(context, number) {
  const { root } = context;
  if (issueState(root, number).open) return null;
  const card = readCardOrThrow(root, number);
  if (!card || card.archived || card.status === STATUS.done) return null;
  const { archived, agent } = finishCard(context, number);
  if (archived) return null;
  return agent.ok ? { moved: true } : { reason: `The card moved to Done but its Agent was not cleared: ${agent.reason}` };
}

function closesOf(root, pr, issue, body) {
  if (mentionedBesides(body, issue).length === 0) return { closes: [] };
  try {
    return { closes: closingPullRequest(root, pr).issues };
  } catch (error) {
    return { failure: { issue: null, reason: reasonOf(error) } };
  }
}

/** The keys of the entry of a merge: `alsoClosed`, the issues whose cards moved to Done, and `alsoNotMoved`, the `{issue, reason}` of those that failed; `closes` is the list the merge read already, else the pull request is asked only when its body names another issue. A failure never stops the merge. */
export function closeOthers(context, { pr, issue, body, closes }) {
  const read = closes ? { closes } : closesOf(context.root, pr, issue, body);
  const moved = [];
  const failed = read.failure ? [read.failure] : [];
  for (const number of read.closes.filter((closed) => closed !== issue)) {
    try {
      const done = moveToDone(context, number);
      if (done?.moved) moved.push(number);
      else if (done) failed.push({ issue: number, reason: done.reason });
    } catch (error) {
      failed.push({ issue: number, reason: reasonOf(error) });
    }
  }
  return { ...(moved.length > 0 ? { alsoClosed: moved } : {}), ...(failed.length > 0 ? { alsoNotMoved: failed } : {}) };
}
