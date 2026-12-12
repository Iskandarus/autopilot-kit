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

async function download(url, work, signal) {
  let response;
  try {
    response = await fetch(url, { signal });
    if (response.ok) await pipeline(Readable.fromWeb(response.body), createWriteStream(join(work, ARCHIVE)), { signal });
  } catch (error) {
    throw new Failure('download', `the archive could not be downloaded (${nameOf(error)})`);
  }
  if (!response.ok) throw new Failure('download', `the archive could not be downloaded (HTTP ${response.status})`);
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

/** Downloads the archive at `url` into the empty folder `work`, unpacks it there and answers the path of `folder` in it. */
export async function fetchCommit({ url, folder, work, signal }) {
  await download(url, work, signal);
  return folderIn(await unpack(work, signal), folder);
}
