// A real main folder with a bare origin in the temp folder, and the machine worktrees root set for the length of one call.

import { TEMP } from '../../support/sandbox.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config, useConfig } from '../../../config/active.mjs';
import { connect } from '../../../service/api.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const VARIABLE = 'AUTOPILOT_WORKTREES_ROOT';

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const LOCAL_CONFIG = [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']];

/** Makes a repository at `root` with one commit on main, pushed to a bare origin beside it. */
export function initRepo(root) {
  const origin = join(dirname(root), 'origin.git');
  mkdirSync(root, { recursive: true });
  gitIn(dirname(root), 'init', '-q', '--bare', origin);
  gitIn(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of LOCAL_CONFIG) gitIn(root, 'config', key, value);
  writeFileSync(join(root, 'README.md'), 'demo\n');
  gitIn(root, 'add', '.');
  gitIn(root, 'commit', '-q', '-m', 'Start');
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', 'origin', 'main');
  gitIn(root, 'fetch', '-q', 'origin');
  return { root, origin, head: gitIn(root, 'rev-parse', 'HEAD') };
}

/** A folder of its own under the temp folder, standing for `<T>` of the cases. */
export const caseFolder = () => mkdtempSync(join(TEMP, 'wt-root-'));

/** Runs `act` with the variable set to `value`, or unset for `undefined`, and puts back what was there. */
export async function withRoot(value, act) {
  const before = process.env[VARIABLE];
  if (value === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = value;
  try {
    return await act();
  } finally {
    if (before === undefined) delete process.env[VARIABLE];
    else process.env[VARIABLE] = before;
  }
}

/** Runs `act` with `worktrees.folder` set to `folder`, and puts the configuration back. */
export async function withFolder(folder, act) {
  const previous = useConfig({ ...config(), worktrees: { ...config().worktrees, folder } });
  try {
    return await act();
  } finally {
    useConfig(previous);
  }
}

/** A real project at `root` with the fake service holding `rows` and the fake GitHub answering for `model`; the caller closes `service`. */
export async function servedProject(root, { rows, ...model }) {
  const { head } = initRepo(root);
  const service = await fakeService({ rows });
  const github = fakeGitHub({ realGit: true, ...model });
  return { head, service, github, context: { root, stateDir: join(root, '.autopilot'), service: connect({ url: service.url, token: service.token }) } };
}
