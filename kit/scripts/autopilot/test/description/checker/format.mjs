// The limits of the format the team creator reads, applied to a description before it is compared with the kit.

export const CAPABILITIES = ['start', 'tasks', 'update', 'config', 'worktrees', 'formCheck', 'commitHooks', 'board', 'roadmap', 'ownerQuestions', 'testers', 'review', 'journal', 'cloudChecks', 'longRuns'];
const TOP = ['install', 'capabilities', 'settings', 'beyond', 'state'];
const INSTALL = ['way', 'run', 'files', 'seeds', 'outside', 'into'];
const CAPABILITY = ['commands', 'files', 'words', 'entry', 'file'];
const SETTING = ['field', 'kind', 'default', 'held', 'question', 'choices', 'whole', 'above', 'clouds'];
const KINDS = ['number', 'yesNo', 'oneOf'];
const UNSAFE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}`]/u;
const TEXT_LIMIT = 200;
const QUESTION_LIMIT = 600;
const FIELD_PARTS = 5;

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value, limit = TEXT_LIMIT) => typeof value === 'string' && /\S/.test(value) && [...value].length <= limit && !UNSAFE.test(value);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function unfit(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? null : 'a number that is not finite';
  if (typeof value === 'string') return UNSAFE.test(value) ? 'a backtick, control or invisible character' : null;
  if (Array.isArray(value)) return value.map(unfit).find(Boolean) ?? null;
  if (isObject(value)) return Object.entries(value).flatMap(([key, inner]) => [unfit(key), unfit(inner)]).find(Boolean) ?? null;
  return null;
}

function valueProblem(value, place) {
  const bad = unfit(value);
  if (bad) return `${place}: ${bad}`;
  if (JSON.stringify(value).length > TEXT_LIMIT) return `${place}: longer than ${TEXT_LIMIT} characters as JSON`;
  return null;
}

function unknownFields(value, allowed, place) {
  return Object.keys(value).filter((key) => !allowed.includes(key)).map((key) => `${place}.${key}: not a field`);
}

function settingProblems(setting, at, fields) {
  const place = `settings[${at}]`;
  if (!isObject(setting)) return [`${place}: not an object`];
  const problems = unknownFields(setting, SETTING, place);
  const parts = typeof setting.field === 'string' ? setting.field.split('.') : [];
  if (parts.length < 1 || parts.length > FIELD_PARTS || parts.some((part) => !/^[A-Za-z]\w*$/.test(part))) problems.push(`${place}.field: not 1 to ${FIELD_PARTS} dotted names`);
  for (const other of fields) if (setting.field === other || setting.field?.startsWith(`${other}.`) || other.startsWith(`${setting.field}.`)) problems.push(`${place}.field: ${setting.field} lies on ${other}`);
  if (!KINDS.includes(setting.kind)) problems.push(`${place}.kind: not number, yesNo or oneOf`);
  if (!isText(setting.question, QUESTION_LIMIT)) problems.push(`${place}.question: not one line of at most ${QUESTION_LIMIT} characters with no backtick`);
  if (!Array.isArray(setting.held) || setting.held.length === 0) problems.push(`${place}.held: no item`);
  if (setting.clouds !== undefined && setting.field !== 'checks.runOn') problems.push(`${place}.clouds: only for checks.runOn`);
  if (setting.kind !== 'number') for (const key of ['whole', 'above']) if (setting[key] !== undefined) problems.push(`${place}.${key}: only for number`);
  if (setting.whole !== undefined && typeof setting.whole !== 'boolean') problems.push(`${place}.whole: not true or false`);
  const choices = Array.isArray(setting.choices) ? setting.choices : [];
  if (choices.length === 0) problems.push(`${place}.choices: none`);
  choices.forEach((choice, index) => {
    const here = `${place}.choices[${index}]`;
    if (!isObject(choice)) return problems.push(`${here}: not an object`);
    problems.push(...unknownFields(choice, ['value', 'leads'], here));
    const bad = valueProblem(choice.value, `${here}.value`);
    if (bad) problems.push(bad);
    if (!isText(choice.leads)) problems.push(`${here}.leads: not one line of at most ${TEXT_LIMIT} characters with no backtick`);
    if (choices.findIndex((other) => same(other?.value, choice.value)) !== index) problems.push(`${here}.value: the same as an earlier choice`);
  });
  const bad = valueProblem(setting.default, `${place}.default`);
  if (bad) problems.push(bad);
  if (!choices.some((choice) => same(choice?.value, setting.default))) problems.push(`${place}.default: no choice has it`);
  if (setting.kind === 'yesNo' && !same(choices.map((choice) => choice?.value).sort(), [false, true])) problems.push(`${place}.choices: not exactly true and false`);
  return problems;
}

function capabilityProblems(capabilities) {
  if (!isObject(capabilities)) return ['capabilities: not an object'];
  const problems = Object.keys(capabilities).filter((key) => !CAPABILITIES.includes(key)).map((key) => `capabilities.${key}: not one of the capabilities of the format`);
  for (const key of ['start', 'tasks']) if (capabilities[key] === undefined || capabilities[key] === 'lacks') problems.push(`capabilities.${key}: required and not lacked`);
  if (isObject(capabilities.start) && !(capabilities.start.commands?.length > 0)) problems.push('capabilities.start.commands: none');
  for (const [key, value] of Object.entries(capabilities)) {
    if (value === 'lacks') continue;
    if (!isObject(value) || !(value.commands?.length > 0 || value.files?.length > 0)) problems.push(`capabilities.${key}: neither "lacks" nor an object with a command or a file`);
    else problems.push(...unknownFields(value, CAPABILITY, `capabilities.${key}`));
  }
  return problems;
}

function textProblems(description) {
  const texts = [];
  for (const [key, value] of Object.entries(description.capabilities ?? {})) if (isObject(value)) {
    for (const command of value.commands ?? []) texts.push([`capabilities.${key}.commands[].run`, command.run]);
    for (const [word, text] of Object.entries(value.words ?? {})) texts.push([`capabilities.${key}.words.${word}`, text]);
  }
  (description.beyond ?? []).forEach((part, at) => ['name', 'sentence', 'run'].forEach((field) => texts.push([`beyond[${at}].${field}`, part[field]])));
  return texts.filter(([, text]) => !isText(text)).map(([place]) => `${place}: not one line of at most ${TEXT_LIMIT} characters with no backtick`);
}

/** The problems of `description` against the limits of the format; none for one the creator reads. */
export function formatProblems(description) {
  if (!isObject(description)) return ['the description: not an object'];
  const problems = unknownFields(description, TOP, 'description');
  if (!isObject(description.install) || !['manifest', 'copy', 'command'].includes(description.install.way)) problems.push('install.way: not manifest, copy or command');
  else problems.push(...unknownFields(description.install, INSTALL, 'install'));
  problems.push(...capabilityProblems(description.capabilities), ...textProblems(description));
  const fields = [];
  (description.settings ?? []).forEach((setting, at) => {
    problems.push(...settingProblems(setting, at, fields));
    if (typeof setting?.field === 'string') fields.push(setting.field);
  });
  return problems;
}
