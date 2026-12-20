// The bans the configuration merged on origin/main lifts, and the line of the start notice that names them.

import { CONFIG_FILE } from '../../config/fields.mjs';
import { liftedBans } from '../../config/rules.mjs';
import { text } from '../../service/texts.mjs';
import { run } from '../../shell.mjs';

export const MERGED_REF = 'refs/remotes/origin/main';

/** The configuration committed on origin/main as it stands there, unchecked; null when it cannot be read. */
export function mergedConfiguration(root) {
  try {
    const shown = run('git', ['show', `${MERGED_REF}:${CONFIG_FILE}`], { cwd: root });
    return shown.ok ? JSON.parse(shown.stdout) : null;
  } catch {
    return null;
  }
}

/** The bans `liftedBans` of the configuration `merged` lifts; none when there is no configuration or the field does not fit. */
export function bansLiftedBy(merged) {
  try {
    return liftedBans(merged?.liftedBans);
  } catch {
    return [];
  }
}

/** The line of the start notice of a session of a hosted run that names the bans lifted, or none. */
export function bansLiftedNotice({ root, host }) {
  const bans = host ? bansLiftedBy(mergedConfiguration(root)) : [];
  return bans.length > 0 ? [text('startBansLifted', { bans: bans.join(', ') })] : [];
}
