// The setting of merges without the owner's press and the owner paths as committed on origin/main, never as a branch has them.

import { CONFIG_FILE } from '../../config/fields.mjs';
import { validConfig } from '../../config/load.mjs';
import { AUTO_MERGE_OFF } from '../../config/rules.mjs';
import { LOCK_FILE } from '../../kit/project.mjs';
import { run } from '../../shell.mjs';
import { FLOOR, ownerPaths } from './paths.mjs';

export const MERGED_REF = 'refs/remotes/origin/main';

const off = () => ({ ...AUTO_MERGE_OFF, ownerPaths: [] });

function merged(root, file) {
  const shown = run('git', ['show', `${MERGED_REF}:${file}`], { cwd: root });
  return shown.ok ? shown.stdout : null;
}

/** True when origin/main holds the file, false when it does not, null when git cannot tell. */
function mergedHas(root, file) {
  const listed = run('git', ['ls-tree', '--full-tree', '--name-only', MERGED_REF, '--', file], { cwd: root });
  return listed.ok ? listed.stdout.trim() !== '' : null;
}

function mergedConfig(root) {
  try {
    const text = merged(root, CONFIG_FILE);
    return text === null ? null : validConfig(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The files the kit lock on origin/main lists: none without a lock there, null when the lock cannot be read. */
function mergedLockFiles(root) {
  const present = mergedHas(root, LOCK_FILE);
  if (present !== true) return present === false ? [] : null;
  const text = merged(root, LOCK_FILE);
  if (text === null) return null;
  try {
    const files = JSON.parse(text)?.files;
    return files !== null && typeof files === 'object' && !Array.isArray(files) ? Object.keys(files) : null;
  } catch {
    return null;
  }
}

/** The `autoMerge` section of the configuration on origin/main; off when that configuration is missing or refused. */
export const mergedAutoMerge = (root) => mergedConfig(root)?.autoMerge ?? off();

/** The owner path matcher of the configuration and the kit lock on origin/main; every path is an owner path when either cannot be read. */
export function mergedOwnerPaths(root) {
  const config = mergedConfig(root);
  const lockFiles = config === null ? null : mergedLockFiles(root);
  if (lockFiles === null) return () => ({ group: FLOOR, entry: config === null ? CONFIG_FILE : LOCK_FILE });
  return ownerPaths(config, lockFiles);
}
