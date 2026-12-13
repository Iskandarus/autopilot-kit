// The fixture of the cloud-places cases: the world of the run-on cases with the readers of every place and history line, what held at each run-task, and a drive of the one clock of the queue and the runner.

import { readHistory, readState, settled, turns, untilTrue } from '../../resources/support.mjs';
import { CLOUD } from '../../resources/cloud/support.mjs';
import { started } from '../../checks/remote/support.mjs';
import { modeWorld } from '../run-on/support.mjs';

const STEP_MS = 10 * 1000;

/** The answer of an operation from `given`, as the fake `aws` takes it: one value, a list in order, or a call. */
const answerOf = (given, call, fake, seen) => (typeof given === 'function' ? given(call, fake) : Array.isArray(given) ? given[Math.min(seen, given.length - 1)] : given);

/** The world of `modeWorld(mode)`; `atRun` holds the places at each `run-task`, `cloudPlaces()` those now and `cloudLines()` the history of the cloud. */
export async function cloudWorld(mode, { script = {}, ...options } = {}) {
  const atRun = [];
  let world = null;
  const runTask = (call, fake) => {
    atRun.push({ at: world.queued.clock.now(), places: readState(world.queued.dir) });
    return answerOf(script['ecs run-task'] ?? started(), call, fake, atRun.length - 1);
  };
  world = await modeWorld(mode, { ...options, script: { ...script, 'ecs run-task': runTask } });
  return Object.assign(world, {
    atRun,
    allLines: () => readHistory(world.queued.dir),
    cloudPlaces: () => readState(world.queued.dir).filter(({ resource }) => resource === CLOUD),
    cloudLines: () => readHistory(world.queued.dir).filter(({ resource }) => resource === CLOUD),
  });
}

export const taskStarted = ({ fake }) => untilTrue(() => fake.of('ecs run-task').length > 0, 'the run-task call');

/** Moves the clock 10 s at a time from the `run-task` call until `running` settles; answers its value. */
export async function driveFromRun(world, running) {
  const ran = settled(running);
  await taskStarted(world);
  while (!ran.done && !ran.error) {
    await turns(5);
    if (!ran.done) world.queued.clock.advance(STEP_MS);
  }
  return ran.promise;
}
