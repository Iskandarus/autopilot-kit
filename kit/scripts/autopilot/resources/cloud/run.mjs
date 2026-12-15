// `run cloud`: a free command run in a one-off container of the project's image on the worktree `--cwd` is in as it stands, uncommitted and new files included, its log on stdout and its end in the last line of stderr.

import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { wholeSection } from '../../checks/remote/account/entry.mjs';
import { namesHider } from '../../checks/remote/account/names.mjs';
import { masker } from '../../checks/remote/aws.mjs';
import { familyOf } from '../../checks/remote/definition.mjs';
import { runJob } from '../../checks/remote/job.mjs';
import { runOn } from '../../config/active.mjs';
import { CONFIG_FILE, loadConfig } from '../../config/load.mjs';
import { programName } from '../../heavy/history/kind.mjs';
import { historyOf } from '../../heavy/history/store.mjs';
import { seenCheck } from '../../heavy/run/record.mjs';
import { run } from '../../shell.mjs';
import { STOPPED_CODE, TIMEOUT_CODE } from '../run.mjs';
import { worktreeTree } from './snapshot.mjs';

export const CLOUD_RUN = 'cloud';
export const NO_VERDICT_CODE = 125;
export const LIMIT_MINUTES = 30;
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

/** The root, the main folder and the git common dir of the repository `folder` is in. */
function repositoryOf(folder) {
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

function refuseCommand(words, folder) {
  const name = programName(words[0]);
  if (ONLY_HERE.includes(name)) throw new NotForCloud(`the run cannot go to the cloud: ${name} runs only here`);
  const depth = folder === '' ? 0 : folder.split('/').length;
  const fault = words.map((word) => pathFault(word, depth)).find(Boolean);
  if (fault) throw new NotForCloud(`the run cannot go to the cloud: ${fault}`);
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

/** The fields of the run's place in the machine's queue, those not given left out. */
const placeOf = ({ holder, agent, project, what }, { queue, env, words, minutes }) => Object.fromEntries(Object.entries({
  queue, holder: holder ?? env.AUTOPILOT_RESOURCES_HOLDER ?? 'unnamed', agent, project, what: what ?? words.join(' '), minutes,
}).filter(([, value]) => value !== undefined));

/** Runs `words` in the cloud as `options` of `run cloud` say, `minutes` being those of `--minutes`, and answers its exit code; throws NotForCloud before anything starts for a run that cannot go. */
export async function runInCloud({ options, minutes, words }, { queue, signal = new AbortController().signal, env = process.env, cwd = process.cwd(), config: given, clock = realClock, write = (text) => process.stdout.write(text), err }) {
  const folder = resolve(cwd, options.cwd ?? '.');
  const { root, main, common } = repositoryOf(folder);
  const config = given ?? projectConfig(main);
  refuseProject(config);
  const inside = relative(root, folder).split(/[\\/]/).filter(Boolean).join('/');
  refuseCommand(words, inside);
  const ended = (code, text, log) => {
    err(`resources run: ${text}${log ?? ''}`);
    return code;
  };
  const { remote, fromFile, reason } = wholeSection(config.remote);
  if (!remote) return ended(NO_VERDICT_CODE, `no verdict of the cloud: ${reason}`);
  let tree;
  try {
    tree = worktreeTree(root, config.secretFiles);
  } catch (error) {
    return ended(NO_VERDICT_CODE, `no verdict of the cloud: the worktree could not be taken: ${error.message}`);
  }
  const [program, ...args] = words;
  const commit = gitLine(root, ['rev-parse', '--verify', '--quiet', 'HEAD']) || undefined;
  const limitMs = Math.max(LIMIT_MINUTES, minutes ?? 0) * MINUTE_MS;
  const check = { ...seenCheck(program, args, { cwd: folder, root, given: options.kind }), run: words, folder: inside, limitMs, free: true };
  const job = {
    root, remote, check, commit, tree, echo: write,
    mask: masker(fromFile ? namesHider(remote) : null),
    family: familyOf(config.repository.split('/').at(-1)),
    log: ownLog(common),
    place: placeOf(options, { queue, env, words, minutes: minutes ?? LIMIT_MINUTES }),
    history: historyOf(root, { commit, dir: queue.dir }),
  };
  const started = clock.now();
  const outcome = await runJob(job, { now: clock.now, sleep: clock.sleep, signal });
  const left = [...job.taskLeft, ...(outcome.result === 'refused' && job.taskMayHaveStarted ? [`--started-by ${job.family}`] : [])];
  if (left.length > 0) err(`resources run: a task may still run in the cloud: ${job.mask.clean(left.join(', '))}`);
  const seconds = Math.round((clock.now() - started - job.waitedMs) / 1000);
  const [code, text] = verdictOf(outcome, limitMs, signal);
  return ended(code, text, ` (${seconds} s${job.capacity ? ` on ${job.capacity}` : ''}, log ${job.log})`);
}
