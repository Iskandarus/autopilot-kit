// What a step says when the state file could not be used: the reason in words, or the mark it could not keep.

import { StateFileError } from './file.mjs';

/** The reason of a `StateFileError`; any other error is thrown again. */
export function stateReason(error) {
  if (!(error instanceof StateFileError)) throw error;
  return error.message;
}

/** Runs `look()` and answers `{value}`, or `{unread: "<reason>"}` when the state file could not be used. */
export function tryRead(look) {
  try {
    return { value: look() };
  } catch (error) {
    return { unread: stateReason(error) };
  }
}

/** Runs `write()` and answers `{}`, or `{stateNotKept: "<reason>"}` when the state file could not be used. */
export function keep(write) {
  try {
    write();
    return {};
  } catch (error) {
    return { stateNotKept: stateReason(error) };
  }
}
