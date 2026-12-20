// The runs of the checks of a repository as the machine's history holds them, for their limits: every worktree shares them, and the older `heavy/history.json` is read only for a check with no run there yet that passed, failed or timed out.

import { existsSync, readFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { isCloud } from '../../resources/cloud/rules.mjs';
import { finishedRuns, startRun } from '../../resources/history/runs.mjs';
import { resourcesDir } from '../../resources/store.mjs';
import { git } from '../../shell.mjs';
import { plainFolder } from '../catalogue/folder.mjs';
import { checkClaim, checkLimit } from './limit.mjs';

const KEPT_PER_KEY = 20;
const OUTCOMES = ['passed', 'failed', 'timedOut'];

export const historyKey = ({ name, command, args = [] }) => `${name} :: ${[command, ...args].join(' ')}`;

/** The kind and the command a run of `check` is written under: a check of the configuration by its name and command line, a free run by its `kind` alone. */
export const runNameOf = (check) => ('kind' in check ? { kind: check.kind ?? undefined } : { kind: check.name, command: [check.command, ...(check.args ?? [])].join(' ') });

const isEntry = (entry) => entry !== null && typeof entry === 'object' && OUTCOMES.includes(entry.outcome) && Number.isFinite(entry.ms) && entry.ms >= 0 && typeof entry.at === 'string';

/** The entries of the older `history.json`, by key; an unreadable or missing file holds none. */
function readOlder(file) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    if (data === null || typeof data !== 'object' || Array.isArray(data)) return {};
    return Object.fromEntries(Object.entries(data).filter(([, entries]) => Array.isArray(entries)).map(([key, entries]) => [key, entries.filter(isEntry)]));
  } catch {
    return {};
  }
}

const entryOf = (line) => ({ outcome: line.result, ms: line.ms, at: line.at });

/** The last 20 of the finished `lines` that passed, failed or timed out, as `{ outcome, ms, at }`, oldest first. */
export const recentRuns = (lines) => lines.filter((line) => OUTCOMES.includes(line.result)).slice(-KEPT_PER_KEY).map(entryOf);

const ownRun = ({ repo, machine }) => (line) => (line.repo ?? null) === repo && line.machine === machine && !isCloud(line.resource ?? '') && Number.isFinite(line.ms);

/** The runs of `repo` on `machine` in the history in `dir` on the clock `now`, `older` naming the older file and `fields` and `commit` going on its run lines; it never throws. */
export function openHistory({ dir = resourcesDir(), repo = null, older = null, machine = hostname(), now = Date.now, fields = {}, commit } = {}) {
  const own = ownRun({ repo, machine });
  const ofRepository = (line) => repo !== null && line.repo === repo && (isCloud(line.resource ?? '') || line.machine === machine || String(line.machine ?? '').includes('/'));
  let read = null;
  let headCommit;
  const runs = () => (read ??= finishedRuns(dir, now).filter(own));
  const commitOf = () => (typeof commit === 'function' ? (headCommit ??= commit() ?? null) : commit) ?? undefined;
  const matching = (check) => {
    const { kind, command } = runNameOf(check);
    return runs().filter((line) => line.kind === kind && line.command === command);
  };
  const entries = (check) => {
    const counted = recentRuns(matching(check));
    return counted.length > 0 ? counted : older ? (readOlder(older)[historyKey(check)] ?? []) : [];
  };
  const start = (check, extra = {}, clock = now) => {
    const run = startRun(dir, { repo: repo ?? undefined, ...fields, ...runNameOf(check), commit: commitOf(), machine, ...extra }, { now: clock });
    return {
      key: run.key,
      written: run.written,
      finish(end) {
        const line = run.finish(end);
        if (line && read && own(line)) read.push(line);
        return line !== null;
      },
    };
  };
  return {
    dir,
    limit: (check, configuredMs, floorMs = 0) => checkLimit(configuredMs, entries(check), floorMs),
    claim: (check, limitMs) => checkClaim(limitMs, entries(check)),
    /** The checks with a run that ended by itself or by its limit, as `<kind> :: <command>`, a free run by its kind alone, and those of the older file. */
    keys: () => [...new Set([...runs().filter((line) => line.kind && OUTCOMES.includes(line.result)).map((line) => (line.command === undefined ? line.kind : `${line.kind} :: ${line.command}`)), ...(older ? Object.keys(readOlder(older)) : [])])],
    /** The finished lines of the free runs of the repository on this computer and in its cloud, oldest first; none outside a repository. */
    repoRuns: () => finishedRuns(dir, now).filter((line) => line.command === undefined && ofRepository(line)),
    /** Those of the finished `lines` of every run that are of `check` in this repository, on this computer and in any cloud; none outside a repository. */
    runsOf(check, lines = finishedRuns(dir, now)) {
      const { kind, command } = runNameOf(check);
      return lines.filter((line) => line.kind === kind && line.command === command && ofRepository(line));
    },
    start,
  };
}

const commonDirOf = (folder) => git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder);

function tried(action) {
  try {
    return action();
  } catch {
    return null;
  }
}

/** The history of the repository `folder` belongs to, with `options` as `openHistory` takes them, the commit being HEAD of `folder` unless `options.commit` names it; outside a repository one with no repository, commit or older file. */
export function historyOf(folder, options = {}) {
  const common = existsSync(folder) ? tried(() => commonDirOf(folder)) : null;
  if (!common) return openHistory({ ...options, repo: null, older: null, commit: undefined });
  const commit = options.commit ?? (() => tried(() => git(['rev-parse', 'HEAD'], folder)));
  return openHistory({ ...options, repo: plainFolder(dirname(common)), older: join(common, 'autopilot', 'heavy', 'history.json'), commit });
}
