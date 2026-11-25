// Reads the GitHub GraphQL limit of the signed-in account through gh, which the relay's deny list lets a step do and a session not.

import { run } from '../../shell.mjs';

const LOOKUP_TIMEOUT_MS = 15000;
const SHOWN_ANSWER = 80;

const two = (number) => String(number).padStart(2, '0');

export function localTime(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

function failure(what) {
  return { ok: false, reason: `The GitHub GraphQL limit is not readable: ${what}.` };
}

function parsed(text) {
  try {
    return JSON.parse(text)?.resources?.graphql;
  } catch {
    return undefined;
  }
}

/** The GraphQL limit, its used and remaining points and its reset, or why it could not be read. */
export function readGraphqlLimit(root, now = Date.now()) {
  const result = run('gh', ['api', 'rate_limit'], { cwd: root, timeoutMs: LOOKUP_TIMEOUT_MS });
  if (!result.ok) {
    const first = (result.stderr || result.stdout).trim().split('\n')[0].slice(0, 200);
    return failure(`gh api rate_limit failed${result.timedOut ? ' (timed out)' : ''}${first ? `: ${first}` : ''}`);
  }
  const graphql = parsed(result.stdout);
  const numbers = ['limit', 'remaining', 'used', 'reset'];
  if (!graphql || !numbers.every((key) => Number.isFinite(graphql[key]))) {
    return failure(`gh api rate_limit answered no GraphQL numbers: ${result.stdout.trim().slice(0, SHOWN_ANSWER)}`);
  }
  const reset = new Date(graphql.reset * 1000);
  return {
    ok: true,
    limit: graphql.limit,
    remaining: graphql.remaining,
    used: graphql.used,
    spent: graphql.remaining === 0,
    resetsAt: { iso: reset.toISOString(), local: localTime(reset) },
    resetsInSeconds: Math.max(0, Math.ceil((reset.getTime() - now) / 1000)),
  };
}

export async function rateLimitStep(context) {
  return readGraphqlLimit(context.root, context.now?.() ?? Date.now());
}
