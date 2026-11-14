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
