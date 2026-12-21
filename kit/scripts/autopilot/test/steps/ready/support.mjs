// The fixture of the ready cases: issue 7012 begun in the worktree of ops/demo-gates, pull request 7205 changing app/lib/a.dart, commits and trees of the cases, and the processor queue ready takes its places in.

import { TEMP, mainFolder, worktreeFolder } from '../../support/sandbox.mjs';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { validConfig } from '../../../config/load.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { replaceRunner } from '../../../shell.mjs';
import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { historyLines as allLines } from '../../resources/history/lines.mjs';
import { OWN_ROOT } from '../../config/support.mjs';
import { readEvents } from '../../../analyze/read/journal.mjs';
import { logEvent } from '../../../run/events.mjs';
import { eventsPathOf, startJournal } from '../../../run/journal.mjs';
import { steps } from '../../../skill.mjs';
import { fakeGitHub } from '../../support/fake-github.mjs';
import { withService } from '../../support/fake-service.mjs';

export const ISSUE = 7012;
export const PR = 7205;
export const BRANCH = 'ops/demo-gates';
export const TITLE_READ = `gh api repos/{owner}/{repo}/issues/${ISSUE}`;

/** What ready answers for pull request 7205 at `head`, which is not a 40-character lowercase commit. */
export const notCommitRefusal = (head) => `GitHub shows ${head} as the head of pull request #${PR}, which is not a 40-character lowercase commit, so no check ran and nothing went to the owner: the card names the head the owner merges. Tell the owner.`;

/** Lets the first issue read (the body gate) through and refuses the second, the one that gives the card its URL and title. */
export const refuseTitleRead = (github) => {
  github.restFailures[TITLE_READ] = [null, `refused by the test: ${TITLE_READ}`];
};

export const liftTitleRefusal = (github) => {
  delete github.restFailures[TITLE_READ];
};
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
export async function arrange(options = {}) {
  return withService({ rows: [{ issue: ISSUE, title: 'Gates', status: 'progress' }] }, (service) => {
    const { head = C1, prHead = C1, begun = true, ...rest } = options;
    const context = { ...mainFolder(), service: service.client() };
    const worktree = worktreeFolder(context.root, BRANCH);
    const github = fakeGitHub({
      issues: { [ISSUE]: { state: 'OPEN', labels: [], title: 'Gates' } },
      board: { [ISSUE]: 'In progress' },
      pulls: { [PR]: { branch: BRANCH, head: prHead, files: ['app/lib/a.dart'] } },
      head,
      trees: { ...TREES },
      changed: ['app/lib/a.dart'],
      branches: { [resolve(worktree)]: BRANCH },
      ...rest,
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
  });
}

export const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
export const writeJson = (path, value) => writeFileSync(path, JSON.stringify(value));

const onProcessor = ({ resource }) => resource === 'cpu';

/** The history of the places on the processor: a cloud run takes one of its own. */
export const historyLines = (dir) => allLines(dir).filter(onProcessor);
export const HOLDER = 'lead-test';
export const MINUTE = 60 * 1000;

/** The places on the processor. */
export const readState = (dir) => (existsSync(join(dir, 'resources-in-use.json')) ? JSON.parse(readFileSync(join(dir, 'resources-in-use.json'), 'utf8')) : []).filter(onProcessor);
export const ownLines = (dir) => historyLines(dir).filter((line) => line.holder === HOLDER);
export const ownEntries = (dir) => readState(dir).filter((entry) => entry.holder === HOLDER);
export const span = (line) => Date.parse(line.until) - Date.parse(line.since);

/** A queue in a temp folder on a fake clock, `stepped` when time should move only by `clock.advance`. */
export function testQueue(clockOptions) {
  const clock = fakeClock(clockOptions);
  const dir = mkdtempSync(join(TEMP, 'queue-'));
  return { dir, clock, queue: openQueue({ dir, now: clock.now, sleep: clock.sleep, wait: clock.wait, alive: () => true, watch: null }) };
}

/** The kit's own configuration with `change` applied to its raw form. */
export function configWith(change) {
  const raw = JSON.parse(readFileSync(join(OWN_ROOT, 'autopilot.config.json'), 'utf8'));
  change(raw);
  return validConfig(raw);
}

export async function untilTrue(condition, what, limit = 2000) {
  for (let index = 0; index < limit; index += 1) {
    if (condition()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error(`${what} did not happen within ${limit} turns of the event loop`);
}

const turns = async (count = 2) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => setImmediate(resolve));
};

/** Makes each check whose line starts with a key of `steps` call `at[0]`, move the stepped `clock` one minute at a time for `minutes` calling `at[<minute>]`, then throw `throws` or answer as the fake does; answers their calls with the `timeoutMs` each got. */
export function timeChecks(clock, steps) {
  const calls = [];
  let inner = null;
  const timed = async (step, command, args, options) => {
    await step.at?.[0]?.();
    for (let minute = 1; minute <= (step.minutes ?? 0); minute += 1) {
      clock.advance(MINUTE);
      await turns();
      await step.at?.[minute]?.();
    }
    if (step.throws) throw step.throws;
    return inner(command, args, options);
  };
  inner = replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    const prefix = Object.keys(steps).find((key) => line.startsWith(key));
    if (!prefix) return inner(command, args, options);
    calls.push({ line, timeoutMs: options.timeoutMs });
    return timed(steps[prefix], command, args, options);
  });
  return calls;
}

/** Seeds the run history of the world's repository with `runs`, keyed `<name> :: <command line>`. */
export function seedHistory(github, runs) {
  const file = join(github.commonDir, 'autopilot', 'heavy', 'history.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(runs));
}
