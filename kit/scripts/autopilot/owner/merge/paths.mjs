// The paths only the owner merges: the floor built into the kit, the security paths of the configuration and its autoMerge.ownerPaths.

import { CONFIG_FILE } from '../../config/fields.mjs';
import { isPlainPath, namedSegments, strictEntry } from '../../config/patterns.mjs';
import { HOOKS_FOLDER, LOCK_FILE } from '../../kit/project.mjs';

export const FLOOR = 'the floor of the kit';
export const OWN_PATHS = 'autoMerge.ownerPaths';
export const NOT_PLAIN = 'a path not in the plain form git prints';

/** The entries of the floor no configuration lowers, the kit lock and the hooks folder aside. */
const FLOOR_ENTRIES = Object.freeze([CONFIG_FILE, LOCK_FILE, 'CLAUDE.md', '.claude/', '.github/', '.mcp.json', '.gitignore']);

const lower = (text) => text.toLowerCase();

/** The rule of an entry read strictly; one that is no plain pattern matches every path. */
function entryRule(group, entry) {
  return { group, entry, matches: strictEntry(entry)?.covers ?? (() => true) };
}

function hooksRule(hooksPath) {
  const folder = namedSegments(hooksPath ?? HOOKS_FOLDER).join('/');
  return folder === '' ? { group: FLOOR, entry: hooksPath, matches: () => true } : entryRule(FLOOR, `${folder}/`);
}

const securityRules = (securityPaths) => securityPaths.flatMap(({ name, paths }) => paths.map((entry) => entryRule(name, entry)));

/** The rules of owner paths, in the order a path is named by: the floor, each security path group, then the project's own. */
function rules({ securityPaths = [], hooksPath = null, autoMerge }, lockFiles) {
  const locked = new Set(lockFiles.map(lower));
  return [
    ...FLOOR_ENTRIES.map((entry) => entryRule(FLOOR, entry)),
    { group: FLOOR, entry: LOCK_FILE, matches: (path) => locked.has(path) },
    hooksRule(hooksPath),
    ...securityRules(securityPaths),
    ...(autoMerge?.ownerPaths ?? []).map((entry) => entryRule(OWN_PATHS, entry)),
  ];
}

/** The matcher of owner paths for a loaded configuration and the files its kit lock lists: a path gives `{group, entry}`, or null when the team may merge it. */
export function ownerPaths(config, lockFiles = []) {
  const all = rules(config, lockFiles);
  return (path) => {
    if (!isPlainPath(path)) return { group: FLOOR, entry: NOT_PLAIN };
    const rule = all.find(({ matches }) => matches(lower(path)));
    return rule ? { group: rule.group, entry: rule.entry } : null;
  };
}

/** The matcher of `securityPaths`: a path gives the name of its group, one not in the plain form of git its fault, or null when it is no security path. */
export function securityPathOf(securityPaths) {
  const all = securityRules(securityPaths);
  return (path) => (isPlainPath(path) ? all.find(({ matches }) => matches(lower(path)))?.group ?? null : NOT_PLAIN);
}

/** The owner paths among changed files, each `{path, from}` for a rename or a plain path; both names of a rename count. */
export function ownerPathsChanged(match, changes) {
  const names = changes.flatMap((change) => (typeof change === 'string' ? [change] : [...(change.from == null ? [] : [change.from]), change.path]));
  return [...new Set(names)].flatMap((path) => {
    const found = match(path);
    return found ? [{ path, ...found }] : [];
  });
}
