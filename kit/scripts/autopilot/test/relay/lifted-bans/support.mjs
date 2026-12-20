// The configuration merged on origin/main as the relay and start read it: a stand-in answer of git show, or a real repository that answers it, and the settings file the relay builds from the kit's.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE } from '../../../config/fields.mjs';
import { SETTINGS } from '../../../relay/session/run.mjs';
import { MERGED_REF } from '../../../entry/notice/lifted-bans.mjs';
import { BUILT_SETTINGS } from '../../../relay/settings.mjs';
import { replaceRunner, systemRun } from '../../../shell.mjs';
import { sandboxConfig, writeConfig } from '../../config/support.mjs';

export const LIFTED_ENTRY = 'Bash(gh api *)';
export const MERGED_SHOW = `${MERGED_REF}:${CONFIG_FILE}`;

export const withBans = (bans) => ({ ...sandboxConfig(), ...(bans === undefined ? {} : { liftedBans: bans }) });

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

export const builtPath = (stateDir) => join(stateDir, BUILT_SETTINGS);

/** The settings a session gets with "gh api" lifted: the kit's file with that one deny entry taken out. */
export function liftedSettings() {
  const kit = readJson(SETTINGS);
  return { ...kit, permissions: { ...kit.permissions, deny: kit.permissions.deny.filter((entry) => entry !== LIFTED_ENTRY) } };
}

/** Sends every `git show` to `answer(spec, options)` and the rest to the runner in place; answers the function that puts that runner back. */
function answerShow(answer) {
  const inner = replaceRunner((command, args, options = {}) => (command === 'git' && args[0] === 'show' ? answer(args[1], options) : inner(command, args, options)));
  return () => replaceRunner(inner);
}

const shown = (text) => ({ ok: true, status: 0, timedOut: false, stdout: text, stderr: '' });
const unknownRef = (spec) => ({ ok: false, status: 128, timedOut: false, stdout: '', stderr: `fatal: invalid object name '${spec.split(':')[0]}'.` });

/** Answers `git show` of the configuration on origin/main with `config`, every other ref as unknown, and `null` as no origin/main at all. */
export const mergedOnOrigin = (config) => answerShow((spec) => (spec === MERGED_SHOW && config !== null ? shown(JSON.stringify(config)) : unknownRef(spec)));

/** Lets every `git show` run on the system, in the folder it is run in. */
export const realShow = () => answerShow((spec, options) => systemRun('git', ['show', spec], options));

const gitIn = (root, args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' });

function commit(root, config, message) {
  writeConfig(root, config);
  gitIn(root, ['add', CONFIG_FILE]);
  gitIn(root, ['commit', '-q', '--no-verify', '--allow-empty', '-m', message]);
}

/** A real repository at `root` whose origin/main holds `origin` (none when null) and whose local main and working file hold `local`. */
export function committedConfigs(root, { origin, local }) {
  gitIn(root, ['init', '-q', '-b', 'main']);
  if (origin !== null) {
    commit(root, origin, 'merged');
    gitIn(root, ['update-ref', MERGED_REF, 'HEAD']);
  }
  commit(root, local, 'local');
}
