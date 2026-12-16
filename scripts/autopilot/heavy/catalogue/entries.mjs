// The catalogue of the project's heavy runs: every check of the configuration with its folder rule, limits, priority and log.

import { checkIn, areaChecks } from '../../gates.mjs';
import { KIND_PREFIX } from '../history/kind.mjs';
import { limitOf } from '../lessons/apply.mjs';

const MINUTE_MS = 60 * 1000;
const WORKTREE = 'worktree';

const minutes = (ms) => Math.round(ms / MINUTE_MS);
const folderRule = (subfolder) => (subfolder ? `${WORKTREE}/${subfolder}` : WORKTREE);

const KEY_SEPARATOR = ' :: ';

function seenEntries(history, known) {
  const names = [...new Set((history?.keys() ?? []).map((key) => key.split(KEY_SEPARATOR)[0]))];
  return names.filter((name) => name.startsWith(KIND_PREFIX) && !known.has(name)).map((name) => ({ name, command: null, args: [], folder: 'as given', subfolder: '', ownTemp: false, configuredMinutes: null, effectiveMinutes: null, priority: null, log: null, seen: true }));
}

/** Every check of `config` as an entry, in the order form, always, areas, then the runs `history` saw; `history` and `lessons` give the effective limit, and the form check is cheap. */
export function catalogue(config, { history = null, lessons = null, commonDir = '<git-common-dir>' } = {}) {
  const { form, always, areas, priority } = config.checks;
  const inFolder = (subfolder) => (check) => ({ ...check, subfolder });
  const checks = [{ ...checkIn('')(form), cheap: true }, ...always.map(checkIn(''))].map(inFolder(''));
  for (const area of areas) checks.push(...areaChecks('', area).map(inFolder(area.folder.replace(/\/+$/, ''))));
  const configured = checks.map((check) => ({
    name: check.name,
    command: check.command,
    args: check.args,
    folder: folderRule(check.subfolder),
    subfolder: check.subfolder,
    ownTemp: check.ownTemp === true,
    ...(check.cheap ? { cheap: true } : {}),
    ...(check.local ? { local: true } : {}),
    configuredMinutes: minutes(check.timeoutMs),
    effectiveMinutes: minutes(limitOf(check, { history, lessons })),
    priority,
    log: `${commonDir}/autopilot/logs/checks-<issue>-<sha>.log`,
  }));
  return [...configured, ...seenEntries(history, new Set(configured.map((entry) => entry.name)))];
}
