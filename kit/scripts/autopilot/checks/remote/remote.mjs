#!/usr/bin/env node
// Runs one configured check of a commit in a one-off container of the provider the project's remote section names and prints one JSON line, as a local run answers: the result, the exit code, the log, the capacity and the seconds.
//   node scripts/autopilot/checks/remote/remote.mjs <check> [<commit>]
//   <commit> is a name in the folder the command is started in, HEAD by default; the configuration, the log and the archive are those of the main folder.
//   Exits 0 on pass, 1 on fail, timedOut or refused, and 2 when autopilot.config.json does not load. The container it runs to is described in .claude/skills/autopilot/references/remote-checks.md.

import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { config, openProject, projectName } from '../../config/active.mjs';
import { ConfigError } from '../../config/load.mjs';
import { logPath } from '../../gates.mjs';
import { historyOf } from '../../heavy/history/store.mjs';
import { placeFields } from '../../heavy/run/places.mjs';
import { git, run } from '../../shell.mjs';
import { changedFiles, namedFiles } from '../changes.mjs';
import { wholeSection } from './account/entry.mjs';
import { runJob } from './job.mjs';
import { masker } from './masker.mjs';

const USAGE = 'remote.mjs <check> [<commit>]';
const MINUTE_MS = 60 * 1000;
const SHORT_SHA = 7;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'];

/** Every configured check as `{ name, run, ownTemp, folder, limitMs }`, named as the gates name them. */
function configuredChecks() {
  const { form, always, areas } = config().checks;
  const own = (folder, suffix = '') => (check) => ({ name: `${check.name}${suffix}`, run: check.run, ownTemp: check.ownTemp, folder, limitMs: Math.round(check.timeoutMinutes * MINUTE_MS) });
  return [own('')(form), ...always.map(own('')), ...areas.flatMap((area) => area.checks.map(own(area.folder, area.label ? ` (${area.label})` : '')))];
}

function commitOf(folder, name) {
  if (name.startsWith('-')) return null;
  const found = run('git', ['rev-parse', '--verify', '--quiet', `${name}^{commit}`], { cwd: folder });
  return found.ok ? found.stdout.trim() : null;
}

/** What a run of `commit` leaves out of `folder`, or undefined when `commit` is not its HEAD or it has no changes. */
function notTestedIn(folder, commit) {
  if (commitOf(folder, 'HEAD') !== commit) return undefined;
  const files = changedFiles(folder);
  if (files === null) return 'the uncommitted changes, if there are any: git could not list them';
  return files.length > 0 ? `the uncommitted changes of ${namedFiles(files)}` : undefined;
}

/** The one configured check called `name` as `{ check }`, or `{ reason }` when none or several are. */
function checkNamed(name) {
  const checks = configuredChecks();
  const found = checks.filter((candidate) => candidate.name === name);
  if (found.length === 0) return { reason: `No check is named "${name}"; the checks are: ${checks.map((known) => known.name).join(', ')}.` };
  if (found.length > 1) return { reason: `${found.length} checks are named "${name}", in the folders ${found.map(({ folder }) => folder || '.').join(', ')}; give their areas a label to tell them apart.` };
  return { check: found[0] };
}

/** The job of `check`, or of the configured check called `name`, at `root`, its commit named in `folder`, or `{ reason }` when nothing can run. */
function jobOf(root, folder, { check: given, name = given.name, commit: commitName }) {
  const { remote: section, secretVariables } = config();
  if (!section) return { reason: 'autopilot.config.json names no remote section.', name };
  const { check, reason } = given ? { check: given } : checkNamed(name);
  if (!check) return { reason, name };
  const commit = commitOf(folder, commitName);
  if (!commit) return { reason: `There is no commit ${commitName} in this repository.`, name };
  const { remote, hideNames, account, reason: fault } = wholeSection(section);
  if (!remote) return { reason: fault, name };
  return { job: { root, remote, account, project: projectName(), secretVariables, mask: masker(hideNames), check, commit } };
}

const line = (fields) => `${JSON.stringify(fields)}\n`;

function answerFields({ ok = false, result, reason, check, commit = null, exitCode = null, log = null, capacity = null, seconds, taskLeft = [], taskMayHaveStarted = false, startedBy, stopped = false, waiting = false, notTested }) {
  return {
    ok, result, ...(reason === undefined ? {} : { reason }), check, commit, exitCode, log, capacity, seconds,
    ...(taskLeft.length > 0 ? { taskLeft: taskLeft.join(', ') } : {}),
    ...(taskMayHaveStarted ? { taskMayHaveStarted: true, startedBy } : {}),
    ...(stopped ? { stopped: true } : {}),
    ...(waiting ? { waiting: true } : {}),
    ...(notTested === undefined ? {} : { notTested }),
  };
}

/** Watches `signals` for one that ends the run: `{ signal, dispose() }`, whose signal aborts with its name. */
export function watchSignals(signals = process) {
  const controller = new AbortController();
  const handlers = SIGNALS.map((name) => [name, () => controller.abort(name)]);
  for (const [name, handler] of handlers) signals.on(name, handler);
  return { signal: controller.signal, dispose: () => handlers.forEach(([name, handler]) => signals.off(name, handler)) };
}

function ownLog(root, job) {
  const path = logPath(root, `remote-${job.check.name.split(/[^\w.]+/).filter(Boolean).join('-')}-${job.commit.slice(0, SHORT_SHA)}-${randomUUID().slice(0, 8)}.log`);
  writeFileSync(path, '');
  return path;
}

/** How the step names its own place in the machine's queue, for the limit of its check. */
const ownPlace = ({ check, commit }) => placeFields({ step: 'remote', what: `remote ${commit.slice(0, SHORT_SHA)}: ${check.name}`, minutes: check.limitMs / MINUTE_MS });

/** Runs `{ check, commit }`, the check as `{ name, run, ownTemp?, folder, limitMs }` or the `name` of a configured one, at `root` and answers the fields of its JSON line, never throwing; with `log` its log is appended to that file, with `startedIn` its commit is named in that folder and `notTested` names the changes there, with `signal` that ends it in place of the watch of `signals`, and with `place` its place in the machine's queue is named by those fields, in that `queue`, and with `onPlace` that is called once the run holds its place or goes on without one; the wait for it is in no `seconds`. Its run lines go to `history`, else to the history of the repository at `root`, the finished one with `why` it was sent to the cloud when given. */
export async function runRemote(request, { root, startedIn = null, log = null, now = Date.now, sleep = (ms, signal) => delay(ms, undefined, { signal }), signals, signal = null, place = null, onPlace = null, history = null, why } = {}) {
  const started = now();
  const seconds = (waitedMs = 0) => Math.round((now() - started - waitedMs) / 1000);
  const { job, reason, name } = jobOf(root, startedIn ?? root, request);
  if (!job) return answerFields({ result: 'refused', reason, check: name ?? null, seconds: seconds() });
  job.log = log ?? ownLog(root, job);
  job.place = place ?? ownPlace(job);
  job.onPlace = onPlace;
  job.why = why;
  job.history = history ?? historyOf(root, { commit: job.commit, dir: job.place.queue?.dir });
  const uncommitted = startedIn === null ? undefined : notTestedIn(startedIn, job.commit);
  const notTested = uncommitted && job.mask.clean(uncommitted);
  const taskLeft = () => job.taskLeft?.map((name) => job.mask.clean(name));
  const watch = signal ? null : watchSignals(signals);
  const stop = signal ?? watch.signal;
  try {
    const outcome = await runJob(job, { now, sleep, signal: stop });
    const { result, exitCode } = outcome;
    return answerFields({ ok: result === 'pass', result, reason: outcome.reason, check: job.check.name, commit: job.commit, exitCode, log: job.log, capacity: job.capacity, seconds: seconds(job.waitedMs), taskLeft: taskLeft(), taskMayHaveStarted: result === 'refused' && job.taskMayHaveStarted, startedBy: job.family, stopped: outcome.stopped, waiting: job.endedWaiting, notTested });
  } catch (error) {
    return unexpectedFields(error, { mask: job.mask, check: job.check.name, commit: job.commit, log: job.log, capacity: job.capacity, seconds: seconds(job.waitedMs), taskLeft: taskLeft(), taskMayHaveStarted: job.taskMayHaveStarted, startedBy: job.family, stopped: stop.aborted, waiting: job.endedWaiting, notTested });
  } finally {
    watch?.dispose();
  }
}

/** Runs the check `argv` names at `root` and writes its JSON line to `out`; answers the exit code. */
export async function remoteCheck([name, commit = 'HEAD', ...rest], { out = (text) => process.stdout.write(text), ...options } = {}) {
  const usable = name && rest.length === 0;
  const answer = usable ? await runRemote({ name, commit }, options) : answerFields({ result: 'refused', reason: `Name the check and the commit: ${USAGE}.`, check: null, seconds: 0 });
  out(line(answer));
  return answer.result === 'pass' ? 0 : 1;
}

function unexpectedFields(error, { mask = masker(), check = process.argv[2] ?? null, seconds = 0, ...fields } = {}) {
  return answerFields({ result: 'refused', reason: mask.cut(error?.message ?? error), check, seconds, ...fields });
}

/** The refused JSON line of an error no step answered, its reason masked by `mask`. */
export const unexpected = (error, options) => line(unexpectedFields(error, options));

async function main() {
  let root;
  try {
    root = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']));
    openProject(root);
  } catch (error) {
    process.stdout.write(unexpected(error));
    process.exitCode = error instanceof ConfigError ? 2 : 1;
    return;
  }
  try {
    process.exitCode = await remoteCheck(process.argv.slice(2), { root, startedIn: process.cwd() });
  } catch (error) {
    process.stdout.write(unexpected(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
