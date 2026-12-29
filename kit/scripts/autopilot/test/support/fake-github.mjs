// A stand-in for git, gh, adb and the checks: answers the commands the autopilot runs from a small model of the issues, the pull requests and the board.
// With lsRemote = {stdout, status, timedOut}, git ls-remote answers that and its calls are kept in lsRemoteCalls; with realLsRemote only git ls-remote runs on the system, under the cut of its caller or, when realLsRemote is a number, under that many ms.
// The REST calls are answered by ./rest/dispatch.mjs, with restFailures as it says, and kept with their stdin in restCalls; the REST of Projects is in ./rest/routes/projects.mjs, which says what projectsOn, searchOmits and extraItems do.
// A recorded blocker is `[number, state, state_reason, repository]`, the reason null and the repository (owner/name, null for an entry that names none) this one when left out.
// With probe = {exit, stdout, stderr, timedOut} the probe gh api graphql -i answers that, a refusal without headers by default; the lookup of the git common dir is not kept in commands.
// With limitOut every GraphQL and gh project call is refused and REST answers; writesRefused refuses the writes of both, a PATCH of a project item with 403.
// The GraphQL read of the issues a pull request closes answers from its closes, each a number or {number, repository}; a gh issue or gh pr command is refused, as no step sends one.
// The GraphQL read of what closed an issue last answers its closer: a pull request number, 'commit' or null, by default the newest merged pull request that closes it (GitHub names the one whose merge last closed it, or none when closed by REST).
// With rowsReadRefusal the batched read of the roadmap rows' issues is refused with that text, and rowsReads counts the ones answered.
// With realGit, git runs on the system, for a test that builds real repositories in its temp folder; with trackedFiles, git worktree add writes them into the new worktree.
// head (DEFAULT_HEAD, the head of a pull request that names none, when null), trees and changed answer git rev-parse HEAD, <commit>^{tree} and the task diff name list; branches names the branch of a folder; a check of leaving writes a file into its temp folder.
// branchCommits maps a branch to its commits beyond origin/main (1 when unlisted), null for a branch gone everywhere, 'unreadable' for a refused count.
// mergeBase is the commit of main the head contains, originMain when null; the same changed answers the diff between two commits.
// status --porcelain -z answers dirty, or what dirtyIn holds for the folder, as records ending in NUL, and the diff of the edited ones names their paths.
// git worktree list names the main folder, every folder git worktree add named that exists, and every folder under ../example-wt, where a test plants its worktrees.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { replaceRunner, systemRun } from '../../shell.mjs';
import { config } from '../../config/active.mjs';
import { agentOptions as configuredAgents } from '../../parallel/agent.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { keptEnvironment } from './environment/kept.mjs';
import { fakeBoard } from './board/fake-board.mjs';
import { fakeRows, isRowsRead } from './board/fake-rows.mjs';
import { NORMAL } from './rate-limit.mjs';
import { blockerAnswer, DEFAULT_HEAD, ISSUE_ID_BASE, issueUrl, json, ok, planted, pullUrl } from './rest/answers.mjs';
import { fakeRest } from './rest/dispatch.mjs';

export { DEFAULT_HEAD, issueUrl, pullUrl };

const COMMON_DIR_LINE = 'git rev-parse --path-format=absolute --git-common-dir';
const refused = (line) => ({ ok: false, status: 1, timedOut: false, stdout: '', stderr: `refused by the test: ${line}` });
const branchCount = (commits, branch, line) => {
  const count = commits[branch] ?? 1;
  return count === 'unreadable' ? { ...refused(line), status: 128 } : ok(`${count}\n`);
};
const outOfTime = () => ({ ok: false, status: null, timedOut: true, stdout: '', stderr: '' });

const closingNode = (closed) => ({ number: closed.number ?? closed, repository: { nameWithOwner: closed.repository ?? config().repository } });

const isClosingRead = (input) => (input ?? '').includes('closingIssuesReferences');
const isCloserRead = (input) => (input ?? '').includes('CLOSED_EVENT');

const NO_CASES = '## Files / modules\n\n- `app/lib/`\n\n## Test cases\n\nNone (a fake issue)\n';

export const GIT_VARIABLES = ['GIT_TERMINAL_PROMPT', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY'];

export function fakeGitHub({ journal = [], issues = {}, board = {}, pulls = {}, branch = 'main', dirty = false, failing = [], testFiles = {}, containsMain = true, blockers = {}, parents = {}, commentNodes = {}, mutationErrors = null, originMain = '5e1f00d0000000000000000000000000000000aa', worktrees = {}, agents = {}, agentField = true, testOnField = true, statusOptions = Object.values(STATUS), agentOptions = configuredAgents(), testOn = {}, realGit = false, rateLimit = NORMAL, probe = { exit: 1, stdout: '' }, itemListRefusal = null, itemReadRefusal = null, rowsReadRefusal = null, restFailures = {}, foreignCards = {}, trackedFiles = {}, adbDevices = 'emulator-5554\tdevice\n', lsRemote = null, realLsRemote = false, head = null, trees = {}, changed = [], branches = {}, branchCommits = {}, leaving = [], itemOrder = [], drafts = [], cardRepositories = {} } = {}) {
  const model = {
    issues,
    board: new Map(Object.entries(board).map(([number, status]) => [Number(number), status])),
    pulls,
    branch,
    dirty,
    dirtyIn: {},
    failing: new Set(failing),
    timingOut: new Set(),
    comments: [],
    commands: [],
    ghRepositories: [],
    folders: [],
    testFiles,
    containsMain,
    originMain,
    blockers,
    parents,
    commentNodes,
    mutationErrors,
    worktrees,
    agents: new Map(Object.entries(agents).map(([number, name]) => [Number(number), name])),
    agentField,
    agentFieldReads: 0,
    testOnField,
    testOn: new Map(Object.entries(testOn).map(([number, name]) => [Number(number), name])),
    options: { status: [...statusOptions], agent: [...agentOptions], testOn: ['Desktop', 'Mobile', 'Both'] },
    generation: { status: 0, agent: 0, testOn: 0 },
    rewrites: [],
    created: [],
    descriptions: { status: {}, agent: {}, testOn: {} },
    refuseRestoresFrom: null,
    restoresSeen: 0,
    limitOut: false,
    itemLists: 0,
    cardReads: 0,
    graphqlCardReads: 0,
    projectsOn: 'users',
    searchOmits: new Set(),
    extraItems: [],
    archived: new Set(),
    unarchiveRefusal: null,
    foreignCards,
    rateLimitAnswer: rateLimit,
    probe,
    itemListRefusal,
    itemReadRefusal,
    rowsReadRefusal,
    rowsReads: 0,
    restFailures,
    restCalls: [],
    restRefusal: null,
    rateLimit: { remaining: 5000, resetAt: '2026-11-05T12:00:00Z' },
    writeLog: [],
    lagging: { status: null, agent: null, testOn: null },
    clearingLagsReads: 0,
    rewriteKeepsAll: false,
    cutAfterRewrite: false,
    writesLost: false,
    readWithout: null,
    readShowsNoCards: false,
    readShowsNoValues: false,
    batchRefusedOver: Infinity,
    batchTimesOutOver: Infinity,
    realGit,
    lsRemote,
    lsRemoteCalls: [],
    head,
    trees,
    changed,
    branches,
    branchCommits,
    mergeBase: null,
    leaving: new Set(leaving),
    itemOrder,
    drafts,
    cardRepositories,
    commonDir: join(mkdtempSync(join(tmpdir(), 'autopilot-git-')), '.git'),
  };
  model.excludeFile = join(dirname(model.commonDir), 'common', 'info', 'exclude');

  const issue = (number) => {
    model.issues[number] ??= { state: 'OPEN', labels: [] };
    if (!('body' in model.issues[number])) model.issues[number].body = NO_CASES;
    return model.issues[number];
  };

  function grep(args) {
    const needles = args.flatMap((arg, index) => (args[index - 1] === '-e' ? [arg.toLowerCase()] : []));
    const lines = Object.entries(model.testFiles).flatMap(([path, text]) => text.split('\n')
      .map((line) => (needles.some((needle) => line.toLowerCase().includes(needle)) ? `HEAD:${path}:${line}` : null))
      .filter(Boolean));
    return lines.length > 0 ? ok(lines.join('\n')) : { ...ok(''), ok: false, status: 1 };
  }

  function checkOut(path) {
    for (const [file, text] of Object.entries(trackedFiles)) {
      mkdirSync(dirname(join(path, file)), { recursive: true });
      writeFileSync(join(path, file), text);
    }
  }

  const added = [];

  function worktreeList(root) {
    const planted = join(root, '..', 'example-wt');
    const folders = existsSync(planted) ? readdirSync(planted, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(planted, entry.name)) : [];
    const paths = [...new Set([root, ...added.filter((path) => existsSync(path)), ...folders].map((path) => resolve(path)))];
    return ok(paths.map((path) => `worktree ${path}\n`).join('\n'));
  }

  const treeOf = (commit, line) => (model.trees[commit] ? ok(model.trees[commit]) : { ...refused(line), status: 128 });

  function dirtOf(cwd) {
    const dirt = (cwd && model.dirtyIn[resolve(cwd)]) ?? model.dirty;
    const raw = dirt === true ? ' M app/lib/main.dart' : dirt || '';
    const records = raw.includes('\0') ? raw : raw.split('\n').filter(Boolean).map((record) => `${record}\0`).join('');
    const edited = records.split('\0').filter((record) => record.startsWith(' M ')).map((record) => `${record.slice(3)}\0`).join('');
    return { raw, dirtyRecords: () => records, editedPaths: () => edited };
  }

  function git(args, cwd) {
    const line = args.join(' ');
    const { raw, dirtyRecords, editedPaths } = dirtOf(cwd);
    if (line === 'status --porcelain --untracked-files=normal' && cwd && resolve(cwd) in model.dirtyIn) return ok(raw);
    if (line === 'worktree list --porcelain') return worktreeList(cwd);
    if (line === 'status --short --untracked-files=normal' && model.worktrees[cwd]) return ok(model.worktrees[cwd].status ?? '');
    if (line === 'diff --stat refs/remotes/origin/main...HEAD' && model.worktrees[cwd]) return ok(model.worktrees[cwd].diff ?? '');
    if (line === 'branch --show-current') return ok((cwd && model.branches[resolve(cwd)]) ?? model.branch);
    if (line === 'status --porcelain -z --no-renames --untracked-files=normal') return ok(dirtyRecords());
    if (line === '-c diff.autoRefreshIndex=true -c diff.relative=false diff --name-only -z') return ok(editedPaths());
    if (line === 'status --porcelain --untracked-files=normal') return ok(model.dirty === true ? ' M app/lib/main.dart' : model.dirty || '');
    const verified = /^rev-parse --verify --quiet refs\/(?:heads|remotes\/origin)\/(\S+)$/.exec(line);
    if (verified && model.branchCommits[verified[1]] === null) return { ...refused(line), stderr: '' };
    const counted = /^rev-list --count refs\/remotes\/origin\/main\.\.refs\/(?:heads|remotes\/origin)\/(\S+)$/.exec(line);
    if (counted) return branchCount(model.branchCommits, counted[1], line);
    if (line === 'rev-parse HEAD') return ok(model.head ?? DEFAULT_HEAD);
    const tree = /^rev-parse (\S+)\^\{tree\}$/.exec(line);
    if (tree) return treeOf(tree[1] === 'HEAD' ? model.head : tree[1], line);
    if (line === 'diff --name-only -z --no-color --no-ext-diff --no-textconv --no-renames --no-relative --ignore-submodules=none -O/dev/null refs/remotes/origin/main...HEAD') return ok(model.changed.map((path) => `${path}\0`).join(''));
    if (line === 'pull --ff-only') journal.push('git pull');
    if (args[0] === 'switch') {
      const created = args.indexOf('-c');
      model.branch = created === -1 ? args.at(-1) : args[created + 1];
      journal.push(`switched ${model.branch}`);
    }
    if (line === 'rev-parse --path-format=absolute --git-common-dir') return ok(model.commonDir);
    if (line === 'rev-parse --git-path info/exclude') return ok(model.excludeFile);
    if (line === 'rev-parse --short HEAD') return ok('abc1234');
    if (line === 'rev-parse refs/remotes/origin/main') return ok(model.originMain);
    if (line === 'merge-base --is-ancestor refs/remotes/origin/main HEAD') return model.containsMain ? ok('') : { ...refused(line), stderr: '' };
    if (line === 'merge-base refs/remotes/origin/main HEAD') return ok(model.mergeBase ?? model.originMain);
    if (line.startsWith('diff-tree -r --name-only --no-renames -z ')) return ok(model.changed.map((path) => `${path}\0`).join(''));
    if (args[0] === 'grep') return grep(args);
    if (line.startsWith('worktree add')) {
      added.push(args.find((arg) => isAbsolute(arg)));
      checkOut(added.at(-1));
    }
    if (line.startsWith('worktree remove')) journal.push(`worktree removed ${basename(args.at(-1))}`);
    if (args[0] === 'branch' && args[1] === '-D') journal.push(`branch deleted ${args[2]}`);
    return ok('');
  }

  const fields = fakeBoard(model, journal);
  const rowsRead = fakeRows(model, issue);
  const rest = fakeRest({ model, journal, issue, board: fields });

  function closingRead(input) {
    const pull = model.pulls[JSON.parse(input).variables.number];
    const found = pull ? { headRefName: pull.branch, closingIssuesReferences: { nodes: (pull.closes ?? []).map(closingNode) } } : null;
    return json({ data: { repository: { pullRequest: found } } });
  }

  const mergedCloser = (number) => Object.keys(model.pulls).map(Number).filter((pr) => model.pulls[pr].state === 'MERGED' && (model.pulls[pr].closes ?? []).includes(number)).sort((a, b) => b - a)[0] ?? null;

  const closerNode = (closer) => (closer === 'commit' ? { __typename: 'Commit' } : closer ? { __typename: 'PullRequest', number: closer } : null);

  function closerRead(input) {
    const number = JSON.parse(input).variables.number;
    const found = model.issues[number];
    if (!found) return json({ data: { repository: { issue: null } } });
    const closer = 'closer' in found ? found.closer : mergedCloser(number);
    return json({ data: { repository: { issue: { timelineItems: { nodes: found.state === 'CLOSED' ? [{ closer: closerNode(closer) }] : [] } } } } });
  }

  function createPull(input) {
    const { title, head, base, body } = JSON.parse(input);
    const number = Math.max(100, ...Object.keys(model.pulls).map(Number)) + 1;
    model.pulls[number] = { branch: head, base, title, body };
    journal.push(`pull created ${number} ${head}`);
    return json({ number, html_url: pullUrl(number) });
  }

  function rateLimitRoute() {
    const answer = model.rateLimitAnswer;
    if (answer?.exit) return { ...refused(''), stderr: answer.stderr ?? '' };
    return typeof answer === 'string' ? ok(answer) : json(answer);
  }

  function apiCommand(args, input) {
    if (args.join(' ') === 'rate_limit') return rateLimitRoute();
    const post = args[0] === '--method' && args[1] === 'POST';
    const path = post ? args[2] : args[0];
    if (post && path === 'repos/{owner}/{repo}/pulls') return createPull(input);
    const found = path.match(/issues\/(\d+)\/dependencies\/blocked_by$/);
    if (!found) return refused(`api ${args.join(' ')}`);
    if (!post) {
      const line = ['gh', 'api', ...args].join(' ');
      model.restCalls.push({ line, input });
      const failure = model.restFailures[line]?.shift();
      if (failure) return planted(failure);
      return json((model.blockers[found[1]] ?? []).map(blockerAnswer));
    }
    const blocker = Number(args.at(-1).replace('issue_id=', '')) - ISSUE_ID_BASE;
    model.blockers[found[1]] = [...(model.blockers[found[1]] ?? []), [blocker, 'open']];
    journal.push(`dependency ${found[1]} blocked by ${blocker}`);
    return json({});
  }

  function probeRoute() {
    const { exit = 0, stdout = '', stderr = '', timedOut = false } = model.probe;
    return { ok: exit === 0 && !timedOut, status: timedOut ? null : exit, timedOut, stdout, stderr };
  }

  function gh(args, input) {
    if (args[0] === 'project') return fields.project(args.slice(1));
    if (args[0] === 'api' && args.includes('query=@-')) return fields.card(Number(args.at(-1).replace('number=', '')));
    if (args[0] === 'api' && args[1] === 'graphql' && args.includes('-i')) return probeRoute();
    if (args[0] === 'api' && args[1] === 'graphql' && !model.limitOut && isClosingRead(input)) return closingRead(input);
    if (args[0] === 'api' && args[1] === 'graphql' && !model.limitOut && isCloserRead(input)) return closerRead(input);
    if (args[0] === 'api' && args[1] === 'graphql' && !model.limitOut && isRowsRead(input)) return rowsRead(input);
    if (args[0] === 'api' && args[1] === 'graphql') return fields.graphql(input);
    if (args[0] === 'api') return rest(args, input) ?? apiCommand(args.slice(1), input);
    if (args[0] === 'repo' && args[1] === 'view') return json({ owner: { login: 'owner' }, name: 'repo' });
    if (args[0] === 'auth') return ok('');
    return refused(args.join(' '));
  }

  function lsRemoteAnswer(options) {
    model.lsRemoteCalls.push({ env: keptEnvironment(options.env, GIT_VARIABLES), timeoutMs: options.timeoutMs });
    const { stdout = '', status = 0, timedOut = false } = model.lsRemote;
    return { ok: status === 0 && !timedOut, status: timedOut ? null : status, timedOut, stdout, stderr: '' };
  }

  replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    if (line !== COMMON_DIR_LINE) model.commands.push(line);
    model.folders.push({ line, cwd: options.cwd });
    if ([...model.failing].some((prefix) => line.startsWith(prefix))) return refused(line);
    if ([...model.timingOut].some((prefix) => line.startsWith(prefix))) return outOfTime();
    if (options.env?.TEMP && [...model.leaving].some((prefix) => line.startsWith(prefix))) writeFileSync(join(options.env.TEMP, 'leak-abc'), '');
    if (line.startsWith('git ls-remote') && realLsRemote) return systemRun(command, args, realLsRemote === true ? options : { ...options, timeoutMs: realLsRemote });
    if (line.startsWith('git ls-remote') && model.lsRemote) return lsRemoteAnswer(options);
    if (command === 'git') return model.realGit ? systemRun(command, args, options) : git(args, options.cwd);
    if (command === 'gh') model.ghRepositories.push(options.env?.GH_REPO);
    if (command === 'gh') return gh(args, options.input);
    if (command === 'adb') return ok(`List of devices attached\n${adbDevices}`);
    return ok('');
  });
  return model;
}
