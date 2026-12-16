// Turns `resources run --run <name> --cwd <folder>` into the command to start, or refuses it.

import { join } from 'node:path';
import { catalogue } from './entries.mjs';
import { isMainFolder } from './folder.mjs';

const MINUTE_MS = 60 * 1000;

export class NamedRunError extends Error {}

const wrongFolder = (name, mainRoot) => `the check "${name}" is a heavy run for a task worktree, not the main folder ${mainRoot}: pass --cwd <worktree> or name the main folder with --main`;

/**
 * The run of the catalogue entry `name` in `folder`: its command, args, cwd, priority, limit, the marks `local` and `cheap` of its check and the check it is recorded under.
 * Throws NamedRunError for an unknown name and for the main folder without `main`, which it also records as a wrong-folder lesson.
 */
export function namedRun({ name, folder, main = false }, { config, mainRoot, processFolder, history = null, lessons = null }) {
  const entries = catalogue(config, { history, lessons }).filter((candidate) => !candidate.seen);
  const entry = entries.find((candidate) => candidate.name === name);
  if (!entry) throw new NamedRunError(`unknown run "${name}"; the known runs are ${entries.map((candidate) => candidate.name).join(', ')}`);
  if (!main && isMainFolder(folder, mainRoot, processFolder)) {
    const message = wrongFolder(name, mainRoot);
    lessons?.record({ name: entry.name, timeoutMs: entry.configuredMinutes * 60000 }, { kind: 'wrong-folder', what: message });
    throw new NamedRunError(message);
  }
  const base = folder ?? processFolder;
  return { command: entry.command, args: entry.args, cwd: entry.subfolder ? join(base, entry.subfolder) : base, belowNormal: entry.priority === 'belowNormal', name: entry.name, limitMs: entry.effectiveMinutes * MINUTE_MS, marks: { local: entry.local === true, cheap: entry.cheap === true }, check: { name: entry.name, command: entry.command, args: entry.args, timeoutMs: entry.configuredMinutes * MINUTE_MS, ...(entry.ownTemp ? { ownTemp: true } : {}) } };
}
