// The repositories the tests of the kept words make: a committed project named by its secret variables, and the ones whose git folder lies elsewhere.

import { TEMP } from '../../../support/sandbox.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE } from '../../../../config/load.mjs';
import { committedRepo } from '../../../config/support.mjs';

export const folder = (name) => mkdtempSync(join(TEMP, `${name}-`));

const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' });

/** The files of a project that names `variables`, or holds `text` as its configuration; of one with no configuration for neither. */
export const filesOf = ({ variables, text = variables && JSON.stringify({ secretVariables: variables }) } = {}) => ({ 'a.txt': 'a\n', ...(text === undefined ? {} : { [CONFIG_FILE]: text }) });

/** A repository of the project `given`. */
export const project = (given, root = folder('words')) => committedRepo(root, filesOf(given));

/** The folder of the submodule of `inner` at `part` in a new repository of `outer`, or in the repository at `root`. */
export function submodule(inner, outer, root = project(outer)) {
  const part = project(inner, join(root, 'part'));
  gitIn(root, 'submodule', 'add', './part', 'part');
  gitIn(root, 'submodule', 'absorbgitdirs');
  return part;
}

/** A repository of `given` whose git folder is `name` in a folder of its own. */
export function gitElsewhere(given, name = 'kept') {
  const root = project(given);
  gitIn(root, 'init', '-q', '--separate-git-dir', join(folder('git'), name));
  return root;
}

/** A bare repository of `given` in a folder `name`: the repository itself as `bare`, and a worktree of it as `worktree`. */
export function bareWithWorktree(given, name = '.bare') {
  const home = folder('bare');
  const bare = join(home, name);
  gitIn(home, 'clone', '-q', '--bare', project(given), bare);
  return { bare, worktree: worktreeOf(bare) };
}

/** A new worktree of the repository at `root`, outside it. */
export function worktreeOf(root) {
  const path = join(folder('worktree'), 'tree');
  gitIn(root, 'worktree', 'add', '-q', '--detach', path);
  return path;
}
