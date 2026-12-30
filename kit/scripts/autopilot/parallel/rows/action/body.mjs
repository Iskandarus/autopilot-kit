// What the text of an issue says of how its task starts: its cases, its Slug line, whether it is small, whether only its sub-issues are its criterion, and the role that takes it.

import { config } from '../../../config/active.mjs';
import { linesOf } from '../../../owner/plan/sections.mjs';
import { roleOf } from '../../../owner/review/who.mjs';
import { taskTier } from '../../../runtime/tiers.mjs';
import { readCases } from '../../cases.mjs';
import { doneWhenBullets } from '../parent.mjs';
import { namesFewFiles, namesTree, pathsOf } from './files.mjs';

const SLUG = /^`?[a-z0-9]+(?:-[a-z0-9]+)*`?(?:\s|$)/;
const SLUG_WORDS = /[a-z0-9]+(?:-[a-z0-9]+)*/;
const PLACEHOLDER = /^`?</;
const ROLE = /^`?([a-z][a-z0-9-]*)`?$/;
const SUBISSUES = /\bsub-?issues?\b|\bchild(?:ren)?[ -](?:issues?|tasks?)\b|\bchildren\b.*\b(?:closed|done|finished|merged)\b/i;
const SMALL_FILES = 2;
const LINE_SHOWN = 80;

const shown = (line) => line.trim().replace(/\s+/g, ' ').slice(0, LINE_SHOWN);

const otherLineForm = (name) => new RegExp(`^[^\\p{L}]*${name}(?:[\\s*_\`~]*[:=|]|\\s+-\\s)`, 'iu');
const headingForm = (name) => new RegExp(`^[*_\`]*${name}[*_\`]*:?$`, 'i');

/** What the body says on its `name:` line outside a fenced block, as `{value}`, or as `{odd}` the first line that names it in another form, or `{}`. */
function lineOf(body, name) {
  const lines = linesOf(body).filter(({ fenced }) => !fenced);
  const written = lines.find(({ line }) => line.startsWith(`${name}:`));
  if (written) return { value: written.line.slice(name.length + 1).trim(), line: shown(written.line) };
  const odd = lines.find(({ line, title }) => otherLineForm(name).test(line) || headingForm(name).test(title ?? ''));
  return odd ? { odd: shown(odd.line) } : {};
}

export function hasCases(body) {
  const { found, none, cases } = readCases(body);
  return found && (none || cases.length > 0);
}

/** Whether the body has a Slug line that can be read, as `{has}`, with the line in `odd` when it has another form; the line of the template counts as none. */
export function slugOf(body) {
  const { value, line, odd } = lineOf(body, 'Slug');
  if (odd) return { has: false, odd };
  if (value === undefined || value === '' || PLACEHOLDER.test(value)) return { has: false };
  return SLUG.test(value) ? { has: true } : { has: false, odd: line };
}

/** True when the issue suggests the tier `light` or names at most two files, and in both cases no folder and no glob. */
export const isSmall = (body) => !namesTree(body) && (taskTier({ body }) === 'light' || namesFewFiles(body, SMALL_FILES));

/** True when the one bullet of Done when speaks of the sub-issues, and not of a child of another kind. */
export function onlySubissues(body) {
  const bullets = doneWhenBullets(body);
  return bullets.length === 1 && SUBISSUES.test(bullets[0]);
}

function roleOfFiles(roles, body) {
  const owned = (pathsOf(body) ?? []).map((path) => ({ path, role: roleOf(roles, path)?.name ?? null }));
  const free = owned.filter(({ role }) => role === null).map(({ path }) => path);
  if (free.length > 0) return { lack: `no role fits: ${free.join(', ')} is in the folders of no role` };
  const owners = [...new Set(owned.map(({ role }) => role))];
  if (owners.length !== 1) return { lack: `its files belong to several roles: ${owners.join(', ')}` };
  return { role: owners[0] };
}

/** The role that takes the task as `{role}`, the one its Role line names or else the one whose folders hold every file, or what it lacks as `{lack}`. */
export function roleFor(body) {
  const { roles } = config();
  const { value, line, odd } = lineOf(body, 'Role');
  if (odd) return { lack: `its Role line has another form than \`Role: <role>\`: ${odd}` };
  if (value === undefined) return roleOfFiles(roles, body);
  const role = ROLE.exec(value)?.[1];
  return role && Object.hasOwn(roles, role) ? { role } : { lack: `no role fits: its Role line names no role of autopilot.config.json: ${line}` };
}

/** The branch a task is begun on, `<role>/<slug>`, or null when its body does not name both. */
export function branchOf(body) {
  const { role } = roleFor(body);
  const slug = slugOf(body).has ? SLUG_WORDS.exec(lineOf(body, 'Slug').value)[0] : null;
  return role && slug ? `${role}/${slug}` : null;
}
