import { TEMP } from '../../support/temp.mjs';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { KIT_FOLDER } from './kit-repository.mjs';

const REPOSITORY_ROOT = join(KIT_FOLDER, '..');
const COPIED = ['kit', 'autopilot-kit.json'];

/** A copy of what the source and the release tests read (kit/ and autopilot-kit.json) in TEMP with no `.git`, the stand-in for the archive of a commit; `remove` deletes it. */
export function copyWithoutGit() {
  const folder = mkdtempSync(join(TEMP, 'archive-copy-'));
  const copy = join(folder, 'repository');
  mkdirSync(copy);
  for (const name of COPIED) cpSync(join(REPOSITORY_ROOT, name), join(copy, name), { recursive: true });
  return { root: copy, kit: join(copy, 'kit'), remove: () => rmSync(folder, { recursive: true, force: true }) };
}
