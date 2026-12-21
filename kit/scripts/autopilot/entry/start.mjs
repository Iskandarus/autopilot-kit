import { baselineState } from '../baseline.mjs';
import { cleanTree } from '../gates.mjs';
import { questionsAtStart } from '../owner/questions/open.mjs';
import { config } from '../config/active.mjs';
import { ensureBoard } from '../parallel/fields/board.mjs';
import { cleanAfterSession, sessionBefore } from '../parallel/clean/session.mjs';
import { parentsDone } from '../parallel/links/parents-done.mjs';
import { atOnceShown } from '../parallel/places/at-once.mjs';
import { readLimits } from '../parallel/limits.mjs';
import { bansLiftedNotice } from './notice/lifted-bans.mjs';
import { markCutSessions } from '../leftovers/marks.mjs';
import { handoffMissing } from '../run/handoff/missing.mjs';
import { unaskedQuestions } from '../run/handoff/unasked.mjs';
import { logEvent, logLimits } from '../run/events.mjs';
import { prepareDecisions } from '../run/decisions/files.mjs';
import { eventsPathOf, startJournal } from '../run/journal.mjs';
import { releaseReady } from '../milestones/ready.mjs';
import { kitUpdate, kitUpdateText } from '../newer-kit/notice.mjs';
import { projectBlock } from '../config/rules.mjs';
import { dropOldStops } from '../service/events.mjs';
import { checkService } from '../service/health.mjs';
import { CHAT, lockText, takeLock } from '../service/lock.mjs';
import { clearStops } from '../service/state.mjs';
import { text } from '../service/texts.mjs';
import { git, run } from '../shell.mjs';
import { mainFolderRefusal } from '../solo/guard.mjs';
import { agentCapWarnings } from './agent-caps.mjs';
import { reportLimits } from './report-limits.mjs';
import { blockedWithoutBlocker } from '../parallel/links/blocked-unexplained.mjs';

export async function start(context) {
  const { root, stateDir, service, host } = context;
  if (context.relayOnly) return { ok: false, reason: context.relayOnly };
  const held = mainFolderRefusal(root, stateDir, context.stateLock);
  if (held) return { ok: false, reason: held };
  if (!host) {
    const locked = takeLock(stateDir, CHAT, { take: context.processes?.take });
    if (!locked.ok) return { ok: false, reason: `Not started: ${lockText(locked.lock)}. Let the run finish, or stop it, before running the autopilot in the editor chat.` };
    clearStops(stateDir);
  }
  const warnings = [];
  const limits = readLimits();
  if (!limits.known) warnings.push(`Plan limits unknown, so they are not checked: ${limits.reason}`);
  if (config().hooksPath) git(['config', 'core.hooksPath', config().hooksPath], root);
  if (!cleanTree(root)) warnings.push('The main folder has uncommitted changes: commit them on their branch first.');
  if (!run('gh', ['auth', 'status'], { cwd: root }).ok) warnings.push('gh is not signed in.');
  const device = config().deviceCheck;
  if (device.kind === 'emulator' && !run('adb', ['devices'], { cwd: root }).stdout.includes(device.serial)) warnings.push(`${device.serial} is not running: device checks will fail.`);
  warnings.push(...agentCapWarnings(root));
  const board = ensureBoard(root);
  warnings.push(...board.warnings);
  const checked = await checkService(service);
  warnings.push(...checked.warnings);
  const update = kitUpdate(context);
  const questions = questionsAtStart(context);
  if (checked.usable) {
    if (!host) await dropOldStops(context).catch((error) => warnings.push(`Old stop requests are not cleared: ${error.message}`));
    await reportLimits(service);
    const notice = await service.notify([text(host ? 'startHost' : 'startEditor'), ...bansLiftedNotice(context), ...questions.notice, ...(update ? [kitUpdateText(update)] : [])].join('\n'));
    if (notice === 'missing') warnings.push('The service has no /api/notices yet, so notices do not reach the owner: redeploy it.');
  }
  const decisions = prepareDecisions(root);
  const journal = startJournal(root);
  const missing = handoffMissing(journal);
  const unasked = unaskedQuestions(journal);
  const ledger = markCutSessions(missing, { lock: context.ledgerLock });
  const before = sessionBefore(journal);
  logEvent(root, 'session_start', process.env.CLAUDE_CODE_SESSION_ID ? { session: process.env.CLAUDE_CODE_SESSION_ID } : {}, journal);
  logLimits(root, journal);
  const cleaning = cleanAfterSession(context, before);
  const ok = warnings.length === 0;
  const limitsLow = limits.lowWindows.map(({ window, left, resetsAt, threshold }) => ({ window, left, resetsAt: new Date(resetsAt * 1000).toISOString(), threshold }));
  if (limitsLow.length > 0) warnings.push(`Low limits: ${limits.low.join('; ')}. An explicit start asks the owner first: start now, wait for the reset and then start, or exit.`);
  return { ok, warnings, ...(update ? { kitUpdate: update } : {}), ...(limitsLow.length > 0 ? { limitsLow } : {}), ...(board.valuesLeft.length > 0 ? { valuesLeft: board.valuesLeft } : {}), journal, handoffMissing: missing, ...(unasked.length > 0 ? { unasked } : {}), ledger, ...cleaning, events: eventsPathOf(journal), ...parentsDone(root), ...blockedWithoutBlocker(root), ...releaseReady(context), ...questions.answer, decisions: decisions.paths, project: projectBlock(config()), tasksAtOnce: atOnceShown(context), ...(decisions.note ? { decisionsNote: decisions.note } : {}), ...baselineState(context) };
}
