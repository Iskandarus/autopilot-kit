// The settings a relay session runs with: the kit's own, or a copy built before each session without the bans the configuration merged on origin/main lifts and with the project's own token variable denied.

import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../config/active.mjs';
import { LIFTABLE } from '../config/rules.mjs';
import { mergedBans } from '../entry/notice/lifted-bans.mjs';
import { SETTINGS } from './session/run.mjs';

export const BUILT_SETTINGS = 'relay-settings.json';

const NAMING = /^Bash\(\*([^*]+)\*\)$/;

/** The deny entry for a command that names `variable`, none when an entry of `deny` naming part of it already matches such a command. */
function tokenEntry(deny, variable) {
  const covered = deny.some((entry) => variable.includes(NAMING.exec(entry)?.[1] ?? '\0'));
  return covered ? [] : [`Bash(*${variable}*)`];
}

function settingsFor(denied, kit) {
  const deny = kit.permissions.deny.filter((entry) => !denied.has(entry));
  return { ...kit, permissions: { ...kit.permissions, deny: [...deny, ...tokenEntry(deny, config().service.tokenVariable)] } };
}

/** The path `--settings` names for the next session, with the built file written anew or removed. */
export function sessionSettings({ root, stateDir }) {
  const built = join(stateDir, BUILT_SETTINGS);
  const denied = new Set(mergedBans(root).flatMap((name) => LIFTABLE[name]));
  try {
    rmSync(built, { force: true });
    const kit = JSON.parse(readFileSync(SETTINGS, 'utf8'));
    const settings = settingsFor(denied, kit);
    if (settings.permissions.deny.length === kit.permissions.deny.length && denied.size === 0) return SETTINGS;
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(built, `${JSON.stringify(settings, null, 2)}\n`, { flag: 'wx' });
    return built;
  } catch {
    return SETTINGS;
  }
}
