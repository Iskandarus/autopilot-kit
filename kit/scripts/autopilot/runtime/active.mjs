// The runtime of the project a step or a command works for; without a configuration that loads it is the default one.

import { dirname } from 'node:path';
import { config } from '../config/active.mjs';
import { ConfigError, loadConfig } from '../config/load.mjs';
import { git } from '../shell.mjs';
import { DEFAULT_RUNTIME, runtimeOf, runtimes } from './registry.mjs';

/** The runtime the configuration of the steps names. */
export function runtime() {
  try {
    return runtimeOf(config());
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    return runtimes.get(DEFAULT_RUNTIME);
  }
}

/** The id of the session `env` belongs to, undefined or empty when it has none. */
export const currentSession = (env = process.env) => runtime().sessionId(env);

/** The runtime of the project `folder` is in, for a command that opens no project. */
export function runtimeIn(folder) {
  try {
    return runtimeOf(loadConfig(dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder))));
  } catch {
    return runtimes.get(DEFAULT_RUNTIME);
  }
}
