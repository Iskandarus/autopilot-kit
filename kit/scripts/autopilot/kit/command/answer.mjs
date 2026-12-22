// The answer of an update as the one JSON document a program reads.

import { UndoFailed } from '../apply.mjs';
import { Refusal } from '../git.mjs';

const FORMAT = 1;

/** The part of the document that says why an update stopped. */
export function stopped(error) {
  if (error instanceof Refusal) return { result: 'refused', canReplace: error.canReplace ?? false, inTheWay: error.inTheWay ?? [], reasons: error.causes.map(String) };
  if (error instanceof UndoFailed) return { result: 'half-done', reasons: [error.cause.message, ...error.failed.map((step) => `could not ${step}`)] };
  return { result: 'failed', reasons: [error.message] };
}

/** The document in one line; `lines` are what stdout holds without `--json`. */
export function documentLine({ result, from, to, canReplace = false, inTheWay = [], replaced = [], reasons = [], notCompared = null, lines }) {
  return JSON.stringify({ format: FORMAT, result, from, to, canReplace, inTheWay, replaced, reasons, notCompared, lines });
}
