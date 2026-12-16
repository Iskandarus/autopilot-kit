// The limit of a run on this computer: which run of `resources run` has one, the tree of its worktree as it starts, the same run in the cloud once it outlives the limit, and here once more, to its own end, when the cloud gives no verdict.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runOn } from '../../config/active.mjs';
import { ConfigMissing, loadConfig } from '../../config/load.mjs';
import { runQueued } from '../run.mjs';
import { LIMIT_MINUTES, NotForCloud, cloudVerdict, headOf, insideOf, refuseCommand, repositoryOf } from './run.mjs';
import { worktreeTree } from './snapshot.mjs';

/** This module by its path from the main folder of a project: a project whose kit lacks it has no limit here. */
export const LIMIT_MODULE = 'scripts/autopilot/resources/cloud/move.mjs';

const MINUTE_MS = 60 * 1000;
const STAYS = 'the run stays here with no limit';

/** Whether a run stays here to its own end whatever the project says: a short or alone place, a reason given with --why, or a check marked local or cheap. */
const keptHere = ({ options, marks = {} }) => Boolean(options.short || options.alone || options.why !== undefined || marks.local || marks.cheap);

function configOf(main, err) {
  try {
    return loadConfig(main);
  } catch (error) {
    if (!(error instanceof ConfigMissing)) err(`resources run: ${error.message.replace(/\.$/, '')}; ${STAYS}`);
    return null;
  }
}

/** The project of a run of `words` in `folder` with its limit here in `limitMs`, or null when the run has none: no repository, a kit without the limit, no configuration, no cloud, no limit set, or a command the cloud refuses, the last two said on `err`. */
function projectOf(folder, words, err) {
  let repository;
  try {
    repository = repositoryOf(folder);
  } catch {
    return null;
  }
  if (!existsSync(join(repository.main, LIMIT_MODULE))) return null;
  const config = configOf(repository.main, err);
  const minutes = config?.checks.localLimitMinutes;
  if (!config?.remote || runOn(config) === 'local' || !minutes) return null;
  const inside = insideOf(repository.root, folder);
  try {
    refuseCommand(words, inside);
  } catch (error) {
    if (!(error instanceof NotForCloud)) throw error;
    err(`resources run: ${error.message}; ${STAYS}`);
    return null;
  }
  return { ...repository, config, folder, inside, limitMs: minutes * MINUTE_MS };
}

/** The limit of the run in the cloud and the minutes of its place there: a check's own limit, else 30 minutes or `minutes` when that is more. */
function cloudLimits(check, minutes) {
  const limitMs = check.timeoutMs ?? Math.max(LIMIT_MINUTES, minutes ?? 0) * MINUTE_MS;
  return { limitMs, minutes: minutes ?? limitMs / MINUTE_MS };
}

/**
 * Runs `spec` with `extra` as runQueued does; past the project's limit here the same run goes to the cloud on the worktree as it stood at its start, and when the cloud gives no verdict it runs here once more, in a new place and to its own end.
 * `run` names the run: its `folder`, `words`, the `check` its history names, the `marks` of a check of the catalogue, its `options` and `minutes`; `cloud` holds the `env`, `clock` and `write` of the run in the cloud.
 */
export async function runWithLimit(spec, extra, run, cloud = {}) {
  const err = extra.err ?? ((text) => process.stderr.write(`${text}\n`));
  const project = spec.place.resource !== 'cpu' || keptHere(run) ? null : projectOf(run.folder, run.words, err);
  if (!project) return runQueued(spec, extra);
  let start = null;
  const ms = () => {
    try {
      start = { tree: worktreeTree(project.root, project.config.secretFiles), commit: headOf(project.root) };
      return project.limitMs;
    } catch (error) {
      err(`resources run: the worktree could not be taken for the cloud: ${error.message}; ${STAYS}`);
      return 0;
    }
  };
  const moved = async () => {
    const asked = { ...project, words: run.words, check: run.check, commit: start.commit, tree: () => start.tree, options: spec.place, ...cloudLimits(run.check, run.minutes) };
    const verdict = await cloudVerdict(asked, { queue: extra.queue, signal: extra.signal, ...cloud, err });
    if (!verdict.noVerdict) {
      err(`resources run: ${verdict.text}${verdict.tail}`);
      return verdict.code;
    }
    err(`resources run: ${verdict.text.replace(/\.$/, '')}; the run goes here again, to its own end${verdict.tail}`);
    return runQueued(spec, extra);
  };
  return runQueued({ ...spec, localLimit: { ms, moved } }, extra);
}
