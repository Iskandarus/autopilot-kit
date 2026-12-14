// The fixture of the gate-as-baseline cases: two areas, `app` (`flutter test`) and `tools` (`node --test`), the gate of issue 12 and pull request 40 on a head with the tree T1, and origin/main at B until `merge` moves it to M.

import { mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { resolve } from 'node:path';
import { useConfig } from '../../../config/active.mjs';
import { validConfig } from '../../../config/load.mjs';
import { logEvent } from '../../../run/events.mjs';
import { startJournal } from '../../../run/journal.mjs';
import { openState, updateState } from '../../../service/state.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { steps } from '../../../skill.mjs';
import { sandboxConfig } from '../../config/support.mjs';
import { REMOTE, restoreRunner } from '../../checks/remote/support.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { withService } from '../../support/fake-service.mjs';
import { stateClock } from '../../service/state/support.mjs';
import { testQueue } from '../ready/support.mjs';
import { chainAws } from '../remote-gates/support.mjs';

export const ISSUE = 12;
export const PR = 40;
export const T0 = '0a'.repeat(20);
export const T1 = '1a'.repeat(20);
export const T2 = '2a'.repeat(20);
export const HEAD = 'c1'.repeat(20);
export const B = 'b0'.repeat(20);
export const M = 'd1'.repeat(20);
export const BOTH = ['app/lib/a.dart', 'tools/a.mjs'];
export const CHECKS = ['node scripts/check-repo-form.mjs', 'flutter test', 'node --test', 'node scripts/links.mjs'];
export const COVERED_BY = { gate: 'ready', issue: ISSUE, pr: PR, head: HEAD };
const CHECK_LINE = /^(flutter|node|aws ecs run-task)/;

const branchOf = (issue) => `backend/gates-${issue}`;

export const rawConfig = () => {
  const raw = { ...sandboxConfig(), worktrees: { folder: '../example-wt' } };
  raw.checks.always = [{ name: 'links', run: ['node', 'scripts/links.mjs'] }];
  raw.checks.areas = [
    { folder: 'app', paths: ['app/'], checks: [{ run: ['flutter', 'test'] }] },
    { folder: 'tools', paths: ['tools/'], checks: [{ run: ['node', '--test'] }] },
  ];
  return raw;
};

export const entryOf = (fields = {}) => ({ configHash: 'a', issue: ISSUE, pr: PR, head: HEAD, checks: [{ name: 'links', command: 'node scripts/links.mjs' }], ...fields });

/** Calls `act` as the command whose line is `expected` starts. */
export function during(expected, act) {
  const inner = replaceRunner((command, args, options) => {
    if ([command, ...args].join(' ') === expected) act();
    return inner(command, args, options);
  });
}

/** Opens the world of a case under `rawConfig()` changed by `change`, with the heavy checks in the fake cloud on `script` when `remote`, by the section `change` gave or the complete one. */
export async function arrange(options = {}) {
  const raw = rawConfig();
  const { change = () => {}, remote = false } = options;
  change(raw);
  if (remote) raw.remote ??= { ...REMOTE };
  const previous = useConfig(validConfig(raw));
  try {
    return await withService({ rows: [{ issue: ISSUE, title: 'Gates', status: 'progress' }] }, (service) => {
      const context = { ...mainFolder(), service: service.client(), queue: testQueue().queue, stateLock: stateClock() };
      const github = fakeGitHub({ originMain: B, head: HEAD, trees: { [B]: T0, [M]: T1 } });
      const fake = remote ? chainAws(github, context, { script: options.script }) : null;
      const journal = startJournal(context.root);
      const ran = () => github.commands.filter((line) => CHECK_LINE.test(line));

      function begin({ issue = ISSUE, pr = PR, head = HEAD, tree = T1, files = BOTH } = {}) {
        const worktree = worktreeFolder(context.root, branchOf(issue));
        github.issues[issue] ??= { state: 'OPEN', labels: [], title: 'Gates' };
        github.board.set(issue, 'In progress');
        github.pulls[pr] = { branch: branchOf(issue), head, files };
        github.branches[resolve(worktree)] = branchOf(issue);
        github.trees[head] = tree;
        Object.assign(github, { head, changed: files });
        logEvent(context.root, 'begin', { issue, branch: branchOf(issue), worktree }, journal);
        return worktree;
      }

      return {
        service,
        context,
        github,
        fake,
        ran,
        begin,
        worktree: begin(),
        ready: (issue = ISSUE, pr = PR) => steps.ready(context, [String(issue), String(pr), 'Adds', 'gates.']),
        solo: () => steps.ready(context, [String(ISSUE), String(PR), '--solo']),
        checks: () => steps.checks(context, [String(ISSUE)]),
        baseline: () => steps.baseline(context),
        state: () => openState(context.stateDir).data,
        setState: (fields) => updateState(context.stateDir, (data) => Object.assign(data, fields), context.stateLock),
        merge(tree = T1) {
          github.originMain = M;
          github.trees[M] = tree;
          github.commands.length = 0;
        },
        async start() {
          const { baselineNeeded, sha, coveredBy, pulled } = await steps.start(context);
          return { baselineNeeded, sha, ...(coveredBy === undefined ? {} : { coveredBy }), ...(pulled === undefined ? {} : { pulled }) };
        },
        close() {
          restoreRunner();
          useConfig(previous);
          return service.close();
        },
      };
    });
  } catch (error) {
    restoreRunner();
    useConfig(previous);
    throw error;
  }
}
