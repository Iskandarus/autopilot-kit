import { dirname, resolve } from 'node:path';

/** A folder as a transcript or the journal names it, in one form: forward slashes, no trailing one, lower case. */
export const normalFolder = (folder) => folder.replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();

/** The main folder of the project whose journal is at `journalPath`, in `.git/autopilot/` of that folder. */
export const mainFolderOfJournal = (journalPath) => dirname(dirname(dirname(resolve(journalPath))));
