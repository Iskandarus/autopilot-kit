// The plan limits the runtime knows, for the windows that have not reset yet.

import { runtime } from '../runtime/active.mjs';

function windowsNow() {
  try {
    const saved = runtime().planLimits();
    return saved.known ? saved.windows : {};
  } catch {
    return {};
  }
}

export function limitsData() {
  const used = {};
  const resets = {};
  for (const [label, window] of Object.entries(windowsNow())) {
    if (typeof window.used !== 'number' || typeof window.resetsAt !== 'number' || window.resetsAt * 1000 <= Date.now()) continue;
    used[label] = window.used;
    resets[label] = window.resetsAt;
  }
  return Object.keys(used).length > 0 ? { used, resets } : null;
}

