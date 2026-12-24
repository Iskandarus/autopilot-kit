// What the text of an issue says of how its task starts: its cases, its Slug line, whether it is small, and the role that takes it.

import { config } from '../../../config/active.mjs';
import { linesOf } from '../../../owner/plan/sections.mjs';
import { roleOf } from '../../../owner/review/who.mjs';
import { taskTier } from '../../../runtime/tiers.mjs';
import { readCases } from '../../cases.mjs';
import { allFilesOf, filesOf } from '../conflicts.mjs';

const SLUG = /^`?[a-z0-9]+(?:-[a-z0-9]+)*`?(?:\s|$)/;
const ROLE = /^`?([a-z][a-z0-9-]*)`?$/;
const SMALL_FILES = 2;

/** The text after `name:` on the first such line outside a fenced block, or null. */
function lineValue(body, name) {
  const found = linesOf(body).find(({ line, fenced }) => !fenced && line.startsWith(`${name}:`));
  return found ? found.line.slice(name.length + 1).trim() : null;
}

export function hasCases(body) {
  const { found, none, cases } = readCases(body);
  return found && (none || cases.length > 0);
}

export const hasSlug = (body) => SLUG.test(lineValue(body, 'Slug') ?? '');

/** True when the issue suggests the tier `light` or names at most two files and no folder. */
export function isSmall(body) {
  if (taskTier({ body }) === 'light') return true;
  const files = allFilesOf(body) ?? [];
  return files.length > 0 && files.length <= SMALL_FILES && !files.some((file) => file.endsWith('/'));
}

function roleOfFiles(roles, body) {
  const owners = new Set((filesOf(body) ?? []).map((file) => roleOf(roles, file)?.name ?? null));
  if (owners.size === 0 || owners.has(null)) return { lack: 'no role fits: a path of its Files / modules is in the folders of no role' };
  if (owners.size > 1) return { lack: `its files belong to several roles: ${[...owners].join(', ')}` };
  return { role: [...owners][0] };
}

/** The role that takes the task as `{role}`, the one its Role line names or else the one whose folders hold every file, or what it lacks as `{lack}`. */
export function roleFor(body) {
  const { roles } = config();
  const written = lineValue(body, 'Role');
  if (written === null) return roleOfFiles(roles, body);
  const role = ROLE.exec(written)?.[1];
  return role && Object.hasOwn(roles, role) ? { role } : { lack: 'no role fits: its Role line names no role of autopilot.config.json' };
}
