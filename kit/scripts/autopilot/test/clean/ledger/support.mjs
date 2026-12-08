// The project "example-owner/example" for clean: a real repository whose run events saw sess-old and then sess-now start, and a leftovers ledger in the test's resources folder.

import { TEMP } from '../../support/temp.mjs';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { mock } from 'node:test';
import { config, useConfig } from '../../../config/active.mjs';
import { ledgerPath } from '../../../leftovers/ledger.mjs';
import { logEvent } from '../../../run/events.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { makeRepo, put, rmQuiet } from '../support.mjs';

export const OLD = 'sess-old';
export const NOW = 'sess-now';

export const entry = (path, fields = {}) => ({
  path, kind: 'folder', holder: 'example-3', agent: 'qa 12', project: 'example', why: 'a QA clone', keep: null, since: '2026-12-01T10:00:00.000Z', state: 'in use', session: OLD, ...fields,
});

export function writeLedger(entries) {
  mkdirSync(dirname(ledgerPath()), { recursive: true });
  writeFileSync(ledgerPath(), JSON.stringify(entries, null, 2));
}

export const ledgerText = () => readFileSync(ledgerPath(), 'utf8');
export const ledgerEntries = () => JSON.parse(ledgerText());

/** Answers the real-path read of `path` alone with `answer(value)`; `mock.restoreAll` puts the read back. */
function replaceRealPath(path, answer) {
  const read = realpathSync.native;
  const same = (value) => resolve(String(value)).toLowerCase() === resolve(path).toLowerCase();
  mock.method(realpathSync, 'native', (value, ...rest) => (same(value) ? answer(value) : read(value, ...rest)));
}

export const realPathFails = (path) => replaceRealPath(path, (value) => {
  throw Object.assign(new Error(`EPERM: operation not permitted, realpath '${value}'`), { code: 'EPERM' });
});

export const realPathIs = (path, real) => replaceRealPath(path, () => real);

/** `path` on this machine spelled through the local share of its drive, as in `\\localhost\c$\...`. */
export const localShare = (path) => `\\\\localhost\\${path[0].toLowerCase()}$${path.slice(2)}`;

/** A folder `<TEMP>/<name>` holding one file of `bytes`, removed by the project's `restore`. */
export function leftover(project, name, bytes = 10) {
  const path = join(TEMP, name);
  put(join(path, 'data.bin'), bytes);
  project.made.push(path);
  return path;
}

/** The example project with `sessions` started in its run events, in order, in a repository made by makeRepo with `place`; `restore` puts the configuration, the session id and the temp folder back. */
export function exampleProject(sessions = [OLD, NOW], place = {}) {
  process.env.CLAUDE_CODE_SESSION_ID = NOW;
  const previous = useConfig({ ...config(), repository: 'example-owner/example' });
  const repos = makeRepo(place);
  const journal = startJournal(repos.root);
  for (const session of sessions) logEvent(repos.root, 'session_start', { session }, journal);
  const project = { repos, journal, made: [] };
  project.restore = () => {
    useConfig(previous);
    delete process.env.CLAUDE_CODE_SESSION_ID;
    for (const path of [...project.made, ledgerPath()]) rmQuiet(path);
  };
  return project;
}
