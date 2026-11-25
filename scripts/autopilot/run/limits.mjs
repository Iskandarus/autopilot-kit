// The plan limits the status line saved, for the windows that have not reset yet.

import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const WINDOWS = { five_hour: '5h', seven_day: '7d' };

function savedWindows() {
  try {
    return JSON.parse(readFileSync(join(homedir(), '.claude', 'autopilot-limits.json'), 'utf8')).rateLimits ?? {};
  } catch {
    return {};
  }
}

export function limitsData() {
  const saved = savedWindows();
  const used = {};
  const resets = {};
  for (const [key, label] of Object.entries(WINDOWS)) {
    const window = saved[key];
    if (typeof window?.used_percentage !== 'number' || typeof window.resets_at !== 'number' || window.resets_at * 1000 <= Date.now()) continue;
    used[label] = window.used_percentage;
    resets[label] = window.resets_at;
  }
  return Object.keys(used).length > 0 ? { used, resets } : null;
}

