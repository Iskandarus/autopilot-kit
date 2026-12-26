// The brief of an agent, the prompt it is started with as it is: where it works, what it reads first, how it runs its checks, what it records, and what the Lead added.

import { config, projectName, runOn, sessionName } from '../../config/active.mjs';
import { TEST_DESIGNER } from '../../parallel/rows/action/names.mjs';
import { writes } from './passes.mjs';
import { FIXER } from './strength.mjs';

const STEP = 'node scripts/autopilot/skill.mjs';
const QUEUE = 'node scripts/autopilot/resources/resources.mjs';
const LEDGER = 'node scripts/autopilot/leftovers/leftovers.mjs';

const slashed = (path) => path.replaceAll('\\', '/');

const bullets = (lines) => lines.filter(Boolean).map((line) => `- ${line}`).join('\n');

const section = (title, lines) => `## ${title}\n\n${bullets(lines)}`;

function placeLines({ role, main, task }) {
  if (!task) return [`You read from the main folder \`${main}\` and change nothing there. The task is not begun, so it has no branch yet.`];
  const { branch, worktree } = task;
  const place = `The worktree \`${worktree}\`, on the branch \`${branch}\`: \`cd\` into it once and run every command from there. Never edit the main folder \`${main}\`, and never switch, create or delete a branch.`;
  if (!writes(role)) return [place, 'You read and run what your agent file allows, and change nothing.'];
  return [
    place,
    `The working memory of the task is \`${worktree}/.scratch/task-notes.md\`: ${role === FIXER ? 'when it exists, add your line to its Log as your agent file says.' : 'read it first when it exists, and keep it as your agent file says.'}`,
  ];
}

const readLines = ({ role, main, issue }) => [
  `The decisions of the owner are in \`${main}/.git/autopilot/decisions/\`: read \`common.md\` there and the other files your agent file names, before the work. A decision there beats this brief.`,
  `Older decisions are in \`${main}/.git/autopilot/decisions/archive/${role}.md\`: not read at the start, searched when you are in doubt.`,
  `The lessons of heavy runs are in \`${main}/.git/autopilot/lessons.md\`: read it, when it exists, before your first heavy run.`,
  `The issue, with its cases and comments, is read with \`${STEP} issue ${issue}\`.`,
];

function fullRunLine({ role, issue }) {
  const command = `\`${STEP} checks ${issue}\``;
  if (writes(role) && role !== FIXER) return `The full run of the checks is ${command}: once, in the background, on the clean worktree after your last commit, and never inside \`resources.mjs run\`.`;
  return `The full run of the checks is ${command}, and it is not yours: run only what your agent file names.`;
}

function queueLines({ role, issue }) {
  const holder = process.env.AUTOPILOT_RESOURCES_HOLDER || sessionName();
  const words = `--holder "${holder}" --agent "${role} ${issue}" --project ${projectName()} --minutes <n> --what "<what>" -- <command>`;
  const cloud = config().remote && runOn() !== 'local';
  return [
    `A few named test files that end within 3 minutes take a short place of the queue of the machine: \`${QUEUE} run cpu --short ${words}\`. It starts beside a heavy run.`,
    'A whole suite, an analyze of a project, a build or a virtual device takes the same command without `--short`; a run whose timings are the point takes `--alone`.',
    cloud && 'A run that would hold this computer long goes to the cloud with `run cloud` and the same words. It sends the worktree as it stands, uncommitted work included and no ignored or secret file; a run that makes a file you commit names it with `--out <path>`.',
    cloud && `\`${QUEUE} kinds\` prints where the last runs of each kind ran and how long they took. A run placed against that record exits 2 until you give \`--why "<reason>"\`.`,
  ];
}

const checkLines = (agent) => [
  fullRunLine(agent),
  ...queueLines(agent),
  'After a red run, run only the failed test files again, one at a time in a short place, and the full run only once they pass alone. Nothing full is queued while a test is known red.',
  'Long output goes to `.scratch/*.log` of the worktree: read only the summary and the failures.',
];

const leftoverLines = ({ role, issue }) => [
  `Whatever you make outside your scratchpad and the worktree of the task is recorded at once: \`${LEDGER} add <path> --task ${issue} --holder "${process.env.AUTOPILOT_RESOURCES_HOLDER || sessionName()}" --agent "${role} ${issue}" --project ${projectName()} --why "<what for>"\`, with \`--pid <n>\` when a process holds it.`,
  'Run `leave <path>` of the same command when you stop using one you do not remove, and `done <path>` after removing it, with `--reason "<why>"` when the removal failed. Name the refused ones in your hand-back.',
];

const handBackLines = ({ role }) => [
  role === TEST_DESIGNER ? 'Return the cases and what your agent file asks beside them, as text.' : 'Hand back short, as your agent file says: the commits, the checks with their results and the decisions, no retelling of the diff.',
  'Start no agent. A question that needs research beyond your task comes back to the Lead, who has it researched.',
  'A step you cannot finish comes back as the `Failure` block of your agent file.',
];

/** The brief of `agent`, `{role, issue, main, task, added}`: `task` its branch and worktree, or null before the task is begun, and `added` the text of the Lead. */
export function briefOf({ role, issue, main, task, added }) {
  const agent = { role, issue, main: slashed(main), task: task && { branch: task.branch, worktree: slashed(task.worktree) } };
  return [
    `You are the \`${role}\` of the task ${issue} of ${projectName()}.`,
    section('Where you work', placeLines(agent)),
    section('Read first', readLines(agent)),
    section('Checks and places', checkLines(agent)),
    section('Leftovers', leftoverLines(agent)),
    section('Hand-back', handBackLines(agent)),
    added && `## From the Lead\n\n${added}`,
  ].filter(Boolean).join('\n\n');
}
