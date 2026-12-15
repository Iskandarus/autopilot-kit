// Which commits of main a green gate of ready stands for: the gate is recorded by the tree it checked once its last check has passed, and covers a commit with that tree under the same checks configuration.

import { existsSync } from 'node:fs';
import { join, posix } from 'node:path';
import { config } from '../config/active.mjs';
import { CONFIG_FILE, loadConfig } from '../config/load.mjs';
import { readyChecks, touchedAreas } from '../gates.mjs';
import { gateIn, keepGate, openState } from '../service/state.mjs';
import { StateFileError } from '../service/state/file.mjs';
import { OBJECT_ID, checksConfigHash, isText } from './record.mjs';
import { commandLine } from './run.mjs';
import { cleanHeadTree, gitAnswer, treeOf } from './reuse.mjs';

const isObjectId = (value) => typeof value === 'string' && OBJECT_ID.test(value);

const isGate = ({ issue, pr, head, checks }) => Number.isInteger(issue) && Number.isInteger(pr) && isObjectId(head)
  && Array.isArray(checks) && checks.length > 0 && checks.every((check) => isText(check?.name) && isText(check?.command));

/** The gate of `ready` that covers the commit `sha` of main as `{gate, issue, pr, head}`, or null when none does for certain; never throws. */
export function coveringGate({ root, stateDir, stateLock }, sha) {
  try {
    const { data } = openState(stateDir, stateLock);
    if (data.baselineRed === sha) return null;
    const tree = treeOf(root, sha);
    const entry = isObjectId(tree) ? gateIn(data, tree) : null;
    if (!entry || !isGate(entry) || entry.configHash !== checksConfigHash()) return null;
    const { issue, pr, head } = entry;
    return { gate: 'ready', issue, pr, head };
  } catch {
    return null;
  }
}

/** What a gate of `pull` in `folder` checks, read before its first check: the tree of the pull request's head, null when the worktree does not hold it clean, and the newest commit of main the head contains. */
export const beginGate = (folder, pull) => ({ tree: cleanHeadTree(folder, pull), base: gitAnswer(['merge-base', 'refs/remotes/origin/main', 'HEAD'], folder) });

export function isGreen(context, sha) {
  const { baselineGreen, baselineConfigHash } = openState(context.stateDir, context.stateLock).data;
  return (baselineGreen === sha && baselineConfigHash === checksConfigHash()) || coveringGate(context, sha) !== null;
}

function holds(marker, path) {
  const bare = posix.normalize(marker).replace(/\/$/, '');
  return path === bare || path.startsWith(`${bare}/`);
}

/** True when every path changed between the commit `base` and `tree` belongs to an area, none of them to one of `skipped` or its marker file. */
function onlyRanAreasChanged(folder, skipped, base, tree) {
  const changed = gitAnswer(['diff-tree', '-r', '--name-only', '--no-renames', '-z', base, tree], folder);
  if (changed === null) return false;
  const paths = changed.split('\0').filter(Boolean);
  if (paths.some((path) => touchedAreas([path]).length === 0)) return false;
  const touched = touchedAreas(paths);
  return !skipped.some((area) => touched.includes(area) || (area.baselineWhenExists && paths.some((path) => holds(area.baselineWhenExists, path))));
}

/** True when the checks run for `paths` are all a baseline would run, or only areas they cover changed since a green `base`. */
function provesBaseline(context, folder, paths, { tree, base }) {
  const ran = touchedAreas(paths);
  const inBaseline = ({ baselineWhenExists: marker }) => !marker || [folder, context.root].some((place) => existsSync(join(place, marker)));
  const skipped = config().checks.areas.filter((area) => !ran.includes(area));
  if (!skipped.some(inBaseline)) return true;
  return isObjectId(base) && isGreen(context, base) && onlyRanAreasChanged(folder, skipped, base, tree);
}

const ownConfigHash = (folder) => (existsSync(join(folder, CONFIG_FILE)) ? checksConfigHash(loadConfig(folder)) : checksConfigHash());

/** Records a gate whose every check has passed, when the worktree still holds the tree it began on and the gate proves what a baseline would; answers `{stateNotKept}` when the state file did not let it and `{}` otherwise, and never throws. */
export function recordGate(context, number, { pull, path: folder, begun }) {
  try {
    const { tree } = begun;
    if (!isObjectId(tree) || cleanHeadTree(folder, pull) !== tree) return {};
    const configHash = checksConfigHash();
    if (ownConfigHash(folder) !== configHash || !provesBaseline(context, folder, pull.paths, begun)) return {};
    const checks = readyChecks(folder, pull.paths).map((check) => ({ name: check.name, command: commandLine(check) }));
    keepGate(context.stateDir, tree, { configHash, issue: Number(number), pr: pull.number, head: pull.head, checks }, context.stateLock);
    return {};
  } catch (error) {
    return error instanceof StateFileError ? { stateNotKept: error.message } : {};
  }
}
