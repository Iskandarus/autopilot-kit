// The gate of ready for a change of the UI: a UX report of its current change by whoever may give one, with no fail in any, and how many rules they left unchecked.

import { config } from '../../../config/active.mjs';
import { matchesPattern } from '../../../config/patterns.mjs';
import { text } from '../../../service/texts.mjs';
import { hasTesters } from '../../fields/test-on.mjs';
import { patchIdOf } from '../verdicts.mjs';
import { REVIEWER, readReports } from './record.mjs';
import { FAIL, NOT_CHECKED } from './report.mjs';

/** The first of `paths` that is a path of the UI, or null when none is or the project has no section ux. */
export function uiPathOf(paths) {
  const patterns = config().ux?.paths ?? [];
  return paths.find((path) => patterns.some((pattern) => matchesPattern(pattern, path))) ?? null;
}

const idsOf = (reports) => [...new Set(Object.values(reports).flatMap(({ rules }) => Object.keys(rules)))];

const inState = (reports, id, state) => Object.entries(reports).filter(([, { rules }]) => rules[id]?.state === state);

/** `{rules, notChecked}` of the reports: how many rules they name, and each that any of them left unchecked with the reasons by who gave them. */
export function summaryOf(reports) {
  const ids = idsOf(reports);
  const notChecked = ids.map((id) => ({ id, reasons: Object.fromEntries(inState(reports, id, NOT_CHECKED).map(([source, { rules }]) => [source, rules[id].reason])) }));
  return { rules: ids.length, notChecked: notChecked.filter(({ reasons }) => Object.keys(reasons).length > 0) };
}

const failsOf = (reports) => idsOf(reports)
  .map((id) => ({ id, by: inState(reports, id, FAIL).map(([source]) => source) }))
  .filter(({ by }) => by.length > 0)
  .map(({ id, by }) => `${id} (${by.join(', ')})`);

function countingReports(reports, byTesters) {
  return byTesters ? Object.fromEntries(Object.entries(reports).filter(([source]) => source !== REVIEWER)) : reports;
}

const wayIn = (number, pull, byTesters) => (byTesters
  ? `send it to the testers with status ${number} readytest --test-on <group> and give the report with test-done <group> ${number} pass --ux-report <file>`
  : `give one with verdict ${pull.number} pass <head> --ux-report <file>`);

/** What the UX reports say of `pull` of issue `number`, whose head the worktree `path` holds: `{}` for a change outside the UI, the `refusal`, or `{ux}`; with `solo` the reviewer's report counts in a team with testers too. */
export function uxGate(root, path, pull, number, { solo }) {
  const touched = uiPathOf(pull.paths);
  if (!touched) return {};
  const patchId = patchIdOf(path, pull.head);
  if (!patchId) return { refusal: `The change of pull request #${pull.number} touches the UI (${touched}) and has no patch id, so no UX report can be found for it: its diff against origin/main is empty or cannot be read. Fix it, then call ready again.` };
  const reports = readReports(root, patchId);
  const failed = failsOf(reports);
  if (failed.length > 0) return { refusal: `The UX report of pull request #${pull.number} has a fail: ${failed.join(', ')}. Fix it on the branch and give a new report, then call ready again.` };
  const byTesters = hasTesters() && !solo;
  const counting = countingReports(reports, byTesters);
  if (Object.keys(counting).length === 0) return { refusal: `The change of pull request #${pull.number} touches the UI (${touched}) and has no UX report for its current change: ${wayIn(number, pull, byTesters)}, then call ready again.` };
  return { ux: summaryOf(counting) };
}

/** The line of the owner's card on the rules nobody checked, or null when there is none. */
export const uxLine = (ux) => (ux?.notChecked.length > 0 ? text('uxNotChecked', { count: ux.notChecked.length, total: ux.rules }) : null);
