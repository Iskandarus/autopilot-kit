// The run of one check of a commit, or of a free command of a tree, on Fargate: the task definition, the archive upload, a run on FARGATE_SPOT and at most one more on FARGATE, the clean-up of every task, upload and temp file, the run's place in the machine's queue and its lines in the machine's history.

import { randomUUID } from 'node:crypto';
import { appendFileSync, createReadStream, createWriteStream, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { cloudMachine, takeCloudPlace } from '../../resources/cloud/place.mjs';
import { PlaceGone } from '../../resources/queue.mjs';
import { run } from '../../shell.mjs';
import { span } from '../run.mjs';
import { awsCaller } from './aws.mjs';
import { CONTAINER, taskDefinition } from './definition.mjs';
import { CODES } from './image/failure.mjs';
import { awaitStop, checkContainer, containerMsOf, interrupted, isEntrypointCode, readTaskLog, startTask, stopTask } from './task.mjs';

const SPOT = 'FARGATE_SPOT';
const ON_DEMAND = 'FARGATE';
const UPLOAD_MS = 20 * 60 * 1000;
const MAX_PRESIGN_SECONDS = 7 * 24 * 60 * 60;
const OWN_TEMP = new URL('./wrappers/own-temp.mjs', import.meta.url);
const BEFORE = new URL('./wrappers/before.mjs', import.meta.url);
const OUTPUTS = new URL('./wrappers/outputs.mjs', import.meta.url);
const OVERRIDES_MOST = 8192;
const RESULTS = { pass: 'passed', fail: 'failed', timedOut: 'timedOut' };

class Stopped extends Error {}

function opened(job) {
  const temp = mkdtempSync(join(tmpdir(), 'autopilot-remote-'));
  const { mask } = job;
  return {
    temp,
    mask,
    aws: awsCaller(job.remote, temp, mask),
    write: (text) => {
      const cleaned = mask.clean(text);
      appendFileSync(job.log, cleaned);
      job.echo?.(cleaned);
    },
    end: (outcome) => appendFileSync(job.log, `=> ${endLine(job.check, outcome)}\n\n`),
    refused: (reason) => ({ result: 'refused', exitCode: null, reason: mask.cut(reason) }),
  };
}

async function archive(job, temp) {
  const tar = join(temp, 'commit.tar');
  const made = run('git', ['archive', '--format=tar', '-o', tar, job.tree ?? job.commit], { cwd: job.root });
  if (!made.ok) throw new Error(`git archive failed: ${(made.stderr || made.stdout).trim()}`);
  const gzipped = join(temp, 'commit.tar.gz');
  await pipeline(createReadStream(tar), createGzip(), createWriteStream(gzipped));
  return gzipped;
}

const wrapped = (script, words) => ['node', '--input-type=module', '-e', readFileSync(script, 'utf8'), '--', ...words];

/** The root of the tree seen from the check's `folder`. */
const rootFrom = (folder) => posix.relative(posix.join('/', folder), '/') || '.';

/** The command of the container: the configured one, for a check with `ownTemp` run by the script that looks at its temp folder, with `before` steps run by the script that runs them first, and with `outputs` run by the script that prints them after. */
function containerCommand({ run: configured, ownTemp, folder }, before = [], outputs = null) {
  const own = ownTemp ? wrapped(OWN_TEMP, configured) : configured;
  const command = before.length > 0 ? wrapped(BEFORE, [JSON.stringify({ root: rootFrom(folder), steps: before }), ...own]) : own;
  return outputs ? wrapped(OUTPUTS, [JSON.stringify(outputs.paths), ...command]) : command;
}

function overridesOf(job, url) {
  const environment = {
    AUTOPILOT_ARCHIVE_URL: url,
    AUTOPILOT_CHECK_FOLDER: job.check.folder,
    AUTOPILOT_LIMIT_SECONDS: String(Math.ceil(job.check.limitMs / 1000)),
    ...(job.commit ? { AUTOPILOT_COMMIT: job.commit } : {}),
    ...(job.outputs ? { AUTOPILOT_OUTPUT_MARK: job.outputs.mark } : {}),
  };
  return { containerOverrides: [{ name: CONTAINER, command: containerCommand(job.check, job.remote.before, job.outputs), environment: Object.entries(environment).map(([name, value]) => ({ name, value })) }] };
}

/** Why the overrides of `job` with the archive's `url` are more than `run-task` takes, or null. */
function overridesFault(job, url) {
  const length = JSON.stringify(overridesOf(job, url)).length;
  return length > OVERRIDES_MOST ? `The overrides of the task take ${length} characters with the command and its steps, more than the ${OVERRIDES_MOST} AWS takes.` : null;
}

function outcomeOf(task, { write, refused }, { line, whole }, check) {
  const container = checkContainer(task);
  const exitCode = container?.exitCode;
  const reasons = [container?.reason, task.stoppedReason].filter(Boolean);
  if (exitCode === 0) return { result: 'pass', exitCode };
  if (reasons.length > 0) write(`${reasons.join('\n')}\n`);
  if (isEntrypointCode(exitCode) && line) return refused(line);
  if (check.free && exitCode === CODES.command && line) return refused(`the image could not start ${JSON.stringify(check.run[0])}`);
  if (isEntrypointCode(exitCode) && !whole) return refused(`the container ended with ${exitCode} and its log could not be read`);
  if (isEntrypointCode(exitCode)) write(`(the code ${exitCode} is taken as the command's: the log holds no autopilot-entrypoint: line)\n`);
  if (Number.isInteger(exitCode)) return { result: 'fail', exitCode };
  return refused(task.stoppedReason || container?.reason || `task ${task.taskArn ?? ''} stopped with no exit code`);
}

/** One run on `capacity`: `{ again: why }` when a Spot run is to go again on FARGATE, else `{ outcome }`. */
async function oneRun(job, open, capacity, clock) {
  const { aws, mask, write, refused } = open;
  if (clock.signal.aborted) throw new Stopped();
  const presigned = await aws(['s3', 'presign', job.object, '--expires-in', String(Math.min(MAX_PRESIGN_SECONDS, Math.max(60, Math.ceil(job.check.limitMs / 1000))))]);
  if (!presigned.ok) return { outcome: refused(presigned.reason) };
  mask.hide(presigned.text);
  if (clock.signal.aborted) throw new Stopped();
  const tooLong = overridesFault(job, presigned.text);
  if (tooLong) return { outcome: refused(tooLong) };
  const { remote } = job;
  const unmarked = job.held?.starting(job.check.limitMs);
  if (unmarked) write(`(the run's place in the machine's queue could not be marked: ${unmarked}; its task starts all the same)\n`);
  const startedAt = clock.now();
  const started = await startTask(aws, {
    cluster: remote.cluster, definition: job.definition, capacity, startedBy: job.family,
    network: { awsvpcConfiguration: { subnets: remote.subnets, securityGroups: [remote.securityGroup], assignPublicIp: 'ENABLED' } },
    overrides: overridesOf(job, presigned.text),
    cut: mask.cut,
  });
  if (started.taskMayHaveStarted) job.taskMayHaveStarted = true;
  if (started.noCapacity && capacity === SPOT) return { again: started.noCapacity };
  if (!started.arn) return { outcome: refused(started.noCapacity ?? started.refused) };
  const entry = { arn: started.arn, stopSent: false, stopped: false };
  job.tasks.push(entry);
  job.held?.started(entry.arn);
  job.capacity = capacity;
  job.containerMs = undefined;
  const onStopSent = (ok) => {
    entry.stopSent = true;
    if (!ok) job.taskLeft.push(entry.arn);
  };
  const waited = await awaitStop(aws, remote.cluster, entry.arn, { limitMs: job.check.limitMs, startedAt, now: clock.now, sleep: clock.sleep, signal: clock.signal, onStopSent });
  if (waited.aborted) throw new Stopped();
  if (waited.lost && waited.ranMs === undefined) return { outcome: refused(waited.lost) };
  entry.stopped = waited.task?.lastStatus === 'STOPPED';
  job.capacity = waited.task?.capacityProviderName ?? capacity;
  job.containerMs = containerMsOf(waited.task);
  const exitCode = waited.ranMs === undefined ? checkContainer(waited.task ?? {})?.exitCode : undefined;
  const complete = exitCode === 0 ? job.outputs?.complete : undefined;
  const { log, line, whole, aborted } = await readTaskLog(aws, job.family, entry.arn, { exitCode, sleep: clock.sleep, signal: clock.signal, complete });
  write((job.outputs ? job.outputs.take(log.lines) : log.lines).map((line) => `${line}\n`).join(''));
  if (log.reason) write(`(the log of the task could not be read: ${log.reason})\n`);
  else if (log.lines.length === 0) write('(the log of the task is empty)\n');
  if (aborted) throw new Stopped();
  if (waited.lost) write(`(the task could not be seen after its stop: ${waited.lost})\n`);
  if (waited.neverRan) return { outcome: refused(`The task was still PENDING at the limit of ${span(job.check.limitMs, job.check.limitMs)}, so the check never ran.`) };
  if (waited.ranMs !== undefined) return { outcome: { result: 'timedOut', exitCode: null, ranMs: waited.ranMs } };
  if (capacity === SPOT && interrupted(waited.task)) return { again: waited.task.stoppedReason || waited.task.stopCode };
  return { outcome: outcomeOf(waited.task, open, { line, whole }, job.check) };
}

/** Waits for the run's place in the queue, `job.waitedMs` being how long, and then tells `job.onPlace`; a signal or a place given up by then ends the run, and a queue that gives none leaves it without one. */
async function waitForPlace(job, open, clock) {
  const from = clock.now();
  try {
    job.held = await takeCloudPlace(job.remote, job.place, { signal: clock.signal });
  } catch (error) {
    job.endedWaiting = clock.signal.aborted || error instanceof PlaceGone;
    if (clock.signal.aborted) throw new Stopped();
    if (job.endedWaiting) throw error;
    open.write(`(the machine's queue gave the run no place: ${error.message}; it goes on without one)\n`);
  } finally {
    job.waitedMs = clock.now() - from;
  }
  job.onPlace?.();
}

/** Writes the started line of the run in the history of `job`, from the moment its place was let in. */
function startLines(job, clock) {
  const { holder, agent, project } = job.place;
  const check = 'kind' in job.check ? { kind: job.check.kind } : { name: job.check.name, command: job.check.run[0], args: job.check.run.slice(1) };
  const place = job.held ? { resource: job.held.resource, place: job.held.key } : {};
  job.runFrom = clock.now();
  job.run = job.history?.start(check, { holder, agent, project, commit: job.commit, machine: cloudMachine(job.remote), ...place }, clock.now) ?? null;
}

/** Writes the finished line of the run of `job` that ended as `outcome`: a refusal is no verdict, with the provider and the time of its last task when one ran. */
function finishLines(job, outcome, clock) {
  const result = outcome.stopped ? 'stopped' : (RESULTS[outcome.result] ?? 'noVerdict');
  const ran = { ...(job.capacity ? { capacity: job.capacity } : {}), ...(Number.isFinite(job.containerMs) ? { containerMs: job.containerMs } : {}) };
  job.run?.finish({ result, exitCode: outcome.exitCode ?? null, ms: clock.now() - job.runFrom, limitMs: job.check.limitMs, why: job.why, ...ran });
}

async function runs(job, open, clock) {
  const { refused } = open;
  const tooLong = overridesFault(job, '');
  if (tooLong) return refused(tooLong);
  await waitForPlace(job, open, clock);
  startLines(job, clock);
  const definition = await taskDefinition(open.aws, job.remote, job.family);
  if (!definition.ok) return refused(definition.reason);
  job.definition = definition.arn;
  const file = await archive(job, open.temp);
  if (clock.signal.aborted) throw new Stopped();
  job.uploadStarted = true;
  const uploaded = await open.aws(['s3', 'cp', file, job.object, '--only-show-errors'], { timeoutMs: UPLOAD_MS });
  if (!uploaded.ok) return refused(uploaded.reason);
  for (const capacity of [SPOT, ON_DEMAND]) {
    const attempt = await oneRun(job, open, capacity, clock);
    if (attempt.outcome) return attempt.outcome;
    open.write(`${attempt.again}\n-- running again on ${ON_DEMAND}\n`);
  }
  return refused('No run was left.');
}

/** The last line of a log: the check by its name as configured, which `ready` looks for, and `outcome`, whose reason is masked. */
const endLine = ({ name, limitMs }, outcome) => ({
  pass: `${name} passed`,
  fail: `${name} failed with ${outcome.exitCode}`,
  timedOut: `${name} timed out after ${span(outcome.ranMs ?? limitMs, limitMs)} (limit ${span(limitMs, limitMs)})`,
  refused: `${name} refused: ${outcome.reason}`,
}[outcome.result]);

async function cleanUp(job, open, outcome) {
  const note = (text) => {
    try {
      open.write(text);
    } catch {}
  };
  for (const task of job.tasks.filter((entry) => !entry.stopSent && (outcome.result === 'refused' || !entry.stopped))) {
    task.stopSent = true;
    let left = true;
    try {
      left = !(await stopTask(open.aws, job.remote.cluster, task.arn, 'The autopilot stopped the check before its end.')) && !task.stopped;
    } catch (error) {
      note(`(the task ${task.arn} could not be stopped: ${error.message})\n`);
    }
    if (left) job.taskLeft.push(task.arn);
  }
  if (!job.uploadStarted) return;
  try {
    const removed = await open.aws(['s3', 'rm', job.object, '--only-show-errors']);
    if (!removed.ok) note(`(the upload could not be removed: ${removed.reason})\n`);
  } catch (error) {
    note(`(the upload could not be removed: ${error.message})\n`);
  }
}

/** The task of `job` that may still run after its end, as its answer names it, or an empty text. */
const leftOf = (job, outcome) => [...job.taskLeft, ...(outcome.result === 'refused' && job.taskMayHaveStarted ? [`--started-by ${job.family}`] : [])].join(', ');

const placeOutcome = ({ result }, signal) => (result === 'pass' ? 'done' : result === 'refused' && signal.aborted ? 'stopped' : 'failed');

/** Runs `job`, of `job.tree` when it names one and else of `job.commit`, its run lines going to `job.history`, its log also to `job.echo` when given and the lines of `job.outputs` to that collector only, and answers its outcome `{ result, exitCode, reason?, stopped? }`, the job holding the tasks it left and whether one may have started unseen; stops, removes and cleans whatever the end. */
export async function runJob(job, clock) {
  Object.assign(job, { tasks: [], taskLeft: [], taskMayHaveStarted: false, capacity: null, containerMs: undefined, uploadStarted: false, held: null, run: null, waitedMs: 0, endedWaiting: false, object: `s3://${job.remote.bucket}/checks/${job.family}/${job.tree ?? job.commit}-${randomUUID()}.tar.gz` });
  const open = opened(job);
  const { refused, mask } = open;
  let outcome = refused('The run ended before its outcome.');
  try {
    open.write(`$ ${job.check.run.join(' ')}\n`);
    outcome = await runs(job, open, clock);
  } catch (error) {
    if (!(error instanceof Stopped)) outcome = refused(error.message);
  } finally {
    try {
      await cleanUp(job, open, outcome);
    } finally {
      await job.held?.end(placeOutcome(outcome, clock.signal), leftOf(job, outcome));
      rmSync(open.temp, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  if (clock.signal.aborted && outcome.result === 'refused') outcome = { ...refused(`Stopped by ${clock.signal.reason} before the check ended.`), stopped: true };
  outcome = { ...outcome, reason: outcome.reason === undefined ? undefined : mask.clean(outcome.reason) };
  finishLines(job, outcome, clock);
  open.end(outcome);
  return outcome;
}
