// The run of one check of a commit, or of a free command of a tree, on the provider its section names: its place in the machine's queue, what the provider is given, its log, its end and clean-up whatever happens, and its lines in the machine's history.

import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { takeCloudPlace } from '../../resources/cloud/place.mjs';
import { PlaceGone } from '../../resources/queue.mjs';
import { span } from '../run.mjs';
import { containerCommand, containerEnvironment, mainFolderOf, packed } from './container.mjs';
import { providerOf } from './providers.mjs';
import { outcomeOf } from './verdict.mjs';

const RESULTS = { pass: 'passed', fail: 'failed', timedOut: 'timedOut' };

class Stopped extends Error {}

/** What the runs of `project` share in a cloud: the start of the name of everything they make. */
const familyOf = (project) => `autopilot-${project.replace(/[^\w-]/g, '-')}`;

function opened(job) {
  const temp = mkdtempSync(join(tmpdir(), 'autopilot-remote-'));
  const { mask } = job;
  for (const name of job.secretVariables) mask.hide(process.env[name]);
  const write = (text) => {
    const cleaned = mask.clean(text);
    appendFileSync(job.log, cleaned);
    job.echo?.(cleaned);
  };
  return {
    temp,
    mask,
    write,
    output({ lines, unread }) {
      write((job.outputs ? job.outputs.take(lines) : lines).map((line) => `${line}\n`).join(''));
      if (unread) write(`(the log of the task could not be read: ${unread})\n`);
      else if (lines.length === 0) write('(the log of the task is empty)\n');
    },
    end: (outcome) => appendFileSync(job.log, `=> ${endLine(job.check.free ? { ...job.check, name: mask.clean(job.check.name) } : job.check, outcome)}\n\n`),
    refused: (reason) => ({ result: 'refused', exitCode: null, reason: mask.cut(reason) }),
    calls: null,
    begun: false,
    unnamed: false,
    broke: false,
  };
}

/** What a provider gets for one run; each field is described in the reference, under The contract of a provider. */
function givenTo(job, open, { now, sleep, signal }) {
  const { check, remote, family } = job;
  const { temp, mask, write, output } = open;
  return {
    id: `${family}-${randomBytes(6).toString('hex')}`,
    family,
    hash: job.tree ?? job.commit,
    remote,
    command: containerCommand(job),
    environment: containerEnvironment(job),
    secretVariables: job.secretVariables,
    limitMs: check.limitMs,
    limit: span(check.limitMs, check.limitMs),
    folder: temp,
    archive: () => packed(job, temp),
    main: () => mainFolderOf(job.root),
    complete: job.outputs?.complete,
    now,
    sleep,
    signal,
    mask,
    write,
    output,
    starting(livesMs) {
      open.unnamed = true;
      const unmarked = job.held?.starting(check.limitMs, livesMs);
      if (unmarked) write(`(the run's place in the machine's queue could not be marked: ${unmarked}; its task starts all the same)\n`);
    },
    started(name) {
      open.unnamed = false;
      if (!job.started.includes(name)) job.started.push(name);
      job.held?.started(name);
    },
  };
}

/** Waits for the run's place in the queue, `job.waitedMs` being how long, and then tells `job.onPlace`; a signal or a place given up by then ends the run, and a queue that gives none leaves it without one. */
async function waitForPlace(job, open, clock) {
  const from = clock.now();
  try {
    job.held = await takeCloudPlace(job.size, job.place, { signal: clock.signal });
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
  job.run = job.history?.start(check, { holder, agent, project, commit: job.commit, machine: job.size.machine, ...place }, clock.now) ?? null;
}

/** Writes the finished line of the run of `job` that ended as `outcome`: a refusal is no verdict, with the capacity and the time of its last container when one ran, and the reason as `noRoom` when the provider says the cloud had no room for it. */
function finishLines(job, outcome, clock) {
  const result = outcome.stopped ? 'stopped' : (RESULTS[outcome.result] ?? 'noVerdict');
  const ran = { ...(job.capacity ? { capacity: job.capacity } : {}), ...(Number.isFinite(job.containerMs) ? { containerMs: job.containerMs } : {}) };
  job.run?.finish({ result, exitCode: outcome.exitCode ?? null, ms: clock.now() - job.runFrom, limitMs: job.check.limitMs, why: job.why, ...ran, ...(result === 'noVerdict' && job.noRoom ? { noRoom: outcome.reason } : {}) });
}

/** What the container of a run ran on as every text of the run takes it, or null when the provider gives no text. */
const capacityOf = ({ capacity }, mask) => (typeof capacity === 'string' ? mask.cut(capacity) || null : null);

async function answerOf(open) {
  try {
    return (await open.calls.run()) ?? {};
  } catch (error) {
    open.broke = true;
    throw error;
  }
}

async function runs(job, open, clock) {
  const provider = providerOf(job.remote);
  try {
    job.size = provider.place(job.remote, { project: job.project, account: job.account });
    open.calls = provider.open(givenTo(job, open, clock));
  } finally {
    open.write(`$ ${job.check.run.join(' ')}\n`);
  }
  const fault = await open.calls.fault();
  if (fault) return open.refused(fault);
  await waitForPlace(job, open, clock);
  startLines(job, clock);
  open.begun = true;
  const answer = await answerOf(open);
  Object.assign(job, { capacity: capacityOf(answer, open.mask), containerMs: answer.containerMs, taskMayHaveStarted: answer.mayHaveStarted === true, noRoom: answer.noRoom === true });
  if (answer.lines) open.output(answer);
  return outcomeOf(answer, job.check, open);
}

/** The last line of a log: the check by its name, as configured when `ready` looks for it and masked for a free command, and `outcome`, whose reason is masked. */
const endLine = ({ name, limitMs }, outcome) => ({
  pass: `${name} passed`,
  fail: `${name} failed with ${outcome.exitCode}`,
  timedOut: `${name} timed out after ${span(outcome.ranMs ?? limitMs, limitMs)} (limit ${span(limitMs, limitMs)})`,
  refused: `${name} refused: ${outcome.reason}`,
}[outcome.result]);

/** Ends a run that had begun and notes in `job` what may still run: what the provider names, when its end itself failed on a run with no exit code whatever the run had started, and a start a run that threw left with no name. */
async function endCalls(job, open, outcome) {
  if (!open.begun) return;
  try {
    const left = await open.calls.end(outcome.result);
    if (!Array.isArray(left)) throw new Error('the provider answered with no list of what may still run');
    job.taskLeft = [...left];
  } catch (error) {
    if (outcome.exitCode === null) job.taskLeft = [...job.started];
    try {
      open.write(`(the run could not be ended: ${error.message})\n`);
    } catch {}
  }
  if (open.broke && open.unnamed && job.taskLeft.every((name) => job.started.includes(name))) job.taskMayHaveStarted = true;
}

/** The names under which the run of `job` may still go on after its end, the words for a start whose answer was lost among them. */
export const leftOf = (job, outcome) => [...job.taskLeft, ...(outcome.result === 'refused' && job.taskMayHaveStarted ? [providerOf(job.remote).lostStart(job.family)] : [])];

const placeOutcome = ({ result }, signal) => (result === 'pass' ? 'done' : result === 'refused' && signal.aborted ? 'stopped' : 'failed');

/** Runs `job`, of `job.tree` when it names one and else of `job.commit`, for `job.project`, whose configuration names its `job.secretVariables`, with the entry `job.account` of the machine's file when its section came from one, its run lines going to `job.history`, its log also to `job.echo` when given and the lines of `job.outputs` to that collector only, and answers its outcome `{ result, exitCode, reason?, stopped? }`, the job holding what it left and whether a container may have started unseen; ends and cleans whatever the end. */
export async function runJob(job, clock) {
  Object.assign(job, { family: familyOf(job.project), size: null, started: [], taskLeft: [], taskMayHaveStarted: false, capacity: null, containerMs: undefined, noRoom: false, held: null, run: null, waitedMs: 0, endedWaiting: false });
  const open = opened(job);
  const { refused, mask } = open;
  let outcome = refused('The run ended before its outcome.');
  try {
    outcome = await runs(job, open, clock);
  } catch (error) {
    if (!(error instanceof Stopped)) outcome = refused(error.message);
  } finally {
    await endCalls(job, open, outcome);
    try {
      rmSync(open.temp, { recursive: true, force: true, maxRetries: 3 });
    } finally {
      await job.held?.end(placeOutcome(outcome, clock.signal), leftOf(job, outcome).join(', '));
    }
  }
  if (clock.signal.aborted && outcome.result === 'refused') outcome = { ...refused(`Stopped by ${clock.signal.reason} before the check ended.`), stopped: true };
  outcome = { ...outcome, reason: outcome.reason === undefined ? undefined : mask.clean(outcome.reason) };
  finishLines(job, outcome, clock);
  open.end(outcome);
  return outcome;
}
