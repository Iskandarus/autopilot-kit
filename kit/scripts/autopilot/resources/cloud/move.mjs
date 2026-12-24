// The limit of a run on this computer: which run of `resources run` has one, the tree of its worktree as it starts, the same run in the cloud once it outlives the limit, and here once more, to its own end, when the cloud gives no verdict.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { runOn } from '../../config/active.mjs';
import { ConfigMissing, loadConfig } from '../../config/load.mjs';
import { catalogue } from '../../heavy/catalogue/entries.mjs';
import { consultHere } from '../../heavy/history/consult.mjs';
import { unsentText } from '../command/unsent.mjs';
import { runQueued } from '../run.mjs';
import { lookNow } from './choice.mjs';
import { LIMIT_MINUTES, NotForCloud, cloudVerdict, headOf, insideOf, projectNameOf, refuseCommand, repositoryOf } from './run.mjs';
import { worktreeTree } from './snapshot.mjs';

/** This module by its path from the main folder of a project: a project whose kit lacks it has no limit here. */
export const LIMIT_MODULE = 'scripts/autopilot/resources/cloud/move.mjs';

const MINUTE_MS = 60 * 1000;
const STAYS = 'the run stays here with no limit';

/** Whether a run stays here to its own end whatever the project says: a short, alone or whole place, a reason given with --why, or a check marked local or cheap. */
const keptHere = ({ options, marks = {} }) => Boolean(options.short || options.alone || options.whole || options.why !== undefined || marks.local || marks.cheap);

const sameWords = (one, other) => one.length === other.length && one.every((word, at) => word === other[at]);

/** The marks `local` and `cheap` of the checks of `config` whose words are exactly `words`, as --run of such a check carries them. */
function marksOfWords(config, words) {
  const same = catalogue(config).filter(({ command, args }) => command !== null && sameWords([command, ...args], words));
  return { local: same.some((entry) => entry.local === true), cheap: same.some((entry) => entry.cheap === true) };
}

function configOf(main, err) {
  try {
    return loadConfig(main);
  } catch (error) {
    if (!(error instanceof ConfigMissing)) err(`resources run: ${error.message.replace(/\.$/, '')}; ${STAYS}`);
    return null;
  }
}

/** The project of a run of `words` in `folder` with its limit here in `limitMs`, or null when the run has none: no repository, a kit without the limit, no configuration, no cloud, no limit set, free words of a check kept here, a command the cloud refuses or one whose file it is not sent, the last two said on `err`. */
function projectOf({ folder, words, marks, options, unsent }, err) {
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
  if (marks === undefined && keptHere({ options, marks: marksOfWords(config, words) })) return null;
  const inside = insideOf(repository.root, folder);
  try {
    refuseCommand(words, inside);
    if (unsent) throw new NotForCloud(unsentText(unsent));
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

/** Whether the run's own limit ends it at or before the project's limit here, so it can never move. */
const endsBeforeLimit = (spec, project) => spec.limitMs > 0 && spec.limitMs <= project.limitMs;

/** Runs `spec` as runQueued does, past the project's limit here in the cloud on the worktree as it started, and here again to its end when the cloud gives no verdict. */
export async function runWithLimit(spec, extra, run, cloud = {}) {
  const err = extra.err ?? ((text) => process.stderr.write(`${text}\n`));
  const project = spec.place.resource !== 'cpu' || keptHere(run) ? null : projectOf(run, err);
  if (!project || endsBeforeLimit(spec, project)) return runQueued(spec, extra);
  const asked = consultHere({ root: project.root, check: run.check, queue: extra.queue, limitMs: project.limitMs, look: () => lookNow(extra.queue, project.config.remote, projectNameOf(project.config), spec.place) }, err);
  if (asked.code !== undefined) return asked.code;
  if (asked.stay) return runQueued(spec, extra);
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
