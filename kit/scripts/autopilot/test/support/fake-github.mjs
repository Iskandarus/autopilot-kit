// A stand-in for git, gh, adb and the checks: answers the commands the autopilot runs from a small model of the issues, the pull requests and the board.
// With lsRemote = {stdout, status, timedOut}, git ls-remote answers that and its calls are kept in lsRemoteCalls; with realLsRemote only git ls-remote runs on the system, under the cut of its caller or, when realLsRemote is a number, under that many ms.
// With rowsReadRefusal the batched read of the roadmap rows' issues is refused with that text, and rowsReads counts the ones answered.
// With realGit, git runs on the system, for a test that builds real repositories in its temp folder; with trackedFiles, git worktree add writes them into the new worktree.
// head, trees and changed answer git rev-parse HEAD, <commit>^{tree} and diff --name-only origin/main...HEAD; branches names the branch of a folder; a check of leaving writes a file into its temp folder.
// git worktree list names the main folder, every folder git worktree add named that exists, and every folder under ../example-wt, where a test plants its worktrees.

import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { replaceRunner, systemRun } from '../../shell.mjs';
import { agentOptions as configuredAgents } from '../../parallel/agent.mjs';
import { STATUS } from '../../parallel/project.mjs';
import { LIMIT_OUT, fakeBoard } from './board/fake-board.mjs';
import { fakeRows, isRowsRead } from './board/fake-rows.mjs';
import { NORMAL } from './rate-limit.mjs';

const ok = (stdout = '') => ({ ok: true, status: 0, timedOut: false, stdout, stderr: '' });
const json = (value) => ok(JSON.stringify(value));
const refused = (line) => ({ ok: false, status: 1, timedOut: false, stdout: '', stderr: `refused by the test: ${line}` });
const outOfTime = () => ({ ok: false, status: null, timedOut: true, stdout: '', stderr: '' });

const MARKER = /\n\n<!-- autopilot [^>]* -->$/;
const ISSUE_ID_BASE = 900000;

const NO_CASES = '## Files / modules\n\n- `app/lib/`\n\n## Test cases\n\nNone (a fake issue)\n';

export const issueUrl = (number) => `https://github.com/owner/repo/issues/${number}`;
export const pullUrl = (number) => `https://github.com/owner/repo/pull/${number}`;

export function fakeGitHub({ journal = [], issues = {}, board = {}, pulls = {}, branch = 'main', dirty = false, failing = [], testFiles = {}, containsMain = true, blockers = {}, parents = {}, commentNodes = {}, mutationErrors = null, originMain = '5e1f00d0000000000000000000000000000000aa', worktrees = {}, agents = {}, agentField = true, testOnField = true, statusOptions = Object.values(STATUS), agentOptions = configuredAgents(), testOn = {}, realGit = false, rateLimit = NORMAL, itemListRefusal = null, itemReadRefusal = null, rowsReadRefusal = null, foreignCards = {}, trackedFiles = {}, adbDevices = 'emulator-5554\tdevice\n', lsRemote = null, realLsRemote = false, head = null, trees = {}, changed = [], branches = {}, leaving = [], itemOrder = [], drafts = [], cardRepositories = {} } = {}) {
  const model = {
    issues,
    board: new Map(Object.entries(board).map(([number, status]) => [Number(number), status])),
    pulls,
    branch,
    dirty,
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
    archived: new Set(),
    foreignCards,
    rateLimitAnswer: rateLimit,
    itemListRefusal,
    itemReadRefusal,
    rowsReadRefusal,
    rowsReads: 0,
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
    leaving: new Set(leaving),
    itemOrder,
    drafts,
    cardRepositories,
    commonDir: join(mkdtempSync(join(tmpdir(), 'autopilot-git-')), '.git'),
  };
  model.excludeFile = join(dirname(model.commonDir), 'common', 'info', 'exclude');

  const issue = (number) => {
    model.issues[number] ??= { state: 'OPEN', labels: [] };
    model.issues[number].body ??= NO_CASES;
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

  function git(args, cwd) {
    const line = args.join(' ');
    if (line === 'worktree list --porcelain') return worktreeList(cwd);
    if (line === 'status --short' && model.worktrees[cwd]) return ok(model.worktrees[cwd].status ?? '');
    if (line === 'diff --stat origin/main...HEAD' && model.worktrees[cwd]) return ok(model.worktrees[cwd].diff ?? '');
    if (line === 'branch --show-current') return ok((cwd && model.branches[resolve(cwd)]) ?? model.branch);
    if (line === 'status --porcelain') return ok(model.dirty === true ? ' M app/lib/main.dart' : model.dirty || '');
    if (line === 'rev-parse HEAD' && model.head) return ok(model.head);
    const tree = /^rev-parse (\S+)\^\{tree\}$/.exec(line);
    if (tree) return treeOf(tree[1] === 'HEAD' ? model.head : tree[1], line);
    if (line === 'diff --name-only origin/main...HEAD') return ok(model.changed.join('\n'));
    if (line === 'pull --ff-only') journal.push('git pull');
    if (args[0] === 'switch') {
      const created = args.indexOf('-c');
      model.branch = created === -1 ? args.at(-1) : args[created + 1];
      journal.push(`switched ${model.branch}`);
    }
    if (line === 'rev-parse --path-format=absolute --git-common-dir') return ok(model.commonDir);
    if (line === 'rev-parse --git-path info/exclude') return ok(model.excludeFile);
    if (line === 'rev-parse --short HEAD') return ok('abc1234');
    if (line === 'rev-parse origin/main') return ok(model.originMain);
    if (line === 'merge-base --is-ancestor origin/main HEAD') return model.containsMain ? ok('') : { ...refused(line), stderr: '' };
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

  function issueList() {
    const open = Object.entries(model.issues).filter(([, issue]) => issue.state === 'OPEN' && issue.title);
    return json(open.map(([number, issue]) => ({ number: Number(number), title: issue.title })));
  }

  function issueCommand([verb, number, ...rest], input) {
    if (verb === 'list') return issueList();
    const target = issue(Number(number));
    if (verb === 'view') {
      const fields = rest[1];
      if (fields === 'body') return json({ body: target.body });
      if (fields === 'url,title') return json({ url: issueUrl(number), title: target.title ?? `Task ${number}` });
      if (fields === 'state,labels') return json({ state: target.state, labels: target.labels.map((name) => ({ name })) });
      const comments = model.comments.filter((posted) => posted.issue === Number(number)).map(({ body }) => ({ body }));
      return json({ url: issueUrl(number), comments });
    }
    if (verb === 'comment') {
      model.comments.push({ issue: Number(number), body: input, text: input.replace(MARKER, '') });
      journal.push(`comment ${number}`);
      return ok('');
    }
    if (verb === 'edit') {
      const [flag, label] = rest;
      target.labels = flag === '--add-label' ? [...new Set([...target.labels, label])] : target.labels.filter((name) => name !== label);
      journal.push(`label ${number} ${flag === '--add-label' ? '+' : '-'}${label}`);
      return ok('');
    }
    return refused(`issue ${verb}`);
  }

  function prList(args) {
    const branch = args[args.indexOf('--head') + 1];
    const open = Object.entries(model.pulls).filter(([, pull]) => pull.branch === branch && (pull.state ?? 'OPEN') === 'OPEN');
    return json(open.slice(0, 1).map(([number]) => ({ number: Number(number), url: pullUrl(number) })));
  }

  function prCommand(args) {
    if (args[1] === 'list') return prList(args);
    const [, , number, , fields] = args;
    const pull = model.pulls[number];
    if (!pull) return refused(`pr view ${number}`);
    if (fields === 'headRefName,closingIssuesReferences') {
      return json({ headRefName: pull.branch, closingIssuesReferences: (pull.closes ?? []).map((closed) => ({ number: closed })) });
    }
    if (fields === 'number,state,headRefOid,closingIssuesReferences') {
      return json({ number: pull.number, state: pull.state ?? 'OPEN', headRefOid: pull.head ?? 'feed000', closingIssuesReferences: (pull.closes ?? []).map((closed) => ({ number: closed })) });
    }
    return json({ state: pull.state ?? 'OPEN', headRefName: pull.branch, headRefOid: pull.head ?? 'feed000', mergeable: pull.mergeable ?? 'MERGEABLE', files: (pull.files ?? ['docs/x.md']).map((path) => ({ path })), body: pull.body ?? '', url: pullUrl(number) });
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
    const issue = path.match(/issues\/(\d+)$/);
    if (issue && args.at(-1) === '.id') return ok(String(ISSUE_ID_BASE + Number(issue[1])));
    const found = path.match(/issues\/(\d+)\/dependencies\/blocked_by$/);
    if (!found) return refused(`api ${args.join(' ')}`);
    if (!post) return json((model.blockers[found[1]] ?? []).map(([number, state]) => ({ number, state })));
    const blocker = Number(args.at(-1).replace('issue_id=', '')) - ISSUE_ID_BASE;
    model.blockers[found[1]] = [...(model.blockers[found[1]] ?? []), [blocker, 'open']];
    journal.push(`dependency ${found[1]} blocked by ${blocker}`);
    return json({});
  }

  function gh(args, input) {
    if (args[0] === 'issue') return model.limitOut ? refused(LIMIT_OUT) : issueCommand(args.slice(1), input);
    if (args[0] === 'project') return fields.project(args.slice(1));
    if (args[0] === 'pr') return prCommand(args);
    if (args[0] === 'api' && args.includes('query=@-')) return fields.card(Number(args.at(-1).replace('number=', '')));
    if (args[0] === 'api' && args[1] === 'graphql' && !model.limitOut && isRowsRead(input)) return rowsRead(input);
    if (args[0] === 'api' && args[1] === 'graphql') return fields.graphql(input);
    if (args[0] === 'api') return apiCommand(args.slice(1), input);
    if (args[0] === 'repo' && args[1] === 'view') return json({ owner: { login: 'owner' }, name: 'repo' });
    if (args[0] === 'auth' || args[0] === 'label') return ok('');
    return refused(args.join(' '));
  }

  function lsRemoteAnswer(options) {
    model.lsRemoteCalls.push({ env: options.env, timeoutMs: options.timeoutMs });
    const { stdout = '', status = 0, timedOut = false } = model.lsRemote;
    return { ok: status === 0 && !timedOut, status: timedOut ? null : status, timedOut, stdout, stderr: '' };
  }

  replaceRunner((command, args, options = {}) => {
    const line = [command, ...args].join(' ');
    model.commands.push(line);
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
