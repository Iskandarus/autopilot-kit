// Reads the GitHub GraphQL limit of the signed-in account through gh, which the deny list of a hosted session lets a step do and a session not.

import { stillSpent } from '../../gh-burst/probe.mjs';
import { run } from '../../shell.mjs';
import { localTime } from './local-time.mjs';

const LOOKUP_TIMEOUT_MS = 15000;
const SHOWN_ANSWER = 80;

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

function answerOf({ limit, used, remaining, reset }, now, extra = {}) {
  const at = new Date(reset * 1000);
  return {
    ok: true,
    limit,
    remaining,
    used,
    spent: remaining === 0,
    resetsAt: { iso: at.toISOString(), local: localTime(at) },
    resetsInSeconds: Math.max(0, Math.ceil((at.getTime() - now) / 1000)),
    ...extra,
  };
}

/** The GraphQL limit, its used and remaining points and its reset, or why it could not be read. */
export function readGraphqlLimit(root, now = Date.now()) {
  const result = run('gh', ['api', 'rate_limit'], { cwd: root, timeoutMs: LOOKUP_TIMEOUT_MS });
  const refused = stillSpent(run, root, now);
  if (refused) return answerOf(refused, now, { source: 'refused call' });
  if (!result.ok) {
    const first = (result.stderr || result.stdout).trim().split('\n')[0].slice(0, 200);
    return failure(`gh api rate_limit failed${result.timedOut ? ' (timed out)' : ''}${first ? `: ${first}` : ''}`);
  }
  const graphql = parsed(result.stdout);
  const numbers = ['limit', 'remaining', 'used', 'reset'];
  if (!graphql || !numbers.every((key) => Number.isFinite(graphql[key]))) {
    return failure(`gh api rate_limit answered no GraphQL numbers: ${result.stdout.trim().slice(0, SHOWN_ANSWER)}`);
  }
  return answerOf(graphql, now);
}

export async function rateLimitStep(context) {
  return readGraphqlLimit(context.root, context.now?.() ?? Date.now());
}
