// The checks on origin/main in the main folder, run once per commit before any task is handed out.

import { changedFiles } from './checks/changes.mjs';
import { coveringGate } from './checks/covers.mjs';
import { checksConfigHash } from './checks/record.mjs';
import { logPath } from './gates.mjs';
import { runBaselineChecks } from './heavy/run/baseline.mjs';
import { splitWord } from './owner/flags.mjs';
import { pullMain } from './parallel/finish/tidy.mjs';
import { redMain } from './red-main/red.mjs';
import { mergesSince } from './red-main/since.mjs';
import { logEvent, logOwnerEvent } from './run/events.mjs';
import { keep, openState, tryRead, updateState } from './service/state.mjs';
import { text } from './service/texts.mjs';
import { git, run } from './shell.mjs';
import { mainFolderRefusal } from './solo/guard.mjs';

const SHORT_SHA = 7;

const greenRecorded = ({ stateDir, stateLock }, sha) => tryRead(() => openState(stateDir, stateLock).data.baselineGreen === sha);

function broughtToMain(root) {
  try {
    return pullMain(root);
  } catch {
    return false;
  }
}

/** Whether `origin/main` still needs a baseline; a commit a gate covers is brought into the main folder, with `pulled: false` when that is refused. A state that cannot be read answers `ok: false` with the reason and `baselineNeeded: true`. */
export function baselineState(context) {
  const { root } = context;
  run('git', ['fetch', 'origin'], { cwd: root });
  const head = run('git', ['rev-parse', 'refs/remotes/origin/main'], { cwd: root });
  if (!head.ok) return { baselineNeeded: true, sha: null };
  const sha = head.stdout.trim();
  const { value: green, unread } = greenRecorded(context, sha);
  if (unread) return { ok: false, reason: `The session has started, but whether origin/main was found green is not known: ${unread}. Run baseline.`, baselineNeeded: true, sha };
  if (green) return { baselineNeeded: false, sha };
  const coveredBy = coveringGate(context, sha);
  if (!coveredBy) return { baselineNeeded: true, sha };
  return { baselineNeeded: false, sha, coveredBy, ...(broughtToMain(root) ? {} : { pulled: false }) };
}

export async function baseline(context, args = []) {
  const { word, error } = splitWord(args);
  if (error) return { ok: false, result: 'refused', reason: error };
  const { root, stateDir, service, stateLock } = context;
  const held = mainFolderRefusal(root, stateDir, stateLock);
  if (held) return { ok: false, result: 'refused', reason: held };
  if (changedFiles(root)?.length !== 0) return { ok: false, result: 'refused', reason: 'The main folder must be clean to check main.' };
  const pulled = run('git', ['pull', '--ff-only'], { cwd: root });
  if (!pulled.ok) return { ok: false, result: 'refused', reason: `The main folder could not be updated: ${pulled.stderr.trim() || 'git pull --ff-only failed'}.` };
  const sha = git(['rev-parse', 'refs/remotes/origin/main'], root);
  const { value: green, unread } = greenRecorded(context, sha);
  if (unread) return { ok: false, result: 'refused', reason: `Not checked: ${unread}. Call baseline again.` };
  if (green) return { ok: true, result: 'skipped', sha };
  const coveredBy = coveringGate(context, sha);
  if (coveredBy) return { ok: true, result: 'skipped', sha, coveredBy };
  const log = logPath(root, `baseline-${sha.slice(0, SHORT_SHA)}.log`);
  const { failures, timedOut, remote, refusal, stopped, overLocalLimit } = await runBaselineChecks(context, sha, log, word);
  const withRemote = { ...(remote ? { remote } : {}), ...(overLocalLimit ? { overLocalLimit } : {}) };
  if (refusal) return { ok: false, result: 'refused', reason: refusal, ...withRemote };
  if (stopped) return { ok: false, result: 'refused', reason: `baseline was stopped by a signal while ${stopped}, and started nothing more. The output is in ${log}. Call baseline again.`, ...withRemote };
  if (failures.length > 0) {
    let newlyRed = false;
    const kept = keep(() => {
      newlyRed = updateState(stateDir, (data) => {
        const before = data.baselineRed;
        data.baselineRed = sha;
        return before !== sha;
      }, stateLock);
    });
    if (newlyRed) await service.notify(text('baselineRed', { sha: sha.slice(0, SHORT_SHA), failures: failures.join(', '), log }));
    logOwnerEvent(() => logEvent(root, 'baseline', { result: 'fail', sha }), 'baseline event', 'The result is recorded all the same; the figures of the run miss it.');
    const since = mergesSince(context, sha);
    const red = await redMain(context, { sha, since, failures });
    return { ok: false, result: 'fail', sha, failures, timedOut, log, since, ...red, ...withRemote, ...kept };
  }
  const baselineConfigHash = checksConfigHash();
  const kept = keep(() => updateState(stateDir, (data) => {
    Object.assign(data, { baselineGreen: sha, baselineConfigHash });
    delete data.baselineRed;
  }, stateLock));
  logOwnerEvent(() => logEvent(root, 'baseline', { result: 'pass', sha }), 'baseline event', 'The result is recorded all the same; the figures of the run miss it.');
  return { ok: true, result: 'pass', sha, log, ...withRemote, ...kept };
}
