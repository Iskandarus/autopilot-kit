// Where Claude Code keeps a session of this project: its transcripts under ~/.claude/projects and its task outputs in the temp folder.

import { existsSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { runFolder } from '../../run/journal.mjs';

export const PLAIN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const mainFolderOf = (root) => dirname(dirname(runFolder(root)));

export const projectName = (mainFolder) => mainFolder.replace(/[^A-Za-z0-9]/g, '-');

function findFolder(parent, wanted) {
  if (!existsSync(parent)) return null;
  const found = readdirSync(parent).find((name) => name.toLowerCase() === wanted.toLowerCase());
  return found ? join(parent, found) : null;
}

export function projectsFolder(mainFolder, home = homedir()) {
  return findFolder(join(home, '.claude', 'projects'), projectName(mainFolder));
}

export function tempFolder(mainFolder, temp = tmpdir()) {
  return findFolder(join(temp, 'claude'), projectName(mainFolder));
}
