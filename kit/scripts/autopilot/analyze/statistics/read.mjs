// The project's session statistics from the service: node read.mjs [--run <id> | [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]]; prints one line of JSON and writes no file.

import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../../config/active.mjs';
import { ServiceError, connect, settingsFromEnvironment } from '../../service/api.mjs';
import { gitCommonDir, gitPath, newestJournal, openProjectOf } from '../analyze.mjs';
import { partialOf, totalsOf } from './totals.mjs';

const USAGE = 'Usage: read.mjs [--run <id> | [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>]]';
const ROUTE = 'GET /api/sessions';
const FLAGS = ['--run', '--from', '--to'];

function named(argv) {
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const [flag, value] = [argv[index], argv[index + 1]];
    const key = flag.slice(2);
    if (!FLAGS.includes(flag) || key in values || value === undefined || FLAGS.includes(value)) return undefined;
    values[key] = value;
  }
  return values;
}

/** `{run}` or `{from?, to?}`, or undefined when the arguments name neither and no journal names a run. */
function readOf(argv, commonDir) {
  const values = named(argv);
  if (values === undefined) return undefined;
  const { run, ...period } = values;
  if (run !== undefined) return Object.keys(period).length === 0 ? { run } : undefined;
  if (Object.keys(period).length > 0) return period;
  const journal = commonDir ? newestJournal(commonDir) : undefined;
  return journal ? { run: basename(journal).match(/^run-(\d{4}-\d{2}-\d{2})/)[1] } : undefined;
}

function nothingIn({ run, from, to }) {
  if (run !== undefined) return `The service holds no session of run ${run}.`;
  if (from !== undefined && to !== undefined) return `The service holds no session that ended from ${from} to ${to}.`;
  return from !== undefined ? `The service holds no session that ended on or after ${from}.` : `The service holds no session that ended on or before ${to}.`;
}

function failure(error, url) {
  if (!(error instanceof ServiceError)) return `The service at ${url} does not answer: ${error.cause?.code ?? error.code ?? error.name}`;
  if (error.status !== 422 || !Array.isArray(error.detail)) return error.message;
  return `${ROUTE} answered 422: ${error.detail.map((item) => `${item?.field ?? ''}: ${item?.reason ?? ''}`).join('; ')}`;
}

export async function main(argv, { service = connect(settingsFromEnvironment()), commonDir = gitCommonDir() } = {}) {
  const read = readOf(argv, commonDir);
  if (read === undefined) return { ok: false, error: USAGE };
  if (!service.configured) {
    const { urlVariable, tokenVariable } = config().service;
    return { ok: false, error: `${urlVariable} or ${tokenVariable} is not set.` };
  }
  let answer;
  try {
    answer = await service.sessions(read.run === undefined ? read : {});
  } catch (error) {
    return { ok: false, error: failure(error, service.url) };
  }
  if (!Array.isArray(answer?.sessions)) return { ok: false, error: `${ROUTE} answered 200 with no sessions list.` };
  const sessions = read.run === undefined ? answer.sessions : answer.sessions.filter((session) => session?.run?.id === read.run);
  if (sessions.length === 0) return { ok: false, error: nothingIn(read) };
  return { ok: true, read, sessions, totals: totalsOf(sessions), partial: partialOf(sessions) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (openProjectOf(gitPath('--show-toplevel'))) console.log(JSON.stringify(await main(process.argv.slice(2))));
}
