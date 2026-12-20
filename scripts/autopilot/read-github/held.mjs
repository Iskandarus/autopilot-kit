// The hold of the step `read` on the addresses of issues and pull requests: every item of the answer with a body, nested ones too, whose author the judge does not trust gets `body: ""` and `bodyHeld: true`, released or not. An association counts only in the repository it belongs to, so in an item of another repository only the signed-in account is trusted.

import { config } from '../config/active.mjs';
import { authorOf } from '../issues/authors.mjs';

const BODY_ADDRESS = /^repos\/[^/]+\/[^/]+\/(?:issues(?:\/|$)|pulls(?:\/\d+(?:\/(?:comments|reviews))?)?$)/;

/** True for an address whose answer holds the text of issues, pull requests, reviews or comments. */
export const holdsBodies = (endpoint) => BODY_ADDRESS.test(endpoint);

const REPOSITORY_OF_URL = /\/repos\/([^/]+\/[^/]+)\/?$/;
const isNamed = (value) => value !== undefined && value !== null;

/** True when an item names another repository than the project's, or one that cannot be read; `outer` when it names none. */
function isForeign({ repository, repository_url: url }, outer) {
  const names = [];
  if (isNamed(repository)) names.push(repository.full_name);
  if (isNamed(url)) names.push(REPOSITORY_OF_URL.exec(url)?.[1]);
  const own = config().repository.toLowerCase();
  return names.length === 0 ? outer : names.some((name) => String(name).toLowerCase() !== own);
}

/** `{value, held}`: the parsed answer with the body of every item of an author the judge does not trust held, and how many were held. */
export function heldBodies(judge, answer) {
  let held = 0;
  function walk(value, outerForeign) {
    if (Array.isArray(value)) return value.map((item) => walk(item, outerForeign));
    if (!value || typeof value !== 'object') return value;
    const foreign = isForeign(value, outerForeign);
    const copy = Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, key === 'body' ? inner : walk(inner, foreign)]));
    const { author, association } = authorOf(copy);
    if (!isNamed(copy.body) || judge.trusts({ author, association: foreign ? null : association })) return copy;
    held += 1;
    return { ...copy, body: '', bodyHeld: true };
  }
  const value = walk(answer, false);
  return { value, held };
}
