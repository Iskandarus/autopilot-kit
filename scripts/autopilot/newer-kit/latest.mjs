// The newest kit release tag of a lock's source: one `git ls-remote` per source per day, kept in the state folder.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../shell.mjs';
import { compareReleases, parseRelease } from './release.mjs';

export const CACHE_FILE = 'kit-release.json';
export const LOOKUP_TIMEOUT_MS = 10 * 1000;
export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** The newest release tag in the output of `git ls-remote --tags`, as written, or null. */
export function newestTag(listing) {
  const tags = listing.split('\n').map((line) => /\trefs\/tags\/(.+?)(?:\^\{\})?$/.exec(line.trimEnd())?.[1]).filter((tag) => parseRelease(tag));
  return tags.reduce((newest, tag) => (newest === null || compareReleases(tag, newest) > 0 ? tag : newest), null);
}

function cachedLatest(stateDir, source) {
  try {
    const cache = JSON.parse(readFileSync(join(stateDir, CACHE_FILE), 'utf8'));
    const age = Date.now() - cache.checkedAt;
    const fresh = cache.source === source && parseRelease(cache.latest) !== null && Number.isFinite(age) && age >= 0 && age < CACHE_MAX_AGE_MS;
    return fresh ? cache.latest : null;
  } catch {
    return null;
  }
}

function remoteLatest(root, source) {
  const result = run('git', ['ls-remote', '--tags', source], { cwd: root, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeoutMs: LOOKUP_TIMEOUT_MS, endTree: true });
  return result.ok && !result.timedOut ? newestTag(result.stdout) : null;
}

/** The newest release tag of `source` from the cache or the remote, or null when it is not known; only a successful lookup is kept. */
export function latestTag({ root, stateDir }, source) {
  const cached = cachedLatest(stateDir, source);
  if (cached) return cached;
  const latest = remoteLatest(root, source);
  if (!latest) return null;
  try {
    mkdirSync(stateDir, { recursive: true });
    const file = join(stateDir, CACHE_FILE);
    writeFileSync(`${file}.tmp`, `${JSON.stringify({ source, latest, checkedAt: Date.now() })}\n`);
    renameSync(`${file}.tmp`, file);
  } catch {
    return latest;
  }
  return latest;
}
