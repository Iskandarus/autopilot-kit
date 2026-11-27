// Lowers this process to below-normal priority once, so every check and session it starts inherits it.

import { constants, setPriority } from 'node:os';

export const PRIORITIES = ['belowNormal', 'normal'];

const underNodeTest = () => process.env.NODE_TEST_CONTEXT !== undefined;
const SYSTEM = { set: (pid, value) => { if (!underNodeTest()) setPriority(pid, value); }, write: (line) => process.stderr.write(line) };

let calls = SYSTEM;
let tried = false;

/** Swaps the priority call (`set`) and the stderr writer (`write`) for fakes in tests and forgets that the process was lowered; `null` restores the system. */
export function replacePriority(fake) {
  calls = fake ? { ...SYSTEM, ...fake } : SYSTEM;
  tried = false;
}

/** Lowers this process unless `priority` is "normal"; a refusal is told once on stderr and the step goes on. */
export function lowerPriority(priority = 'belowNormal') {
  if (priority === 'normal' || tried) return;
  tried = true;
  try {
    calls.set(process.pid, constants.priority.PRIORITY_BELOW_NORMAL);
  } catch (error) {
    calls.write(`The system refused to lower the priority of this process (${error.code ?? error.name}); the checks and sessions run at normal priority.\n`);
  }
}
