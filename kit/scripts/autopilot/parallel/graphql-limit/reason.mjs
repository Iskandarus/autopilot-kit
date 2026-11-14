// Adds the spent GraphQL limit and its reset to the reason of a failed board read, so the chat waits for the reset instead of guessing.

import { readGraphqlLimit } from './read.mjs';

/** The text of a failed board read, with the spent limit named when the lookup shows it is spent; the lookup never hides the first error. */
export function boardReadReason(root, text) {
  const limit = readGraphqlLimit(root);
  if (!limit.ok || !limit.spent) return text;
  return `${text} GraphQL limit is spent, it resets at ${limit.resetsAt.local} (${limit.resetsAt.iso}), in ${Math.ceil(limit.resetsInSeconds / 60)} minutes.`;
}
