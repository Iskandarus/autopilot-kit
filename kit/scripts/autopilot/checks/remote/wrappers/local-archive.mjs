// Runs in the container, sent there as text with the command of a check, for a provider that mounts the archive in place of a URL: serves the mounted file on a loopback address of its own and runs the entrypoint of the image on that address.
//   node --input-type=module -e <this text> -- <entrypoint> <archive> <command> [<argument>...]

import { spawn } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { constants } from 'node:os';

const CONTRACT = 125;
const MARK = 'autopilot-entrypoint: ';

const [entrypoint, archive, ...command] = process.argv.slice(1);

function end(code, line) {
  if (line) console.error(`${MARK}${line}`);
  process.exit(code);
}

const server = createServer((request, response) => {
  createReadStream(archive).on('error', () => response.destroy()).pipe(response);
});

function runEntrypoint() {
  const env = { ...process.env, AUTOPILOT_ARCHIVE_URL: `http://127.0.0.1:${server.address().port}/commit.tar.gz` };
  const child = spawn(process.execPath, [entrypoint, ...command], { env, stdio: 'inherit' });
  child.on('error', ({ code }) => end(CONTRACT, `the entrypoint could not be started (${code})`));
  child.on('exit', (code, signal) => end(code ?? 128 + constants.signals[signal]));
}

if (!entrypoint || !existsSync(entrypoint)) end(CONTRACT, `the image holds no ${entrypoint}`);
server.on('error', ({ code }) => end(CONTRACT, `the archive could not be served (${code})`));
server.listen(0, '127.0.0.1', runEntrypoint);
