// The one folder a run sends to its server: the archive, `server.sh` with the line ends of sh, and `given.sh` with the words of the container, each in single quotes.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SERVER = new URL('./server.sh', import.meta.url);
const LOCAL_ARCHIVE = new URL('../../wrappers/local-archive.mjs', import.meta.url);
const ENTRYPOINT = '/opt/autopilot/entrypoint.mjs';
const ARCHIVE = 'commit.tar.gz';
const MOUNTED = `/autopilot/${ARCHIVE}`;
const CPU_UNITS = 1024;
const MOST_BYTES = 128 * 1024 - 1;

const quoted = (word) => `'${String(word).replaceAll("'", `'\\''`)}'`;

/** The name of the container of the run `id`, in the letters a command line to the server may hold. */
export const nameOf = (id) => id.replaceAll('_', '-');

export const folderOf = (name) => `.autopilot-run-${name}`;

export const withUnixEnds = (script) => script.replace(/\r\n?/g, '\n');

/** The words of `docker run` from the environment on: `node` of the image runs the script that serves the archive and then the entrypoint with the command. */
function containerWords({ remote, environment, command }) {
  const variables = Object.entries(environment).flatMap(([name, value]) => ['--env', `${name}=${value}`]);
  return [...variables, remote.image, '--input-type=module', '-e', readFileSync(LOCAL_ARCHIVE, 'utf8'), '--', ENTRYPOINT, MOUNTED, ...command];
}

/** Why no Linux takes the words of `run` as they are, or null. */
export function wordsFault(run) {
  const words = containerWords(run);
  if (words.some((word) => word.includes('\0'))) return 'A word of the command holds a NUL, which no command takes.';
  const longest = Math.max(...words.map((word) => Buffer.byteLength(word)));
  return longest > MOST_BYTES ? `A word of the command takes ${longest} bytes with its wrappers, more than the ${MOST_BYTES} Linux takes.` : null;
}

function givenScript(run) {
  const { cpu, memory, image } = run.remote;
  const given = { limit: Math.ceil(run.limitMs / 1000), cpus: cpu / CPU_UNITS, memory: `${memory}m`, image };
  return [...Object.entries(given).map(([name, value]) => `${name}=${quoted(value)}`), `set -- ${containerWords(run).map(quoted).join(' ')}`, ''].join('\n');
}

/** Makes the folder of the container `name` in the temp folder of `run`, private from its start, with the `archive` moved into it. */
export function makeFolder(run, name, archive) {
  const folder = join(run.folder, folderOf(name));
  mkdirSync(folder, { mode: 0o700 });
  renameSync(archive, join(folder, ARCHIVE));
  writeFileSync(join(folder, 'server.sh'), withUnixEnds(readFileSync(SERVER, 'utf8')));
  writeFileSync(join(folder, 'given.sh'), givenScript(run));
}
