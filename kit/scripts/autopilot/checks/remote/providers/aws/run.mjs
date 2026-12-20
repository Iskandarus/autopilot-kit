// The run of one check on Fargate: the task definition, the upload of the archive, a task on FARGATE_SPOT and at most one more on FARGATE, and the end of every task and upload it made.

import { randomUUID } from 'node:crypto';
import { awsCaller } from './aws.mjs';
import { CONTAINER, taskDefinition } from './definition.mjs';
import { awaitStop, checkContainer, containerMsOf, interrupted, isNoRoom, readTaskLog, startTask, stopTask } from './task.mjs';

const SPOT = 'FARGATE_SPOT';
const ON_DEMAND = 'FARGATE';
const UPLOAD_MS = 20 * 60 * 1000;
const MAX_PRESIGN_SECONDS = 7 * 24 * 60 * 60;
const OVERRIDES_MOST = 8192;
const STOPPED = { refused: 'The run was stopped.' };

function overridesOf({ command, environment }, url) {
  const variables = { AUTOPILOT_ARCHIVE_URL: url, ...environment };
  return { containerOverrides: [{ name: CONTAINER, command, environment: Object.entries(variables).map(([name, value]) => ({ name, value })) }] };
}

/** Why the overrides of `run` with the archive's `url` are more than `run-task` takes, or null. */
function overridesFault(run, url) {
  const length = JSON.stringify(overridesOf(run, url)).length;
  return length > OVERRIDES_MOST ? `The overrides of the task take ${length} characters with the command and its steps, more than the ${OVERRIDES_MOST} AWS takes.` : null;
}

const presignSeconds = (limitMs) => String(Math.min(MAX_PRESIGN_SECONDS, Math.max(60, Math.ceil(limitMs / 1000))));

/** Starts the task of `held` on `capacity` with a fresh URL of the archive: `{ entry, startedAt }`, `{ again }` with the reason when Spot has no capacity, or `{ answer }` when none started. */
async function startOn(held, capacity) {
  const { run, aws, definition } = held;
  const { remote, mask, signal } = run;
  if (signal.aborted) return { answer: STOPPED };
  const presigned = await aws(['s3', 'presign', held.object, '--expires-in', presignSeconds(run.limitMs)]);
  if (!presigned.ok) return { answer: { refused: presigned.reason } };
  mask.hide(presigned.text);
  if (signal.aborted) return { answer: STOPPED };
  const tooLong = overridesFault(run, presigned.text);
  if (tooLong) return { answer: { refused: tooLong } };
  run.starting();
  const startedAt = run.now();
  const started = await startTask(aws, {
    cluster: remote.cluster, definition, capacity, startedBy: run.family,
    network: { awsvpcConfiguration: { subnets: remote.subnets, securityGroups: [remote.securityGroup], assignPublicIp: 'ENABLED' } },
    overrides: overridesOf(run, presigned.text),
    cut: mask.cut,
  });
  if (started.taskMayHaveStarted) held.told.mayHaveStarted = true;
  if (started.noCapacity && capacity === SPOT) return { again: started.noCapacity };
  if (!started.arn) return { answer: { refused: started.noCapacity ?? started.refused } };
  const entry = { arn: started.arn, stopSent: false, stopped: false };
  held.tasks.push(entry);
  run.started(entry.arn);
  Object.assign(held.told, { capacity, containerMs: undefined });
  return { entry, startedAt };
}

/** The end of the run from the stop of its task, `waited` as `awaitStop` answers it. */
function endOf({ task, lost, ranMs, neverRan }, { limit }) {
  const unseen = lost ? { reasons: [`(the task could not be seen after its stop: ${lost})`] } : {};
  if (neverRan) return { ...unseen, refused: `The task was still PENDING at the limit of ${limit}, so the check never ran.` };
  if (ranMs !== undefined) return { ...unseen, timedOut: true, ranMs };
  const container = checkContainer(task);
  const reasons = [container?.reason, task.stoppedReason].filter(Boolean);
  if (Number.isInteger(container?.exitCode)) return { reasons, exitCode: container.exitCode };
  return { reasons, refused: task.stoppedReason || container?.reason || `task ${task.taskArn ?? ''} stopped with no exit code` };
}

/** One run on `capacity`: `{ again }` with the reason when a Spot run is to go again on FARGATE, else `{ answer }`. */
async function oneRun(held, capacity) {
  const { run, aws, told } = held;
  const { entry, startedAt, ...unstarted } = await startOn(held, capacity);
  if (!entry) return unstarted;
  const onStopSent = (ok) => {
    entry.stopSent = true;
    if (!ok) held.left.push(entry.arn);
  };
  const { now, sleep, signal, limitMs } = run;
  const waited = await awaitStop(aws, run.remote.cluster, entry.arn, { limitMs, startedAt, now, sleep, signal, onStopSent });
  if (waited.aborted) return { answer: STOPPED };
  if (waited.lost && waited.ranMs === undefined) return { answer: { refused: waited.lost } };
  entry.stopped = waited.task?.lastStatus === 'STOPPED';
  Object.assign(told, { capacity: waited.task?.capacityProviderName ?? capacity, containerMs: containerMsOf(waited.task) });
  const exitCode = waited.ranMs === undefined ? checkContainer(waited.task ?? {})?.exitCode : undefined;
  const complete = exitCode === 0 ? run.complete : undefined;
  const { log, whole, aborted } = await readTaskLog(aws, run.family, entry.arn, { exitCode, sleep, signal, complete });
  if (aborted) return { answer: { ...STOPPED, ...log } };
  if (waited.ranMs === undefined && capacity === SPOT && interrupted(waited.task)) {
    run.output(log);
    return { again: waited.task.stoppedReason || waited.task.stopCode };
  }
  return { answer: { ...log, readable: whole, ...endOf(waited, run) } };
}

async function attempts(held) {
  const { run, aws } = held;
  const definition = await taskDefinition(aws, run.remote, run.family);
  if (!definition.ok) return { refused: definition.reason };
  held.definition = definition.arn;
  const file = await run.archive();
  if (run.signal.aborted) return STOPPED;
  held.uploadStarted = true;
  const uploaded = await aws(['s3', 'cp', file, held.object, '--only-show-errors'], { timeoutMs: UPLOAD_MS });
  if (!uploaded.ok) return { refused: uploaded.reason };
  for (const capacity of [SPOT, ON_DEMAND]) {
    const { again, answer } = await oneRun(held, capacity);
    if (answer) return answer;
    run.write(`${again}\n-- running again on ${ON_DEMAND}\n`);
  }
  return { refused: 'No run was left.' };
}

/** Stops every task of `held` not seen stopped, with a run that ended `refused` every task, and removes the upload, each on its own; answers the ARNs that may still run. */
async function endAll({ run, aws, tasks, left, object, uploadStarted }, result) {
  const note = (text) => {
    try {
      run.write(text);
    } catch {}
  };
  for (const task of tasks.filter((entry) => !entry.stopSent && (result === 'refused' || !entry.stopped))) {
    task.stopSent = true;
    let stays = true;
    try {
      stays = !(await stopTask(aws, run.remote.cluster, task.arn, 'The autopilot stopped the check before its end.')) && !task.stopped;
    } catch (error) {
      note(`(the task ${task.arn} could not be stopped: ${error.message})\n`);
    }
    if (stays) left.push(task.arn);
  }
  if (!uploadStarted) return left;
  try {
    const removed = await aws(['s3', 'rm', object, '--only-show-errors']);
    if (!removed.ok) note(`(the upload could not be removed: ${removed.reason})\n`);
  } catch (error) {
    note(`(the upload could not be removed: ${error.message})\n`);
  }
  return left;
}

/** The calls of the contract for `run`; nothing starts before `run()`. */
export function openRun(run) {
  const { remote, family, hash } = run;
  const held = {
    run, aws: awsCaller(remote, run.folder, run.mask), object: `s3://${remote.bucket}/checks/${family}/${hash}-${randomUUID()}.tar.gz`,
    definition: null, uploadStarted: false, tasks: [], left: [], told: {},
  };
  return {
    fault: () => overridesFault(run, ''),
    async run() {
      let answer;
      try {
        answer = await attempts(held);
      } catch (error) {
        answer = { refused: error.message };
      }
      return { ...answer, ...held.told, ...(answer.refused !== undefined && isNoRoom(answer.refused) ? { noRoom: true } : {}) };
    },
    end: (result) => endAll(held, result),
  };
}
