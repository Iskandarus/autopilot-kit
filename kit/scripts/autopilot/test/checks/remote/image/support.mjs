// The tests' container: an archive written as tar.gz, a loopback server that serves it and the entrypoint run as a process of its own.

import { TEMP } from '../../../support/temp.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { runCheck } from '../../../../checks/remote/image/entrypoint.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';

export const IMAGE = fileURLToPath(new URL('../../../../checks/remote/image/', import.meta.url));
export const QUERY = '?X-Amz-Signature=SECRETSIG';

const BLOCK = 512;
const octal = (value, length) => `${value.toString(8).padStart(length - 1, '0')}\0`;

function tarEntry(name, content) {
  const header = Buffer.alloc(BLOCK);
  const folder = name.endsWith('/');
  const write = (text, offset) => header.write(text, offset, 'latin1');
  write(name, 0);
  write(octal(folder ? 0o755 : 0o644, 8), 100);
  write(octal(0, 8), 108);
  write(octal(0, 8), 116);
  write(octal(content.length, 12), 124);
  write(octal(0, 12), 136);
  write(' '.repeat(8), 148);
  write(folder ? '5' : '0', 156);
  write('ustar\x0000', 257);
  write(`${octal(header.reduce((sum, byte) => sum + byte, 0), 7)} `, 148);
  return [header, content, Buffer.alloc((BLOCK - (content.length % BLOCK)) % BLOCK)];
}

/** A tar.gz of `files`, a map of paths to texts in which a path that ends in a slash is a folder. */
export function tarGz(files) {
  const entries = Object.entries(files).flatMap(([name, text]) => tarEntry(name, Buffer.from(text)));
  return gzipSync(Buffer.concat([...entries, Buffer.alloc(2 * BLOCK)]));
}

export const COMMIT = tarGz({ 'package.json': '{"name":"probe"}', 'a/': '', 'a/b/': '', 'a/b/probe.txt': '42' });

/** The URL of a loopback server that answers every request with `answer(response)`. */
export async function served(t, answer) {
  const server = createServer((request, response) => answer(response));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}/x.tar.gz${QUERY}`;
}

/** Like `served`, with `answer(response, n)` told the number of the request: `{ url, requests() }`. */
export async function serveCounted(t, answer) {
  let requests = 0;
  const url = await served(t, (response) => answer(response, ++requests));
  return { url, requests: () => requests };
}

export const serveCommit = (t) => served(t, (response) => response.end(COMMIT));

export const ownFolder = () => mkdtempSync(join(TEMP, 'image-'));

export const environment = (url, fields = {}) => ({ ...process.env, AUTOPILOT_ARCHIVE_URL: url, AUTOPILOT_CHECK_FOLDER: '', AUTOPILOT_LIMIT_SECONDS: '60', ...fields });

/** Runs the entrypoint with `command` as its arguments: `{ code, stdout, stderr }`. */
export async function entrypoint(command, env) {
  const child = spawn(process.execPath, [join(IMAGE, 'entrypoint.mjs'), ...command], { env, windowsHide: true });
  const output = { stdout: '', stderr: '' };
  for (const name of ['stdout', 'stderr']) child[name].setEncoding('utf8').on('data', (text) => { output[name] += text; });
  const [code] = await once(child, 'close');
  return { code, ...output };
}

/** A stderr that takes no write, as a full pipe answers. */
export const fullStderr = () => {
  throw Object.assign(new Error('EAGAIN: resource temporarily unavailable, write'), { code: 'EAGAIN', syscall: 'write' });
};

export const ownLines = (text) => text.split('\n').filter((line) => line.startsWith('autopilot-entrypoint: '));

/** A stepped clock that knows which sleeps are pending. */
export function watchedClock() {
  const clock = fakeClock({ stepped: true });
  const pending = new Set();
  const sleep = (ms, signal) => {
    const sleeper = { end: clock.now() + ms };
    pending.add(sleeper);
    const slept = clock.sleep(ms, signal);
    const done = () => pending.delete(sleeper);
    slept.then(done, done);
    return slept;
  };
  return { ...clock, sleep, pending };
}

/** Runs the check in this process on `clock`, moving it to the end of the nearest sleep whenever the limit and a retry wait are both pending: `{ code, stderr, clock }`. */
export async function runOnClock(command, env, clock = watchedClock()) {
  let stderr = '';
  let done = false;
  const running = runCheck(command, { env, sleep: clock.sleep, err: (text) => { stderr += text; } }).finally(() => { done = true; });
  while (!done) {
    await new Promise((resolve) => setTimeout(resolve, 2));
    if (clock.pending.size >= 2) clock.advance(Math.min(...[...clock.pending].map(({ end }) => end)) - clock.now());
  }
  return { code: await running, stderr, clock };
}

/** A response that ends the connection with no answer. */
export const reset = (response) => response.socket.destroy();

export const brokenOff = (response) => {
  response.setHeader('content-length', COMMIT.length);
  response.write(COMMIT.subarray(0, 100), () => response.destroy());
};
