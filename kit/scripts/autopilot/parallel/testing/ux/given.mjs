// A UX report given with --ux-report to test-done or verdict: the option, the file checked against the rules at the commit it is for, and what a passed verdict asks of it.

import { readFileSync } from 'node:fs';
import { config } from '../../../config/active.mjs';
import { summaryOf } from './gate.mjs';
import { uiPathAt } from './paths.mjs';
import { NOTHING, keepReport } from './record.mjs';
import { FAIL, parseReport } from './report.mjs';
import { rulesAt } from './rules.mjs';

const OPTION = '--ux-report';

const refusal = (reason) => ({ refusal: `${reason} ${NOTHING}` });

/** Takes `--ux-report <file>` out of `args`: `{file, rest}`, `file` null without it, or the `refusal` of one with no value, a second one or a project with no section ux. */
export function splitReport(args) {
  const at = args.indexOf(OPTION);
  if (at < 0) return { file: null, rest: args };
  const file = args[at + 1] ?? '';
  if (!file.trim() || file.startsWith('--')) return refusal(`${OPTION} needs the file of the report: ${OPTION} <file>.`);
  const rest = args.toSpliced(at, 2);
  if (rest.includes(OPTION)) return refusal(`Give ${OPTION} once.`);
  return config().ux ? { file, rest } : refusal(`${OPTION} is not used here: autopilot.config.json has no section ux.`);
}

/** The report in `file` for the change `patchId` at `head` as `{report}`, or the `refusal`. */
function givenReport(root, file, { result, head, patchId }) {
  if (!patchId) return refusal('The change the UX report is for has no patch id: its commit cannot be read, or its diff against origin/main is empty.');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return refusal(`The UX report ${file} is not readable: ${error.code ?? error.message}.`);
  }
  const { ids, noRulesFile, refusal: noRules } = rulesAt(root, head);
  if (noRules) return refusal(noRules);
  const { rules, faults } = parseReport(text, ids);
  if (faults) return refusal(`The UX report ${file} is not complete: ${faults.join('; ')}.`);
  const failed = ids.filter((id) => rules[id].state === FAIL);
  if (result === 'pass' && failed.length > 0) return refusal(`The UX report has a fail (${failed.join(', ')}), so the verdict cannot be pass.`);
  return { report: { patchId, head, rules, noRulesFile } };
}

/** Checks the report in `file` and keeps it as the one of `source` on the change `patchId` at `head`: `{report}`, or the `refusal` with nothing kept. */
export function takeReport(root, source, file, verdict) {
  const given = givenReport(root, file, verdict);
  const { refusal: notKept } = given.report ? keepReport(root, source, given.report) : {};
  return notKept ? { refusal: notKept } : given;
}

/** What a step answers beside its own keys once the report of `source` is kept. */
export const keptAnswer = (source, { rules, noRulesFile }) => ({ ux: summaryOf({ [source]: { rules } }), ...(noRulesFile ? { noRulesFile } : {}) });

/** Why a tester's pass of `issue` at `head` needs a report, or null when its change is outside the UI paths or the project has no section ux. */
export function reportNeeded(root, issue, head) {
  const { path, unread } = uiPathAt(root, head);
  if (unread) return `The change of issue ${issue} cannot be read in the main folder, so whether its pass needs a UX report cannot be told: run git fetch origin there and call test-done again, or queue the card with status ${issue} readytest for a tester to take it anew. ${NOTHING}`;
  return path && `Issue ${issue} touches the UI (${path}), so a pass needs its UX report: add ${OPTION} <file>. ${NOTHING}`;
}
