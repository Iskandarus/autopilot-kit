// The git settings of a machine that bend a diff, shared by the task-diff tests.

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const NOTHING_PRINTED = 'true';

/** The settings with the files they name made in `folder`; each entry is `[name, [[key, value], ...]]`. */
export function settingsIn(folder) {
  const noDiff = join(folder, 'no-diff-attributes');
  writeFileSync(noDiff, '* -diff\n');
  return [
    ['no setting', []],
    ['diff.renames=false', [['diff.renames', 'false']]],
    ['diff.renames=copies', [['diff.renames', 'copies']]],
    ['core.quotePath=true', [['core.quotePath', 'true']]],
    ['core.quotePath=false', [['core.quotePath', 'false']]],
    ['diff.relative=true', [['diff.relative', 'true']]],
    ['color.ui=always', [['color.ui', 'always']]],
    ['diff.noprefix=true', [['diff.noprefix', 'true']]],
    ['diff.mnemonicPrefix=true', [['diff.mnemonicPrefix', 'true']]],
    ['diff.algorithm=patience', [['diff.algorithm', 'patience']]],
    ['diff.context=0', [['diff.context', '0']]],
    ['diff.external naming a program that prints nothing', [['diff.external', NOTHING_PRINTED]]],
    ['core.abbrev=4', [['core.abbrev', '4']]],
    ['diff.interHunkContext=20', [['diff.interHunkContext', '20']]],
    ['diff.submodule=log', [['diff.submodule', 'log']]],
    ['core.bigFileThreshold=1', [['core.bigFileThreshold', '1']]],
    ['core.attributesFile with * -diff', [['core.attributesFile', noDiff.replace(/\\/g, '/')]]],
    ['diff.orderFile naming a missing file', [['diff.orderFile', 'no-such-order-file']]],
    ['diff.suppressBlankEmpty=true', [['diff.suppressBlankEmpty', 'true']]],
    ['core.autocrlf=true', [['core.autocrlf', 'true']]],
  ];
}

/** Runs `action` with `settings` in the local configuration of the repository at `folder`, and removes them after. */
export function withSettings(git, settings, action) {
  for (const [key, value] of settings) git('config', key, value);
  try {
    return action();
  } finally {
    for (const [key] of settings) git('config', '--unset', key);
  }
}
