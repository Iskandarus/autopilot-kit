// Asserts that a call is refused with one cause and its code, as the kit's Refusal codes promise.

import assert from 'node:assert/strict';
import { Refusal } from '../../../kit/git.mjs';

/** The Refusal `action` throws, after checking it holds the one `cause` (a text or a pattern) and `code` as `code` and `codes`. */
export function assertRefused(action, code, cause) {
  let thrown;
  assert.throws(action, (error) => {
    thrown = error;
    return error instanceof Refusal;
  });
  assert.equal(thrown.code, code);
  assert.deepEqual(thrown.codes, [code]);
  assert.equal(thrown.causes.length, 1, thrown.message);
  if (cause instanceof RegExp) assert.match(thrown.causes[0], cause);
  else assert.equal(thrown.causes[0], cause);
  return thrown;
}

/** The Refusal `action` throws, whatever its causes. */
export function refusalOf(action) {
  try {
    action();
  } catch (error) {
    if (error instanceof Refusal) return error;
    throw error;
  }
  assert.fail('the call was not refused');
}
