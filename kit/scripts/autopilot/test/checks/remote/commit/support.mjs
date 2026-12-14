// The two folders of the remote-commit-here cases, a main folder on `main` at B with an edit and a worktree on `core/x` at W, and a stand-in `aws` for the command run as a child process.

import { TEMP } from '../../../support/sandbox.mjs';
import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { mainFolder } from '../../../support/sandbox.mjs';
import { writeFiles } from '../../../config/support.mjs';
import { git, remoteConfig, restoreRunner, untar } from '../support.mjs';

export const CHECK = 'pytest -q';

const AUTOPILOT = fileURLToPath(new URL('../../../../', import.meta.url));
const NOT_COPIED = ['test', 'live'];

function commit(folder, files) {
  writeFiles(folder, files);
  git(folder, 'add', '-A');
  git(folder, 'commit', '-q', '-m', 'Change');
  return git(folder, 'rev-parse', 'HEAD');
}

/** The main folder and its worktree, `prepare(root)` run before the first commit and `own` more files of the worktree's commit. */
export function twoFolders({ prepare = () => {}, own = {} } = {}) {
  const { root } = mainFolder();
  git(root, 'init', '-q', '-b', 'main');
  prepare(root);
  const b = commit(root, { 'api/app.py': 'B', 'README.md': 'sandbox' });
  const worktree = join(root, '..', 'wt');
  git(root, 'worktree', 'add', '-q', '-b', 'core/x', worktree);
  const w = commit(worktree, { 'api/app.py': 'W', ...own });
  writeFiles(root, { 'api/app.py': 'uncommitted' });
  return { root, worktree, b, w, commonDir: git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir') };
}

/** Puts the sandbox configuration with the section `remote` in place and answers what puts everything back. */
export function useRemote(remote) {
  const previous = useConfig(validConfig(remoteConfig(remote)));
  return () => {
    restoreRunner();
    useConfig(previous);
  };
}

/** The files of the one archive the fake `aws` was given. */
export const uploaded = (fake) => untar([...fake.uploads.values()].at(-1));

/** Copies the autopilot's scripts, without their tests and live checks, into the repository at `root`. */
export const copyScripts = (root) => cpSync(AUTOPILOT, join(root, 'scripts', 'autopilot'), {
  recursive: true,
  filter: (path) => !NOT_COPIED.includes(relative(AUTOPILOT, path).split(sep)[0]),
});

const STAND_IN = `import { copyFileSync } from 'node:fs';
const [service, operation, file] = process.argv.slice(2);
const call = service + ' ' + operation;
if (call === 'ecs describe-task-definition') {
  console.error('An error occurred (ClientException) when calling the DescribeTaskDefinition operation: Unable to describe task definition.');
  process.exitCode = 254;
} else if (call === 'ecs register-task-definition') {
  console.log(JSON.stringify({ taskDefinition: { taskDefinitionArn: 'stand-in:1' } }));
} else if (call === 's3 cp') {
  copyFileSync(file, process.env.STAND_IN_KEPT);
  console.error('the stand-in takes no upload');
  process.exitCode = 1;
}
`;

/** The environment of a child process whose `aws` is the stand-in, with no account files, and `kept()`, the files of the archive it was given. */
export function standInAws() {
  const folder = mkdtempSync(join(TEMP, 'stand-in-aws-'));
  const archive = join(folder, 'kept.tar.gz');
  writeFileSync(join(folder, 'stand-in.mjs'), STAND_IN);
  writeFileSync(join(folder, 'aws.cmd'), `@"${process.execPath}" "%~dp0stand-in.mjs" %*\r\n`);
  writeFileSync(join(folder, 'aws'), `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/stand-in.mjs" "$@"\n`);
  chmodSync(join(folder, 'aws'), 0o755);
  const none = join(folder, 'none');
  return {
    env: { ...process.env, PATH: `${folder}${delimiter}${process.env.PATH}`, STAND_IN_KEPT: archive, AWS_CONFIG_FILE: none, AWS_SHARED_CREDENTIALS_FILE: none },
    kept: () => (existsSync(archive) ? untar(readFileSync(archive)) : null),
  };
}
