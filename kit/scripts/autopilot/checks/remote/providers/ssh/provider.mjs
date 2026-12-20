// A Linux server with Docker reached over SSH as a provider of the contract: the fields it adds to the configuration, its place in the machine's queue, the name it hides and the run of a check.

import { placeSize } from '../../../../resources/cloud/rules.mjs';
import { nameOf } from './folder.mjs';
import { hostHider, machineOf } from './names.mjs';
import { openRun } from './run.mjs';
import { ACCOUNT_KEYS, CPU_PROBLEM, MEMORY_PROBLEM, accountFields, imageField, isCpu, isMemory } from './section.mjs';

/** The size of one run, which is all its server takes at once when the section names no other number. */
function sizeOf(remote) {
  const size = placeSize(remote);
  return { capacity: size.vcpu, ...size };
}

export const ssh = {
  accountKeys: ACCOUNT_KEYS,
  accountFields,
  imageField,
  fullImage: (account, image) => image,
  sizes: { isCpu, isMemory, cpuProblem: CPU_PROBLEM, memoryProblem: MEMORY_PROBLEM },
  place: (remote) => ({ machine: machineOf(remote), ...sizeOf(remote) }),
  hidesNames: hostHider,
  lostStart: (startedBy) => `docker ps --filter name=${nameOf(startedBy)}`,
  open: openRun,
};
