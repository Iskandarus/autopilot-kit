// The entry of the machine's accounts file a project names in `remote.account`: read for each run in the cloud, refused with a line that names the field and never a value, and joined with the project's part to a complete section.

import { join } from 'node:path';
import { CONFIG_FILE, ConfigError, object, refuse } from '../../../config/fields.mjs';
import { readText } from '../../../resources/history/files.mjs';
import { resourcesDir } from '../../../resources/store.mjs';
import { providerName, providerOf } from '../providers.mjs';
import { accountKeys, capacityField } from '../section.mjs';

export const ACCOUNTS_FILE = 'cloud-accounts.json';
const THE_FILE = 'the file';
const BYTE_ORDER_MARK = /^\uFEFF/;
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

/** The entry `name`, which has to be of the provider the section `remote` goes to. */
function entryNamed(name, remote) {
  const all = object(entries(), '');
  if (!Object.hasOwn(all, name)) refuse('it', `has no entry ${name}, which remote.account names`);
  const { provider, ...entry } = object(all[name], name);
  if (providerName({ provider }) !== providerName(remote)) refuse(`${name}.provider`, `is not the remote.provider of ${CONFIG_FILE}`);
  const ownField = PROJECT_ONLY.find((key) => Object.hasOwn(entry, key));
  if (ownField) refuse(`${name}.${ownField}`, 'is not a field');
  const keys = [...accountKeys(providerOf(remote)), 'cpu', 'memory'];
  if (Object.keys(entry).some((key) => !keys.includes(key))) refuse(name, `holds a field that is not one of ${keys.join(', ')}`);
  return entry;
}

const inEntry = (text) => `${ACCOUNTS_FILE}: ${text}.`;
const inProject = (text) => `${CONFIG_FILE}: ${text}.`;

/** The cpu and where it comes from, the project's over the entry's. */
function cpuOf(project, entry, name, { isCpu, cpuProblem }) {
  if (project.cpu !== undefined) return { units: project.cpu, own: true };
  if (entry.cpu === undefined) throw new Reason(inEntry(`${name}.cpu is missing, and ${CONFIG_FILE} has no remote.cpu`));
  if (!isCpu(entry.cpu)) refuse(`${name}.cpu`, cpuProblem);
  return { units: entry.cpu, own: false };
}

function memoryOf(project, entry, name, cpu, { isMemory, memoryProblem }) {
  const own = project.memory !== undefined;
  const size = own ? project.memory : entry.memory;
  if (size === undefined) throw new Reason(inEntry(`${name}.memory is missing, and ${CONFIG_FILE} has no remote.memory`));
  if (isMemory(size, cpu.units)) return size;
  if (!own && !cpu.own) refuse(`${name}.memory`, `${memoryProblem} with ${name}.cpu`);
  if (!own) throw new Reason(inEntry(`${name}.memory ${memoryProblem} with remote.cpu of ${CONFIG_FILE}`));
  throw new Reason(inProject(`remote.memory ${memoryProblem} with ${name}.cpu of ${ACCOUNTS_FILE}`));
}

function sizesOf(project, entry, name, { sizes }) {
  const cpu = cpuOf(project, entry, name, sizes);
  return { cpu: cpu.units, memory: memoryOf(project, entry, name, cpu, sizes) };
}

/** The complete section of `remote`: itself, or for one that names an account its part with the entry of the machine's file, field by field. Answers `{ remote, hideNames, account? }`, `hideNames` hiding the names that came from the file, null when none did, and `account` the name of the entry, or `{ reason }` when the file or the entry is at fault. */
export function wholeSection(remote) {
  if (!remote.account) return { remote, hideNames: null };
  const { account: name, image, cpu, memory, ...own } = remote;
  const provider = providerOf(remote);
  try {
    const entry = entryNamed(name, remote);
    const account = provider.accountFields(entry, name);
    const sizes = sizesOf(remote, entry, name, provider);
    const whole = { ...own, ...account, ...(image === undefined ? {} : { image: provider.fullImage(account, image) }), ...sizes, ...capacityField(entry, name, sizes.cpu) };
    return { remote: whole, hideNames: provider.hidesNames(whole), account: name };
  } catch (error) {
    if (error instanceof Reason) return { reason: error.message };
    if (!(error instanceof ConfigError)) throw error;
    return { reason: inEntry(`${error.field} ${error.problem}`) };
  }
}
