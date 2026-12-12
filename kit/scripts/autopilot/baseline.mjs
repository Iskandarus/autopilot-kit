// The checks on origin/main in the main folder, run once per commit before any task is handed out.

import { cleanTree, logPath } from './gates.mjs';
import { runBaselineChecks } from './heavy/run/baseline.mjs';
import { logEvent } from './run/events.mjs';
import { openState } from './service/state.mjs';
import { text } from './service/texts.mjs';
import { git, run } from './shell.mjs';
import { mainFolderRefusal } from './solo/guard.mjs';

const SHORT_SHA = 7;

export function baselineState({ root, stateDir }) {
  run('git', ['fetch', 'origin'], { cwd: root });
  const head = run('git', ['rev-parse', 'origin/main'], { cwd: root });
  if (!head.ok) return { baselineNeeded: true, sha: null };
  const sha = head.stdout.trim();
  return { baselineNeeded: openState(stateDir).data.baselineGreen !== sha, sha };
}

export async function baseline(context) {
  const { root, stateDir, service } = context;
  const held = mainFolderRefusal(root, stateDir);
  if (held) return { ok: false, result: 'refused', reason: held };
  if (!cleanTree(root)) return { ok: false, result: 'refused', reason: 'The main folder must be clean to check main.' };
  const pulled = run('git', ['pull', '--ff-only'], { cwd: root });
  if (!pulled.ok) return { ok: false, result: 'refused', reason: `The main folder could not be updated: ${pulled.stderr.trim() || 'git pull --ff-only failed'}.` };
  const sha = git(['rev-parse', 'origin/main'], root);
  const state = openState(stateDir);
  if (state.data.baselineGreen === sha) return { ok: true, result: 'skipped', sha };
  const log = logPath(root, `baseline-${sha.slice(0, SHORT_SHA)}.log`);
  const { failures, timedOut, remote, refusal, stopped } = await runBaselineChecks(context, sha, log);
  const withRemote = remote ? { remote } : {};
  if (refusal) return { ok: false, result: 'refused', reason: refusal, ...withRemote };
  if (stopped) return { ok: false, result: 'refused', reason: `baseline was stopped by a signal while ${failures[0]} ran remotely, and started nothing more. The output is in ${log}. Call baseline again.`, ...withRemote };
  if (failures.length > 0) {
    const told = state.data.baselineRed === sha;
    state.data.baselineRed = sha;
    state.save();
    if (!told) await service.notify(text('baselineRed', { sha: sha.slice(0, SHORT_SHA), failures: failures.join(', '), log }));
    logEvent(root, 'baseline', { result: 'fail', sha });
    return { ok: false, result: 'fail', sha, failures, timedOut, log, ...withRemote };
  }
  state.data.baselineGreen = sha;
  delete state.data.baselineRed;
  state.save();
  logEvent(root, 'baseline', { result: 'pass', sha });
  return { ok: true, result: 'pass', sha, log, ...withRemote };
}
