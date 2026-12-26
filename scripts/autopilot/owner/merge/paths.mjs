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

const always = () => true;

const bareName = (folder) => folder.slice(0, -1);

/** The rule of an entry read strictly: `matches` a path, `meets` a `folder/` it is, holds or lies in, a pattern with a suffix aside; one that is no plain pattern does both with every path. */
function entryRule(group, entry) {
  const read = strictEntry(entry);
  if (!read) return { group, entry, matches: always, meets: always };
  return { group, entry, matches: read.covers, meets: (folder) => read.suffix === '' && (read.covers(bareName(folder)) || read.prefix.startsWith(folder)) };
}

/** The rule of one entry of autoMerge.ownerPaths, which alone `lifts` by an agreement of the owner, unless it is no plain path or folder; it `holds` an entry of a task no wider than itself. */
function ownRule(entry) {
  const { prefix, suffix } = strictEntry(entry) ?? {};
  return { ...entryRule(OWN_PATHS, entry), lifts: suffix === '', holds: (given) => (prefix.endsWith('/') ? given.startsWith(prefix) : given === prefix) };
}

function lockRule(lockFiles) {
  const locked = new Set(lockFiles.map(lower));
  return { group: FLOOR, entry: LOCK_FILE, matches: (path) => locked.has(path), meets: (folder) => locked.has(bareName(folder)) || [...locked].some((file) => file.startsWith(folder)) };
}

function hooksRule(hooksPath) {
  const folder = namedSegments(hooksPath ?? HOOKS_FOLDER).join('/');
  return folder === '' ? { group: FLOOR, entry: hooksPath, matches: always, meets: always } : entryRule(FLOOR, `${folder}/`);
}

const securityRules = (securityPaths) => securityPaths.flatMap(({ name, paths }) => paths.map((entry) => entryRule(name, entry)));

/** The rules of owner paths, in the order a path is named by: the floor, each security path group, then the project's own. */
function rules({ securityPaths = [], hooksPath = null, autoMerge }, lockFiles) {
  return [
    ...FLOOR_ENTRIES.map((entry) => entryRule(FLOOR, entry)),
    lockRule(lockFiles),
    hooksRule(hooksPath),
    ...securityRules(securityPaths),
    ...(autoMerge?.ownerPaths ?? []).map(ownRule),
  ];
}

const named = ({ group, entry }) => ({ group, entry });

/** Whether an entry the owner agreed for a task covers `path`, letter case and all; a `folder/` covers only what is inside it. */
const agreedCovers = (entry, path) => (entry.endsWith('/') ? path.startsWith(entry) : path === entry);

/** The matcher of owner paths for a loaded configuration and the files its kit lock lists: a path gives `{group, entry}`, or null when the team may merge it, also as one of autoMerge.ownerPaths that an entry of `agreed` covers. */
export function ownerPaths(config, lockFiles = [], agreed = []) {
  const all = rules(config, lockFiles);
  return (path) => {
    if (!isPlainPath(path)) return { group: FLOOR, entry: NOT_PLAIN };
    const rule = all.find(({ matches }) => matches(lower(path)));
    if (!rule || (rule.lifts && agreed.some((entry) => agreedCovers(entry, path)))) return null;
    return named(rule);
  };
}

/** The check of an entry a task names as an owner path, a file or a `folder/`: `{ownerOnly: {group, entry}}` when it is or holds a path no agreement lifts, else `{covered}`, whether an entry of autoMerge.ownerPaths holds it. */
export function entryCheck(config, lockFiles = []) {
  const all = rules(config, lockFiles);
  return (entry) => {
    const given = lower(entry);
    const kept = all.find(({ lifts, matches, meets }) => !lifts && (given.endsWith('/') ? meets(given) : matches(given)));
    return kept ? { ownerOnly: named(kept) } : { covered: all.some(({ lifts, holds }) => lifts && holds(given)) };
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
