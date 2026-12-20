// AWS Fargate as a provider of the contract: the fields it adds to the configuration, its place in the machine's queue, the names it hides and the run of a check.

import { placeSize } from '../../../../resources/cloud/rules.mjs';
import { machineOf, namesHider, registryOf } from './names.mjs';
import { openRun } from './run.mjs';
import { ACCOUNT_KEYS, CPU_PROBLEM, MEMORY_PROBLEM, accountFields, imageField, isCpu, isMemory } from './section.mjs';

export const aws = {
  accountKeys: ACCOUNT_KEYS,
  accountFields,
  imageField,
  fullImage: (account, image) => `${registryOf(account)}/${image}`,
  sizes: { isCpu, isMemory, cpuProblem: CPU_PROBLEM, memoryProblem: MEMORY_PROBLEM },
  place: (remote) => ({ machine: machineOf(remote), ...placeSize(remote) }),
  hidesNames: (remote) => namesHider(remote),
  lostStart: (startedBy) => `--started-by ${startedBy}`,
  open: (run) => openRun(run),
};
