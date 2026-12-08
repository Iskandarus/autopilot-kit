// The catalogue of the project's heavy runs: every check of the configuration with its folder rule, limits, priority and log.

import { checkIn, areaChecks } from '../../gates.mjs';
import { limitOf } from '../lessons/apply.mjs';

const MINUTE_MS = 60 * 1000;
const WORKTREE = 'worktree';

const minutes = (ms) => Math.round(ms / MINUTE_MS);
const folderRule = (subfolder) => (subfolder ? `${WORKTREE}/${subfolder}` : WORKTREE);

/** Every check of `config` as an entry, in the order form, always, areas; `history` and `lessons` give the effective limit. */
export function catalogue(config, { history = null, lessons = null, commonDir = '<git-common-dir>' } = {}) {
  const { form, always, areas, priority } = config.checks;
  const inFolder = (subfolder) => (check) => ({ ...check, subfolder });
  const checks = [checkIn('')(form), ...always.map(checkIn(''))].map(inFolder(''));
  for (const area of areas) checks.push(...areaChecks('', area).map(inFolder(area.folder.replace(/\/+$/, ''))));
  return checks.map((check) => ({
    name: check.name,
    command: check.command,
    args: check.args,
    folder: folderRule(check.subfolder),
    subfolder: check.subfolder,
    ownTemp: check.ownTemp === true,
    configuredMinutes: minutes(check.timeoutMs),
    effectiveMinutes: minutes(limitOf(check, { history, lessons })),
    priority,
    log: `${commonDir}/autopilot/logs/checks-<issue>-<sha>.log`,
  }));
}
