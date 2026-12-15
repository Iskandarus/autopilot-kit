// Learns the counter the board calls are counted on: one read of the GraphQL endpoint whose headers say how many points are left.

import { parseLimitHeaders } from './headers.mjs';
import { readSpent, recordFolder, removeSpent, writeSpent } from './spent.mjs';

export const PROBE_ARGS = ['api', 'graphql', '-i', '-f', 'query={viewer{login}}'];
export const PROBE_TIMEOUT_MS = 15000;
export const SPENT_MARK = 'GraphQL limit is spent';

const UNKNOWN_OWNER = /unknown owner type/i;
const two = (number) => String(number).padStart(2, '0');

export function localTime(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** `GraphQL limit is spent, it resets at <local> (<iso>), in <n> minutes.` for a reset given in seconds. */
export function spentSentence(reset, now) {
  const at = new Date(reset * 1000);
  const minutes = Math.ceil(Math.max(0, at.getTime() - now) / 60000);
  return `${SPENT_MARK}, it resets at ${localTime(at)} (${at.toISOString()}), in ${minutes} minutes.`;
}

/** The headers a probe shows, or null; `runner(command, args, options)` is the shell's run, and nothing here throws. */
export function probeHeaders(runner, cwd) {
  try {
    const result = runner('gh', PROBE_ARGS, { cwd, timeoutMs: PROBE_TIMEOUT_MS, once: true });
    if (result.timedOut) return null;
    return parseLimitHeaders(result.stdout) ?? parseLimitHeaders(result.stderr);
  } catch {
    return null;
  }
}

const isBoardCall = (command, args) => command === 'gh' && (args[0] === 'project' || (args[0] === 'api' && args[1] === 'graphql'));

function isOpaque(result) {
  const text = `${result.stderr}\n${result.stdout}`.trim();
  return text === '' || UNKNOWN_OWNER.test(text);
}

/** For a board call that failed with no text or `unknown owner type`: probes once, keeps or drops the record, and answers the sentence when the limit is spent, else ''. */
export function spentNote(runner, command, args, options, result, now) {
  if (!isBoardCall(command, args) || result.ok || result.timedOut || !isOpaque(result)) return '';
  const headers = probeHeaders(runner, options.cwd);
  if (!headers) return '';
  const folder = recordFolder(runner, options.cwd);
  if (headers.remaining > 0) {
    removeSpent(folder);
    return '';
  }
  writeSpent(folder, headers);
  return spentSentence(headers.reset, now);
}

/** The record's headers when the limit is still spent by a fresh probe, else null; a record that is past or shows points left is removed. */
export function stillSpent(runner, cwd, now) {
  const folder = recordFolder(runner, cwd);
  const record = readSpent(folder);
  if (!record) return null;
  if (record.reset * 1000 <= now) {
    removeSpent(folder);
    return null;
  }
  const headers = probeHeaders(runner, cwd);
  if (!headers || headers.remaining > 0) {
    removeSpent(folder);
    return null;
  }
  writeSpent(folder, headers);
  return headers;
}
