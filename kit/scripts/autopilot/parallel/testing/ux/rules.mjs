// The IDs of the UX rules at a commit: the general ones of the skill ux-rules and those the project learned, read with git and never from the disk.

import { config } from '../../../config/active.mjs';
import { linesOf } from '../../../owner/plan/sections.mjs';
import { run } from '../../../shell.mjs';

export const SKILL_FILE = '.claude/skills/ux-rules/SKILL.md';

const GENERAL = /^- (UX-\d+): *\S/;
const LEARNED = /^\s*(?:#{1,6}|[-*+]|\d+[.)])\s+(UX-[^\s:]*)(?=:|\s*$)/;
const LEARNED_FORM = /^UX-P[\w-]+$/;
const FILE_ENTRY = /^100(?:644|755) blob ([0-9a-f]+)\t/;

/** The text of `path` at `commit`, `missing` when the commit has no such path, or `unreadable`. */
function fileAt(folder, commit, path) {
  const listed = run('git', ['ls-tree', '--full-tree', '-z', commit, '--', path], { cwd: folder });
  if (!listed.ok) return { unreadable: true };
  if (listed.stdout === '') return { missing: true };
  const blob = FILE_ENTRY.exec(listed.stdout)?.[1];
  const shown = blob ? run('git', ['cat-file', 'blob', blob], { cwd: folder }) : { ok: false };
  return shown.ok ? { text: shown.stdout.replace(/^\uFEFF/, '') } : { unreadable: true };
}

const idsOf = (text, form) => linesOf(text).filter(({ fenced }) => !fenced).flatMap(({ line }) => form.exec(line)?.[1] ?? []);

const twice = (ids) => ids.find((id, at) => ids.indexOf(id) !== at);

const refusal = (path, fault) => ({ refusal: `No UX report can be checked: ${path} ${fault}.` });

function generalRules(folder, commit) {
  const at = `at ${commit.slice(0, 12)}`;
  const { text, missing } = fileAt(folder, commit, SKILL_FILE);
  if (text === undefined) return refusal(SKILL_FILE, `${missing ? 'is missing' : 'cannot be read'} ${at}`);
  const ids = idsOf(text, GENERAL);
  if (ids.length === 0) return refusal(SKILL_FILE, `holds no rule ID ${at}`);
  return twice(ids) ? refusal(SKILL_FILE, `holds the rule ${twice(ids)} twice ${at}`) : { ids };
}

function learnedRules(folder, commit, path) {
  const at = `at ${commit.slice(0, 12)}`;
  const { text, missing } = fileAt(folder, commit, path);
  if (missing) return { ids: [], noRulesFile: path };
  if (text === undefined) return refusal(path, `cannot be read ${at}`);
  const ids = idsOf(text, LEARNED);
  const foreign = ids.find((id) => !LEARNED_FORM.test(id));
  if (foreign) return refusal(path, `holds the ID ${foreign} ${at}, and a rule of the project has an ID that starts with UX-P`);
  return twice(ids) ? refusal(path, `holds the rule ${twice(ids)} twice ${at}`) : { ids };
}

/** The rules a report for `commit` answers as `{ids}`, with `noRulesFile` when the project's file is not there, or the `refusal` when they cannot be told. */
export function rulesAt(folder, commit) {
  const general = generalRules(folder, commit);
  if (general.refusal) return general;
  const learned = learnedRules(folder, commit, config().ux.rules);
  return learned.refusal ? learned : { ...learned, ids: [...general.ids, ...learned.ids] };
}
