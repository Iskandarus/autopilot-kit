// The answers of gh api rate_limit that the GitHub GraphQL limit tests share.

export const RESET_SECONDS = 1794603600;
export const RESET_ISO = new Date(RESET_SECONDS * 1000).toISOString();
export const RESET_LOCAL = '2026-11-13 21:00';
export const CLOCK = (RESET_SECONDS - 3600) * 1000;

const core = { limit: 5000, used: 10, remaining: 4990, reset: 1794600000 };

const answer = (graphql) => ({ resources: { core, graphql: { limit: 5000, reset: RESET_SECONDS, ...graphql } }, rate: core });

export const NORMAL = answer({ used: 120, remaining: 4880 });
export const SPENT = answer({ used: 5000, remaining: 0 });
export const SPENT_PAST = answer({ used: 5000, remaining: 12, reset: Math.floor(CLOCK / 1000) - 600 });

export const PROBE_RESET = 1797252826;
export const PROBE_CLOCK = (PROBE_RESET - 1380) * 1000;
export const PROBE_SENTENCE = 'GraphQL limit is spent, it resets at 2026-12-14 12:53 (2026-12-14T12:53:46.000Z), in 23 minutes.';

const headers = (status, used, remaining, body) => ({
  exit: status === 200 ? 0 : 1,
  stdout: `HTTP/2.0 ${status}\nX-Ratelimit-Limit: 5000\nX-Ratelimit-Used: ${used}\nX-Ratelimit-Remaining: ${remaining}\nX-Ratelimit-Reset: ${PROBE_RESET}\nX-Ratelimit-Resource: graphql\nContent-Type: application/json\n\n${body}`,
});

export const HEADERS_SPENT = headers(403, 5000, 0, '{"message":"API rate limit exceeded"}');
export const HEADERS_LEFT = headers(200, 1000, 4000, '{"data":{"viewer":{"login":"someone"}}}');
