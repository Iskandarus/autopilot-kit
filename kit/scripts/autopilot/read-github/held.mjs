// The hold of the step `read` on the addresses of issues and pull requests: every item of the answer with a body, nested ones too, whose author the judge does not trust gets `body: ""` and `bodyHeld: true`, released or not.

import { authorOf } from '../issues/authors.mjs';

const BODY_ADDRESS = /^repos\/[^/]+\/[^/]+\/(?:issues(?:\/|$)|pulls(?:\/\d+(?:\/(?:comments|reviews))?)?$)/;

/** True for an address whose answer holds the text of issues, pull requests, reviews or comments. */
export const holdsBodies = (endpoint) => BODY_ADDRESS.test(endpoint);

/** `{value, held}`: the parsed answer with the body of every item of an author the judge does not trust held, and how many were held. */
export function heldBodies(judge, answer) {
  let held = 0;
  function walk(value) {
    if (Array.isArray(value)) return value.map(walk);
    if (!value || typeof value !== 'object') return value;
    const copy = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, key === 'body' ? inner : walk(inner)]));
    if (copy.body === undefined || copy.body === null || judge.trusts(authorOf(copy))) return copy;
    held += 1;
    return { ...copy, body: '', bodyHeld: true };
  }
  const value = walk(answer);
  return { value, held };
}
