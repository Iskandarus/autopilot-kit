// The world of the run cloud cases: a repository whose worktree holds an edited, a new, an ignored and a new secret file, the project's configuration at its root, and `run cloud` called with its output caught.

import { readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../../resources/resources.mjs';
import { wrapRunner } from '../../../shell.mjs';
import { REMOTE, git, twoCommits } from '../../checks/remote/support.mjs';
import { sandboxConfig, writeConfig, writeFiles } from '../../config/support.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { runLines } from '../history/lines.mjs';

const CLOUD_TOOLS = ['git', 'aws'];

export const PLACE = ['--holder', 'session-a', '--agent', 'core', '--project', 'example-sandbox'];

/** The repository of the cases at `root`, with `project` over the sandbox configuration and the section `remote` unless it is null. */
export function world({ remote = REMOTE, project = {} } = {}) {
  const folders = twoCommits();
  const { root } = folders;
  writeFiles(root, { '.gitignore': 'build/\n', 'api/new_test.py': 'def test_new():\n    pass\n', 'build/out.bin': 'built', '.env': 'TOKEN=not-for-the-cloud' });
  writeConfig(root, { ...sandboxConfig(), secretFiles: ['.env'], ...(remote ? { remote } : {}), ...project });
  return { ...folders, api: join(root, 'api') };
}

/** HEAD, the porcelain status and the bytes of the real index of the repository at `root`. */
export const gitState = (root) => ({ head: git(root, 'rev-parse', 'HEAD'), index: readFileSync(join(root, '.git', 'index')).toString('base64'), status: git(root, 'status', '--porcelain') });

/** Calls `run cloud` with `argv` after its place options on `clock` and answers the exit code, stdout, the lines of stderr and the commands but git and aws it ran on this computer. */
export async function runCloud(argv, { clock = fakeClock(), signal, ...deps } = {}) {
  let stdout = '';
  const stderr = [];
  const startedHere = [];
  const unwrap = wrapRunner((next, command, args, options) => {
    if (!CLOUD_TOOLS.includes(command)) startedHere.push([command, ...args]);
    return next(command, args, options);
  });
  try {
    const code = await main(['run', 'cloud', ...PLACE, ...argv], {
      write: (text) => { stdout += text; },
      out: (text) => { stdout += `${text}\n`; },
      err: (text) => stderr.push(text),
      cloudClock: clock,
      signal,
      ...deps,
    });
    return { code, stdout, stderr, last: stderr.at(-1), startedHere };
  } finally {
    unwrap();
  }
}

/** The finished run lines in the machine's history of the test. */
export const finishedRuns = () => runLines(process.env.AUTOPILOT_RESOURCES_DIR).filter((line) => line.event === 'finished');

/** The temp folders of a run or of its snapshot that are still there. */
export const tempLeft = () => readdirSync(tmpdir()).filter((name) => /^autopilot-(remote|snapshot)-/.test(name));

/** The environment of the container's command as a map. */
export const environmentOf = (override) => Object.fromEntries(override.environment.map(({ name, value }) => [name, value]));
