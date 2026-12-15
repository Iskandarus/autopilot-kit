// The paths only the owner merges: the floor built into the kit, the security paths of the configuration and its autoMerge.ownerPaths.
// An entry ending in "/" is a folder, any other an exact path; letter case is ignored, as Windows ignores it.

import { CONFIG_FILE } from '../../config/fields.mjs';
import { matchesPattern } from '../../config/patterns.mjs';
import { HOOKS_FOLDER, LOCK_FILE } from '../../kit/project.mjs';

export const FLOOR = 'the floor of the kit';
export const OWN_PATHS = 'autoMerge.ownerPaths';

/** The entries of the floor no configuration lowers, the kit lock and the hooks folder aside. */
export const FLOOR_ENTRIES = Object.freeze([CONFIG_FILE, LOCK_FILE, 'CLAUDE.md', '.claude/', '.github/', '.mcp.json', '.gitignore']);

const lower = (text) => text.toLowerCase();

const entryRule = (group, entry) => ({ group, entry, matches: (path) => matchesPattern(lower(entry), path) });

function hooksRule(hooksPath) {
  const folder = (hooksPath ?? HOOKS_FOLDER).replace(/^(\.\/)+/, '').replace(/\/+$/, '');
  return folder === '' || folder === '.' ? { group: FLOOR, entry: hooksPath, matches: () => true } : entryRule(FLOOR, `${folder}/`);
}

/** The rules of owner paths, in the order a path is named by: the floor, each security path group, then the project's own. */
function rules({ securityPaths = [], hooksPath = null, autoMerge }, lockFiles) {
  const locked = new Set(lockFiles.map(lower));
  return [
    ...FLOOR_ENTRIES.map((entry) => entryRule(FLOOR, entry)),
    { group: FLOOR, entry: LOCK_FILE, matches: (path) => locked.has(path) },
    hooksRule(hooksPath),
    ...securityPaths.flatMap(({ name, paths }) => paths.map((entry) => entryRule(name, entry))),
    ...(autoMerge?.ownerPaths ?? []).map((entry) => entryRule(OWN_PATHS, entry)),
  ];
}

/** The matcher of owner paths for a loaded configuration and the files its kit lock lists: a path gives `{group, entry}`, or null when the team may merge it. */
export function ownerPaths(config, lockFiles = []) {
  const all = rules(config, lockFiles);
  return (path) => {
    const rule = all.find(({ matches }) => matches(lower(path)));
    return rule ? { group: rule.group, entry: rule.entry } : null;
  };
}

/** The owner paths among changed files, each `{path, from}` for a rename or a plain path; both names of a rename count. */
export function ownerPathsChanged(match, changes) {
  const names = changes.flatMap((change) => (typeof change === 'string' ? [change] : [change.from, change.path].filter(Boolean)));
  return [...new Set(names)].flatMap((path) => {
    const found = match(path);
    return found ? [{ path, ...found }] : [];
  });
}
