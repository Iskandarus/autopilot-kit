// The headers of the probe against the rate_limit answer of the same moment: the case TC-rate-limit-own-counter-06.
// Needs a signed-in gh with the network; it spends one GraphQL point when the limit is not spent. Run by name from the repository root:
//   AUTOPILOT_LIVE_LIMIT=1 node --test kit/scripts/autopilot/live/github/graphql-headers.test.mjs
// Without AUTOPILOT_LIVE_LIMIT the case skips. It prints the five headers beside the rate_limit numbers and asserts nothing about the two being equal.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLimitHeaders } from '../../gh-burst/headers.mjs';
import { PROBE_ARGS, PROBE_TIMEOUT_MS } from '../../gh-burst/probe.mjs';
import { readGraphqlLimit } from '../../parallel/graphql-limit/read.mjs';
import { run } from '../../shell.mjs';

const SKIP = process.env.AUTOPILOT_LIVE_LIMIT ? false : 'set AUTOPILOT_LIVE_LIMIT=1 to send one GraphQL call with the real account';

test('TC-rate-limit-own-counter-06 the probe shows the five headers of the graphql counter', { skip: SKIP }, () => {
  const root = process.cwd();
  const probe = run('gh', PROBE_ARGS, { cwd: root, timeoutMs: PROBE_TIMEOUT_MS, once: true });
  const headers = parseLimitHeaders(probe.stdout);
  const reading = readGraphqlLimit(root);

  console.log(JSON.stringify({ headers, rateLimit: reading }, null, 2));
  assert.ok(headers, `no headers in: ${probe.stdout.slice(0, 200)}`);
  assert.equal(headers.resource, 'graphql');
  assert.equal(headers.used + headers.remaining, headers.limit);
});
