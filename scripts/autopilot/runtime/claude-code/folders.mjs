// Where Claude Code keeps a session of a project: its transcripts under ~/.claude/projects and its task outputs in the temp folder.

import { existsSync, readdirSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { mainFolderOfJournal } from '../paths.mjs';

export const PLAIN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export const projectName = (mainFolder) => mainFolder.replace(/[^A-Za-z0-9]/g, '-');

function findFolder(parent, wanted) {
  if (!existsSync(parent)) return null;
  const found = readdirSync(parent).find((name) => name.toLowerCase() === wanted.toLowerCase());
  return found ? join(parent, found) : null;
}

export function projectsFolder(mainFolder, home = homedir()) {
  return findFolder(join(home, '.claude', 'projects'), projectName(mainFolder));
}

/** The folder the transcripts of the project are read from, named as Claude Code names it even before it exists. */
export const transcriptsFolder = (mainFolder, home = homedir()) => projectsFolder(mainFolder, home) ?? join(home, '.claude', 'projects', projectName(mainFolder));

export const projectFolder = (journalPath, home) => transcriptsFolder(mainFolderOfJournal(journalPath), home);

export function tempFolder(mainFolder, temp = tmpdir()) {
  return findFolder(join(temp, 'claude'), projectName(mainFolder));
}
