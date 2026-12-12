// The archive of the commit: downloaded from its presigned URL, unpacked with the image's tar, and the check's folder found in it.

import { execFile } from 'node:child_process';
import { createWriteStream, mkdirSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { Failure, nameOf } from './failure.mjs';

const ARCHIVE = 'commit.tar.gz';
const TREE = 'commit';

const TRIES = 3;
const WAITS_MS = [2000, 4000];
const isRetriedStatus = (status) => status >= 500 || status === 408 || status === 429;
const NOT_NETWORK = new Set(['ERR_INVALID_URL', 'ENOSPC', 'EACCES', 'EPERM', 'EROFS', 'EISDIR']);

/** One try: `null` when the archive is written, else `{ what, again }` with `again` true for a failure that can pass. */
async function attempt(url, work, signal) {
  let response;
  try {
    response = await fetch(url, { signal });
    if (response.ok) {
      await pipeline(Readable.fromWeb(response.body), createWriteStream(join(work, ARCHIVE)), { signal });
      return null;
    }
  } catch (error) {
    const what = nameOf(error);
    return { what, again: !signal.aborted && !NOT_NETWORK.has(what) };
  }
  await response.body?.cancel().catch(() => {});
  return { what: `HTTP ${response.status}`, again: isRetriedStatus(response.status) };
}

async function download(url, work, signal, sleep) {
  for (let tries = 1; ; tries += 1) {
    const failure = await attempt(url, work, signal);
    if (!failure) return;
    if (failure.again && tries < TRIES) {
      try {
        await sleep(WAITS_MS[tries - 1], signal);
        continue;
      } catch {}
    }
    const after = tries > 1 ? ` after ${tries} tries` : '';
    throw new Failure('download', `the archive could not be downloaded (${failure.what}${after})`);
  }
}

const firstLine = (text) => (text ?? '').split(/\r?\n/).find((line) => line.trim())?.trim().slice(0, 200);

async function unpack(work, signal) {
  mkdirSync(join(work, TREE));
  try {
    await promisify(execFile)('tar', ['-xzf', ARCHIVE, '-C', TREE], { cwd: work, signal, maxBuffer: Infinity, windowsHide: true });
  } catch (error) {
    throw new Failure('unpack', `the archive could not be unpacked (${firstLine(error.stderr) ?? nameOf(error)})`);
  }
  return join(work, TREE);
}

function folderIn(tree, folder) {
  const path = resolve(tree, folder);
  const inside = relative(tree, path);
  const found = !inside.startsWith('..') && !isAbsolute(inside) && statSync(path, { throwIfNoEntry: false })?.isDirectory();
  if (!found) throw new Failure('folder', `the archive holds no folder ${JSON.stringify(folder)}`);
  return path;
}

/** Downloads the archive at `url` into the empty folder `work`, in up to 3 tries with waits on `sleep`, unpacks it there and answers the path of `folder` in it. */
export async function fetchCommit({ url, folder, work, signal, sleep }) {
  await download(url, work, signal, sleep);
  return folderIn(await unpack(work, signal), folder);
}
