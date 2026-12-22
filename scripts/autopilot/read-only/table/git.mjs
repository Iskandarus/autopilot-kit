// git: the commands that only read pass, with the listing forms of those that also write; every other command and --output anywhere is refused.

import { splitArgs } from '../options.mjs';

const READS = new Set(['status', 'log', 'diff', 'show', 'blame', 'grep', 'rev-parse', 'rev-list', 'ls-files', 'ls-tree', 'ls-remote', 'cat-file', 'merge-base', 'describe', 'shortlog', 'for-each-ref', 'show-ref', 'name-rev', 'check-ignore', 'range-diff', 'cherry', 'fetch']);
const GLOBAL_VALUED = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--exec-path', '--list-cmds']);
const RUNS_COMMAND = /^(alias\.|protocol\.|core\.(pager|fsmonitor|hookspath|sshcommand|editor|askpass|gitproxy)|pager\.|diff\.external|sequence\.editor|gpg\.|credential\.|.*\.(textconv|command|cmd|program|helper|driver|process|clean|smudge|tool)$)/i;
const CHANGES = 'changes the repository';

const BRANCH_WRITES = ['d', 'D', 'delete', 'm', 'M', 'move', 'c', 'C', 'copy', 'f', 'force', 'u', 'set-upstream-to', 'unset-upstream', 'edit-description', 't', 'track', 'no-track', 'create-reflog'];
const BRANCH_LISTS = ['l', 'list', 'a', 'all', 'r', 'remotes', 'show-current'];
const TAG_WRITES = ['a', 'annotate', 's', 'sign', 'u', 'local-user', 'f', 'force', 'd', 'delete', 'm', 'message', 'F', 'file', 'e', 'edit', 'create-reflog'];
const TAG_LISTS = ['l', 'list', 'v', 'verify'];
const LIST_VALUED = { short: 'n', long: ['contains', 'no-contains', 'merged', 'no-merged', 'points-at', 'format', 'sort'] };

/** A fetch or ls-remote option that names the program to run on the other side: --upload-pack, --exec or ls-remote's -u, by any prefix git accepts. */
function runsRemote(word) {
  const long = /^--([^=]+)/.exec(word.text)?.[1];
  if (long) return (long.length >= 3 && 'upload-pack'.startsWith(long)) || (long.length >= 2 && 'exec'.startsWith(long));
  return /^-[A-Za-z]*u/.test(word.text);
}

const listing = (writes, lists) => (args) => {
  const parsed = splitArgs(args, LIST_VALUED);
  return !parsed.has(...writes) && (parsed.operands.length === 0 || parsed.has(...lists));
};

const firstIn = (allowed, { empty = true, valued = {} } = {}) => (args) => {
  const [first] = splitArgs(args, valued).operands;
  return first === undefined ? empty : allowed.includes(first.text);
};

function config(args) {
  const parsed = splitArgs(args, { short: 'f', long: ['file', 'blob', 'type', 'default', 'comment'] });
  const [first] = parsed.operands;
  if (['get', 'list'].includes(first?.text)) return true;
  if (['set', 'unset', 'rename-section', 'remove-section', 'edit'].includes(first?.text)) return false;
  if (parsed.has('add', 'unset', 'unset-all', 'replace-all', 'rename-section', 'remove-section', 'e', 'edit')) return false;
  return parsed.has('get', 'get-all', 'get-regexp', 'get-urlmatch', 'get-color', 'get-colorbool', 'l', 'list') || parsed.operands.length <= 1;
}

const LISTINGS = {
  branch: listing(BRANCH_WRITES, BRANCH_LISTS),
  tag: listing(TAG_WRITES, TAG_LISTS),
  stash: firstIn(['list', 'show'], { empty: false }),
  worktree: firstIn(['list'], { empty: false }),
  remote: firstIn(['show', 'get-url']),
  config,
  reflog: (args) => !['expire', 'delete', 'drop'].includes(splitArgs(args).operands[0]?.text),
  notes: firstIn(['list', 'show', 'get-ref'], { valued: { long: ['ref'] } }),
  submodule: firstIn(['status', 'summary']),
};

export function judgeGit(args, scope, label) {
  let index = 0;
  for (; index < args.length && args[index].text.startsWith('-'); index += 1) {
    const { text } = args[index];
    const valued = GLOBAL_VALUED.has(text);
    const value = valued ? args[index + 1]?.text : text.includes('=') ? text.slice(text.indexOf('=') + 1) : null;
    if ((text === '-c' || text.startsWith('--config-env')) && (value === undefined || RUNS_COMMAND.test((value ?? '').split('=')[0])))scope.refuse(`${label} ${text} ${value ?? ''}`.trim(), 'runs a command');
    if (valued) index += 1;
  }
  const [verb, ...rest] = args.slice(index);
  if (!verb) return;
  const output = rest.find((word) => word.text === '--output' || word.text.startsWith('--output='));
  if (output) scope.refuse(`${label} ${verb.text} --output`, 'writes a file');
  if (verb.text === 'grep' && rest.some((word) => /^(-O|--open-files-in-pager)/.test(word.text))) scope.refuse(`${label} grep -O`, 'runs a program');
  const remote = ['fetch', 'ls-remote'].includes(verb.text) && rest.find((word) => word.text !== '--' && runsRemote(word));
  if (remote) scope.refuse(`${label} ${verb.text} ${remote.text.split('=')[0]}`, 'runs a command');
  if (READS.has(verb.text)) return;
  if (Object.hasOwn(LISTINGS, verb.text) && LISTINGS[verb.text](rest)) return;
  scope.refuse(`${label} ${verb.text}`, CHANGES);
}
