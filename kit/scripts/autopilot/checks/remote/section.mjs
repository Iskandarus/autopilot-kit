// The remote section of the project's configuration, complete or with an entry of the machine's accounts file in place of the account: its provider, the fields every provider shares and, read by the provider, the fields of its own.

import { list, object, refuse, text } from '../../config/fields.mjs';
import { placeSize } from '../../resources/cloud/rules.mjs';
import { providerName, providerOf, providers } from './providers.mjs';

const SHARED_KEYS = ['provider', 'vcpuAtOnce', 'image', 'cpu', 'memory', 'before'];
const ENTRY_NAME = /^(?!.*(?<!\d)\d{12}(?!\d))[a-z][a-z0-9-]*$/;

/** The fields an entry of the machine's file holds in place of the project for `provider`, in the complete section fields of the project. */
export const accountKeys = (provider) => [...provider.accountKeys, 'vcpuAtOnce'];

function oneOf(names) {
  const quoted = names.map((name) => `"${name}"`);
  return quoted.length === 1 ? quoted[0] : `${quoted.slice(0, -1).join(', ')} or ${quoted.at(-1)}`;
}

/** The provider `value` names as `{ provider }`, or nothing when it names none. */
function namedProvider(value) {
  if (!Object.hasOwn(value, 'provider')) return {};
  if (!providers.has(value.provider)) refuse('remote.provider', `must be ${oneOf([...providers.keys()])}`);
  return { provider: value.provider };
}

/** Refuses the first field of `value` that is not one of `keys`, with its provider when it belongs to another one. */
function onlyFields(value, keys) {
  const other = Object.keys(value).find((key) => !keys.includes(key));
  const [owner] = [...providers].find(([, { accountKeys: own }]) => own.includes(other)) ?? [];
  if (owner) refuse(`remote.${other}`, `is a field of the provider "${owner}", not of "${providerName(value)}"`);
  object(value, 'remote', keys);
}

function cpu(value, { isCpu, cpuProblem }) {
  if (!isCpu(value)) refuse('remote.cpu', cpuProblem);
  return value;
}

function memory(value, cpuUnits, { isMemory, memoryProblem }) {
  if (!isMemory(value, cpuUnits)) refuse('remote.memory', cpuUnits === undefined ? memoryProblem : `${memoryProblem} with remote.cpu`);
  return value;
}

/** The vCPU the cloud takes at once as `{ vcpuAtOnce }`, room for one run at least, or nothing when none is set. */
export function capacityField({ vcpuAtOnce }, at, cpuUnits) {
  if (vcpuAtOnce === undefined) return {};
  const { vcpu: one } = placeSize({ cpu: cpuUnits });
  if (!Number.isFinite(vcpuAtOnce) || vcpuAtOnce < one) refuse(`${at}.vcpuAtOnce`, `must be a number of at least ${one}, the vCPU of one run`);
  return { vcpuAtOnce };
}

function sizeFields(value, { sizes }) {
  const units = cpu(value.cpu, sizes);
  return { cpu: units, memory: memory(value.memory, units, sizes) };
}

/** The steps the container runs before every command, as `{ before }`, or nothing when none is set. */
function stepsField({ before }) {
  if (before === undefined) return {};
  return { before: list(before, 'remote.before', (step, at) => list(step, at, (word, field) => text(word, field)), { empty: true }) };
}

function completeSection(value, named, provider) {
  onlyFields(value, [...provider.accountKeys, ...SHARED_KEYS]);
  const read = { ...named, ...provider.accountFields(value, 'remote'), ...provider.imageField(value, { short: false }), ...sizeFields(value, provider) };
  return { ...read, ...capacityField(value, 'remote', read.cpu), ...stepsField(value) };
}

/** The section that leaves the names of the account to the entry `account` of the machine's file. */
function shortSection(value, named, provider) {
  onlyFields(value, ['account', ...provider.accountKeys, ...SHARED_KEYS]);
  const misplaced = accountKeys(provider).find((key) => Object.hasOwn(value, key));
  if (misplaced) refuse(`remote.${misplaced}`, 'is not used with remote.account');
  const account = text(value.account, 'remote.account', ENTRY_NAME);
  const image = provider.imageField(value, { short: true });
  const units = Object.hasOwn(value, 'cpu') ? cpu(value.cpu, provider.sizes) : undefined;
  const size = Object.hasOwn(value, 'memory') ? memory(value.memory, units, provider.sizes) : undefined;
  return { ...named, account, ...image, ...(units === undefined ? {} : { cpu: units }), ...(size === undefined ? {} : { memory: size }), ...stepsField(value) };
}

export function remoteSection(value) {
  const named = namedProvider(object(value, 'remote'));
  const read = Object.hasOwn(value, 'account') ? shortSection : completeSection;
  return read(value, named, providerOf(named));
}
