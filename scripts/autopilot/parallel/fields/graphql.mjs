// GraphQL over gh, with the request on stdin: the steps run through the shell on Windows, which splits an argument with spaces.

import { gh, run } from '../../shell.mjs';

const ARGS = ['api', 'graphql', '--input', '-'];
const PARTIAL_TIMEOUT_MS = 120000;

export function graphql(root, query, variables) {
  return JSON.parse(gh(ARGS, root, JSON.stringify({ query, variables })));
}

function parsedOrEmpty(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function failureOf(answer) {
  if (answer.timedOut) return 'the request timed out';
  return (answer.stderr || answer.stdout).trim().split('\n')[0] || 'gh failed and said nothing';
}

/** Sends a request whose answer may be partial: `data` holds what was done before a refusal, `failure` its first line, `errors` those the answer lists. */
export function graphqlPartial(root, query, variables) {
  const answer = run('gh', ARGS, { cwd: root, input: JSON.stringify({ query, variables }), timeoutMs: PARTIAL_TIMEOUT_MS });
  const { data, errors } = parsedOrEmpty(answer.stdout);
  return { data: data ?? {}, failure: answer.ok ? null : failureOf(answer), errors: Array.isArray(errors) ? errors : [] };
}
