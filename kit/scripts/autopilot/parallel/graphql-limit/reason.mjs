// Adds the spent GraphQL limit and its reset to the reason of a failed board read, so the chat waits for the reset instead of guessing.

import { SPENT_MARK, spentSentence } from '../../gh-burst/probe.mjs';
import { readGraphqlLimit } from './read.mjs';

/** The text of a failed board read, with the spent limit named when the text or the lookup shows it is spent; the lookup never hides the first error. */
export function boardReadReason(root, text) {
  if (text.includes(SPENT_MARK)) return text;
  const now = Date.now();
  const limit = readGraphqlLimit(root, now);
  if (!limit.ok || !limit.spent) return text;
  return `${text} ${spentSentence(Date.parse(limit.resetsAt.iso) / 1000, now)}`;
}
