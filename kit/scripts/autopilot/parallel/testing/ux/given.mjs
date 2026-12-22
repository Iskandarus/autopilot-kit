// A UX report given with --ux-report to test-done or verdict: the option, the file checked against the rules at the commit it is for, and what a passed verdict asks of it.

import { readFileSync } from 'node:fs';
import { config } from '../../../config/active.mjs';
import { run } from '../../../shell.mjs';
import { changedPathsArgs, diffEnvironment, pathsOf } from '../../../task-diff/args.mjs';
import { summaryOf, uiPathOf } from './gate.mjs';
import { FAIL, parseReport } from './report.mjs';
import { rulesAt } from './rules.mjs';

const OPTION = '--ux-report';

export const NOTHING = 'Nothing is recorded.';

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

/** The report in `file` for the change `patchId` at `head` as `{report}`, or the `refusal`; `folder` is a checkout of the repository. */
export function givenReport(folder, file, { result, head, patchId }) {
  if (!patchId) return refusal('The change the UX report is for has no patch id: its commit cannot be read, or its diff against origin/main is empty.');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    return refusal(`The UX report ${file} is not readable: ${error.code ?? error.message}.`);
  }
  const { ids, noRulesFile, refusal: noRules } = rulesAt(folder, head);
  if (noRules) return refusal(noRules);
  const { rules, faults } = parseReport(text, ids);
  if (faults) return refusal(`The UX report ${file} is not complete: ${faults.join('; ')}.`);
  const failed = ids.filter((id) => rules[id].state === FAIL);
  if (result === 'pass' && failed.length > 0) return refusal(`The UX report has a fail (${failed.join(', ')}), so the verdict cannot be pass.`);
  return { report: { patchId, head, rules, noRulesFile } };
}

/** What a step answers beside its own keys once the report of `source` is kept. */
export const keptAnswer = (source, { rules, noRulesFile }) => ({ ux: summaryOf({ [source]: { rules } }), ...(noRulesFile ? { noRulesFile } : {}) });

/** Why a tester's pass of `issue` at `head` in `folder` needs a report, or null when its change is outside the UI paths or the project has no section ux. */
export function reportNeeded(folder, issue, head) {
  if (!config().ux) return null;
  const listed = folder && head ? run('git', changedPathsArgs(`refs/remotes/origin/main...${head}`), { cwd: folder, env: diffEnvironment() }) : { ok: false };
  if (!listed.ok) return `The change of issue ${issue} cannot be read in a worktree of its own, so whether its pass needs a UX report cannot be told. ${NOTHING}`;
  const path = uiPathOf(pathsOf(listed.stdout));
  return path && `Issue ${issue} touches the UI (${path}), so a pass needs its UX report: add ${OPTION} <file>. ${NOTHING}`;
}
