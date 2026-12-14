// Which checks of ready's plan a record lets it skip: only green ones of a clean worktree whose tree is the pull request head's, under the same checks configuration, whose log agrees.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { commandLine, readyChecks } from '../gates.mjs';
import { pathKey } from '../parallel/worktrees/folder.mjs';
import { runFolder } from '../run/journal.mjs';
import { run } from '../shell.mjs';
import { changedFiles } from './changes.mjs';
import { OBJECT_ID, checksConfigHash, logHeader, readRecord, sha256 } from './record.mjs';

const OUTCOMES = ['passed, ', 'failed with ', 'timed out after '];

/** What git prints for `args` in `folder`, trimmed, or null when it fails. */
export function gitAnswer(args, folder) {
  const answer = run('git', args, { cwd: folder });
  return answer.ok ? answer.stdout.trim() : null;
}

/** The tree id of `ref` as git in `folder` knows it, or null. */
export const treeOf = (folder, ref) => gitAnswer(['rev-parse', `${ref}^{tree}`], folder);

/** The tree of `pull.head` when `folder` is clean and its HEAD holds that very tree, else null. */
export function cleanHeadTree(folder, pull) {
  if (!OBJECT_ID.test(pull.head ?? '') || changedFiles(folder)?.length !== 0) return null;
  const tree = treeOf(folder, 'HEAD');
  return tree !== null && treeOf(folder, pull.head) === tree ? tree : null;
}

function sameTree(folder, record, pull) {
  const tree = cleanHeadTree(folder, pull);
  return tree !== null && tree === record.tree;
}

function agreeingLog(folder, record) {
  if (pathKey(dirname(record.log)) !== pathKey(join(runFolder(folder), 'logs'))) return null;
  let text;
  try {
    text = readFileSync(record.log, 'utf8');
  } catch {
    return null;
  }
  return sha256(text) === record.logSha256 && text.startsWith(logHeader(record)) ? text : null;
}

function lastOutcome(lines, name) {
  const own = lines.filter((line) => line === `=> ${name} passed` || OUTCOMES.some((outcome) => line.startsWith(`=> ${name} ${outcome}`)));
  return own.at(-1) ?? null;
}

function trustedRecord(folder, number, pull) {
  const record = readRecord(folder, number);
  if (!record || record.issue !== Number(number) || pathKey(record.worktree) !== pathKey(folder)) return null;
  if (record.configHash !== checksConfigHash() || !sameTree(folder, record, pull)) return null;
  const log = agreeingLog(folder, record);
  return log === null ? null : { record, lines: log.split('\n') };
}

const countBy = (names) => names.reduce((counts, name) => counts.set(name, (counts.get(name) ?? 0) + 1), new Map());

/** The checks of ready's plan for `pull` in `folder` that the issue's record shows green for this very tree, as `{ name, commit, log }` in run order. */
export function reusableChecks(folder, number, pull) {
  const trusted = trustedRecord(folder, number, pull);
  if (!trusted) return [];
  const { record, lines } = trusted;
  const plan = readyChecks(folder, pull.paths);
  const planned = countBy(plan.map(({ name }) => name));
  const recorded = countBy(record.checks.map(({ name }) => name));
  const green = (check) => {
    const entry = record.checks.find(({ name }) => name === check.name);
    return planned.get(check.name) === 1 && recorded.get(check.name) === 1 && entry.exitCode === 0 && !entry.timedOut && !entry.leftovers
      && entry.command === commandLine(check) && entry.log === record.log && lastOutcome(lines, check.name) === `=> ${check.name} passed`;
  };
  return plan.filter(green).map(({ name }) => ({ name, commit: record.commit, log: record.log }));
}
