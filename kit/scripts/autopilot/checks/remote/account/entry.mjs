// The entry of the machine's accounts file a project names in `remote.account`: read for each run in the cloud, refused with a line that names the field and never a value, and joined with the project's part to a complete section.

import { join } from 'node:path';
import { CONFIG_FILE, ConfigError, object, refuse } from '../../../config/fields.mjs';
import { readText } from '../../../resources/history/files.mjs';
import { resourcesDir } from '../../../resources/store.mjs';
import { ACCOUNT_KEYS, CPU_PROBLEM, MEMORY_PROBLEM, accountFields, capacityField, isCpu, isMemory } from '../section.mjs';

export const ACCOUNTS_FILE = 'cloud-accounts.json';
const THE_FILE = 'the file';
const BYTE_ORDER_MARK = /^\uFEFF/;
const ENTRY_KEYS = [...ACCOUNT_KEYS, 'cpu', 'memory'];
const PROJECT_ONLY = ['before'];

/** A reason that names the file of its own field, so it is the whole line. */
class Reason extends Error {}

function fileText() {
  try {
    return readText(join(resourcesDir(), ACCOUNTS_FILE));
  } catch (error) {
    return refuse(THE_FILE, `could not be read (${error.code})`);
  }
}

function entries() {
  const text = fileText();
  if (text === null) refuse(THE_FILE, "is missing in the folder of the machine's shared files");
  try {
    return JSON.parse(text.replace(BYTE_ORDER_MARK, ''));
  } catch {
    return refuse(THE_FILE, 'is not valid JSON');
  }
}

function entryNamed(name) {
  const all = object(entries(), '');
  if (!Object.hasOwn(all, name)) refuse('it', `has no entry ${name}, which remote.account names`);
  const entry = object(all[name], name);
  const ownField = PROJECT_ONLY.find((key) => Object.hasOwn(entry, key));
  if (ownField) refuse(`${name}.${ownField}`, 'is not a field');
  if (Object.keys(entry).some((key) => !ENTRY_KEYS.includes(key))) refuse(name, `holds a field that is not one of ${ENTRY_KEYS.join(', ')}`);
  return entry;
}

/** The registry of the account in its region, as ECR names it. */
function registryOf({ executionRole, region }) {
  const [, partition, , , account] = executionRole.split(':');
  return `${account}.dkr.ecr.${region}.amazonaws.com${partition === 'aws-cn' ? '.cn' : ''}`;
}

const inEntry = (text) => `${ACCOUNTS_FILE}: ${text}.`;
const inProject = (text) => `${CONFIG_FILE}: ${text}.`;

/** The cpu and where it comes from, the project's over the entry's. */
function cpuOf(project, entry, name) {
  if (project.cpu !== undefined) return { units: project.cpu, own: true };
  if (entry.cpu === undefined) throw new Reason(inEntry(`${name}.cpu is missing, and ${CONFIG_FILE} has no remote.cpu`));
  if (!isCpu(entry.cpu)) refuse(`${name}.cpu`, CPU_PROBLEM);
  return { units: entry.cpu, own: false };
}

function memoryOf(project, entry, name, cpu) {
  const own = project.memory !== undefined;
  const size = own ? project.memory : entry.memory;
  if (size === undefined) throw new Reason(inEntry(`${name}.memory is missing, and ${CONFIG_FILE} has no remote.memory`));
  if (isMemory(size, cpu.units)) return size;
  if (!own && !cpu.own) refuse(`${name}.memory`, `${MEMORY_PROBLEM} with ${name}.cpu`);
  if (!own) throw new Reason(inEntry(`${name}.memory ${MEMORY_PROBLEM} with remote.cpu of ${CONFIG_FILE}`));
  throw new Reason(inProject(`remote.memory ${MEMORY_PROBLEM} with ${name}.cpu of ${ACCOUNTS_FILE}`));
}

function sizesOf(project, entry, name) {
  const cpu = cpuOf(project, entry, name);
  return { cpu: cpu.units, memory: memoryOf(project, entry, name, cpu) };
}

/** The complete section of `remote`: itself, or for one that names an account its part with the entry of the machine's file, field by field. Answers `{ remote, fromFile }`, or `{ reason }` when the file or the entry is at fault. */
export function wholeSection(remote) {
  if (!remote.account) return { remote, fromFile: false };
  const { account: name, image, before } = remote;
  try {
    const entry = entryNamed(name);
    const account = accountFields(entry, name);
    const sizes = sizesOf(remote, entry, name);
    return { remote: { ...account, image: `${registryOf(account)}/${image}`, ...sizes, ...capacityField(entry, name, sizes.cpu), ...(before === undefined ? {} : { before }) }, fromFile: true };
  } catch (error) {
    if (error instanceof Reason) return { reason: error.message };
    if (!(error instanceof ConfigError)) throw error;
    return { reason: inEntry(`${error.field} ${error.problem}`) };
  }
}
