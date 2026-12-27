// The command every session and agent on the machine uses to take its turn on a shared resource; the reference of the autopilot skill, references/resources.md, says how.
//   join <resource> [place options]   waits for the turn and prints the place as JSON
//   run <resource> [place options] [--below-normal] [--temp own|machine] [--cwd <folder>] [--kind <name>] [--why <reason>] -- <command> [args...]
//   run <resource> [place options] --run <name of a heavy run> --cwd <worktree> [--main] [--why <reason>]   the command, args and priority come from the catalogue of runs
//   past the project's limit here a cpu run goes to the cloud, see cloud/move.mjs; --why keeps it here to its own end
//   run cloud [--holder, --agent, --project, --what, --minutes] [--cwd <folder>] [--kind <name>] [--why "<reason>"] [--out <path>]... -- <command> [args...]   the worktree as it stands, in the project's cloud, each --out a file it brings back
//   leave | release [--outcome done|failed|stopped] | heartbeat [--minutes <n>]   with --key <key>, or --holder and --resource
//   kinds [--kind <part>] [--json]   the kinds of runs of this repository in the last 14 days: where the last ones ran, how long they took, and where the next goes
//   list [--json] [--resource <resource>]
//   history [--hours <n> | --all] [--resource <resource>] [--holder <part>] [--project <name>] [--kind <part>] [--json]   one row per run, 24 hours unless told
// Place options: --holder <session> --agent <role> --project <name> --what <words> --minutes <expected> --pid <pid> --exclusive | --shared | --short | --alone | --whole.
// On cpu, --short is a use of at most 3 minutes beside a heavy place, and --alone an exclusive place with no short one beside it; --whole, on cpu or with join on cloud:<machine>, waits until nothing else holds that machine and keeps every later place on it waiting.

import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config as activeConfig, runOn } from '../config/active.mjs';
import { ConfigMissing, loadConfig } from '../config/load.mjs';
import { NamedRunError, namedRun } from '../heavy/catalogue/named.mjs';
import { historyOf } from '../heavy/history/store.mjs';
import { kindLine, kindsOf } from '../heavy/history/kinds.mjs';
import { runHooks, seenCheck } from '../heavy/run/record.mjs';
import { storesOf } from '../heavy/run/stores.mjs';
import { git } from '../shell.mjs';
import { runWithLimit } from './cloud/move.mjs';
import { lookNow } from './cloud/choice.mjs';
import { CLOUD_RUN, NotForCloud, projectNameOf, repositoryOf, runInCloud } from './cloud/run.mjs';
import { UsageError, kindOf, number, placeOf } from './command/place.mjs';
import { unsentFile } from './command/unsent.mjs';
import { kindName } from './kinds.mjs';
import { openHistory } from './history/history.mjs';
import { filtered, printed, rowsOf } from './history/print.mjs';
import { checkTempWord, wantsOwnTemp } from '../own-temp/choice.mjs';
import { WholeRefused, openQueue } from './queue.mjs';
import { OUTCOMES } from './rules.mjs';
import { PLACE_VARIABLE, STOPPED_CODE, oneAttemptMessage } from './run.mjs';
import { keptWords } from './secrets/words.mjs';
import { resourcesDir } from './store.mjs';

const VALUED = ['retry', 'holder', 'agent', 'project', 'what', 'minutes', 'pid', 'key', 'resource', 'outcome', 'cwd', 'run', 'kind', 'hours', 'why', 'temp'];
const REPEATED = ['out'];
const FLAGS = ['exclusive', 'shared', 'short', 'alone', 'whole', 'json', 'below-normal', 'main', 'all'];
const USAGE = 2;
const RELEASED = OUTCOMES.filter((outcome) => outcome !== 'stale');

function parse(argv) {
  const dash = argv.indexOf('--');
  const own = dash === -1 ? argv : argv.slice(0, dash);
  const options = { positional: [], tail: dash === -1 ? null : argv.slice(dash + 1) };
  for (let index = 0; index < own.length; index += 1) {
    const word = own[index];
    if (!word.startsWith('--')) options.positional.push(word);
    else if (word === '--then') {
      options.then = own.slice(index + 1);
      break;
    } else if (FLAGS.includes(word.slice(2))) options[word.slice(2)] = true;
    else if (VALUED.includes(word.slice(2)) && index + 1 < own.length) options[word.slice(2)] = own[(index += 1)];
    else if (REPEATED.includes(word.slice(2)) && index + 1 < own.length) options[word.slice(2)] = [...(options[word.slice(2)] ?? []), own[(index += 1)]];
    else throw new UsageError(`unknown option or missing value: ${word}`);
  }
  return options;
}

function keysOf(queue, options) {
  if (options.key) return [options.key];
  if (!options.holder || !options.resource) throw new UsageError('name the place with --key, or with --holder and --resource');
  return queue.list().filter((row) => row.key && row.holder === options.holder && row.resource === options.resource).map((row) => row.key);
}

const pad = (value) => String(value).padStart(2, '0');
const clock = (iso) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '?' : `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

function listLines(rows) {
  if (rows.length === 0) return ['No resource is held or waited for.'];
  return rows.map((row) => {
    const who = `${row.holder}${row.agent ? ` / ${row.agent}` : ''}${row.project ? ` (${row.project})` : ''}`;
    const wait = row.waitMs === null ? '' : `  wait ~${Math.ceil(row.waitMs / 60000)} min`;
    return `${row.resource}  ${row.position}  ${row.state}  ${kindName(row)}  ${who}  since ${clock(row.since)}  until ${clock(row.until)}${wait}  on ${row.machine}  ${row.what ?? ''}${row.key ? `  key ${row.key}` : ''}`;
  });
}

function queueOptions(deps, env) {
  const picked = { dir: deps.dir ?? resourcesDir(env), now: deps.now, sleep: deps.sleep, alive: deps.alive, watch: deps.watch, machine: deps.machine, oneAttempt: deps.oneAttempt, inside: env[PLACE_VARIABLE] ?? null };
  return Object.fromEntries(Object.entries(picked).filter(([name, value]) => value !== undefined || (name === 'watch' && 'watch' in deps)));
}

function refuseRetry(command, options, queue, resource, env) {
  const asked = ['retry', 'then'].filter((name) => options[name] !== undefined);
  if (asked.length === 0) return;
  if (command !== 'run' || !resource || !queue.oneAttempt(placeOf(options, resource, env, command))) throw new UsageError(`unknown option or missing value: --${asked[0]}`);
  throw new UsageError(oneAttemptMessage(resource, `--${asked[0]} is refused`));
}

function catalogueConfig(deps) {
  if (deps.config) return deps.config;
  try {
    return activeConfig();
  } catch (error) {
    if (error instanceof ConfigMissing) throw new UsageError(`--run names a check of a project's catalogue, and this command has no project configuration (${error.message.replace(/\.$/, '')}): give the command after --`);
    throw error;
  }
}

function namedFrom(options, deps, env, opened) {
  if (options.tail?.length) throw new UsageError('--run and a command after -- cannot be given together');
  const config = catalogueConfig(deps);
  const processFolder = deps.cwd ?? process.cwd();
  const mainRoot = deps.mainRoot ?? dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], processFolder));
  try {
    return namedRun(
      { name: options.run, folder: options.cwd, main: Boolean(options.main) },
      { config, mainRoot, processFolder, ...storesOf(deps, mainRoot, env, opened) },
    );
  } catch (error) {
    throw error instanceof NamedRunError ? new UsageError(error.message) : error;
  }
}

/** Runs the command after -- of `run cloud` in the project's cloud and answers its exit code. */
function cloudRun(options, { queue, signal, env, err, deps }) {
  const { minutes } = kindOf(options, CLOUD_RUN);
  for (const name of ['run', 'below-normal', 'exclusive', 'shared', 'pid', 'temp']) if (options[name] !== undefined) throw new UsageError(`--${name} is not given with run cloud`);
  if (options.why !== undefined && !options.why.trim()) throw new UsageError('--why takes the reason the run goes to the cloud');
  if (!options.tail?.length) throw new UsageError('run takes the command after --');
  return runInCloud({ options, minutes, words: options.tail }, { queue, signal, env, err, cwd: deps.cwd, clock: deps.cloudClock, write: deps.write });
}

/** The configuration of the project `folder` is in when it sends runs to a cloud, else null. */
function cloudProject(folder) {
  try {
    const config = loadConfig(repositoryOf(folder).main);
    return config.remote && runOn(config) !== 'local' ? config : null;
  } catch {
    return null;
  }
}

/** The word of a run of `words` in `folder` whose file the project's cloud is not sent, as `unsentFile` answers it; null for a project that sends nothing there. */
const unsentOf = (words, folder) => unsentFile(words, folder, () => {
  const config = cloudProject(folder);
  return config && { root: repositoryOf(folder).root, secretFiles: config.secretFiles };
});

/** Prints the kinds of runs of the repository of `folder`, those whose kind holds `part` when given, with the wait in each queue now: in JSON as `wait` of each, only while there is one. */
function printKinds({ kind: part, json }, queue, folder, out) {
  const now = queue.now();
  const project = cloudProject(folder);
  const minutes = project?.checks.localLimitMinutes;
  const { waits, queues } = lookNow(queue, project?.remote, project && projectNameOf(project));
  const entries = kindsOf(historyOf(folder, { dir: queue.dir, now: queue.now }).repoRuns(), { limitMs: minutes ? minutes * 60 * 1000 : null, now, queues }).filter((entry) => part === undefined || entry.kind.includes(part));
  const free = waits?.here === 0 && [0, undefined].includes(waits.cloud);
  if (json) out(JSON.stringify(entries.map((entry) => ({ ...entry, ...(free ? {} : { wait: waits }) }))));
  else out(entries.length === 0 ? 'No run of a kind in the last 14 days.' : entries.map((entry) => kindLine(entry, now, waits)).join('\n'));
}

/** The root of the worktree `folder` is in, or `folder` itself outside a repository. */
function rootOf(folder) {
  try {
    return git(['rev-parse', '--show-toplevel'], folder) || folder;
  } catch {
    return folder;
  }
}

async function dispatch(command, options, queue, { env, out, err, signal, launch, lower, deps }) {
  const [resource] = options.positional;
  refuseRetry(command, options, queue, resource, env);
  for (const [name, allowed] of [['kind', ['history', 'run']], ['hours', ['history']], ['all', ['history']], ['why', ['run']], ['temp', ['run']]]) {
    if (options[name] !== undefined && !allowed.includes(command) && !(name === 'kind' && command === 'kinds')) throw new UsageError(`--${name} is given only with ${allowed.join(' and ')}`);
  }
  if (options.out !== undefined && !(command === 'run' && resource === CLOUD_RUN)) throw new UsageError('--out is given only with run cloud');
  const folder = resolve(deps.cwd ?? process.cwd(), options.cwd ?? '.');
  if (command === 'join') {
    try {
      out(JSON.stringify(await queue.join(placeOf(keptWords(folder, env).options(options), resource, env, command), { signal })));
      return 0;
    } catch (error) {
      if (signal?.aborted) return STOPPED_CODE;
      throw error;
    }
  }
  if (command === 'run') {
    if (options.short && options.run !== undefined) throw new UsageError('--short and --run cannot be given together');
    if (options.main && options.run === undefined) throw new UsageError('--main is given only with --run');
    checkTempWord(options, (text) => new UsageError(text));
    if (resource === CLOUD_RUN) return cloudRun(options, { queue, signal, env, err, deps });
    if (options.why !== undefined && !options.why.trim()) throw new UsageError('--why takes the reason the run stays here');
    const cloud = { env, clock: deps.cloudClock, write: deps.write };
    const kept = keptWords(folder, env);
    const { why } = kept.options(options);
    const minutes = number(options.minutes, 'minutes');
    const extra = { queue, signal, ...(launch ? { launch } : {}), ...(lower ? { lower } : {}), ...(deps.endTree ? { endTree: deps.endTree } : {}), err };
    const opened = { dir: queue.dir, now: queue.now };
    if (options.run !== undefined) {
      if (options.kind !== undefined) throw new UsageError('--kind names a command given after --, not a run of the catalogue');
      const named = namedFrom(options, deps, env, opened);
      const place = placeOf(kept.options(options, named.name), resource, env, command);
      const { history, lessons } = storesOf(deps, named.cwd, env, opened);
      const run = { folder: resolve(deps.cwd ?? process.cwd(), named.cwd), words: [named.command, ...named.args], check: named.check, marks: named.marks, options, minutes };
      run.unsent = unsentOf(run.words, run.folder);
      const { lines, onEnd } = runHooks({ check: named.check, history, lessons, limitMs: named.limitMs, why, unsent: Boolean(run.unsent), kept, now: queue.now });
      return runWithLimit({ place, command: named.command, args: named.args, belowNormal: named.belowNormal, cwd: named.cwd, limitMs: named.limitMs, ownTemp: wantsOwnTemp(options, named.check), lines, onEnd }, extra, run, cloud);
    }
    if (!options.tail?.length) throw new UsageError('run takes the command after --');
    const [program, ...args] = options.tail;
    const check = seenCheck(program, args, { cwd: folder, root: rootOf(folder), given: options.kind, kept });
    const { history, lessons } = storesOf(deps, folder, env, opened);
    const run = { folder, words: options.tail, check, options, minutes, unsent: unsentOf(options.tail, folder) };
    const { lines, onEnd } = runHooks({ check, history, lessons, short: Boolean(options.short), why, unsent: Boolean(run.unsent), kept, now: queue.now });
    return runWithLimit({ place: placeOf(kept.options(options, kept.command(options.tail)), resource, env, command), command: program, args, belowNormal: Boolean(options['below-normal']), cwd: options.cwd, ownTemp: wantsOwnTemp(options, check), lines, onEnd }, extra, run, cloud);
  }
  if (command === 'history') {
    if (options.all && options.hours !== undefined) throw new UsageError('--all and --hours cannot be given together');
    const hours = options.all ? undefined : (number(options.hours, 'hours') ?? 24);
    const history = openHistory(queue.dir, { now: queue.now });
    const rows = filtered(rowsOf(history.all()), { ...options, now: queue.now(), hours });
    out(printed(rows, options.json));
    return 0;
  }
  if (command === 'kinds') {
    printKinds(options, queue, folder, out);
    return 0;
  }
  if (command === 'list') {
    const rows = queue.list().filter((row) => !options.resource || row.resource === options.resource);
    out(options.json ? JSON.stringify(rows) : listLines(rows).join('\n'));
    return 0;
  }
  if (command === 'leave' || command === 'release' || command === 'heartbeat') {
    const outcome = options.outcome ?? 'done';
    if (command === 'release' && !RELEASED.includes(outcome)) throw new UsageError(`--outcome is one of ${RELEASED.join(', ')}`);
    const keys = keysOf(queue, options);
    const minutes = number(options.minutes, 'minutes');
    const done = keys.filter((key) => (command === 'leave' ? queue.leave(key) : command === 'release' ? queue.release(key, outcome) : queue.heartbeat(key, { minutes })));
    out(JSON.stringify({ [command === 'heartbeat' ? 'kept' : 'ended']: done }));
    return done.length > 0 ? 0 : 1;
  }
  throw new UsageError(`unknown command ${command ?? '(none)'}: join, run, leave, release, heartbeat, list, history or kinds`);
}

/** Runs the command line `argv` and answers its exit code; `deps` swaps the folder, the clock, the pid probe, the watch and the launcher in tests, and for `run cloud` the clock of the run and the writer of its log. */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const out = deps.out ?? ((text) => process.stdout.write(`${text}\n`));
  const err = deps.err ?? ((text) => process.stderr.write(`${text}\n`));
  const [command, ...rest] = argv;
  try {
    const queue = openQueue(queueOptions(deps, env));
    return await dispatch(command, parse(rest), queue, { env, out, err, signal: deps.signal, launch: deps.launch, lower: deps.lower, deps });
  } catch (error) {
    err(`resources ${command ?? ''}: ${error.message}`);
    return [UsageError, NotForCloud, WholeRefused].some((kind) => error instanceof kind) ? USAGE : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stopping = new AbortController();
  for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(name, () => stopping.abort(name));
  process.exitCode = await main(process.argv.slice(2), { signal: stopping.signal });
}
