// The fixture of the cloud-or-computer cases: the cloud world with this computer named PC-1, the gates called with their flags, the places of other sessions, and the runs a history holds.

import { hostname } from 'node:os';
import { dirname } from 'node:path';
import { plainFolder } from '../../../heavy/catalogue/folder.mjs';
import { startRun } from '../../../resources/history/runs.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { steps } from '../../../skill.mjs';
import { json } from '../../checks/remote/support.mjs';
import { AWS, CLOUD, cloudPlace } from '../../resources/cloud/support.mjs';
import { runLines } from '../../resources/history/lines.mjs';
import { readState, request } from '../../resources/support.mjs';
import { cloudWorld } from '../cloud-places/support.mjs';
import { HOLDER, ISSUE, MINUTE, PR } from '../ready/support.mjs';

export const PC = 'PC-1';
export const VCPU_LIMIT = "You've reached the limit on the number of vCPUs you can run concurrently";

export const refusedWith = (reason) => json({ tasks: [], failures: [{ reason }] });

/** Names the computer of `world` PC-1 in its queue and gives it the readers of the cases. */
export function onPc(world) {
  const { dir, clock } = world.queued;
  const queue = openQueue({ dir, now: clock.now, sleep: world.sleep ?? clock.sleep, wait: clock.wait, alive: () => true, watch: null, machine: PC });
  world.queued.queue = queue;
  world.context.queue = queue;
  return Object.assign(world, {
    waiting: () => readState(dir).filter(({ holder, state }) => holder === HOLDER && state === 'waiting').map(({ resource }) => resource),
    cpuJoins: () => world.lines().filter(({ event, holder }) => event === 'joined' && holder === HOLDER).length,
    finished: () => runLines(dir).filter(({ event }) => event === 'finished'),
    hold: (minutes) => queue.enqueue(request('another', { minutes })),
    fill: (minutes, extra) => queue.enqueue(cloudPlace('another', { vcpu: 4, capacity: 4, minutes, ...extra })),
  });
}

/** Writes the refusal of a run of another session in the cloud for want of vCPU into the history of `world`. */
export const refusedElsewhere = (world) => ranBefore(world, 'suite of another project', 0, { machine: AWS, count: 1, result: 'noVerdict', noRoom: VCPU_LIMIT });

/** The cloud world of `mode`, in `hybrid` unless it names another. */
export const choiceWorld = async (mode = {}, options) => onPc(await cloudWorld({ runOn: 'hybrid', ...mode }, options));

/** Each gate called in a world with `flags`. */
export const FLAGGED = [
  { gate: 'checks N', call: (world, ...flags) => steps.checks(world.context, [String(ISSUE), ...flags]) },
  { gate: 'baseline', call: (world, ...flags) => steps.baseline(world.context, flags) },
  { gate: 'ready', call: (world, ...flags) => steps.ready(world.context, [String(ISSUE), String(PR), ...flags, 'Adds', 'gates.']) },
];

/** Writes `count` finished runs of the check `name` of `minutes` each into the history of `world`: here, or on the cloud `machine`. */
export function ranBefore(world, name, minutes, { machine = null, count = 5, result = 'passed', ...end } = {}) {
  const where = machine ? { machine, resource: `cloud:${machine}` } : { machine: hostname(), resource: 'cpu' };
  for (let run = 0; run < count; run += 1) {
    startRun(world.queued.dir, { repo: plainFolder(dirname(world.github.commonDir)), kind: name, command: name, ...where }, { now: world.queued.clock.now })
      .finish({ result, ms: minutes * MINUTE, ...end });
  }
}

export { AWS, CLOUD };
