// The IDs of the UX rules a report answers: the general ones of the skill ux-rules and those the project learned, at the commit of the report and on origin/main together, read with git and never from the disk.

import { config } from '../../../config/active.mjs';
import { linesOf } from '../../../owner/plan/sections.mjs';
import { run } from '../../../shell.mjs';

export const SKILL_FILE = '.claude/skills/ux-rules/SKILL.md';

const MAIN = 'refs/remotes/origin/main';
const GENERAL = { line: /^- (UX-\d+): *\S/, id: /^UX-\d+$/, shown: '- UX-<number>: <text>' };
const LEARNED = { line: /^\s*(?:#{1,6}|[-*+]|\d+[.)])\s+(UX-[^\s:]*)(?=:|\s*$)/, id: /^UX-P[\w-]+$/, shown: '## UX-P<name>: <text>' };
const ITEM = /^[\s>]*(?:(?:#{1,6}|[-*+]|\d+[.)])\s+)+/;
const DECORATION = /^(?:\[[xX]\]|<[^>]*>|[^\p{L}\p{N}])+/u;
const UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;
const RULE_START = /^(?:UX-|[Uu][Xx]-[Pp]?\d)/;
const FILE_ENTRY = /^100(?:644|755) blob ([0-9a-f]+)\t/;
const SHOWN = 60;

/** The text of `path` at `commit`, `missing` when the commit has no such path, or `unreadable`. */
function fileAt(folder, commit, path) {
  const listed = run('git', ['ls-tree', '--full-tree', '-z', commit, '--', path], { cwd: folder });
  if (!listed.ok) return { unreadable: true };
  if (listed.stdout === '') return { missing: true };
  const blob = FILE_ENTRY.exec(listed.stdout)?.[1];
  const shown = blob ? run('git', ['cat-file', 'blob', blob], { cwd: folder }) : { ok: false };
  return shown.ok ? { text: shown.stdout.replace(/^\uFEFF/, '') } : { unreadable: true };
}

const isTitle = (line, next) => ITEM.test(line) || (next !== undefined && !next.fenced && UNDERLINE.test(next.line));

const startsRule = (line) => RULE_START.test(line.replace(ITEM, '').replace(DECORATION, ''));

/** The rule IDs of `text` in the `form` of its file, and `other`, the first heading or list item that starts with an ID in another form as `{at, line}`. */
function readRules(text, form) {
  const lines = linesOf(text);
  const ids = [];
  let other = null;
  lines.forEach(({ line, fenced }, index) => {
    if (fenced) return;
    const id = form.line.exec(line)?.[1];
    if (id) ids.push(id);
    else if (isTitle(line, lines[index + 1]) && startsRule(line)) other ??= { at: index + 1, line: line.trim() };
  });
  return { ids, other };
}

const twice = (ids) => ids.find((id, at) => ids.indexOf(id) !== at);

const refusal = (path, fault) => ({ refusal: `No UX report can be checked: ${path} ${fault}.` });

const otherForm = ({ at, line }, form) => `starts a rule in another form on line ${at}, "${line.slice(0, SHOWN)}", and a rule is written as "${form.shown}"`;

function generalRules(folder, commit) {
  const at = `at ${commit.slice(0, 12)}`;
  const { text, missing } = fileAt(folder, commit, SKILL_FILE);
  if (text === undefined) return refusal(SKILL_FILE, `${missing ? 'is missing' : 'cannot be read'} ${at}`);
  const { ids, other } = readRules(text, GENERAL);
  if (other) return refusal(SKILL_FILE, `${at} ${otherForm(other, GENERAL)}`);
  if (ids.length === 0) return refusal(SKILL_FILE, `holds no rule ID ${at}`);
  return twice(ids) ? refusal(SKILL_FILE, `holds the rule ${twice(ids)} twice ${at}`) : { ids };
}

function learnedRules(folder, commit, path) {
  const at = `at ${commit.slice(0, 12)}`;
  const { text, missing } = fileAt(folder, commit, path);
  if (missing) return { ids: [], noRulesFile: path };
  if (text === undefined) return refusal(path, `cannot be read ${at}`);
  const { ids, other } = readRules(text, LEARNED);
  if (other) return refusal(path, `${at} ${otherForm(other, LEARNED)}`);
  const foreign = ids.find((id) => !LEARNED.id.test(id));
  if (foreign) return refusal(path, `holds the ID ${foreign} ${at}, and a rule of the project has an ID that starts with UX-P`);
  return twice(ids) ? refusal(path, `holds the rule ${twice(ids)} twice ${at}`) : { ids };
}

/** The well-formed rule IDs of `path` on origin/main as `{ids}`, whatever else is wrong with it there, or the `refusal` when it cannot be read. */
function rulesOnMain(folder, path, form) {
  const { text, unreadable } = fileAt(folder, MAIN, path);
  if (unreadable) return refusal(path, 'cannot be read on origin/main');
  return { ids: text === undefined ? [] : readRules(text, form).ids.filter((id) => form.id.test(id)) };
}

/** The rules a report for `commit` answers as `{ids}`, with `noRulesFile` when the commit has no file of learned rules, or the `refusal` when they cannot be told. */
export function rulesAt(folder, commit) {
  const learnedFile = config().ux.rules;
  const read = [
    () => generalRules(folder, commit),
    () => rulesOnMain(folder, SKILL_FILE, GENERAL),
    () => learnedRules(folder, commit, learnedFile),
    () => rulesOnMain(folder, learnedFile, LEARNED),
  ];
  const ids = new Set();
  let noRulesFile;
  for (const part of read) {
    const found = part();
    if (found.refusal) return found;
    for (const id of found.ids) ids.add(id);
    noRulesFile ??= found.noRulesFile;
  }
  return { ids: [...ids], ...(noRulesFile ? { noRulesFile } : {}) };
}
