// The settings a relay session runs with: the kit's own, or a copy built before each session without the bans the configuration merged on origin/main lifts.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE } from '../config/fields.mjs';
import { LIFTABLE, liftedBans } from '../config/rules.mjs';
import { text } from '../service/texts.mjs';
import { run } from '../shell.mjs';
import { SETTINGS } from './session/run.mjs';

export const MERGED_REF = 'refs/remotes/origin/main';
export const BUILT_SETTINGS = 'relay-settings.json';

/** The bans `liftedBans` of the configuration committed on origin/main lifts; none when it cannot be read or does not fit. */
export function mergedBans(root) {
  try {
    const shown = run('git', ['show', `${MERGED_REF}:${CONFIG_FILE}`], { cwd: root });
    return shown.ok ? liftedBans(JSON.parse(shown.stdout)?.liftedBans) : [];
  } catch {
    return [];
  }
}

function withoutLifted(denied) {
  const kit = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  return { ...kit, permissions: { ...kit.permissions, deny: kit.permissions.deny.filter((entry) => !denied.has(entry)) } };
}

/** The path `--settings` names for the next session, with the built file written anew or removed. */
export function sessionSettings({ root, stateDir }) {
  const built = join(stateDir, BUILT_SETTINGS);
  const denied = new Set(mergedBans(root).flatMap((name) => LIFTABLE[name]));
  try {
    rmSync(built, { force: true });
    if (denied.size === 0) return SETTINGS;
    const settings = withoutLifted(denied);
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(built, `${JSON.stringify(settings, null, 2)}\n`, { flag: 'wx' });
    return built;
  } catch {
    return SETTINGS;
  }
}

/** The line of the start notice of a relay session that names the bans lifted, or none. */
export function bansLiftedNotice({ root, relay }) {
  const bans = relay ? mergedBans(root) : [];
  return bans.length > 0 ? [text('startBansLifted', { bans: bans.join(', ') })] : [];
}
