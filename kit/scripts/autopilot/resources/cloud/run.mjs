// `run cloud`: a free command run in a one-off container of the project's image on the worktree `--cwd` is in as it stands, uncommitted and new files included, its log on stdout and its end in the last line of stderr.

import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { wholeSection } from '../../checks/remote/account/entry.mjs';
import { leftOf, runJob } from '../../checks/remote/job.mjs';
import { masker } from '../../checks/remote/masker.mjs';
import { runOn } from '../../config/active.mjs';
import { CONFIG_FILE, loadConfig } from '../../config/load.mjs';
import { consultCloud } from '../../heavy/history/consult.mjs';
import { programName } from '../../heavy/history/kind.mjs';
import { historyOf } from '../../heavy/history/store.mjs';
import { seenCheck } from '../../heavy/run/record.mjs';
import { run } from '../../shell.mjs';
import { STOPPED_CODE, TIMEOUT_CODE } from '../run.mjs';
import { unsentFile, unsentText } from '../command/unsent.mjs';
import { keptWords } from '../secrets/words.mjs';
import { lookNow } from './choice.mjs';
import { bringBack, namedOutputs, outputCollector } from './outputs.mjs';
import { worktreeTree } from './snapshot.mjs';

export const CLOUD_RUN = 'cloud';
export const NO_VERDICT_CODE = 125;
export const LIMIT_MINUTES = 30;
const OUTPUT_MISSED_CODE = 1;
const MINUTE_MS = 60 * 1000;
const ONLY_HERE = ['cmd', 'powershell', 'pwsh'];
const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|[\\/]|~(?:[\\/]|$))/;

/** A run that cannot go to the cloud: refused before anything starts. */
export class NotForCloud extends Error {}

const realClock = { now: Date.now, sleep: (ms, signal) => delay(ms, undefined, { signal }) };

function gitLine(folder, args) {
  const result = run('git', args, { cwd: folder });
  return result.ok ? result.stdout.trim() : null;
}

/** The root, the main folder and the git common dir of the repository `folder` is in; throws NotForCloud outside one. */
export function repositoryOf(folder) {
  const root = gitLine(folder, ['rev-parse', '--show-toplevel']);
  const common = root && gitLine(folder, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!common) throw new NotForCloud(`the run cannot go to the cloud: ${folder} is in no git repository`);
  return { root: resolve(root), main: dirname(resolve(common)), common: resolve(common) };
}

function projectConfig(main) {
  try {
    return loadConfig(main);
  } catch (error) {
    throw new NotForCloud(`this project has no cloud: ${error.message.replace(/\.$/, '')}`);
  }
}

/** The name of the project of `config`. */
export const projectNameOf = ({ repository }) => repository.split('/').at(-1);

function refuseProject(config) {
  if (!config.remote) throw new NotForCloud(`this project has no cloud: ${CONFIG_FILE} has no remote section`);
  const mode = runOn(config);
  if (mode === 'local') throw new NotForCloud(`this project sends nothing to the cloud: checks.runOn is "${mode}"`);
}

/** Why `word`, read in a folder `depth` levels below the root, names a place the container does not have, or null. */
function pathFault(word, depth) {
  const value = word.startsWith('-') && word.includes('=') ? word.slice(word.indexOf('=') + 1) : word;
  if (ABSOLUTE.test(value)) return `${word} is a path of this computer`;
  let level = depth;
  for (const part of value.split(/[\\/]/)) {
    if (part === '..') level -= 1;
    else if (part !== '' && part !== '.') level += 1;
    if (level < 0) return `${word} is outside the repository`;
  }
  return null;
}

/** The folder of `folder` from the root of its worktree at `root`, with `/`, empty at the root. */
export const insideOf = (root, folder) => relative(root, folder).split(/[\\/]/).filter(Boolean).join('/');

/** The commit HEAD of the worktree at `root`, or undefined before the first commit. */
export const headOf = (root) => gitLine(root, ['rev-parse', '--verify', '--quiet', 'HEAD']) || undefined;

/** Throws NotForCloud when `words`, run in `folder` from the root of its worktree, cannot run in the container. */
export function refuseCommand(words, folder) {
  const name = programName(words[0]);
  if (ONLY_HERE.includes(name)) throw new NotForCloud(`the run cannot go to the cloud: ${name} runs only here`);
  const depth = folder === '' ? 0 : folder.split('/').length;
  const fault = words.map((word) => pathFault(word, depth)).find(Boolean);
  if (fault) throw new NotForCloud(`the run cannot go to the cloud: ${fault}`);
}

/** Throws NotForCloud for a run whose file is not sent, unless a step of `remote.before` may bring an ignored one and `why` is given. */
function refuseUnsent(unsent, config, why) {
  if (!unsent) return;
  const brought = !unsent.secret && config.remote.before?.length > 0;
  if (brought && why !== undefined) return;
  throw new NotForCloud(`${unsentText(unsent)}${brought ? '; send it with --why "<reason>" when a step of remote.before brings it' : ''}`);
}

function ownLog(common) {
  const folder = join(common, 'autopilot', 'logs');
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `cloud-run-${randomUUID().slice(0, 8)}.log`);
  writeFileSync(path, '');
  return path;
}

/** The exit code and the words of the last line for `outcome` of a run limited to `limitMs` and stopped by `signal`. */
function verdictOf(outcome, limitMs, signal) {
  if (outcome.stopped) return [STOPPED_CODE, `stopped${typeof signal.reason === 'string' ? ` by ${signal.reason}` : ''} in the cloud`];
  if (outcome.result === 'pass') return [0, 'passed in the cloud'];
  if (outcome.result === 'fail') return [outcome.exitCode, `failed with ${outcome.exitCode} in the cloud`];
  if (outcome.result === 'timedOut') return [TIMEOUT_CODE, `timed out in the cloud at its limit of ${limitMs / MINUTE_MS} min`];
  return [NO_VERDICT_CODE, `no verdict of the cloud: ${outcome.reason}`];
}

/** The exit code and the words `passed` of a run that passed, once the lines of `bringBack` told on `err` of each output: 1 when one did not come back. */
function withOutputs([code, text], { lines, missed }, err) {
  for (const line of lines) err(`resources run: ${line}`);
  return missed === 0 ? [code, text] : [OUTPUT_MISSED_CODE, `${text}, but ${missed} of ${lines.length} outputs did not come back`];
}

/** The fields of the run's place in the machine's queue, those not given left out. */
const placeOf = ({ holder, agent, project, what }, { queue, env, minutes }) => Object.fromEntries(Object.entries({
  queue, holder: holder ?? env.AUTOPILOT_RESOURCES_HOLDER ?? 'unnamed', agent, project, what, minutes,
}).filter(([, value]) => value !== undefined));

/**
 * Runs `words` of `run` in the cloud and answers `{ code, text, tail, noVerdict }`, the last line of stderr being `text` and `tail`: `run` holds the `root`, `common`, `config`, `folder` and `inside` of the run, its `check` as the history names it, `tree()` that takes the tree it runs on, its `commit`, `limitMs` and `minutes`, the `options` its place is named by with the words of `what` and `why` as they are kept, and the `outputs` a run that passes brings back, when it has some.
 */
export async function cloudVerdict(run, { queue, signal = new AbortController().signal, env = process.env, clock = realClock, write = (text) => process.stdout.write(text), err }) {
  const { root, common, config, inside, words, check, commit, limitMs, minutes, options, outputs = [] } = run;
  const noVerdict = (reason) => ({ code: NO_VERDICT_CODE, text: `no verdict of the cloud: ${reason}`, reason, tail: '', noVerdict: true });
  const { remote, hideNames, account, reason } = wholeSection(config.remote);
  if (!remote) return noVerdict(reason);
  let tree;
  try {
    tree = run.tree();
  } catch (error) {
    return noVerdict(`the worktree could not be taken: ${error.message}`);
  }
  const collector = outputs.length > 0 ? outputCollector(outputs) : undefined;
  const job = {
    root, remote, account, project: projectNameOf(config), secretVariables: config.secretVariables, commit, tree, echo: write, outputs: collector,
    check: { ...check, run: words, folder: inside, limitMs, free: true },
    mask: masker(hideNames),
    log: ownLog(common),
    place: placeOf(options, { queue, env, minutes }),
    why: options.why,
    history: historyOf(root, { commit, dir: queue.dir }),
  };
  const started = clock.now();
  const outcome = await runJob(job, { now: clock.now, sleep: clock.sleep, signal });
  const left = leftOf(job, outcome);
  if (left.length > 0) err(`resources run: a task may still run in the cloud: ${job.mask.clean(left.join(', '))}`);
  const seconds = Math.round((clock.now() - started - job.waitedMs) / 1000);
  const ended = verdictOf(outcome, limitMs, signal);
  const [code, text] = collector && outcome.result === 'pass' ? withOutputs(ended, bringBack(outputs, collector.results(), { root, common, holdsName: (value) => hideNames !== null && hideNames(value) !== value }), err) : ended;
  const tail = ` (${seconds} s${job.capacity ? ` on ${job.capacity}` : ''}, log ${job.log})`;
  return { code, text, tail, reason: outcome.reason, noVerdict: code === NO_VERDICT_CODE && outcome.result === 'refused' && !outcome.stopped };
}

/** Runs `words` in the cloud as `options` of `run cloud` say, `minutes` being those of `--minutes`, and answers its exit code; throws NotForCloud before anything starts for a run that cannot go. */
export async function runInCloud({ options: given, minutes, words }, { queue, signal, env, cwd = process.cwd(), clock, write, err }) {
  const folder = resolve(cwd, given.cwd ?? '.');
  const { root, main, common } = repositoryOf(folder);
  const config = projectConfig(main);
  refuseProject(config);
  const inside = insideOf(root, folder);
  refuseCommand(words, inside);
  const { outputs, fault } = namedOutputs(given.out ?? [], inside);
  if (fault) throw new NotForCloud(fault);
  refuseUnsent(unsentFile(words, folder, () => ({ root, secretFiles: config.secretFiles })), config, given.why);
  const [program, ...args] = words;
  const kept = keptWords(folder, env);
  const options = kept.options(given, kept.command(words));
  const check = seenCheck(program, args, { cwd: folder, root, given: options.kind, kept });
  const here = config.checks.localLimitMinutes;
  const asked = consultCloud({ root, check, queue, limitMs: here ? here * MINUTE_MS : null, why: options.why, look: () => lookNow(queue, config.remote, projectNameOf(config), { resource: 'cpu', exclusive: true, holder: options.holder ?? env.AUTOPILOT_RESOURCES_HOLDER ?? 'unnamed' }) }, err);
  if (asked.code !== undefined) return asked.code;
  const limitMs = Math.max(LIMIT_MINUTES, minutes ?? 0) * MINUTE_MS;
  const run = { root, common, config, folder, inside, words, check, commit: headOf(root), limitMs, minutes: minutes ?? LIMIT_MINUTES, options, outputs, tree: () => worktreeTree(root, config.secretFiles) };
  const { code, text, tail } = await cloudVerdict(run, { queue, signal, env, clock, write, err });
  err(`resources run: ${text}${tail}`);
  return code;
}
