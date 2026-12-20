// Whose the exit code of a container is, the command's or the entrypoint's, and the outcome of a run from what its provider answered.

import { CODES } from './image/failure.mjs';

const ENTRYPOINT_CODES = [CODES.download, CODES.unpack, CODES.folder, CODES.before, CODES.contract];
const ENTRYPOINT_MARK = 'autopilot-entrypoint: ';

export const isEntrypointCode = (exitCode) => ENTRYPOINT_CODES.includes(exitCode);

/** The last message of a log when it is the entrypoint's own line, or null; null too for a log not read to its end. */
export function entrypointLine({ lines, unread }) {
  if (unread) return null;
  const last = lines.map((line) => line.replace(/\r+$/, '')).filter((line) => line.trim()).at(-1);
  return last?.startsWith(ENTRYPOINT_MARK) ? last : null;
}

/** `line` without the mark of the entrypoint's own lines. */
export const withoutEntrypointMark = (line) => (line.startsWith(ENTRYPOINT_MARK) ? line.slice(ENTRYPOINT_MARK.length) : line);

function outcomeOfCode({ exitCode, lines = [], unread, readable, entrypoint: line = entrypointLine({ lines, unread }) }, check, { write, refused }) {
  if (isEntrypointCode(exitCode) && line) return refused(line);
  if (check.free && exitCode === CODES.command && line) return refused(`the image could not start ${JSON.stringify(check.run[0])}`);
  if (isEntrypointCode(exitCode) && !readable) return refused(`the container ended with ${exitCode} and its log could not be read`);
  if (isEntrypointCode(exitCode)) write(`(the code ${exitCode} is taken as the command's: the log holds no autopilot-entrypoint: line)\n`);
  return { result: 'fail', exitCode };
}

/** The outcome `{ result, exitCode, reason?, ranMs? }` of `check` from the `answer` of its provider's run, the reasons of any end but a pass written into the log; only a whole exit code with no refusal and no limit beside it is a verdict. */
export function outcomeOf(answer, check, { write, refused }) {
  const { exitCode, reasons = [] } = answer;
  const ended = answer.refused === undefined && !answer.timedOut && Number.isInteger(exitCode);
  if (ended && exitCode === 0) return { result: 'pass', exitCode };
  if (reasons.length > 0) write(`${reasons.join('\n')}\n`);
  if (ended) return outcomeOfCode(answer, check, { write, refused });
  if (answer.refused === undefined && answer.timedOut) return { result: 'timedOut', exitCode: null, ranMs: answer.ranMs };
  return refused(answer.refused ?? 'The provider answered with no end of the run.');
}
