// What git can give back of the project: the paths it holds unchanged, and whether the commit returns the bytes read at a path.

import { git, lines } from '../git.mjs';

const COMPARED = 'H ';
const PATH_AT = 3;
const MOVED = /^.?[RC]/;

/** The paths `git status --porcelain=v1 -z` names in its answer, a renamed or copied file with both of its names. */
export function changedPaths(stdout) {
  const entries = lines(stdout, '\0');
  const paths = [];
  for (let index = 0; index < entries.length; index += 1) {
    paths.push(entries[index].slice(PATH_AT));
    if (MOVED.test(entries[index])) paths.push(entries[(index += 1)]);
  }
  return paths;
}

/** The paths git holds unchanged in the project, without those it was told not to compare with the disk, or an empty set when it is not a repository. */
function committedClean(root) {
  const tracked = git(['ls-files', '-v', '-z'], { cwd: root });
  const status = git(['status', '--porcelain=v1', '-z', '--untracked-files=all'], { cwd: root });
  if (!tracked.ok || !status.ok) return new Set();
  const clean = new Set(lines(tracked.stdout, '\0').filter((entry) => entry.startsWith(COMPARED)).map((entry) => entry.slice(COMPARED.length)));
  for (const path of changedPaths(status.stdout)) clean.delete(path);
  return clean;
}

const lineEndsAside = (bytes) => bytes.toString('latin1').replaceAll('\r\n', '\n');

function commitGivesBack(root, path, bytes) {
  const committed = git(['cat-file', '--filters', `HEAD:./${path}`], { cwd: root });
  return committed.ok && lineEndsAside(committed.stdout) === lineEndsAside(bytes);
}

/** Whether git can give back `bytes` read at `path` of `root`, line ends aside: the path is clean and a checkout of the commit returns them. */
export function heldByGit(root) {
  let clean;
  return (path, bytes) => (clean ??= committedClean(root)).has(path) && commitGivesBack(root, path, bytes);
}
