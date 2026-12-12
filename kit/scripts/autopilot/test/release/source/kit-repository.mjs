import '../../support/temp.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repositoryOfFiles } from './files-repository.mjs';

export const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
export const NO_GIT_REASON = 'the archive of a commit holds no .git';

const made = new Map();

const git = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });

/** True when `root` holds a `.git`, a folder or the file of a worktree. */
export const hasGit = (root) => existsSync(join(root, '.git'));

/** The `skip` option for a test that needs the git history: false when a `.git` stands beside `kitFolder`, else the reason. */
export const skipWithoutGit = (kitFolder = KIT_FOLDER) => !hasGit(join(kitFolder, '..')) && NO_GIT_REASON;

/** The path of a git repository that holds the kit's state: the toplevel with a `.git`, else a git directory made once of the files of the root, with no `.git` added to them. */
export function kitRepository(kitFolder = KIT_FOLDER) {
  const root = join(kitFolder, '..');
  if (hasGit(root)) return git(['rev-parse', '--show-toplevel'], kitFolder).trim();
  if (!made.has(root)) made.set(root, repositoryOfFiles(root));
  return made.get(root);
}
