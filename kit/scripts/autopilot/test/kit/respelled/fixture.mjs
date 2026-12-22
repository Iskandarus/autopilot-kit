// The world of a file renamed only by letter case: a source whose last tag renames, and an update of a project at v1 on a disk of the test.

import { runKit } from '../../../kit/kit.mjs';
import { kitSource, tagCrafted } from '../support.mjs';
import { OLD, SKILL } from '../in-way/fixture.mjs';

export const NEW_SKILL = 'scripts/autopilot/Skill.mjs';
export const NEW_OLD = 'scripts/autopilot/Dropped/old.mjs';
export const TAG = 'renames';
export const SKILL_7 = 'export const skill = 7;\n';
export const OLD_7 = 'export const old = 7;\n';

const OLD_NAME = { [NEW_SKILL]: SKILL, [NEW_OLD]: OLD };

/** A source whose tag `renames` ships v1 with the files of `renamed`, new name to text, in the place of their old names. */
export function sourceRenaming(renamed) {
  const source = kitSource();
  tagCrafted(source.bare, TAG, Object.entries(renamed).flatMap(([path, text]) => [{ path: OLD_NAME[path] }, { path, text }]));
  return source;
}

export const update = (root, fs, ...flags) => runKit(['update', '--ref', TAG, ...flags], root, { fs });
