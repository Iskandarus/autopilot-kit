// The state of a ledger entry: whether its holder still uses the path, judged from a recorded process only, and the entry marked left or refused.

export const STATES = ['in use', 'left', 'refused'];

export function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function usage(entry, alive = processAlive) {
  if (entry.state === 'left') return { inUse: false, inUseWhy: 'left' };
  if (entry.state === 'refused') return { inUse: false, inUseWhy: 'refused' };
  if (!Number.isInteger(entry.pid)) return { inUse: true, inUseWhy: 'in use, no process recorded' };
  return alive(entry.pid) ? { inUse: true, inUseWhy: `process ${entry.pid} is running` } : { inUse: false, inUseWhy: `process ${entry.pid} is gone` };
}

/** The entry marked left at a time, with the reason when there is one. */
export const leftEntry = (entry, leftAt, why) => ({ ...entry, state: 'left', leftAt, ...(why ? { leftWhy: why } : {}) });

/** The entry marked refused with its refusal `{reason, at, by}`, its attempts counted up. */
export const refusedEntry = (entry, { reason, at, by }) => ({
  ...entry,
  state: 'refused',
  refusal: { reason, at, by },
  refusedAt: at,
  attempts: (entry.attempts ?? (entry.state === 'refused' ? 1 : 0)) + 1,
});
