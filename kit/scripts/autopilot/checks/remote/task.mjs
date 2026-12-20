// One Fargate task of a remote check: started on a capacity provider, polled on the step's own clock to its stop or its limit, stopped, and its log read.

import { randomUUID } from 'node:crypto';
import { CONTAINER, LOG_GROUP } from './definition.mjs';

const POLL_MS = 10 * 1000;
const FAILED_POLLS = 3;
const STOP_WAIT_MS = 5 * 60 * 1000;
const LOG_PAGES = 1000;
const NO_CAPACITY = /capacity is unavailable|insufficient\b.*\bcapacity|no (spot )?capacity/i;
const ENTRYPOINT_CODES = [120, 121, 122, 123, 125];
const ENTRYPOINT_MARK = 'autopilot-entrypoint: ';
const REREAD_WAITS_MS = [5 * 1000, 10 * 1000];
const NO_STREAM = /ResourceNotFoundException|log stream does not exist/i;

const taskIdOf = (arn) => arn.split('/').at(-1);

const failureLine = (failures = []) => failures.map(({ reason, detail }) => (detail ? `${reason} (${detail})` : reason)).filter(Boolean).join('; ');

/** Starts the task, asking once more with the same client token when the answer is lost, its reasons cut by `cut`: `{ arn }`, `{ noCapacity: reason }` or `{ refused: reason }`, the last two with `taskMayHaveStarted` when a lost answer leaves it unknown whether a task started. */
export async function startTask(aws, { cluster, definition, capacity, network, overrides, startedBy, cut }) {
  const args = [
    'ecs', 'run-task', '--cluster', cluster, '--task-definition', definition, '--count', '1',
    '--capacity-provider-strategy', `capacityProvider=${capacity},weight=1`,
    '--network-configuration', aws.parameter(network),
    '--overrides', aws.parameter(overrides),
    '--started-by', startedBy,
    '--client-token', randomUUID(),
  ];
  let answer = await aws(args, { json: true });
  const lostOnce = answer.lost === true;
  if (lostOnce) answer = await aws(args, { json: true });
  if (answer.lost) return { refused: cut(`A task may have started under --started-by ${startedBy}: ${cut(answer.reason)}`), taskMayHaveStarted: true };
  const arn = answer.ok ? answer.json.tasks?.[0]?.taskArn : null;
  if (arn) return { arn };
  const line = cut((answer.ok ? failureLine(answer.json.failures) : answer.reason) || 'aws ecs run-task started no task.');
  return { [NO_CAPACITY.test(line) ? 'noCapacity' : 'refused']: line, ...(lostOnce ? { taskMayHaveStarted: true } : {}) };
}

export async function stopTask(aws, cluster, arn, why) {
  const answer = await aws(['ecs', 'stop-task', '--cluster', cluster, '--task', arn, '--reason', why], { json: true });
  return answer.ok;
}

async function describe(aws, cluster, arn) {
  const answer = await aws(['ecs', 'describe-tasks', '--cluster', cluster, '--tasks', arn], { json: true });
  if (!answer.ok) return { reason: answer.reason };
  const task = answer.json.tasks?.[0];
  return task ? { task } : { reason: failureLine(answer.json.failures) || `aws ecs describe-tasks did not name task ${taskIdOf(arn)}.` };
}

/** True when a Spot task stopped by an interruption or for want of capacity, so the run goes again on FARGATE. */
export const interrupted = (task) => task.stopCode === 'SpotInterruption' || NO_CAPACITY.test(task.stoppedReason ?? '');

export const checkContainer = (task) => (task.containers ?? []).find(({ name }) => name === CONTAINER) ?? null;

const hasRun = (task) => Boolean(task?.startedAt) || Number.isInteger(checkContainer(task ?? {})?.exitCode);

/** Polls the task to its stop and stops it once past `limitMs`: `{ task, ranMs?, lost? }`, `{ stopFailed, ranMs }`, `{ lost }` after FAILED_POLLS failed polls, or `{ aborted }`; with `ranMs`, `neverRan` says the task was still PENDING at the limit. */
export async function awaitStop(aws, cluster, arn, { limitMs, startedAt, now, sleep, signal, onStopSent }) {
  let failed = 0;
  let ranMs = null;
  let status = null;
  const pastLimit = (fields) => ({ ...fields, ranMs, neverRan: status === 'PENDING' && !hasRun(fields.task) });
  for (;;) {
    try {
      await sleep(POLL_MS, signal);
    } catch {
      return { aborted: true };
    }
    if (ranMs === null && now() - startedAt >= limitMs) {
      ranMs = now() - startedAt;
      const stopped = await stopTask(aws, cluster, arn, 'The autopilot stopped the check past its limit.');
      onStopSent(stopped);
      if (!stopped) return pastLimit({ stopFailed: true });
    }
    const seen = await describe(aws, cluster, arn);
    if (seen.task?.lastStatus === 'STOPPED') return ranMs === null ? { task: seen.task } : pastLimit({ task: seen.task });
    if (ranMs === null) status = seen.task?.lastStatus ?? status;
    failed = seen.task ? 0 : failed + 1;
    if (failed >= FAILED_POLLS) return ranMs === null ? { lost: seen.reason } : pastLimit({ task: { lastStatus: 'STOPPING' }, lost: seen.reason });
    if (ranMs !== null && now() - startedAt - ranMs >= STOP_WAIT_MS) return pastLimit({ task: seen.task ?? { lastStatus: 'STOPPING' } });
  }
}

/** The messages of the task's log stream in order: `{ lines }`, or `{ lines, reason }` when a page could not be read. */
export async function readLog(aws, family, arn) {
  const stream = `${family}/${CONTAINER}/${taskIdOf(arn)}`;
  const lines = [];
  let token = null;
  for (let page = 0; page < LOG_PAGES; page += 1) {
    const answer = await aws(['logs', 'get-log-events', '--log-group-name', LOG_GROUP, '--log-stream-name', stream, '--start-from-head', ...(token ? ['--next-token', token] : [])], { json: true });
    if (!answer.ok) return NO_STREAM.test(answer.stderr ?? answer.reason) ? { lines } : { lines, reason: answer.reason };
    lines.push(...(answer.json.events ?? []).map(({ message }) => message));
    const next = answer.json.nextForwardToken ?? null;
    if (next === null || next === token) break;
    token = next;
  }
  return { lines };
}

const isWhole = (log) => !log.reason && log.lines.some((line) => line.trim());

function entrypointLine(log) {
  if (log.reason) return null;
  const last = log.lines.map((line) => line.replace(/\r+$/, '')).filter((line) => line.trim()).at(-1);
  return last?.startsWith(ENTRYPOINT_MARK) ? last : null;
}

/** Reads the log of the task and, for a stop with a code the entrypoint ends with, or one `complete(log)` is asked of, up to twice more after waits of 5 and 10 seconds while its last message is not the entrypoint's line or `complete` is false: `{ log, line, whole, aborted }`, `log` the read with the entrypoint's line, else a complete one, else the one with most messages, `whole` true when a read was whole and held a message, `aborted` true when a wait was ended by `signal`. */
export async function readTaskLog(aws, family, arn, { exitCode, sleep, signal, complete }) {
  const settled = ENTRYPOINT_CODES.includes(exitCode) ? entrypointLine : complete;
  let log = await readLog(aws, family, arn);
  let kept = log;
  let whole = isWhole(log);
  for (const wait of settled ? REREAD_WAITS_MS : []) {
    if (settled(log)) break;
    try {
      await sleep(wait, signal);
    } catch {
      return { log: kept, line: null, whole, aborted: true };
    }
    log = await readLog(aws, family, arn);
    whole ||= isWhole(log);
    if (log.lines.length > kept.lines.length) kept = log;
  }
  const line = entrypointLine(log);
  return { log: line || complete?.(log) ? log : kept, line, whole, aborted: false };
}

export const isEntrypointCode = (exitCode) => ENTRYPOINT_CODES.includes(exitCode);

/** `line` without the mark of the entrypoint's own lines. */
export const withoutEntrypointMark = (line) => (line.startsWith(ENTRYPOINT_MARK) ? line.slice(ENTRYPOINT_MARK.length) : line);

const timeOf = (value) => (typeof value === 'number' ? value * 1000 : Date.parse(value ?? ''));

/** The time the task ran, from its `startedAt` to its `executionStoppedAt`, else its `stoppedAt`, in ms; undefined when it cannot be told. */
export function containerMsOf(task = {}) {
  const from = timeOf(task.startedAt);
  const to = timeOf(task.executionStoppedAt ?? task.stoppedAt);
  return Number.isFinite(from) && Number.isFinite(to) && to >= from ? Math.round(to - from) : undefined;
}
