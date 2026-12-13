// Where the project's worktrees are: the main folder, the worktree folder, the records git keeps, the QA folders and the cache folders the configuration names.

import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../../../config/active.mjs';
import { qaFolderPath, qaGroups } from '../../qa/folder.mjs';
import { pathKey, worktreesDir } from '../../worktrees/folder.mjs';
import { worktreeRecords } from '../../worktrees/records.mjs';

export { insideKey, pathKey } from '../../worktrees/folder.mjs';

export function cleanLayout(root) {
  const registered = worktreeRecords(root);
  const qaKeys = new Map(qaGroups().map((group) => [pathKey(qaFolderPath(root, group)), qaFolderPath(root, group)]));
  return {
    root,
    rootKey: pathKey(root),
    dir: worktreesDir(root),
    dirKey: pathKey(worktreesDir(root)),
    registered,
    isRegistered: (path) => registered.some((record) => record.key === pathKey(path)),
    qaFolders: registered.filter((record) => qaKeys.has(record.key) && existsSync(record.path)).map((record) => record.path),
    caches: config().clean.caches,
    roles: Object.keys(config().roles),
    cachePath: (qa, cache) => join(qa, ...cache.split('/')),
  };
}
