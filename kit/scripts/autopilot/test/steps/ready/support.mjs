// The fixture of the reuse cases: issue 7012 begun in the worktree of ops/demo-gates, pull request 7205 changing app/lib/a.dart, commits and trees of the cases.

import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { logEvent } from '../../../run/events.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { connect } from '../../../service/api.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { fakeService } from '../../support/fake-service.mjs';

export const ISSUE = 7012;
export const PR = 7205;
export const BRANCH = 'ops/demo-gates';
export const T1 = '1'.repeat(40);
export const T2 = '2'.repeat(40);
export const T3 = '3'.repeat(40);
export const C1 = 'c1'.repeat(20);
export const C2 = 'c2'.repeat(20);
export const C3 = 'c3'.repeat(20);
export const C4 = 'c4'.repeat(20);
export const TREES = { [C1]: T1, [C2]: T2, [C3]: T3, [C4]: T1 };
export const SIX = ['check-repo-form', 'flutter pub get', 'dart format', 'flutter analyze', 'flutter test', 'node --test'];
export const NODE_COMMAND = 'node --test scripts/**/*.test.mjs';
export const SIX_COMMANDS = [
  'node scripts/check-repo-form.mjs',
  'flutter pub get',
  'dart format --output=none --set-exit-if-changed lib test integration_test',
  'flutter analyze',
  'flutter test',
  NODE_COMMAND,
];
const TOOLS = /^(flutter|dart|node)/;

/** Opens the fake world of a case and begins issue 7012 in its worktree; answers the world. */
export async function arrange({ head = C1, prHead = C1, begun = true, ...options } = {}) {
  const service = await fakeService({ rows: [{ issue: ISSUE, title: 'Gates', status: 'progress' }] });
  const context = { ...mainFolder(), service: connect({ url: service.url, token: service.token }) };
  const worktree = worktreeFolder(context.root, BRANCH);
  const github = fakeGitHub({
    issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Gates' } },
    board: { [ISSUE]: 'In progress' },
    pulls: { [PR]: { branch: BRANCH, head: prHead, files: ['app/lib/a.dart'] } },
    head,
    trees: { ...TREES },
    changed: ['app/lib/a.dart'],
    branches: { [resolve(worktree)]: BRANCH },
    ...options,
  });
  const journal = startJournal(context.root);
  if (begun) logEvent(context.root, 'begin', { issue: ISSUE, branch: BRANCH, worktree }, journal);
  const world = { service, context, worktree, github, journal };
  return {
    ...world,
    checks: (issue = ISSUE) => steps.checks(context, [String(issue)]),
    ready: (...flags) => steps.ready(context, [String(ISSUE), String(PR), ...(flags.length > 0 ? flags : ['Adds', 'gates.'])]),
    ran: () => github.commands.filter((line) => TOOLS.test(line)),
    forget: () => { github.commands.length = 0; },
    events: (name) => readEvents(eventsPathOf(journal)).events.filter((event) => event.event === name),
    recordFile: (issue = ISSUE) => join(github.commonDir, 'autopilot', 'checks', `${issue}.json`),
    begin: (issue, branch) => {
      const path = worktreeFolder(context.root, branch);
      github.branches[resolve(path)] = branch;
      logEvent(context.root, 'begin', { issue, branch, worktree: path }, journal);
      return path;
    },
  };
}

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
export const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value));
