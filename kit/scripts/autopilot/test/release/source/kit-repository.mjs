import { TEMP } from '../../support/temp.mjs';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const KIT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..');
export const NO_GIT_REASON = 'the archive of a commit holds no .git';

const made = new Map();

const git = (args, cwd) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });

/** True when `root` holds a `.git`, a folder or the file of a worktree. */
export const hasGit = (root) => existsSync(join(root, '.git'));

function repositoryOfFiles(root) {
  const copy = join(mkdtempSync(join(TEMP, 'kit-files-')), 'repository');
  cpSync(root, copy, { recursive: true });
  git(['init', '-q'], copy);
  git(['add', '-A'], copy);
  git(['commit', '-q', '-m', 'the files of the kit'], copy);
  return copy;
}

/** The path of a git repository that holds the kit's state: the toplevel with a `.git`, else a repository made once of the files of the root. */
export function kitRepository(kitFolder = KIT_FOLDER) {
  const root = join(kitFolder, '..');
  if (hasGit(root)) return git(['rev-parse', '--show-toplevel'], kitFolder).trim();
  if (!made.has(root)) made.set(root, repositoryOfFiles(root));
  return made.get(root);
}
