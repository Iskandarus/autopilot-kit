// The shared ledger of temporary folders and files that sessions and agents put outside their own worktree or scratchpad; references/leftovers.md says the rule.
//   add <path> --holder <session> --agent "<role task>" --project <name> [--why "..."] [--keep "..."] [--pid <n>] [--task <n>]
//   leave <path> [--why "..."]   marks the entry left: the work is over and the path stays on disk
//   done <path> [--reason "..."]   drops the entry when the path is gone; marks it refused, with the reason, when it is still there
//   list [--project <name>] [--holder <session>] [--state <in use|left|refused>]   entries still on disk, each with inUse; drops the ones already gone

import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LedgerError, ledgerPath, updateLedger } from './ledger.mjs';
import { processAlive, usage as usageOf } from './state.mjs';

const USAGE = 'usage: add <path> --holder <session> --agent "<role task>" --project <name> [--why ...] [--keep ...] [--pid <n>] [--task <n>] | leave <path> [--why ...] | done <path> [--reason ...] | list [--project <name>] [--holder <session>] [--state <in use|left|refused>]; states: in use, left, refused';
const STILL_THERE = 'still on disk: the removal was refused or not done';

const key = (path) => resolve(path).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
const stat = (path) => {
  try {
    return lstatSync(path);
  } catch {
    return null;
  }
};

function flagOf(args, name) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

const integerFlag = (args, name) => {
  const value = flagOf(args, name);
  return value !== undefined && /^\d+$/.test(value) ? Number(value) : undefined;
};

function add(file, target, args, env, deps) {
  const entry = {
    path: resolve(target),
    kind: stat(target)?.isDirectory() ? 'folder' : 'file',
    holder: flagOf(args, 'holder') ?? 'unknown',
    agent: flagOf(args, 'agent') ?? 'unknown',
    project: flagOf(args, 'project') ?? 'unknown',
    why: flagOf(args, 'why') ?? '',
    keep: flagOf(args, 'keep') ?? null,
    since: deps.now().toISOString(),
    state: 'in use',
  };
  if (env.CLAUDE_CODE_SESSION_ID) entry.session = env.CLAUDE_CODE_SESSION_ID;
  const pid = integerFlag(args, 'pid');
  if (pid !== undefined) entry.pid = pid;
  const task = integerFlag(args, 'task');
  if (task !== undefined) entry.task = task;
  updateLedger(file, (entries) => ({ entries: [...entries.filter((e) => key(e.path) !== key(target)), entry] }));
  return { ok: true, added: entry.path };
}

function leave(file, target, args, deps) {
  return updateLedger(file, (entries) => {
    const entry = entries.find((e) => key(e.path) === key(target));
    if (!entry) return { result: { ok: true, unknown: true } };
    if (entry.state === 'refused') return { result: { ok: true, left: entry.path, state: entry.state } };
    const why = flagOf(args, 'why');
    const marked = { ...entry, state: 'left', leftAt: deps.now().toISOString(), ...(why ? { leftWhy: why } : {}) };
    return { entries: entries.map((e) => (e === entry ? marked : e)), result: { ok: true, left: entry.path, state: 'left' } };
  });
}

function done(file, target, args, env, deps) {
  return updateLedger(file, (entries) => {
    const entry = entries.find((e) => key(e.path) === key(target));
    if (!entry) return { result: { ok: true, unknown: true } };
    if (!stat(target)) return { entries: entries.filter((e) => e !== entry), result: { ok: true, removed: entry.path } };
    const held = Number.isInteger(entry.pid) && deps.alive(entry.pid);
    const reason = flagOf(args, 'reason') ?? (held ? `held by process ${entry.pid}` : STILL_THERE);
    const at = deps.now().toISOString();
    const refusal = { reason, at, by: env.CLAUDE_CODE_SESSION_ID || 'unknown' };
    const refused = { ...entry, state: 'refused', refusal, refusedAt: at, attempts: (entry.attempts ?? (entry.state === 'refused' ? 1 : 0)) + 1 };
    return { entries: entries.map((e) => (e === entry ? refused : e)), result: { ok: false, left: entry.path, reason } };
  });
}

function list(file, args, deps) {
  return updateLedger(file, (entries) => {
    const present = entries.filter((e) => stat(e.path));
    const project = flagOf(args, 'project');
    const holder = flagOf(args, 'holder');
    const state = flagOf(args, 'state');
    const shown = present
      .filter((e) => (!project || e.project === project) && (!holder || e.holder === holder) && (!state || e.state === state))
      .map((e) => ({ ...e, ...usageOf(e, deps.alive) }));
    const result = { ok: true, count: shown.length, gone: entries.length - present.length, entries: shown };
    return { entries: present.length === entries.length ? undefined : present, result };
  });
}

/** Runs one command of the ledger; returns its exit code after printing its JSON. */
export function main(argv, env = process.env, out = (text) => console.log(text), err = (text) => console.error(text), injected = {}) {
  const deps = { now: () => new Date(), alive: processAlive, ...injected };
  const [op, target, ...rest] = argv;
  const file = ledgerPath(env);
  try {
    let result;
    if (op === 'add' && target) result = add(file, target, rest, env, deps);
    else if (op === 'leave' && target) result = leave(file, target, rest, deps);
    else if (op === 'done' && target) result = done(file, target, rest, env, deps);
    else if (op === 'list') result = list(file, [target, ...rest], deps);
    else {
      out(USAGE);
      return 2;
    }
    out(op === 'list' ? JSON.stringify(result, null, 2) : JSON.stringify(result));
    return 0;
  } catch (error) {
    err(error instanceof LedgerError ? error.message : `leftovers: ${error.message}`);
    return 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
