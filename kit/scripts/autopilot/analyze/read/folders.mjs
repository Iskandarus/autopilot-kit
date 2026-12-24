// The main folder of the project a root belongs to, and where Claude Code keeps the sessions of that project.

import { dirname } from 'node:path';
import { runFolder } from '../../run/journal.mjs';

export { PLAIN_ID, projectName, projectsFolder, tempFolder } from '../../runtime/claude-code/folders.mjs';

export const mainFolderOf = (root) => dirname(dirname(runFolder(root)));
