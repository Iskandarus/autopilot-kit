// A run of next with task 7301 in flight: its worktree planted as a folder, pull request 7205 at the head of that worktree, the change of each commit answered by a stand-in for git, the verdicts posted as comments and the configuration on origin/main with the roles of the support.

import { TEMP } from '../../../support/sandbox.mjs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { wrapRunner } from '../../../../shell.mjs';
import { patchHash } from '../../../../task-diff/patch-hash.mjs';
import { sandboxConfig } from '../../../config/support.mjs';
import { DEFAULT_HEAD } from '../../../support/fake-github.mjs';
import { ROLES, at, runNext, task } from '../support.mjs';

export { at, task };

export const ISSUE = 7301;
export const PR = 7205;
export const HEAD = DEFAULT_HEAD;
export const OLD_HEAD = 'a1'.repeat(20);
export const FLOW = { next: true, review: true, launch: true };
export const LEAD = ['lead', 'lead'];
export const SHOW_CONFIG = 'git show refs/remotes/origin/main:autopilot.config.json';
export const TORN = '{"ts":"2026-12-01T09:59:00.000Z","event":"ro';

const WORKTREES = mkdtempSync(join(TEMP, 'flight-'));
const ROW = { 'Ready for test': 'readytest', 'In test': 'test' };
const RANGE = 'refs/remotes/origin/main...';

export const branchOf = (issue) => `core/t${issue}`;
export const worktreeOf = (issue) => join(WORKTREES, `core-t${issue}`);

export const event = (minute, name, fields = {}) => at(minute, name, { issue: ISSUE, ...fields });
export const begun = (minute = 1, issue = ISSUE) => event(minute, 'begin', { issue, branch: branchOf(issue), worktree: worktreeOf(issue) });
export const launched = (minute, role = 'core') => event(minute, 'launch', { role, branch: branchOf(ISSUE), head: HEAD });
export const started = (minute, agent = 'a1', role = 'core') => event(minute, 'launch_started', { role, agent });
export const ended = (minute, agent = 'a1', outcome = 'done', role = 'core') => event(minute, 'launch_ended', { role, agent, outcome });
export const worked = (minute, agent = 'a1') => [started(minute, agent), ended(minute + 1, agent)];
export const pushed = (minute = 5, head = HEAD, pr = PR) => event(minute, 'push', { pr, head, branch: branchOf(ISSUE) });
export const conflicted = (minute, files = ['app/x.mjs']) => event(minute, 'push_conflict', { files });
export const round = (minute, kind = 'review') => event(minute, 'round', { kind });
export const sentBack = (minute, name = 'sent_back') => event(minute, name);
/** The events of a task whose first pass is pushed as pull request `pr`. */
export const historyOf = (issue, pr) => [begun(1, issue), ...worked(2, `a${issue}`), { ...pushed(5, HEAD, pr), branch: branchOf(issue) }].map((one) => ({ ...one, issue }));
export const PUSHED = historyOf(ISSUE, PR);
export const stateOf = (...lines) => [`### ${ISSUE}`, '', ...lines];

/** The event log of a finished run whose name sorts after the open one. */
export function plantOlderLog(model, events) {
  const run = join(model.commonDir, 'autopilot', 'run-2026-12-01-1000');
  writeFileSync(`${run}.md`, 'Status: finished\n# Autopilot run\n');
  writeFileSync(`${run}.events.jsonl`, events.map((one) => `${JSON.stringify(one)}\n`).join(''));
}

export const CHANGE = [{ path: 'app/lib/x.dart', lines: 2 }];

const numstat = (change) => change.map(({ path, lines }) => `${lines === null ? '-\t-' : `${lines}\t0`}\t${path}\0`).join('');
const patchText = (change) => change.map(({ path, lines }) => `diff --git a/${path} b/${path}\n+${lines}\n`).join('');
export const patchOf = (change) => patchHash(patchText(change));

/** A verdict comment on pull request `pr`. */
export const verdict = (result, { head = HEAD, change = CHANGE, by = 'reviewer', pr = PR, ...more } = {}) => ({ issue: pr, body: `Review verdict: ${result}\nHead: ${head}\nPatch: ${patchOf(change)}\nBy: ${by}`, ...more });

/** Answers the reads of a change by `changes`, `{commit: change}`, and the configuration on origin/main. */
const answering = (changes, onMain) => wrapRunner((next, command, args, options) => {
  const line = [command, ...args].join(' ');
  const answer = (stdout) => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });
  if (line === SHOW_CONFIG && onMain) return answer(JSON.stringify(onMain));
  const range = command === 'git' && args.includes('diff') && args.at(-1).startsWith(RANGE) ? args.at(-1).slice(RANGE.length) : null;
  const change = changes[range === 'HEAD' ? HEAD : range];
  if (range === null) return next(command, args, options);
  if (!change) return { ...answer(''), ok: false, status: 128, stderr: `fatal: bad revision ${range}` };
  if (args.includes('--numstat')) return answer(numstat(change));
  return answer(args.includes('--name-only') ? change.map(({ path }) => `${path}\0`).join('') : patchText(change));
});

/** Runs next with 7301 in the column `status` and answers its result, the actions by issue, `named`, the name and who of the action of 7301, its `reason`, and the fake GitHub; `marks` are more fields of its issue, `others` more issues, `gone` the issues whose worktree is not there, `changes` the change of each commit and `testers` those of the project. */
export async function runFlight({ status = 'In progress', events = [begun()], state = [], others = {}, parts, labels, marks = {}, comments = [], pulls = { [PR]: {} }, changes = { [HEAD]: CHANGE }, testers = {}, onMain = {}, gone = [], settings = {}, prepare = () => {}, flow = FLOW, text, on = {}, ...github } = {}) {
  const issues = Object.fromEntries(Object.entries({ [ISSUE]: { ...task(ISSUE, parts, labels), status, ...marks }, ...others }).map(([number, issue]) => [number, { row: ROW[issue.status], ...issue }]));
  const branches = {};
  for (const number of Object.keys(issues).map(Number)) {
    branches[resolve(worktreeOf(number))] = on[number] ?? branchOf(number);
    if (gone.includes(number)) rmSync(worktreeOf(number), { recursive: true, force: true });
    else mkdirSync(worktreeOf(number), { recursive: true });
  }
  let model;
  const unwraps = [];
  try {
    const { result, actions } = await runNext({
      issues, flow, branches, run: { state, events, text }, settings: { testers, ...settings },
      pulls: Object.fromEntries(Object.entries(pulls).map(([number, pull]) => [number, { branch: branchOf(ISSUE), head: HEAD, ...pull }])),
      prepare(world) {
        model = world.model;
        model.comments.push(...comments);
        unwraps.push(answering(changes, onMain && { ...sandboxConfig(), roles: ROLES, ...onMain }));
        prepare(world);
      },
      ...github,
    });
    const { name, by, reason } = actions[ISSUE] ?? {};
    return { result, actions, named: [name, by], reason, model };
  } finally {
    for (const unwrap of unwraps) unwrap();
  }
}
