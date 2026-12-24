// The plan limits the runtime knows, for the windows that have not reset yet.

import { runtime } from '../runtime/active.mjs';

export function limitsData() {
  const saved = runtime().planLimits();
  const used = {};
  const resets = {};
  for (const [label, window] of Object.entries(saved.known ? saved.windows : {})) {
    if (typeof window.used !== 'number' || typeof window.resetsAt !== 'number' || window.resetsAt * 1000 <= Date.now()) continue;
    used[label] = window.used;
    resets[label] = window.resetsAt;
  }
  return Object.keys(used).length > 0 ? { used, resets } : null;
}

