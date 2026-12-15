#!/usr/bin/env node
// The steps the /autopilot skill runs from the main chat, which manages several tasks at once, each in its own worktree.
//   node scripts/autopilot/skill.mjs start
//   node scripts/autopilot/skill.mjs next
//   node scripts/autopilot/skill.mjs unplaced
//   node scripts/autopilot/skill.mjs place <issue> <position> "<reason>"
//   node scripts/autopilot/skill.mjs baseline
//   node scripts/autopilot/skill.mjs begin <issue> <branch> [--here]
//   node scripts/autopilot/skill.mjs qa-folder <desktop|mobile> <commit>
//   node scripts/autopilot/skill.mjs clean [--yes]
//   node scripts/autopilot/skill.mjs done-here
//   node scripts/autopilot/skill.mjs status <issue> <backlog|todo|progress|review|readytest|test|blocked|cancelled> [--test-on <Desktop|Mobile|Both|none>]
//   node scripts/autopilot/skill.mjs agent <issue> <a role or agent of autopilot.config.json|none>
//   node scripts/autopilot/skill.mjs test-on <issue> [Desktop|Mobile|Both|none]
//   node scripts/autopilot/skill.mjs test-take <desktop|mobile>
//   node scripts/autopilot/skill.mjs test-done <desktop|mobile> <issue> <pass|fail>
//   node scripts/autopilot/skill.mjs reopen <issue> <bugs>
//   node scripts/autopilot/skill.mjs round <issue> <review|fixer|qa|owner|conflict>
//   node scripts/autopilot/skill.mjs push <issue> [--title <title> --body-file <file>]
//   node scripts/autopilot/skill.mjs checks <issue>
//   node scripts/autopilot/skill.mjs ready <issue> <pr> <summary> [--ru-title <text>]
//   node scripts/autopilot/skill.mjs ready <issue> <pr> --solo
//   node scripts/autopilot/skill.mjs ask <issue> <question> [option ...] [--ru-question <text> --ru-option <text> ... --ru-title <text>] [--decisions-read]
//   node scripts/autopilot/skill.mjs ask --new <title> <question> [option ...] [the same flags]
//   node scripts/autopilot/skill.mjs answered <issue> "<the owner's words in the chat>"
//   node scripts/autopilot/skill.mjs log <event> [json]
//   node scripts/autopilot/skill.mjs decide <text> [--for <role,...>]
//   node scripts/autopilot/skill.mjs promotions
//   node scripts/autopilot/skill.mjs promoted <role> <entry name> (--to <file> --pr <number> | --drop)
//   node scripts/autopilot/skill.mjs wait [minutes]
//   node scripts/autopilot/skill.mjs limit [5h|7d] [<percent 1 to 90>|reset]
//   node scripts/autopilot/skill.mjs tasks-at-once [<number>|reset]
//   node scripts/autopilot/skill.mjs rate-limit
//   node scripts/autopilot/skill.mjs stalled [minutes]
//   node scripts/autopilot/skill.mjs recover
//   node scripts/autopilot/skill.mjs cleanup <session id>
//   node scripts/autopilot/skill.mjs depend <issue> <blocking issue>
//   node scripts/autopilot/skill.mjs subissue <parent> <child> [--remove | --replace]
//   node scripts/autopilot/skill.mjs issue <issue> [--card]
//   node scripts/autopilot/skill.mjs comment <issue> --body-file <file>
//   node scripts/autopilot/skill.mjs edit-body <issue> --body-file <file>
//   node scripts/autopilot/skill.mjs read <endpoint> [--param name=value ...]
//   node scripts/autopilot/skill.mjs milestone <issue> <title|--clear> | milestone --create <title> [--description <text>] [--due YYYY-MM-DD]
//   node scripts/autopilot/skill.mjs hide-comment <comment node id> [resolved|outdated|duplicate]
//   node scripts/autopilot/skill.mjs settled shift=<n,n,...>
//   node scripts/autopilot/skill.mjs continue begun=<n> [next=<n>] [bound=<n|all>] [ownerAskedHandoff] [checkpoint]
// What is specific to the project comes from autopilot.config.json at the root of the main folder; a file that does not fit stops every step with exit 2.
// The owner and the roadmap are reached through the autopilot service at the address and with the token of the variables it names.
// Every step prints one line of JSON for the chat to read; it carries "stop": "graceful" or "now" once the owner asked to stop.

import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { baseline, baselineState } from './baseline.mjs';
import { checksStep } from './checks/step.mjs';
import { cleanTree } from './gates.mjs';
import { askStep } from './owner/ask.mjs';
import { answeredStep } from './owner/questions/answer.mjs';
import { questionsAtStart } from './owner/questions/open.mjs';
import { readyStep } from './owner/ready.mjs';
import { waitStep } from './owner/wait.mjs';
import { raiseToNormal } from './process-tree/priority.mjs';
import { pushStep } from './push/step.mjs';
import { commentOnce, setDependency } from './parallel/issues.mjs';
import { issueStep } from './issues/read.mjs';
import { commentStep, editBodyStep } from './issues/write.mjs';
import { readStep } from './read-github/step.mjs';
import { milestoneStep } from './milestones/step.mjs';
import { hideCommentStep } from './parallel/links/hide-comment.mjs';
import { subissueStep } from './parallel/links/subissue.mjs';
import { rateLimitStep } from './parallel/graphql-limit/read.mjs';
import { atOnceShown, tasksAtOnceStep } from './parallel/places/at-once.mjs';
import { withPlaces } from './parallel/places/held.mjs';
import { applyThresholdArgs, readLimits } from './parallel/limits.mjs';
import { resetTexts } from './relay/limits/format.mjs';
import { warnOfLowLimits } from './relay/limits/warn.mjs';
import { NO_AGENT, agentOptions } from './parallel/agent.mjs';
import { ensureBoard } from './parallel/fields/board.mjs';
import { assignTestOn, testOnFlag, testOnStep } from './parallel/fields/test-on.mjs';
import { STATUS } from './parallel/project.mjs';
import { gatherRows } from './parallel/rows/gather.mjs';
import { placeStep } from './parallel/rows/place.mjs';
import { finishStep } from './parallel/finish/finish.mjs';
import { parentsDone } from './parallel/links/parents-done.mjs';
import { unplacedStep } from './parallel/rows/unplaced.mjs';
import { assignAgent, assignBranchRole, moveTask } from './parallel/tasks.mjs';
import { roundStep } from './shift/rounds.mjs';
import { settledStep } from './shift/settled.mjs';
import { openWorktree } from './parallel/worktrees.mjs';
import { qaFolderStep } from './parallel/qa/folder.mjs';
import { cleanStep } from './parallel/clean/step.mjs';
import { cleanAfterSession, sessionBefore } from './parallel/clean/session.mjs';
import { queueForTest } from './parallel/testing/cards.mjs';
import { reopenStep, testDoneStep } from './parallel/testing/done.mjs';
import { testTakeStep } from './parallel/testing/take.mjs';
import { cleanupStep } from './relay/clear/cleanup.mjs';
import { RELAY_ENV } from './relay/session/run.mjs';
import { bansLiftedNotice } from './relay/settings.mjs';
import { markCutSessions, markTask } from './leftovers/marks.mjs';
import { handoffMissing } from './relay/handoff.mjs';
import { unaskedQuestions } from './run/handoff/unasked.mjs';
import { recoverStep } from './relay/recover.mjs';
import { stalledStep } from './relay/stalled.mjs';
import { continueStep } from './run/continue.mjs';
import { logEvent, logLimits, logStep } from './run/events.mjs';
import { decideStep } from './run/decisions/decide.mjs';
import { prepareDecisions } from './run/decisions/files.mjs';
import { promotedStep } from './run/decisions/promoted.mjs';
import { promotionsStep } from './run/decisions/promotions.mjs';
import { currentJournal, eventsPathOf, startJournal, writeTaskLines } from './run/journal.mjs';
import { kitUpdate, kitUpdateText } from './newer-kit/notice.mjs';
import { config, openProject } from './config/active.mjs';
import { ConfigError } from './config/load.mjs';
import { projectBlock } from './config/rules.mjs';
import { connect, settingsFromEnvironment } from './service/api.mjs';
import { dropOldStops, handleEvents } from './service/events.mjs';
import { checkService } from './service/health.mjs';
import { CHAT, lockText, relayTookOver, takeLock } from './service/lock.mjs';
import { clearStops, stopFile } from './service/state.mjs';
import { withWaitBudget } from './service/state/wait-budget.mjs';
import { text } from './service/texts.mjs';
import { git, run } from './shell.mjs';
import { mainFolderRefusal } from './solo/guard.mjs';
import { beginHere, doneHere } from './solo/here.mjs';

const ARCHIVED_REASON = 'The card of this issue is archived, so nothing was changed. Bring it back with gh project item-archive --undo, or tell the owner.';
const KEEPS_PRIORITY = 'qa-folder';
const FAILS_WITH_EXIT = new Set(['rate-limit']);
const STEP_STATUS = ['backlog', 'todo', 'progress', 'review', 'readytest', 'test', 'blocked', 'cancelled'];

export function withStop({ stateDir }, value) {
  const stop = value.stop ?? (stateDir ? stopFile(stateDir) : null);
  return stop ? { ...value, stop } : value;
}

async function reportLimits(service) {
  const { left, resets, low, thresholds, reason } = readLimits();
  const why = low.length > 0 ? low.join('; ') : reason ?? null;
  await service.reportLimits({ left, resets: resetTexts(resets, Date.now()), thresholds, reason: why ? why.slice(0, 500) : null }).catch(() => null);
}

async function start(context) {
  const { root, stateDir, service, relay } = context;
  const held = mainFolderRefusal(root, stateDir, context.stateLock);
  if (held) return { ok: false, reason: held };
  if (!relay) {
    const locked = takeLock(stateDir, CHAT, { take: context.processes?.take });
    if (!locked.ok) return { ok: false, reason: `Not started: ${lockText(locked.lock)}. Let the relay finish, or stop it, before running the autopilot in the editor chat.` };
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
  const board = ensureBoard(root);
  warnings.push(...board.warnings);
  const checked = await checkService(service);
  warnings.push(...checked.warnings);
  const update = kitUpdate(context);
  const questions = questionsAtStart(context);
  if (checked.usable) {
    if (!relay) await dropOldStops(context).catch((error) => warnings.push(`Old stop requests are not cleared: ${error.message}`));
    await reportLimits(service);
    const notice = await service.notify([text(relay ? 'startRelay' : 'startEditor'), ...bansLiftedNotice(context), ...questions.notice, ...(update ? [kitUpdateText(update)] : [])].join('\n'));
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
  return { ok, warnings, ...(update ? { kitUpdate: update } : {}), ...(limitsLow.length > 0 ? { limitsLow } : {}), ...(board.valuesLeft.length > 0 ? { valuesLeft: board.valuesLeft } : {}), journal, handoffMissing: missing, ...(unasked.length > 0 ? { unasked } : {}), ledger, ...cleaning, events: eventsPathOf(journal), ...parentsDone(root), ...questions.answer, decisions: decisions.paths, project: projectBlock(config()), tasksAtOnce: atOnceShown(context), ...(decisions.note ? { decisionsNote: decisions.note } : {}), ...baselineState(context) };
}

async function withLimitsAndRows(context, { owner: events, mergesLeft }) {
  let owner = events;
  try {
    await reportLimits(context.service);
    logLimits(context.root);
    owner = { ...(await warnOfLowLimits(context)), ...owner };
  } catch (error) {
    return { ...owner, ok: false, reason: `The plan limits could not be reported: ${error.message.replace(/\s+/g, ' ').slice(0, 500)}` };
  }
  if (withStop(context, {}).stop) return owner;
  const rows = await gatherRows(context, { merged: owner.merged, mergesLeft });
  return { ...rows, ...owner, merged: [...owner.merged, ...rows.merged], failed: [...owner.failed, ...rows.failed] };
}

async function next(stepContext) {
  const context = withWaitBudget(stepContext);
  const held = mainFolderRefusal(context.root, context.stateDir, context.stateLock);
  if (held) return { ok: false, stop: 'now', reason: held };
  const taken = relayTookOver(context);
  if (taken) return taken;
  let events;
  try {
    events = await handleEvents(context);
  } catch (error) {
    return { ok: false, notes: [], reason: `The owner's events are not readable: ${error.message}` };
  }
  return events.settle(await withLimitsAndRows(context, events));
}

function takenFromBacklogNote(root, number) {
  try {
    commentOnce(root, number, 'Taken from Backlog by the autopilot because Todo had nothing to start.', 'taken-from-backlog');
    return null;
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

async function begin(context, [number, branch, ...flags]) {
  if (!/^[1-9]\d*$/.test(number ?? '')) return { ok: false, reason: 'Name the issue by its number: begin <issue> <branch> [--here].' };
  if (flags.some((flag) => flag !== '--here')) return { ok: false, reason: 'begin takes only --here after the branch.' };
  return withPlaces(context, number, () => (flags.includes('--here') ? beginHere(context, number, branch) : beginInWorktree(context, number, branch)));
}

async function beginInWorktree(context, number, branch) {
  const worktree = openWorktree(context.root, branch);
  if (worktree.reason) return { ok: false, reason: worktree.reason };
  const journal = currentJournal(context.root);
  if (journal) {
    logEvent(context.root, 'begin', { issue: Number(number), branch, worktree: worktree.path }, journal);
    writeTaskLines(journal, number, [`- branch: ${branch}`, `- worktree: ${worktree.path}`]);
  }
  const moved = await moveTask(context, number, 'progress');
  if (moved.archived) return { ok: false, archived: true, reason: ARCHIVED_REASON, ...worktree };
  const note = moved.from === STATUS.backlog ? takenFromBacklogNote(context.root, number) : null;
  const agent = assignBranchRole(context, number, branch, moved.opened);
  return { ok: true, ...worktree, ...(agent ? { agent } : {}), ...(note ? { comment: note } : {}) };
}

async function agent(context, [number, name]) {
  const options = [...agentOptions(), NO_AGENT];
  if (!options.includes(name)) return { ok: false, reason: `Agent is one of ${options.join(', ')}.` };
  const set = assignAgent(context, number, name);
  return set.ok ? { ok: true, agent: name } : { ok: false, reason: set.reason };
}

async function status(context, [number, name, ...flags]) {
  if (!STEP_STATUS.includes(name)) return { ok: false, reason: `Status is one of ${STEP_STATUS.join(', ')}.` };
  const testOn = testOnFlag(flags);
  if (testOn.reason) return { ok: false, reason: testOn.reason };
  if (name === 'readytest') return queueForTest(context, number, testOn.value);
  const moved = await moveTask(context, number, name);
  const ledger = name === 'cancelled' && moved.board ? { ledger: markTask(number, { lock: context.ledgerLock }) } : {};
  return { ok: moved.board, row: moved.row, ...ledger, ...(moved.archived ? { archived: true, reason: ARCHIVED_REASON } : {}), ...(moved.agent ? { agent: moved.agent } : {}), ...(testOn.value ? { testOn: assignTestOn(context, number, testOn.value, moved.opened) } : {}) };
}

async function depend(context, [issue, blocker]) {
  const number = (text) => /^[1-9]\d*$/.test(text ?? '');
  return !number(issue) || !number(blocker) || issue === blocker ? { ok: false, reason: 'Name two different issues: depend <issue> <blocking issue>.' } : setDependency(context.root, issue, blocker);
}

async function limit(context, args) {
  try {
    if (args.length > 0) applyThresholdArgs(args);
  } catch (error) {
    return { ok: false, reason: error.message };
  }
  await reportLimits(context.service);
  return { ok: true, ...readLimits() };
}

export const steps = {
  start,
  next,
  unplaced: async (context) => unplacedStep(context),
  place: async (context, args) => placeStep(context, args),
  baseline,
  begin,
  'qa-folder': async (context, args) => qaFolderStep(context, args),
  clean: async (context, args) => cleanStep(context, args),
  'done-here': async (context) => doneHere(context),
  finish: async (context, args) => finishStep(context, args),
  status,
  agent,
  'test-on': async (context, args) => testOnStep(context, args),
  'test-take': async (context, args) => testTakeStep(context, args),
  'test-done': async (context, args) => testDoneStep(context, args),
  reopen: async (context, args) => reopenStep(context, args),
  round: async (context, args) => roundStep(context, args),
  push: async (context, args) => pushStep(context, args),
  checks: async (context, args) => checksStep(context, args),
  ready: async (context, args) => readyStep(context, args),
  ask: async (context, args) => askStep(context, args),
  answered: async (context, args) => answeredStep(context, args),
  log: async (context, args) => logStep(context, args),
  decide: async (context, args) => decideStep(context, args),
  promotions: async (context) => promotionsStep(context),
  promoted: async (context, args) => promotedStep(context, args),
  wait: async (context, args) => waitStep(context, args),
  limit,
  'tasks-at-once': async (context, args) => tasksAtOnceStep(context, args),
  'rate-limit': async (context) => rateLimitStep(context),
  stalled: async (context, args) => stalledStep(context, args),
  recover: async (context) => recoverStep(context),
  cleanup: async (context, args) => cleanupStep(context, args),
  depend,
  subissue: async (context, args) => subissueStep(context, args),
  issue: async (context, args) => issueStep(context, args),
  comment: async (context, args) => commentStep(context, args),
  'edit-body': async (context, args) => editBodyStep(context, args),
  read: async (context, args) => readStep(context, args),
  milestone: async (context, args) => milestoneStep(context, args),
  'hide-comment': async (context, args) => hideCommentStep(context, args),
  settled: async (context, args) => settledStep(context, args),
  continue: async (context, args) => continueStep(context, args),
};

/** Runs one step at normal priority, except `qa-folder`, whose builds keep the priority of the session; only the checks a step starts run lower. */
export async function runStep(step, context, args, table = steps) {
  if (step !== KEEPS_PRIORITY) raiseToNormal();
  return table[step](context, args);
}

async function main() {
  const [step, ...args] = process.argv.slice(2);
  let context = { stateDir: '' };
  const print = (value) => console.log(JSON.stringify(withStop(context, value)));
  try {
    const root = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']));
    openProject(root);
    context = { root, stateDir: join(root, '.autopilot'), service: connect(settingsFromEnvironment()), relay: process.env[RELAY_ENV] || null };
    if (!steps[step]) {
      print({ ok: false, reason: `Unknown step "${step}". Steps: ${Object.keys(steps).join(', ')}.` });
      process.exitCode = 2;
      return;
    }
    const value = await runStep(step, context, args);
    print(value);
    if (value.ok === false && FAILS_WITH_EXIT.has(step)) process.exitCode = 1;
  } catch (error) {
    print({ ok: false, reason: error.message.slice(0, 800) });
    process.exitCode = error instanceof ConfigError ? 2 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
