// The `Needed by:` line of a release tag's message, read from its source into a throw-away bare folder and kept per tag in the state folder.

import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../shell.mjs';

export const CACHE_FILE = 'kit-needed-by.json';
export const FETCH_TIMEOUT_MS = 10 * 1000;
export const LINE_LIMIT = 300;

const REPOSITORY_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY'];

let removeFolder = rmSync;

/** Sends the removal of the throw-away folder to `fake` for tests; `null` restores the system. Answers the one it replaced. */
export function replaceRemoval(fake) {
  const replaced = removeFolder;
  removeFolder = fake ?? rmSync;
  return replaced;
}

function gitEnvironment() {
  const environment = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const name of REPOSITORY_VARIABLES) delete environment[name];
  return environment;
}

const neededByLine = (message) => {
  const line = message.split('\n').map((each) => each.trim()).find((each) => each.startsWith('Needed by:'));
  return line ? line.slice(0, LINE_LIMIT) : null;
};

function discard(folder) {
  try {
    removeFolder(folder, { recursive: true, force: true, maxRetries: 3 });
  } catch {}
}

function readTag(source, tag) {
  let folder;
  try {
    folder = mkdtempSync(join(tmpdir(), 'kit-needed-by-'));
    const options = { cwd: folder, env: gitEnvironment(), timeoutMs: FETCH_TIMEOUT_MS };
    if (!run('git', ['init', '-q', '--bare', folder], options).ok) return undefined;
    const fetched = run('git', ['fetch', '-q', '--depth', '1', '--no-tags', source, `+refs/tags/${tag}:refs/tags/${tag}`], { ...options, endTree: true });
    if (!fetched.ok || fetched.timedOut) return undefined;
    const message = run('git', ['tag', '-l', '--format=%(contents)', tag], options);
    return message.ok ? neededByLine(message.stdout) : undefined;
  } catch {
    return undefined;
  } finally {
    if (folder) discard(folder);
  }
}

function cachedLine(stateDir, source, tag) {
  try {
    const cache = JSON.parse(readFileSync(join(stateDir, CACHE_FILE), 'utf8'));
    const line = cache.neededBy;
    return cache.source === source && cache.tag === tag && (line === null || typeof line === 'string') ? line : undefined;
  } catch {
    return undefined;
  }
}

function keep(stateDir, source, tag, neededBy) {
  try {
    mkdirSync(stateDir, { recursive: true });
    const file = join(stateDir, CACHE_FILE);
    writeFileSync(`${file}.tmp`, `${JSON.stringify({ source, tag, neededBy })}\n`);
    renameSync(`${file}.tmp`, file);
  } catch {}
}

/** The `Needed by:` line of `tag`, null when it has none, undefined when the read failed; only a successful read is kept. */
export function neededBy({ stateDir }, source, tag) {
  if (typeof source !== 'string' || source.startsWith('-')) return undefined;
  const cached = cachedLine(stateDir, source, tag);
  if (cached !== undefined) return cached;
  const line = readTag(source, tag);
  if (line !== undefined) keep(stateDir, source, tag, line);
  return line;
}
