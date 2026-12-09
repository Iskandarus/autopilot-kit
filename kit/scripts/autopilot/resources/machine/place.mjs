#!/usr/bin/env node
// Places the machine's copy of the queue command from the kit installed in a project, at the tag of its lock: once after an update that an older kit carried out.
//   node scripts/autopilot/resources/machine/place.mjs [--project <folder>]

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { git } from '../../kit/git.mjs';
import { LOCK_FILE, onDisk, readLock } from '../../kit/project.mjs';
import { sha256 } from './copy.mjs';
import { QUEUE_COMMAND, inTree } from './layout.mjs';
import { placeCopy } from './placement.mjs';

const USAGE = 'usage: node scripts/autopilot/resources/machine/place.mjs [--project <folder>]';
const DONE = ['placed', 'current', 'kept'];

/** The project's kit files that go into the copy, path to bytes as the lock hashes them; throws naming a file that differs from the lock. */
export function lockedKit(root, lock) {
  const kit = new Map();
  for (const [path, hash] of Object.entries(lock.files)) {
    if (!inTree(path) && path !== QUEUE_COMMAND) continue;
    const disk = onDisk(root, path);
    const bytes = disk.kind !== 'file' ? null : sha256(disk.bytes) === hash ? disk.bytes : Buffer.from(disk.bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1');
    if (!bytes || sha256(bytes) !== hash) throw new Error(`${path} of the kit differs from ${LOCK_FILE}`);
    kit.set(path, bytes);
  }
  return kit;
}

function projectRoot(folder) {
  const top = git(['rev-parse', '--show-toplevel'], { cwd: folder });
  return top.ok ? resolve(String(top.stdout).trim()) : folder;
}

/** Runs the place command and answers its exit code with the line it printed. */
export function runPlace(argv, cwd = process.cwd(), options = {}) {
  const [flag, value, ...rest] = argv;
  if ((flag !== undefined && (flag !== '--project' || value === undefined)) || rest.length > 0) return { code: 2, out: [], err: [USAGE] };
  const folder = resolve(cwd, value ?? '.');
  try {
    if (!existsSync(folder)) throw new Error(`the project folder ${folder} does not exist`);
    const root = projectRoot(folder);
    const lock = readLock(root);
    if (!lock) throw new Error(`no ${LOCK_FILE} in ${root}: install the kit first`);
    const { status, line } = placeCopy(lock.tag, lockedKit(root, lock), options);
    return DONE.includes(status) ? { code: 0, out: [line], err: [] } : { code: 1, out: [], err: [line] };
  } catch (error) {
    const reason = error.causes ? error.causes.join('; ') : error.message;
    return { code: 1, out: [], err: [`machine command not placed: ${reason}`] };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { code, out, err } = runPlace(process.argv.slice(2));
  if (out.length > 0) console.log(out.join('\n'));
  if (err.length > 0) console.error(err.join('\n'));
  process.exitCode = code;
}
