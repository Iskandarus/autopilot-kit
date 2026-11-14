// Reads the project's autopilot.config.json and refuses one that does not fit, naming the field and never a value.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE, ConfigError, list, object, refuse, text } from './fields.mjs';
import { formSection } from './form.mjs';
import { parsePattern } from './patterns.mjs';

export { CONFIG_FILE, ConfigError };

const VARIABLE = /^[A-Z][A-Z0-9_]*$/;
const NAME = /^[a-z][a-z0-9-]*$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;

const variable = (value, field) => text(value, field, VARIABLE);

function pattern(value, field) {
  if (!parsePattern(value)) refuse(field, 'is not a path, a folder/ or folder/**/*suffix');
  return value;
}

function folder(value, field) {
  text(value, field);
  if (value.startsWith('/') || /^[A-Za-z]:/.test(value) || value.includes('\\') || value.split('/').includes('..')) refuse(field, 'must be a folder inside the project');
  return value;
}

const command = (value, field) => list(value, field, (item, at) => text(item, at));

function check(value, field) {
  object(value, field, ['name', 'run', 'ownTemp']);
  const run = command(value.run, `${field}.run`);
  return { name: value.name === undefined ? run.join(' ') : text(value.name, `${field}.name`), run, ownTemp: value.ownTemp === true };
}

function area(value, field) {
  object(value, field, ['label', 'folder', 'paths', 'baselineWhenExists', 'checks']);
  return {
    label: value.label === undefined ? '' : text(value.label, `${field}.label`),
    folder: folder(value.folder, `${field}.folder`),
    paths: list(value.paths, `${field}.paths`, pattern),
    baselineWhenExists: value.baselineWhenExists === undefined ? null : folder(value.baselineWhenExists, `${field}.baselineWhenExists`),
    checks: list(value.checks, `${field}.checks`, check),
  };
}

function roles(value) {
  const owners = new Map();
  const read = Object.entries(object(value, 'roles')).map(([name, role]) => {
    const field = `roles.${name}`;
    text(name, field, NAME);
    object(role, field, ['folders', 'description']);
    for (const owned of list(role.folders, `${field}.folders`, folder)) {
      if (owners.has(owned)) refuse(`${field}.folders`, `repeats a folder of roles.${owners.get(owned)}`);
      owners.set(owned, name);
    }
    return [name, { folders: role.folders, description: text(role.description, `${field}.description`) }];
  });
  if (read.length === 0) refuse('roles', 'must name at least one role');
  return Object.fromEntries(read);
}

function agents(value = {}, roleNames) {
  return Object.fromEntries(Object.entries(object(value, 'agents')).map(([name, description]) => {
    text(name, `agents.${name}`, NAME);
    if (roleNames.includes(name)) refuse(`agents.${name}`, 'is also a role');
    return [name, text(description, `agents.${name}`)];
  }));
}

function step(value, field, keys) {
  object(value, field, ['name', 'folder', 'run', ...keys]);
  const run = command(value.run, `${field}.run`);
  return { name: value.name === undefined ? run.join(' ') : text(value.name, `${field}.name`), folder: folder(value.folder, `${field}.folder`), run };
}

function deviceCheck(value) {
  object(value, 'deviceCheck', ['kind', 'serial']);
  if (value.kind === 'none') return { kind: 'none' };
  if (value.kind !== 'emulator') refuse('deviceCheck.kind', 'must be emulator or none');
  return { kind: 'emulator', serial: text(value.serial, 'deviceCheck.serial') };
}

export const LEAD_DECISIONS = ['common', 'lead'];

function decisionFiles(value = LEAD_DECISIONS) {
  const names = list(value, 'decisionFiles', (item, at) => text(item, at, NAME));
  if (LEAD_DECISIONS.some((name) => !names.includes(name))) refuse('decisionFiles', 'must hold the files the Lead reads');
  return [...new Set(names)];
}

const TOP = ['repository', 'project', 'service', 'secretVariables', 'roles', 'agents', 'decisionFiles', 'hooksPath', 'checks', 'dependencies', 'testCases', 'deviceCheck', 'worktrees', 'qa', 'form'];

export function validConfig(raw) {
  object(raw, '', TOP);
  const project = object(raw.project, 'project', ['owner', 'number']);
  if (!Number.isInteger(project.number) || project.number < 1) refuse('project.number', 'must be a whole number above 0');
  const service = object(raw.service, 'service', ['urlVariable', 'tokenVariable']);
  const checks = object(raw.checks, 'checks', ['form', 'always', 'areas']);
  const testCases = object(raw.testCases, 'testCases', ['folders', 'desktopPaths']);
  const worktrees = object(raw.worktrees, 'worktrees', ['folder', 'copy']);
  const qa = object(raw.qa ?? {}, 'qa', ['desktop', 'mobile']);
  const roleSet = roles(raw.roles);
  return {
    repository: text(raw.repository, 'repository', REPOSITORY),
    project: { owner: text(project.owner, 'project.owner'), number: project.number },
    service: { urlVariable: variable(service.urlVariable, 'service.urlVariable'), tokenVariable: variable(service.tokenVariable, 'service.tokenVariable') },
    secretVariables: list(raw.secretVariables ?? [], 'secretVariables', variable, { empty: true }),
    roles: roleSet,
    agents: agents(raw.agents, Object.keys(roleSet)),
    decisionFiles: decisionFiles(raw.decisionFiles),
    hooksPath: raw.hooksPath === undefined ? null : folder(raw.hooksPath, 'hooksPath'),
    checks: { form: check(checks.form, 'checks.form'), always: list(checks.always ?? [], 'checks.always', check, { empty: true }), areas: list(checks.areas ?? [], 'checks.areas', area, { empty: true }) },
    dependencies: list(raw.dependencies ?? [], 'dependencies', (item, field) => ({ ...step(item, field, ['files']), files: list(item.files, `${field}.files`, folder) }), { empty: true }),
    testCases: { folders: list(testCases.folders, 'testCases.folders', pattern), desktopPaths: list(testCases.desktopPaths ?? [], 'testCases.desktopPaths', pattern, { empty: true }) },
    deviceCheck: deviceCheck(raw.deviceCheck),
    worktrees: { folder: text(worktrees.folder, 'worktrees.folder'), copy: list(worktrees.copy ?? [], 'worktrees.copy', pattern, { empty: true }) },
    form: raw.form === undefined ? null : formSection(raw.form),
    qa: Object.fromEntries(Object.entries(qa).map(([group, steps]) => [group, list(steps, `qa.${group}`, (item, field) => ({ ...step(item, field, ['missing']), missing: folder(item.missing, `${field}.missing`) }), { empty: true })])),
  };
}

export function loadConfig(root) {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) throw new ConfigError(`${CONFIG_FILE}: the file is missing at the root of the project.`);
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new ConfigError(`${CONFIG_FILE}: the file is not valid JSON.`);
  }
  return validConfig(raw);
}
