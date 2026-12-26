// Who reviews a change: the Lead on the light path, else the reviewer with the tier of its model, by the configuration committed on origin/main and never the one the branch carries.

import { CONFIG_FILE } from '../../config/fields.mjs';
import { matchesPattern, namedSegments } from '../../config/patterns.mjs';
import { changeOf } from '../../task-diff/change.mjs';
import { securityPathOf } from '../merge/paths.mjs';
import { LEAD, REVIEWER } from '../merge/review.mjs';
import { mergedConfig } from '../merge/setting.mjs';

const LIGHT_PATH_LINES = 60;
const MAIN = 'main';
const STRONG = 'strong';

const lower = (text) => text.toLowerCase();

const reviewer = (tier, reason) => ({ by: REVIEWER, tier, reason });

/** The answer `rule` gives for the first of the changed files it holds for, or null. */
const firstOf = (change, rule) => change.reduce((found, file) => found ?? rule(file), null);

function securityRule({ securityPaths }, change) {
  const nameOf = securityPathOf(securityPaths);
  return firstOf(change, ({ path }) => {
    const name = nameOf(path);
    return name && reviewer(STRONG, `${path} is a security path (${name})`);
  });
}

/** The depth of a role's folder that holds `path` in any letter case, 0 for the root of the project, or -1 when it does not hold it. */
function depthOf(folder, path) {
  const names = namedSegments(lower(folder));
  const held = lower(path).split('/');
  return names.every((name, at) => name === held[at]) ? names.length : -1;
}

const wantsReviewer = ({ review }) => review === REVIEWER;

/** The role with the longest folder that holds `path`, one whose review is reviewer before another at the same folder, or null. */
export function roleOf(roles, path) {
  const owners = Object.entries(roles)
    .map(([name, { folders, review }]) => ({ name, review, depth: Math.max(...folders.map((folder) => depthOf(folder, path))) }))
    .filter(({ depth }) => depth >= 0);
  return owners.sort((one, other) => other.depth - one.depth || wantsReviewer(other) - wantsReviewer(one))[0] ?? null;
}

function roleRule({ roles }, change) {
  return firstOf(change, ({ path }) => {
    const role = roleOf(roles, path);
    return role && wantsReviewer(role) ? reviewer(MAIN, `${path} belongs to the role ${role.name}, whose review is reviewer`) : null;
  });
}

function uxRule({ ux, testers }, change) {
  if (!ux || Object.keys(testers).length > 0) return null;
  return firstOf(change, ({ path }) => (ux.paths.some((pattern) => matchesPattern(lower(pattern), lower(path))) ? reviewer(MAIN, `${path} is a UI path and the team has no testers`) : null));
}

const binaryRule = (config, change) => firstOf(change, ({ path, lines }) => (lines === null ? reviewer(MAIN, `${path} is a binary file, whose lines cannot be counted`) : null));

const linesOf = (change) => change.reduce((sum, { lines }) => sum + lines, 0);

function sizeRule(config, change) {
  const total = linesOf(change);
  return total > LIGHT_PATH_LINES ? reviewer(MAIN, `${total} changed lines, over the ${LIGHT_PATH_LINES} of the light path`) : null;
}

const RULES = [securityRule, roleRule, uxRule, binaryRule, sizeRule];

/** Who reviews the change of `head` against origin/main, fetched before: `{by, tier, reason}`, `tier` null for the Lead; the first rule that holds decides, a configuration that cannot be read is reviewed on the strongest tier, and a change that cannot be read throws. */
export function readReviewer(root, head) {
  const config = mergedConfig(root);
  if (!config) return reviewer(STRONG, `${CONFIG_FILE} on origin/main cannot be read`);
  const change = changeOf(root, head);
  const strict = RULES.reduce((found, rule) => found ?? rule(config, change), null);
  return strict ?? { by: LEAD, tier: null, reason: `${linesOf(change)} changed lines, no path the reviewer reviews and no security path` };
}

/** Who reviews the change of `head`, as `readReviewer` answers it, with a change that cannot be read for the reviewer on the strongest tier. */
export function reviewerOf(root, head) {
  try {
    return readReviewer(root, head);
  } catch {
    return reviewer(STRONG, `the change of ${head} cannot be read`);
  }
}
