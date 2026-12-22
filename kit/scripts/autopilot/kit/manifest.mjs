// The kit's manifest, `autopilot-kit.json` at the root of its source: which files of a tag are the kit, which are seeds, and which stay in the source.

import { isAnywhere, matchesPattern, parsePattern } from '../config/patterns.mjs';
import { Refusal, refuse } from './git.mjs';

export const MANIFEST_FILE = 'autopilot-kit.json';

const KEYS = ['root', 'files', 'exclude', 'seeds'];
const NEVER_INSTALLED = /\.test\.mjs$/;
export const REGULAR_MODES = ['100644', '100755'];
const GIT_FOLDER = /^(\.git[. ]*|git~\d+)$/i;

/** Why `path` cannot be a file of the project, or null when it can. */
export function pathProblem(path) {
  const segments = path.split(/[\\/]/);
  if (/^([\\/]|[A-Za-z]:)/.test(path)) return 'is an absolute path';
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return 'has an empty, . or .. part';
  if (GIT_FOLDER.test(segments[0])) return 'lies inside the git folder';
  return null;
}

function patterns(value, field, { empty }) {
  if (value === undefined && empty) return [];
  if (!Array.isArray(value) || (!empty && value.length === 0)) refuse(`${MANIFEST_FILE}: ${field} must be a list of paths`, 'manifest-invalid');
  for (const item of value) if (!parsePattern(item) || isAnywhere(item)) refuse(`${MANIFEST_FILE}: ${field} holds a value that is not a path, a folder/ or folder/**/*suffix`, 'manifest-invalid');
  return value;
}

export function readManifest(bytes) {
  let raw;
  try {
    raw = JSON.parse(String(bytes));
  } catch {
    refuse(`${MANIFEST_FILE}: the file is not valid JSON`, 'manifest-invalid');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) refuse(`${MANIFEST_FILE}: the file must be an object`, 'manifest-invalid');
  const unknown = Object.keys(raw).find((key) => !KEYS.includes(key));
  if (unknown) refuse(`${MANIFEST_FILE}: ${unknown} is not a field`, 'manifest-invalid');
  const root = raw.root ?? '';
  if (typeof root !== 'string' || (root !== '' && !(parsePattern(root)?.tree && root.endsWith('/')))) refuse(`${MANIFEST_FILE}: root must be a folder ending in /`, 'manifest-invalid');
  return { root, files: patterns(raw.files, 'files', { empty: false }), exclude: patterns(raw.exclude, 'exclude', { empty: true }), seeds: patterns(raw.seeds, 'seeds', { empty: true }) };
}

const matchesAny = (list, path) => list.some((pattern) => matchesPattern(pattern, path));

/** Whether the manifest makes `path` of the project a kit file and whether it makes it a seed. */
export function shippedAs(manifest, path) {
  if (path === MANIFEST_FILE || matchesAny(manifest.exclude, path)) return { file: false, seed: false };
  return { file: matchesAny(manifest.files, path) && !NEVER_INSTALLED.test(path), seed: matchesAny(manifest.seeds, path) };
}

/** Sorts the source's entries into the kit files and the seeds, each keyed by its path in the project. */
export function classify(manifest, entries) {
  const kit = new Map();
  const seeds = new Map();
  const problems = [];
  const codes = [];
  const problem = (cause, code) => {
    problems.push(cause);
    codes.push(code);
  };
  for (const entry of entries) {
    if (!entry.path.startsWith(manifest.root)) continue;
    const path = entry.path.slice(manifest.root.length);
    const unsafe = pathProblem(path);
    if (unsafe) problem(`the source holds ${entry.path}, which ${unsafe}`, 'kit-path-unsafe');
    if (unsafe) continue;
    const { file, seed } = shippedAs(manifest, path);
    if (seed && file) problem(`${MANIFEST_FILE}: ${path} is both a kit file and a seed`, 'manifest-invalid');
    else if ((seed || file) && !REGULAR_MODES.includes(entry.mode)) problem(`the kit ships ${path} as ${entry.mode === '120000' ? 'a symlink' : `mode ${entry.mode}`}, not as a regular file`, 'kit-file-not-regular');
    else if (seed) seeds.set(path, entry);
    else if (file) kit.set(path, entry);
  }
  if (problems.length > 0) throw new Refusal(problems, codes);
  if (kit.size === 0) refuse(`${MANIFEST_FILE}: the files it names hold no file`, 'manifest-invalid');
  return { kit, seeds };
}
