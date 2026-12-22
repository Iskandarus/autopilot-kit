// What git can give back of the project: the paths it holds unchanged, and whether the commit returns the bytes read at a path.

import { randomUUID } from 'node:crypto';
import { git, lines } from '../git.mjs';
import { lineEndsAside } from '../project.mjs';

const COMPARED = 'H ';
const PATH_AT = 3;
const MOVED = /^.?[RC]/;
const REGULAR_FILE = /^100(?:644|755) blob ([0-9a-f]+)\t([^\r\n]+)$/;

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

/** What a checkout writes for each of `entries`, or null when git cannot say it of all of them; the random mark parts the files, since git names their sizes before its filters. */
function filtered(root, entries) {
  const mark = `${randomUUID()}\n`;
  const answer = git(['cat-file', '--filters', `--batch=${mark.trimEnd()}`], { cwd: root, input: entries.map(([, object, path]) => `${object} ${path}\n`).join('') });
  const files = answer.stdout.toString('latin1').split(mark).slice(1);
  if (!answer.ok || files.length !== entries.length) return null;
  return entries.map(([, , path], index) => [path, lineEndsAside(Buffer.from(files[index].slice(0, -1), 'latin1'))]);
}

/** What a checkout of the commit writes at each of `paths`, as text to compare, without the files git cannot give back: one call for all, and one for each file only when that fails. */
function checkedOut(root, paths) {
  const entries = lines(git(['ls-tree', '-r', '-z', 'HEAD'], { cwd: root }).stdout, '\0').map((entry) => REGULAR_FILE.exec(entry)).filter((entry) => entry && paths.has(entry[2]));
  return new Map(filtered(root, entries) ?? entries.flatMap((entry) => filtered(root, [entry]) ?? []));
}

/** Answers whether git can give back `bytes` read at a path of `root`: the path is clean and a checkout of the commit returns them. The first question asks git for all of `paths` at once. */
export function heldByGit(root, paths = []) {
  let clean;
  const asked = new Set();
  const given = new Map();
  const ask = (path) => {
    const wanted = [path, ...paths].filter((each) => clean.has(each) && !asked.has(each));
    for (const each of wanted) asked.add(each);
    for (const [each, text] of checkedOut(root, new Set(wanted))) given.set(each, text);
  };
  return (path, bytes) => {
    clean ??= committedClean(root);
    if (clean.has(path) && !asked.has(path)) ask(path);
    return given.get(path) === lineEndsAside(bytes);
  };
}
