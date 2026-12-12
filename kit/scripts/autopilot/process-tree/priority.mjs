// Lowers a process to below-normal priority, raises a step back to normal, and tells a refusal once per process.

import { constants, getPriority, setPriority } from 'node:os';

export const PRIORITIES = ['belowNormal', 'normal'];

const SYSTEM = { get: getPriority, set: setPriority, write: (line) => process.stderr.write(line) };

let calls = SYSTEM;
let tried = false;
let told = false;

/** Swaps the priority calls (`get`, `set`) and the stderr writer (`write`) for fakes in tests and forgets that the process was lowered; `null` restores the system. */
export function replacePriority(fake) {
  calls = fake ? { ...SYSTEM, ...fake } : SYSTEM;
  tried = false;
  told = false;
}

function tell(subject, code, outcome) {
  if (told) return;
  told = true;
  calls.write(`The system refused to lower the priority of ${subject} (${code}); ${outcome} run at normal priority.\n`);
}

/** Lowers this process unless `priority` is "normal"; a refusal is told once on stderr and the step goes on. */
export function lowerPriority(priority = 'belowNormal') {
  if (priority === 'normal' || tried) return;
  tried = true;
  try {
    calls.set(process.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch (error) {
    tell('this process', error.code ?? error.name, 'the checks and sessions');
  }
}

/** Tells that a check could not be lowered, once per process together with `lowerPriority`. */
export function tellCheckRefusal(code) {
  tell('a check', code, 'it and the checks after it');
}

/** Sets this process back to normal when it runs lower, say under a relay; a refusal is not told. */
export function raiseToNormal() {
  try {
    if (calls.get(process.pid) > 0) calls.set(process.pid, constants.priority.PRIORITY_NORMAL);
  } catch {
    return;
  }
}
