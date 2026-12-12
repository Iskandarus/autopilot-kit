import { TEMP } from '../../support/temp.mjs';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hasGit, KIT_FOLDER } from './kit-repository.mjs';

const REPOSITORY_ROOT = join(KIT_FOLDER, '..');

/** A copy of the repository's files in TEMP with no `.git`, the stand-in for the archive of a commit; `remove` deletes it. */
export function copyWithoutGit() {
  const folder = mkdtempSync(join(TEMP, 'archive-copy-'));
  const copy = join(folder, 'repository');
  mkdirSync(copy);
  if (hasGit(REPOSITORY_ROOT)) {
    const tracked = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: REPOSITORY_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
    for (const path of tracked) {
      mkdirSync(dirname(join(copy, path)), { recursive: true });
      cpSync(join(REPOSITORY_ROOT, path), join(copy, path));
    }
  } else {
    cpSync(REPOSITORY_ROOT, copy, { recursive: true });
  }
  return { root: copy, kit: join(copy, 'kit'), remove: () => rmSync(folder, { recursive: true, force: true }) };
}
