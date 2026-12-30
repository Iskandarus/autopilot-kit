#!/usr/bin/env node
// The steps the /autopilot skill runs from the main chat, which manages several tasks at once, each in its own worktree.
//   node scripts/autopilot/skill.mjs start
//   node scripts/autopilot/skill.mjs next
//   node scripts/autopilot/skill.mjs unplaced
//   node scripts/autopilot/skill.mjs place <issue> <position> "<reason>"
//   node scripts/autopilot/skill.mjs baseline [--here "<why>" | --cloud "<why>"]
//   node scripts/autopilot/skill.mjs begin <issue> <branch> [--here]
//   node scripts/autopilot/skill.mjs qa-folder <desktop|mobile> <commit>
//   node scripts/autopilot/skill.mjs clean [--yes]
//   node scripts/autopilot/skill.mjs done-here
//   node scripts/autopilot/skill.mjs status <issue> <backlog|todo|progress|review|readytest|test|blocked|cancelled> [--test-on <Desktop|Mobile|Both|none>]
//   node scripts/autopilot/skill.mjs agent <issue> <a role or agent of autopilot.config.json|none>
//   node scripts/autopilot/skill.mjs test-on <issue> [Desktop|Mobile|Both|none]
//   node scripts/autopilot/skill.mjs test-take <desktop|mobile>
//   node scripts/autopilot/skill.mjs test-done <desktop|mobile> <issue> <pass|fail> [--ux-report <file>]
//   node scripts/autopilot/skill.mjs reopen <issue> <bugs>
//   node scripts/autopilot/skill.mjs round <issue> <review|fixer|qa|owner|conflict>
//   node scripts/autopilot/skill.mjs launch <issue> <role> [--round <kind>] [--add-file <file>] | launch <issue> <role> --started <agent id> | launch <issue> --ended <agent id> <done|cases|cut>
//   node scripts/autopilot/skill.mjs push <issue> [--title <title> --body-file <file>]
//   node scripts/autopilot/skill.mjs checks <issue> [--here "<why>" | --cloud "<why>"]
//   node scripts/autopilot/skill.mjs reviewer <issue>
//   node scripts/autopilot/skill.mjs verdict <pr> pass|fail <head> [--by lead | --ux-report <file>]
//   node scripts/autopilot/skill.mjs plan <parent> --agreed-in-chat --ru-file <file> --judged <file> | plan <parent> --propose --ru-file <file> --judged <file> | plan <parent> --refined --judged <file> --ru-file <file> | plan --task <issue>
//   node scripts/autopilot/skill.mjs ready <issue> <pr> <summary> [--ru-title <text>] [--here "<why>" | --cloud "<why>"]
//   node scripts/autopilot/skill.mjs ready <issue> <pr> --solo
//   node scripts/autopilot/skill.mjs merge <issue> <pr>
//   node scripts/autopilot/skill.mjs automerge [resume]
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
//   node scripts/autopilot/skill.mjs host-session <session id> <number> <start|continue|recover>
//   node scripts/autopilot/skill.mjs host-tasks
//   node scripts/autopilot/skill.mjs depend <issue> <blocking issue|issue address> | depend <issue> --until "<date and time>"
//   node scripts/autopilot/skill.mjs subissue <parent> <child> [--remove | --replace]
//   node scripts/autopilot/skill.mjs issue <issue> [--card]
//   node scripts/autopilot/skill.mjs comment <issue> --body-file <file>
//   node scripts/autopilot/skill.mjs edit-body <issue> --body-file <file>
//   node scripts/autopilot/skill.mjs read <endpoint> [--param name=value ...]
//   node scripts/autopilot/skill.mjs milestone <issue> <title|--clear> | milestone --create <title> [--description <text>] [--due YYYY-MM-DD]
//   node scripts/autopilot/skill.mjs hide-comment <comment node id> [resolved|outdated|duplicate]
//   node scripts/autopilot/skill.mjs untouched save <agent id> [--worktree <path>]
//   node scripts/autopilot/skill.mjs untouched check <agent id>
//   node scripts/autopilot/skill.mjs settled shift=<n,n,...>
//   node scripts/autopilot/skill.mjs continue begun=<n> [next=<n>] [bound=<n|all>] [ownerAskedHandoff] [checkpoint]
// What is specific to the project comes from autopilot.config.json at the root of the main folder; a file that does not fit stops every step with exit 2.
// The owner and the roadmap are reached through the autopilot service at the address and with the token of the variables it names.
// Every step prints one line of JSON for the chat to read; it carries "stop": "graceful" or "now" once the owner asked to stop.

import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { baseline } from './baseline.mjs';
import { checksStep } from './checks/step.mjs';
import { askStep } from './owner/ask.mjs';
import { answeredStep } from './owner/questions/answer.mjs';
import { verdictStep } from './owner/merge/verdict.mjs';
import { reviewerStep } from './owner/review/step.mjs';
import { mergeStep } from './owner/merge/step.mjs';
import { automergeStep } from './red-main/automerge.mjs';
import { planStep } from './owner/plan/step.mjs';
import { readyStep } from './owner/ready.mjs';
import { waitStep } from './owner/wait.mjs';
import { raiseToNormal } from './process-tree/priority.mjs';
import { pushStep } from './push/step.mjs';
import { issueStep } from './issues/read.mjs';
import { commentStep, editBodyStep } from './issues/write.mjs';
import { readStep } from './read-github/step.mjs';
import { untouchedStep } from './untouched/step.mjs';
import { milestoneStep } from './milestones/step.mjs';
import { hideCommentStep } from './parallel/links/hide-comment.mjs';
import { subissueStep } from './parallel/links/subissue.mjs';
import { rateLimitStep } from './parallel/graphql-limit/read.mjs';
import { tasksAtOnceStep } from './parallel/places/at-once.mjs';
import { testOnStep } from './parallel/fields/test-on.mjs';
import { placeStep } from './parallel/rows/place.mjs';
import { finishStep } from './parallel/finish/finish.mjs';
import { unplacedStep } from './parallel/rows/unplaced.mjs';
import { launchStep } from './shift/launch/step.mjs';
import { roundStep } from './shift/rounds.mjs';
import { settledStep } from './shift/settled.mjs';
import { qaFolderStep } from './parallel/qa/folder.mjs';
import { cleanStep } from './parallel/clean/step.mjs';
import { reopenStep, testDoneStep } from './parallel/testing/done.mjs';
import { testTakeStep } from './parallel/testing/take.mjs';
import { cleanupStep } from './run/clear/cleanup.mjs';
import { hostOfRun, relayOnlyRefusal } from './run/launch.mjs';
import { recoverStep } from './run/in-flight/recover.mjs';
import { stalledStep } from './run/in-flight/stalled.mjs';
import { continueStep } from './run/continue.mjs';
import { logStep } from './run/events.mjs';
import { decideStep } from './run/decisions/decide.mjs';
import { promotedStep } from './run/decisions/promoted.mjs';
import { promotionsStep } from './run/decisions/promotions.mjs';
import { openProject } from './config/active.mjs';
import { ConfigError } from './config/load.mjs';
import { connect, settingsFromEnvironment } from './service/api.mjs';
import { hostReason, hostSessionStep } from './host/step.mjs';
import { hostTasksStep } from './host/tasks.mjs';
import { git } from './shell.mjs';
import { doneHere } from './solo/here.mjs';
import { agent, status, depend, limit } from './entry/board.mjs';
import { begin } from './entry/begin.mjs';
import { next } from './entry/next.mjs';
import { start } from './entry/start.mjs';
import { withStop } from './entry/stop.mjs';

export { withStop };

const KEEPS_PRIORITY = 'qa-folder';
const FAILS_WITH_EXIT = new Set(['rate-limit']);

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
  launch: async (context, args) => launchStep(context, args),
  push: async (context, args) => pushStep(context, args),
  checks: async (context, args) => checksStep(context, args),
  reviewer: async (context, args) => reviewerStep(context, args),
  verdict: async (context, args) => verdictStep(context, args),
  plan: async (context, args) => planStep(context, args),
  ready: async (context, args) => readyStep(context, args),
  merge: async (context, args) => mergeStep(context, args),
  automerge: async (context, args) => automergeStep(context, args),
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
  untouched: async (context, args) => untouchedStep(context, args),
  settled: async (context, args) => settledStep(context, args),
  continue: async (context, args) => continueStep(context, args),
};

/** The steps a program that hosts the sessions calls, which the Lead never runs. */
export const hostSteps = {
  'host-session': async (context, args) => hostSessionStep(context, args),
  'host-tasks': async (context, args) => hostTasksStep(context, args),
};

const everyStep = { ...steps, ...hostSteps };

/** Runs one step at normal priority, except `qa-folder`, whose builds keep the priority of the session; only the checks a step starts run lower. */
export async function runStep(step, context, args, table = everyStep) {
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
    context = { root, stateDir: join(root, '.autopilot'), service: connect(settingsFromEnvironment()), host: hostOfRun(), relayOnly: relayOnlyRefusal() };
    if (!everyStep[step]) {
      print({ ok: false, reason: `Unknown step "${step}". Steps: ${Object.keys(everyStep).join(', ')}.` });
      process.exitCode = 2;
      return;
    }
    const value = await runStep(step, context, args);
    print(value);
    if (value.ok === false && FAILS_WITH_EXIT.has(step)) process.exitCode = 1;
  } catch (error) {
    const reason = error.message.slice(0, 800);
    print({ ok: false, reason: Object.hasOwn(hostSteps, step) ? hostReason(reason) : reason });
    process.exitCode = error instanceof ConfigError ? 2 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
