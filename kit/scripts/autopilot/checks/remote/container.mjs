// What every provider gives the container of a run: the archive of the commit or the tree, the command in the wrappers the run needs, and the environment.

import { randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { git, run } from '../../shell.mjs';
import { providerOf } from './providers.mjs';

const OWN_TEMP = new URL('./wrappers/own-temp.mjs', import.meta.url);
const PROOF = new URL('./wrappers/proof.mjs', import.meta.url);
const BEFORE = new URL('./wrappers/before.mjs', import.meta.url);
const OUTPUTS = new URL('./wrappers/outputs.mjs', import.meta.url);

/** The main folder of the repository `root` is in, where no branch of a task changes a file. */
export const mainFolderOf = (root) => dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], root));

/** Packs the tree of `job`, else its commit, into a `tar.gz` in `folder` and answers its path. */
export async function packed(job, folder) {
  const tar = join(folder, 'commit.tar');
  const made = run('git', ['archive', '--format=tar', '-o', tar, job.tree ?? job.commit], { cwd: job.root });
  if (!made.ok) throw new Error(`git archive failed: ${(made.stderr || made.stdout).trim()}`);
  const gzipped = join(folder, 'commit.tar.gz');
  await pipeline(createReadStream(tar), createGzip(), createWriteStream(gzipped));
  return gzipped;
}

const wrapped = (script, words) => ['node', '--input-type=module', '-e', readFileSync(script, 'utf8'), '--', ...words];

/** The root of the tree seen from the check's `folder`. */
const rootFrom = (folder) => posix.relative(posix.join('/', folder), '/') || '.';

/** The command of the container: the configured one, for a check with `ownTemp` run by the script that looks at its temp folder, on a provider with `proof` run by the script that prints its start and its end, with `before` steps run by the script that runs them first, and with `outputs` run by the script that prints them after. */
export function containerCommand({ check: { run: configured, ownTemp, folder }, remote, outputs }) {
  const { before = [] } = remote;
  const inTemp = ownTemp ? wrapped(OWN_TEMP, configured) : configured;
  const own = providerOf(remote).proof ? wrapped(PROOF, inTemp) : inTemp;
  const command = before.length > 0 ? wrapped(BEFORE, [JSON.stringify({ root: rootFrom(folder), steps: before }), ...own]) : own;
  return outputs ? wrapped(OUTPUTS, [JSON.stringify(outputs.paths), ...command]) : command;
}

/** The variables of the container, with a new mark for the proof of each run on a provider with `proof`. */
export const containerEnvironment = ({ check, commit, outputs, remote }) => ({
  AUTOPILOT_CHECK_FOLDER: check.folder,
  AUTOPILOT_LIMIT_SECONDS: String(Math.ceil(check.limitMs / 1000)),
  ...(commit ? { AUTOPILOT_COMMIT: commit } : {}),
  ...(outputs ? { AUTOPILOT_OUTPUT_MARK: outputs.mark } : {}),
  ...(providerOf(remote).proof ? { AUTOPILOT_PROOF_MARK: randomBytes(16).toString('hex') } : {}),
});
