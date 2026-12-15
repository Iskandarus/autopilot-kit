// The plan limits a headless session reports in its stream, in the form the status line saves, and whether the session ran into one.

import { resetAtText } from '../../parallel/graphql-limit/local-time.mjs';

const WINDOWS = { five_hour: '5h', seven_day: '7d' };
const REJECTED = 'rejected';
const TOO_MANY_REQUESTS = 429;

export const RATE_LIMIT_EVENT = 'rate_limit_event';

export function rateLimitsOf(info) {
  const windows = info?.unifiedWindows ?? {};
  return Object.fromEntries(Object.keys(WINDOWS)
    .filter((key) => typeof windows[key]?.utilization === 'number' && typeof windows[key]?.resetsAt === 'number')
    .map((key) => [key, { used_percentage: windows[key].utilization * 100, resets_at: windows[key].resetsAt }]));
}

export function limitHit(info, result) {
  if (info?.status !== REJECTED && result?.api_error_status !== TOO_MANY_REQUESTS) return null;
  const resetsAt = typeof info?.resetsAt === 'number' ? new Date(info.resetsAt * 1000).toISOString() : null;
  return { window: WINDOWS[info?.rateLimitType] ?? info?.rateLimitType ?? 'unknown', resetsAt };
}

export const limitHitReason = ({ window, resetsAt }) => `plan limit reached: ${window}${resetsAt ? `, resets at ${resetAtText(resetsAt)}` : ''}`;
