// The configuration the steps read: the one a step loaded from its main folder, or else the one at the root of the repository these scripts live in.

import { fileURLToPath } from 'node:url';
import { loadConfig } from './load.mjs';

const OWN_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

let active = null;

/** Makes `next` the configuration every step reads and answers the one it replaces. */
export function useConfig(next) {
  const previous = active;
  active = next;
  return previous;
}

export function config() {
  active ??= loadConfig(OWN_ROOT);
  return active;
}

/** Loads the main folder's configuration for a step run from the command line. */
export function openProject(root) {
  const loaded = loadConfig(root);
  useConfig(loaded);
  return loaded;
}

/** Where the heavy checks run: `checks.runOn` when the project sets it, otherwise `hybrid` with a remote section and `local` without one. */
export const runOn = ({ checks, remote } = config()) => checks.runOn ?? (remote ? 'hybrid' : 'local');

/** The environment of a gh call of the steps: `base` with GH_REPO set to the configured repository. */
export const ghEnvironment = (base = process.env) => ({ ...base, GH_REPO: config().repository });

/** The name the autopilot gives a project in window and session names: the last segment of `repository`. */
export const projectName = () => config().repository.split('/').at(-1);

/** The name of the sessions a host starts: `sessionName` when the project sets it, otherwise the project name. */
export const sessionName = () => config().sessionName ?? projectName();
