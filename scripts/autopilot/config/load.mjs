// Reads the project's autopilot.config.json and refuses one that does not fit, naming the field and never a value.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONFIG_FILE, ConfigError, ConfigMissing, VARIABLE, flag, folder, folderPattern, list, object, pattern, refuse, sessionName, text } from './fields.mjs';
import { OLD_NAME_FIELD } from '../host/old-names.mjs';
import { PRIORITIES } from '../process-tree/priority.mjs';
import { cleanSection } from './clean.mjs';
import { formSection } from './form.mjs';
import { remoteSection } from '../checks/remote/section.mjs';
import { DEVICE_KINDS, KIND, TESTER_GROUPS, unknownKindReason } from './devices/lists.mjs';
import { ROLE_KEYS, autoMerge, handoffTokens, liftedBans, releaseSection, roleRules, secretFiles, securityPaths, tasks, testers } from './rules.mjs';

export { CONFIG_FILE, ConfigError, ConfigMissing };

const NAME = /^[a-z][a-z0-9-]*$/;
const WEB_URL = /^https?:\/\/\S+$/;
const REPOSITORY = /^[\w.-]+\/[\w.-]+$/;

const variable = (value, field) => text(value, field, VARIABLE);

const command = (value, field) => list(value, field, (item, at) => text(item, at));

const CHECK_TIMEOUT_MINUTES = 30;

function minutes(value, field) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) refuse(field, 'must be a number of minutes above 0');
  return value;
}

function priority(value = PRIORITIES[0]) {
  if (!PRIORITIES.includes(value)) refuse('checks.priority', `must be ${PRIORITIES.map((name) => `"${name}"`).join(' or ')}`);
  return value;
}

const RUN_ON = ['local', 'cloud', 'hybrid'];

export const LOCAL_LIMIT_MINUTES = 5;

/** The minutes a run on this computer may take before it goes to the cloud, or false for no limit. */
function localLimit(value) {
  if (value === undefined) return LOCAL_LIMIT_MINUTES;
  if (value === false) return false;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) refuse('checks.localLimitMinutes', 'must be a number of minutes above 0 or false');
  return value;
}

/** How many containers one gate may hold at once for its heavy checks in the cloud, 1 when the project names none. */
function cloudAtOnce(value = 1) {
  if (!Number.isInteger(value) || value < 1) refuse('checks.cloudAtOnce', 'must be a whole number of 1 or more');
  return value;
}

function runOn(value, hasRemote) {
  if (value === undefined) return null;
  if (!RUN_ON.includes(value)) refuse('checks.runOn', 'must be "local", "cloud" or "hybrid"');
  if (value !== 'local' && !hasRemote) refuse('checks.runOn', 'must be "local" without a remote section');
  return value;
}

const marked = (value, field, key) => value[key] !== undefined && flag(value[key], `${field}.${key}`);

/** Whether the check is marked with `key`, a kind of place for a check that runs on this machine; refused where no check of this machine is, and beside `short` when one is. */
function placeMark(value, field, key, { mode, cheap, local, short = false }) {
  if (!marked(value, field, key)) return false;
  if (mode === 'cloud') refuse(`${field}.${key}`, 'is not used with checks.runOn "cloud"');
  if (cheap) refuse(`${field}.${key}`, 'is not used with cheap');
  if (short) refuse(`${field}.${key}`, 'is not used with short');
  if (mode === 'hybrid' && !local) refuse(`${field}.${key}`, 'is used only with "local": true or checks.runOn "local"');
  return true;
}

/** The marks of a heavy or cheap check: `cheap`, `local` for one that stays on this machine, `short` or `shared` for a local one that takes a short or a shared place; `mode` is the one `checks.runOn` names or implies. */
function marksOf(value, field, mode) {
  const cheap = marked(value, field, 'cheap');
  const local = marked(value, field, 'local');
  if (local && mode === 'cloud') refuse(`${field}.local`, 'is not used with checks.runOn "cloud"');
  if (local && cheap) refuse(`${field}.local`, 'is not used with cheap');
  const short = placeMark(value, field, 'short', { mode, cheap, local });
  const shared = placeMark(value, field, 'shared', { mode, cheap, local, short });
  return { ...(cheap ? { cheap } : {}), ...(local ? { local } : {}), ...(short ? { short } : {}), ...(shared ? { shared } : {}) };
}

const MARKS = ['cheap', 'local', 'short', 'shared'];

/** A check of `checks` under the mode `checks.runOn` names; the form check is always cheap, so only the others take marks. */
function check(value, field, mode, { marks = true } = {}) {
  object(value, field, ['name', 'run', 'ownTemp', 'timeoutMinutes', ...(marks ? MARKS : [])]);
  const run = command(value.run, `${field}.run`);
  return {
    name: value.name === undefined ? run.join(' ') : text(value.name, `${field}.name`),
    run,
    ownTemp: value.ownTemp === true,
    timeoutMinutes: value.timeoutMinutes === undefined ? CHECK_TIMEOUT_MINUTES : minutes(value.timeoutMinutes, `${field}.timeoutMinutes`),
    ...(marks ? marksOf(value, field, mode) : {}),
  };
}

function area(value, field, mode) {
  object(value, field, ['label', 'folder', 'paths', 'baselineWhenExists', 'checks']);
  return {
    label: value.label === undefined ? '' : text(value.label, `${field}.label`),
    folder: folder(value.folder, `${field}.folder`),
    paths: list(value.paths, `${field}.paths`, pattern),
    baselineWhenExists: value.baselineWhenExists === undefined ? null : folder(value.baselineWhenExists, `${field}.baselineWhenExists`),
    checks: list(value.checks, `${field}.checks`, (item, at) => check(item, at, mode)),
  };
}

function checksSection(value, hasRemote) {
  object(value, 'checks', ['form', 'always', 'areas', 'priority', 'runOn', 'cloudAtOnce', 'localLimitMinutes']);
  const mode = runOn(value.runOn, hasRemote);
  const effective = mode ?? (hasRemote ? 'hybrid' : 'local');
  return {
    form: check(value.form, 'checks.form', effective, { marks: false }),
    always: list(value.always ?? [], 'checks.always', (item, at) => check(item, at, effective), { empty: true }),
    areas: list(value.areas ?? [], 'checks.areas', (item, at) => area(item, at, effective), { empty: true }),
    priority: priority(value.priority),
    runOn: mode,
    cloudAtOnce: cloudAtOnce(value.cloudAtOnce),
    localLimitMinutes: localLimit(value.localLimitMinutes),
  };
}

function roles(value) {
  const owners = new Map();
  const read = Object.entries(object(value, 'roles')).map(([name, role]) => {
    const field = `roles.${name}`;
    text(name, field, NAME);
    object(role, field, ['folders', 'description', ...ROLE_KEYS]);
    for (const owned of list(role.folders, `${field}.folders`, folder)) {
      if (owners.has(owned)) refuse(`${field}.folders`, `repeats a folder of roles.${owners.get(owned)}`);
      owners.set(owned, name);
    }
    return [name, { folders: role.folders, description: text(role.description, `${field}.description`), ...roleRules(role, field) }];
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
  object(value, 'deviceCheck', ['kind', 'serial', 'url']);
  if (!DEVICE_KINDS.includes(value.kind)) refuse('deviceCheck.kind', unknownKindReason());
  if (value.kind !== KIND.BROWSER && value.url !== undefined) refuse('deviceCheck.url', 'is used only with kind browser');
  if (value.kind === KIND.NONE) return { kind: KIND.NONE };
  if (value.kind === KIND.BROWSER) {
    if (value.serial !== undefined) refuse('deviceCheck.serial', 'is not used with kind browser');
    return { kind: KIND.BROWSER, url: text(value.url, 'deviceCheck.url', WEB_URL) };
  }
  return { kind: KIND.EMULATOR, serial: text(value.serial, 'deviceCheck.serial') };
}

export const LEAD_DECISIONS = ['common', 'lead'];

function decisionFiles(value = LEAD_DECISIONS) {
  const names = list(value, 'decisionFiles', (item, at) => text(item, at, NAME));
  if (LEAD_DECISIONS.some((name) => !names.includes(name))) refuse('decisionFiles', 'must hold the files the Lead reads');
  return [...new Set(names)];
}

/** The name the project gives the sessions of a host, under the new field or the old one, or null. */
function nameOfSessions(raw) {
  if (raw[OLD_NAME_FIELD] === undefined) return raw.sessionName === undefined ? null : sessionName(raw.sessionName, 'sessionName');
  if (raw.sessionName !== undefined) refuse(OLD_NAME_FIELD, 'is the old name of sessionName: keep sessionName alone');
  return sessionName(raw[OLD_NAME_FIELD], OLD_NAME_FIELD);
}

const TOP = ['repository', 'sessionName', OLD_NAME_FIELD, 'project', 'service', 'secretVariables', 'handoffTokens', 'roles', 'agents', 'testers', 'securityPaths', 'secretFiles', 'decisionFiles', 'hooksPath', 'checks', 'dependencies', 'testCases', 'deviceCheck', 'worktrees', 'qa', 'clean', 'form', 'remote', 'tasks', 'liftedBans', 'autoMerge', 'release'];

export function validConfig(raw) {
  object(raw, '', TOP);
  const project = object(raw.project, 'project', ['owner', 'number']);
  if (!Number.isInteger(project.number) || project.number < 1) refuse('project.number', 'must be a whole number above 0');
  const service = object(raw.service, 'service', ['urlVariable', 'tokenVariable']);
  const checks = object(raw.checks, 'checks');
  const testCases = object(raw.testCases, 'testCases', ['folders', 'desktopPaths']);
  const worktrees = object(raw.worktrees, 'worktrees', ['folder', 'copy']);
  const qa = object(raw.qa ?? {}, 'qa', TESTER_GROUPS);
  const roleSet = roles(raw.roles);
  const agentSet = agents(raw.agents, Object.keys(roleSet));
  const device = deviceCheck(raw.deviceCheck);
  return {
    repository: text(raw.repository, 'repository', REPOSITORY),
    sessionName: nameOfSessions(raw),
    project: { owner: text(project.owner, 'project.owner'), number: project.number },
    service: { urlVariable: variable(service.urlVariable, 'service.urlVariable'), tokenVariable: variable(service.tokenVariable, 'service.tokenVariable') },
    secretVariables: list(raw.secretVariables ?? [], 'secretVariables', variable, { empty: true }),
    handoffTokens: handoffTokens(raw.handoffTokens),
    roles: roleSet,
    agents: agentSet,
    testers: testers(raw.testers, agentSet, Object.keys(roleSet), device.kind),
    securityPaths: securityPaths(raw.securityPaths),
    tasks: tasks(raw.tasks),
    liftedBans: liftedBans(raw.liftedBans),
    autoMerge: autoMerge(raw.autoMerge),
    release: releaseSection(raw.release),
    secretFiles: secretFiles(raw.secretFiles),
    decisionFiles: decisionFiles(raw.decisionFiles),
    hooksPath: raw.hooksPath === undefined ? null : folder(raw.hooksPath, 'hooksPath'),
    checks: checksSection(checks, raw.remote !== undefined),
    dependencies: list(raw.dependencies ?? [], 'dependencies', (item, field) => ({ ...step(item, field, ['files']), files: list(item.files, `${field}.files`, folder) }), { empty: true }),
    testCases: { folders: list(testCases.folders, 'testCases.folders', pattern), desktopPaths: list(testCases.desktopPaths ?? [], 'testCases.desktopPaths', pattern, { empty: true }) },
    deviceCheck: device,
    worktrees: { folder: text(worktrees.folder, 'worktrees.folder'), copy: list(worktrees.copy ?? [], 'worktrees.copy', folderPattern, { empty: true }) },
    clean: cleanSection(raw.clean),
    form: raw.form === undefined ? null : formSection(raw.form),
    remote: raw.remote === undefined ? null : remoteSection(raw.remote),
    qa: Object.fromEntries(Object.entries(qa).map(([group, steps]) => [group, list(steps, `qa.${group}`, (item, field) => ({ ...step(item, field, ['missing']), missing: folder(item.missing, `${field}.missing`) }), { empty: true })])),
  };
}

/** The configuration at `root`; with `boardToCome`, one whose board the setup has not made yet, with no project number, is read too. */
export function loadConfig(root, { boardToCome = false } = {}) {
  const file = join(root, CONFIG_FILE);
  if (!existsSync(file)) throw new ConfigMissing(`${CONFIG_FILE}: the file is missing at the root of the project.`);
  let raw;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new ConfigError(`${CONFIG_FILE}: the file is not valid JSON.`);
  }
  const waiting = boardToCome && raw?.project?.number === undefined && typeof raw?.project === 'object';
  return validConfig(waiting ? { ...raw, project: { ...raw.project, number: 1 } } : raw);
}
