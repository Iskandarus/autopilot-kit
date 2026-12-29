// The setting of merges without the owner's press, the owner paths, the size limit, the roles and the test case folders as committed on origin/main, never as a branch has them, whether the verdict of a review is required, and whether that origin/main is the one the remote has.

import { config } from '../../config/active.mjs';
import { CONFIG_FILE } from '../../config/fields.mjs';
import { validConfig } from '../../config/load.mjs';
import { matchesPattern } from '../../config/patterns.mjs';
import { AUTO_MERGE_OFF } from '../../config/rules.mjs';
import { LOCK_FILE } from '../../kit/project.mjs';
import { run } from '../../shell.mjs';
import { FLOOR, entryCheck, ownerPaths } from './paths.mjs';

export const MERGED_REF = 'refs/remotes/origin/main';

const LS_REMOTE_MS = 30_000;
const REMOTE_MAIN = /^([0-9a-f]{40})\trefs\/heads\/main$/m;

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

/** The configuration on origin/main, or null when it is missing, not JSON or refused. */
export function mergedConfig(root) {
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

/** The size limit of the configuration on origin/main: `limit`, the changed lines of code a merge may have, and `isCode`, false for the paths of its tests, documents and generated files, whose lines do not count; throws when that configuration cannot be read. */
export function mergedSizeLimit(root) {
  const settings = mergedConfig(root);
  if (settings === null) throw new Error('The size limit of the configuration on origin/main cannot be read.');
  const { autoMerge, testCases, form } = settings;
  const patterns = [...(testCases?.folders ?? []), ...(autoMerge.generated ?? [])];
  const docs = form ? `${form.docs.folder.replace(/\/$/, '')}/` : null;
  const isDocument = (path) => docs !== null && path.startsWith(docs);
  return { limit: autoMerge.maxChangedLines, isCode: (path) => !isDocument(path) && !patterns.some((pattern) => matchesPattern(pattern, path)) };
}

/** The configuration on origin/main as written there, also when it is refused; null when it is no JSON object. */
function mergedRaw(root) {
  try {
    const raw = JSON.parse(merged(root, CONFIG_FILE) ?? 'null');
    return typeof raw === 'object' ? raw : null;
  } catch {
    return null;
  }
}

/** Whether the configuration on origin/main names an `autoMerge` section, on or off. */
export function mergedNamesAutoMerge(root) {
  const raw = mergedRaw(root);
  return raw !== null && Object.hasOwn(raw, 'autoMerge');
}

/** Whether `ready` requires the verdict of a review: `flow.review` is true in the loaded configuration or in the one on origin/main, so a branch cannot turn it off. */
export const reviewRequired = (root) => config().flow.review || mergedRaw(root)?.flow?.review === true;

/** Whether `ready` requires the verdict, as `reviewRequired` answers it; throws when the answer hangs on a configuration on origin/main that is there and cannot be read. */
export function readReviewRequired(root) {
  if (config().flow.review) return true;
  const raw = mergedRaw(root);
  if (raw === null && mergedHas(root, CONFIG_FILE) !== false) throw new Error(`${CONFIG_FILE} on origin/main cannot be read, so whether it sets flow.review cannot be told`);
  return raw?.flow?.review === true;
}

/** The roles of the configuration on origin/main, or null when it cannot be read. */
export const mergedRoles = (root) => mergedConfig(root)?.roles ?? null;

/** The test case folders of the configuration on origin/main; throws when they cannot be read. */
export function mergedTestFolders(root) {
  const folders = mergedConfig(root)?.testCases?.folders;
  if (!Array.isArray(folders)) throw new Error('The test case folders of the configuration on origin/main cannot be read.');
  return folders;
}

/** The result of `git ls-remote` of `ref` on the remote, with no prompt and a time limit. */
export const listRemote = (root, ref) => run('git', ['ls-remote', 'origin', ref], { cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeoutMs: LS_REMOTE_MS });

/** The commit of main on the remote as `git ls-remote` reads it, or null when it cannot be read. */
export function remoteMain(root) {
  const listed = listRemote(root, 'refs/heads/main');
  return (listed.ok && REMOTE_MAIN.exec(listed.stdout)?.[1]) || null;
}

/** The commit of origin/main here, or null. */
export function localMain(root) {
  const parsed = run('git', ['rev-parse', '--verify', '--quiet', `${MERGED_REF}^{commit}`], { cwd: root });
  return parsed.ok ? parsed.stdout.trim() : null;
}

/** The configuration and the files of the kit lock on origin/main, or `{unread}`, the one of the two that cannot be read as an entry of the floor. */
function mergedLists(root) {
  const config = mergedConfig(root);
  const lockFiles = config === null ? null : mergedLockFiles(root);
  return lockFiles === null ? { unread: { group: FLOOR, entry: config === null ? CONFIG_FILE : LOCK_FILE } } : { config, lockFiles };
}

/** The owner path matcher of the configuration and the kit lock on origin/main, with the entries `agreed` for a task, those `shown` as security paths among them, lifted as `ownerPaths` lifts them; every path is an owner path when either cannot be read. */
export function mergedOwnerPaths(root, agreed = [], shown = []) {
  const { unread, config, lockFiles } = mergedLists(root);
  return unread ? () => unread : ownerPaths(config, lockFiles, agreed, shown);
}

/** The `entryCheck` of the configuration and the kit lock on origin/main; no entry can be agreed when either cannot be read. */
export function mergedEntryCheck(root) {
  const { unread, config, lockFiles } = mergedLists(root);
  return unread ? () => ({ ownerOnly: unread }) : entryCheck(config, lockFiles);
}
