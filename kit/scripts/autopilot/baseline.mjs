// The checks on origin/main in the main folder, run once per commit before any task is handed out.

import { coveringGate } from './checks/covers.mjs';
import { checksConfigHash } from './checks/record.mjs';
import { cleanTree, logPath } from './gates.mjs';
import { runBaselineChecks } from './heavy/run/baseline.mjs';
import { logEvent } from './run/events.mjs';
import { pullMain } from './service/events.mjs';
import { openState, updateState } from './service/state.mjs';
import { text } from './service/texts.mjs';
import { git, run } from './shell.mjs';
import { mainFolderRefusal } from './solo/guard.mjs';

const SHORT_SHA = 7;

function broughtToMain(root) {
  try {
    return pullMain(root);
  } catch {
    return false;
  }
}

/** Whether `origin/main` still needs a baseline; a commit a gate covers is brought into the main folder, with `pulled: false` when that is refused. */
export function baselineState({ root, stateDir, stateLock }) {
  run('git', ['fetch', 'origin'], { cwd: root });
  const head = run('git', ['rev-parse', 'origin/main'], { cwd: root });
  if (!head.ok) return { baselineNeeded: true, sha: null };
  const sha = head.stdout.trim();
  if (openState(stateDir, stateLock).data.baselineGreen === sha) return { baselineNeeded: false, sha };
  const coveredBy = coveringGate({ root, stateDir, stateLock }, sha);
  if (!coveredBy) return { baselineNeeded: true, sha };
  return { baselineNeeded: false, sha, coveredBy, ...(broughtToMain(root) ? {} : { pulled: false }) };
}

export async function baseline(context) {
  const { root, stateDir, service, stateLock } = context;
  const held = mainFolderRefusal(root, stateDir);
  if (held) return { ok: false, result: 'refused', reason: held };
  if (!cleanTree(root)) return { ok: false, result: 'refused', reason: 'The main folder must be clean to check main.' };
  const pulled = run('git', ['pull', '--ff-only'], { cwd: root });
  if (!pulled.ok) return { ok: false, result: 'refused', reason: `The main folder could not be updated: ${pulled.stderr.trim() || 'git pull --ff-only failed'}.` };
  const sha = git(['rev-parse', 'origin/main'], root);
  if (openState(stateDir, stateLock).data.baselineGreen === sha) return { ok: true, result: 'skipped', sha };
  const coveredBy = coveringGate(context, sha);
  if (coveredBy) return { ok: true, result: 'skipped', sha, coveredBy };
  const log = logPath(root, `baseline-${sha.slice(0, SHORT_SHA)}.log`);
  const { failures, timedOut, remote, refusal, stopped } = await runBaselineChecks(context, sha, log);
  const withRemote = remote ? { remote } : {};
  if (refusal) return { ok: false, result: 'refused', reason: refusal, ...withRemote };
  if (stopped) return { ok: false, result: 'refused', reason: `baseline was stopped by a signal while ${stopped}, and started nothing more. The output is in ${log}. Call baseline again.`, ...withRemote };
  if (failures.length > 0) {
    const told = updateState(stateDir, (data) => {
      const before = data.baselineRed;
      data.baselineRed = sha;
      return before === sha;
    }, stateLock);
    if (!told) await service.notify(text('baselineRed', { sha: sha.slice(0, SHORT_SHA), failures: failures.join(', '), log }));
    logEvent(root, 'baseline', { result: 'fail', sha });
    return { ok: false, result: 'fail', sha, failures, timedOut, log, ...withRemote };
  }
  const baselineConfigHash = checksConfigHash();
  updateState(stateDir, (data) => {
    Object.assign(data, { baselineGreen: sha, baselineConfigHash });
    delete data.baselineRed;
  }, stateLock);
  logEvent(root, 'baseline', { result: 'pass', sha });
  return { ok: true, result: 'pass', sha, log, ...withRemote };
}
