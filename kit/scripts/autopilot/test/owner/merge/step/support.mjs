// A pull request of an agreed plan for the merge by the session: a main folder whose origin/main B holds the configuration with autoMerge, its bare origin, the worktree of core/x-one with +8 -4 in kit/docs/x.md at H, issue 501 of plan 500 agreed in the chat, pull request 412 at H with a pass verdict on its patch, the fake GitHub and the fake service.

import { TEMP } from '../../../support/sandbox.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { useConfig } from '../../../../config/active.mjs';
import { validConfig } from '../../../../config/load.mjs';
import { readEvents } from '../../../../analyze/read/journal.mjs';
import { logEvent } from '../../../../run/events.mjs';
import { eventsPathOf, startJournal } from '../../../../run/journal.mjs';
import { text } from '../../../../service/texts.mjs';
import { replaceRunner, wrapRunner } from '../../../../shell.mjs';
import { steps } from '../../../../skill.mjs';
import { fakeClock } from '../../../support/clock/fake-clock.mjs';
import { fakeGitHub, pullUrl } from '../../../support/fake-github.mjs';
import { fakeService } from '../../../support/fake-service.mjs';
import { sandboxConfig } from '../../../config/support.mjs';
import { D1, D2, PARENT, clientFor, parentBody, taskBody } from '../../plan/support.mjs';
import { agreeInChat } from '../../plan/chat/support.mjs';

export const ISSUE = 501;
export const PR = 412;
export const BRANCH = 'core/x-one';
export const TITLE = 'Add the first part of X';
export const ON = { enabled: true, maxChangedLines: 60 };
export const URL_412 = pullUrl(PR);
const AGREED_AT = Date.parse('2026-12-21T09:30:00Z');
export const DOC = 'kit/docs/x.md';
export const CASES = 'kit/scripts/x.test.mjs';

export const gitIn = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

const testersOf = (groups) => ({
  agents: Object.fromEntries(groups.map((group) => [`qa-${group}`, `Checks on ${group}`])),
  testers: Object.fromEntries(groups.map((group) => [group, { agent: `qa-${group}`, description: `Checks on ${group}` }])),
});

const raw = ({ ux, testers = [], config = {} } = {}) => ({
  ...sandboxConfig(),
  ...(testers.length > 0 ? testersOf(testers) : {}),
  ...(ux ? { ux } : {}),
  roles: { core: { folders: ['kit/'], description: 'Works in kit/' }, docs: { folders: ['docs/'], description: 'Works on the docs' } },
  checks: { priority: 'normal', form: { name: 'check-repo-form', run: ['node', 'scripts/check-repo-form.mjs'] }, areas: [{ folder: 'app', paths: ['app/'], checks: [{ run: ['flutter', 'test'] }] }] },
  testCases: { folders: ['kit/scripts/'] },
  worktrees: { folder: '../example-wt' },
  ...config,
});

const docLines = (count, word) => Array.from({ length: count }, (_, at) => `${word} ${at + 1}`);

/** kit/docs/x.md on the branch: its first 4 lines rewritten and `appended` lines added, so +(4 + appended) -4. */
export const docChange = (appended = 4) => [...docLines(4, 'new'), ...docLines(20, 'line').slice(4), ...docLines(appended, 'more')].join('\n');

function write(folder, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    if (text === null) gitIn(folder, 'rm', '-q', path);
    else writeFileSync(join(folder, path), `${text}\n`);
  }
}

export function commitAll(folder, files, message) {
  write(folder, files);
  gitIn(folder, 'add', '-A');
  gitIn(folder, 'commit', '-q', '-m', message);
  return gitIn(folder, 'rev-parse', 'HEAD');
}

function repositories({ autoMerge, branch, files, mainFiles, settings }) {
  const base = mkdtempSync(join(TEMP, 'merge-'));
  const root = join(base, 'main');
  const origin = join(base, 'origin.git');
  const hooks = join(base, 'no-hooks');
  mkdirSync(root);
  mkdirSync(hooks);
  gitIn(base, 'init', '-q', '--bare', origin);
  gitIn(origin, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  gitIn(root, 'init', '-q');
  gitIn(root, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false'], ['core.hooksPath', hooks]]) gitIn(root, 'config', key, value);
  appendFileSync(join(root, '.git', 'info', 'exclude'), '.autopilot/\n');
  const onMain = { 'autopilot.config.json': JSON.stringify({ ...raw(settings), ...(autoMerge === null ? {} : { autoMerge }) }, null, 2), [DOC]: docLines(20, 'line').join('\n'), [CASES]: "test('TC-x-one-02 keeps x', () => {});", 'CLAUDE.md': '# Rules', 'docs/x.md': '# X', ...mainFiles };
  const main = commitAll(root, onMain, 'Start');
  gitIn(root, 'remote', 'add', 'origin', origin);
  gitIn(root, 'push', '-q', '-u', 'origin', 'main');
  const worktree = join(base, 'example-wt', branch.replace(/\//g, '-'));
  gitIn(root, 'worktree', 'add', '-q', '--no-track', '-b', branch, worktree, 'origin/main');
  const head = commitAll(worktree, files, 'Change x');
  gitIn(worktree, 'push', '-q', '-u', 'origin', branch);
  return { base, root, origin, worktree, main, head };
}

/** Asserts that ready posts the card at the head with the line of `key` ending its summary and answers `code` and its reason, that merge refuses with both, and that no merge was asked of GitHub. */
export async function assertCardAndRefusal(world, { code, key, values = {} }) {
  const answer = await world.ready();
  assert.equal(answer.ok, true, answer.reason);
  assert.equal(answer.sessionMerge?.code, code, JSON.stringify(answer));
  assert.deepEqual(world.cards().map(({ head, summary }) => ({ head, summary })), [{ head: world.head, summary: `Adds x.\n${text(key, values)}` }]);

  assert.deepEqual(await world.merge(), { ok: false, code, reason: answer.sessionMerge.reason });
  assert.deepEqual(world.puts(), []);
  return answer.sessionMerge.reason;
}

const isMergePut = (command, args) => command === 'gh' && args.includes('PUT') && args.some((arg) => arg.endsWith('/merge'));

/** Lets GitHub merge on the PUT but loses its answer, as a dropped connection does; answers the unwrap. */
const losingMergeAnswer = () => wrapRunner((next, command, args, options) => {
  const result = next(command, args, options);
  return isMergePut(command, args) ? { ok: false, status: 1, timedOut: false, stdout: '', stderr: 'read: connection reset by peer' } : result;
});

/** Squashes `head` into main of the origin as GitHub does, keeping it as the head of pull request `pr`; answers the squashed commit. */
function squashOnOrigin(worktree, head, pr) {
  gitIn(worktree, 'push', '-q', 'origin', `${head}:refs/pull/${pr}/head`);
  gitIn(worktree, 'fetch', '-q', 'origin');
  const squashed = gitIn(worktree, 'commit-tree', `${head}^{tree}`, '-p', 'refs/remotes/origin/main', '-m', `${TITLE} (#${pr})`);
  gitIn(worktree, 'push', '-q', 'origin', `${squashed}:refs/heads/main`);
  return squashed;
}

/** The world of a merge by the session, as 01 gives it unless an option changes it, with its steps, its calls and what reached GitHub, the bot and the run; `autoMerge` null leaves the section out, `testers` names tester groups, `config` sets sections of the configuration, `mainFiles` adds files to main, `pr` is the pull request, 412 by default, and `takesFiles` lets the service take files. */
export async function mergeWorld({ autoMerge = ON, branch = BRANCH, files = { [DOC]: docChange() }, parents = { [ISSUE]: PARENT, 502: PARENT }, bodies = {}, agreed = true, reviewed = true, pull = {}, ux = null, testers = [], config = {}, mainFiles = {}, pr = PR, takesFiles = false } = {}) {
  const settings = { ux, testers, config };
  const previous = useConfig(validConfig(raw(settings)));
  const repos = repositories({ autoMerge, branch, files, mainFiles, settings });
  const service = await fakeService({ rows: [{ issue: ISSUE, title: 'X one', status: 'progress' }] });
  const github = fakeGitHub({
    realGit: true,
    issues: {
      [PARENT]: { state: 'OPEN', labels: [], title: 'Feature X', body: parentBody() },
      [ISSUE]: { state: 'OPEN', labels: [], title: 'X one', body: taskBody({ role: 'core', slug: 'x-one', doneWhen: D1 }) },
      502: { state: 'OPEN', labels: [], title: 'X docs', body: taskBody({ role: 'docs', slug: 'x-docs', doneWhen: D2 }) },
      ...Object.fromEntries(Object.entries(bodies).map(([number, body]) => [number, { state: 'OPEN', labels: [], title: `Issue ${number}`, body }])),
    },
    parents,
    board: { [ISSUE]: 'In progress' },
    pulls: { [pr]: { branch, head: repos.head, files: Object.keys(files), title: TITLE, closes: [ISSUE], ...pull } },
  });
  const context = { root: repos.root, stateDir: join(repos.root, '.autopilot'), service: clientFor(service.client(), takesFiles), clock: fakeClock(), now: () => AGREED_AT };
  const journal = startJournal(repos.root);
  logEvent(repos.root, 'begin', { issue: ISSUE, branch, worktree: repos.worktree }, journal);
  const call = (step, ...args) => steps[step](context, args.map(String));
  const unwraps = [];
  if (agreed) await agreeInChat((...args) => call('plan', ...args));
  if (reviewed) await call('verdict', pr, 'pass', repos.head);
  return {
    ...repos,
    github,
    service,
    context,
    call,
    ready: () => call('ready', ISSUE, pr, 'Adds', 'x.'),
    merge: () => call('merge', ISSUE, pr),
    next: () => steps.next({ root: repos.root, stateDir: context.stateDir, service: context.service }),
    puts: () => github.restCalls.filter(({ line }) => line.includes('--method PUT')).map(({ line, input }) => ({ line, body: JSON.parse(input) })),
    cards: () => service.state.cards,
    cardPosts: () => service.state.requests.filter((request) => request === 'POST /api/cards'),
    notices: () => service.state.notices.map((notice) => notice.text),
    events: (name) => readEvents(eventsPathOf(journal)).events.filter((event) => event.event === name),
    squashOnMerge() {
      github.mergeCommit = () => squashOnOrigin(repos.worktree, github.pulls[pr].head, pr);
      gitIn(repos.root, 'branch', '-q', '--set-upstream-to=origin/main', 'main');
    },
    loseMergeAnswer() {
      unwraps.push(losingMergeAnswer());
    },
    pushOneMore(name = 'kit/docs/y.md') {
      const commit = commitAll(repos.worktree, { [name]: 'y' }, 'Add y');
      gitIn(repos.worktree, 'push', '-q', 'origin', branch);
      github.pulls[pr].head = commit;
      return commit;
    },
    async close() {
      for (const unwrap of unwraps) unwrap();
      replaceRunner(null);
      useConfig(previous);
      await service.close();
    },
  };
}
