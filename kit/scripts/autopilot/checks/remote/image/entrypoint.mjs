// The entrypoint of a check image: downloads and unpacks the archive of a commit, runs the command given as its arguments in the check's folder and ends with its exit code, or past the limit.
//   node entrypoint.mjs <command> [<argument>...]
//   Reads AUTOPILOT_ARCHIVE_URL, AUTOPILOT_CHECK_FOLDER and AUTOPILOT_LIMIT_SECONDS; a failure of its own is one `autopilot-entrypoint:` line on stderr and a code of failure.mjs.

import { mkdtempSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { fetchCommit } from './archive.mjs';
import { runCommand } from './command.mjs';
import { Failure, nameOf } from './failure.mjs';

const LONGEST_TIMER_MS = 2 ** 31 - 1;

function contract([file], { AUTOPILOT_ARCHIVE_URL: url, AUTOPILOT_CHECK_FOLDER: folder = '', AUTOPILOT_LIMIT_SECONDS: limit }) {
  const seconds = Number(limit);
  if (!url) throw new Failure('contract', 'AUTOPILOT_ARCHIVE_URL is not set');
  if (!limit || !(seconds > 0)) throw new Failure('contract', 'AUTOPILOT_LIMIT_SECONDS is not a number of seconds above 0');
  if (!file) throw new Failure('contract', 'no command was given');
  return { url, folder, seconds };
}

async function commandCode(command, env, { url, folder, signal, sleep }) {
  const work = mkdtempSync(join(tmpdir(), 'autopilot-check-'));
  const cwd = await fetchCommit({ url, folder, work, signal, sleep });
  const { AUTOPILOT_ARCHIVE_URL: hidden, ...passed } = env;
  return runCommand(command, { cwd, env: passed, signal });
}

/** Rejects once `seconds` have passed, after `running` is aborted with the same failure. */
async function pastLimit(seconds, running, sleep, ended) {
  await sleep(Math.min(seconds * 1000, LONGEST_TIMER_MS), ended);
  running.abort(new Failure('limit', `the limit of ${seconds} seconds was reached`));
  throw running.signal.reason;
}

const failureOf = (error) => (error instanceof Failure ? error : new Failure('contract', `the check could not run (${nameOf(error)})`));

/** Runs one check as the environment says and answers the exit code of the container. */
export async function runCheck(command, { env = process.env, sleep = (ms, signal) => delay(ms, undefined, { signal }), err = (text) => writeSync(2, text) } = {}) {
  const running = new AbortController();
  const ended = new AbortController();
  try {
    const { url, folder, seconds } = contract(command, env);
    return await Promise.race([pastLimit(seconds, running, sleep, ended.signal), commandCode(command, env, { url, folder, signal: running.signal, sleep })]);
  } catch (error) {
    const failure = failureOf(running.signal.reason ?? error);
    try {
      err(`autopilot-entrypoint: ${failure.message}\n`);
    } catch {}
    return failure.code;
  } finally {
    ended.abort();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await runCheck(process.argv.slice(2)));
