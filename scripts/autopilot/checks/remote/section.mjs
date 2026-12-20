// The remote section of the project's configuration, complete or with an entry of the machine's accounts file in place of the account: where a heavy check runs on AWS Fargate, refused when incomplete or of a size Fargate does not offer.

import { list, object, refuse, text } from '../../config/fields.mjs';

/** The fields that name the account, in the complete section or in an entry of the machine's file. */
export const ACCOUNT_KEYS = ['profile', 'region', 'cluster', 'bucket', 'subnets', 'securityGroup', 'executionRole', 'vcpuAtOnce'];
const PROJECT_KEYS = ['image', 'cpu', 'memory', 'before'];

const ACCOUNT_NUMBER = String.raw`(?<!\d)\d{12}(?!\d)`;
const ENTRY_NAME = new RegExp(`^(?!.*${ACCOUNT_NUMBER})[a-z][a-z0-9-]*$`);
const PROFILE = /^[\w.+@-]+$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const CLUSTER = /^[\w-]{1,255}$/;
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const SUBNET = /^subnet-[0-9a-f]{8,17}$/;
const SECURITY_GROUP = /^sg-[0-9a-f]{8,17}$/;
const ROLE_ARN = /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]+$/;
const REPOSITORY = String.raw`[a-z0-9][a-z0-9._/-]*(:\w[\w.-]{0,127}|@sha256:[0-9a-f]{64})`;
const OWN_IMAGE = new RegExp(`^(?![^:@]*${ACCOUNT_NUMBER})${REPOSITORY}$`);
const REGISTRY_IMAGE = new RegExp(String.raw`^\d{12}\.dkr\.ecr\.[a-z0-9-]+\.amazonaws\.com(\.cn)?/${REPOSITORY}$`);

const GIB = 1024;
export const CPU_UNITS = 1024;

const steps = (from, to, by) => Array.from({ length: (to - from) / by + 1 }, (_, index) => from + index * by);

/** The memory sizes in MiB Fargate offers with each cpu size in ECS units. */
const FARGATE_SIZES = new Map([
  [256, [512, GIB, 2 * GIB]],
  [512, steps(GIB, 4 * GIB, GIB)],
  [1024, steps(2 * GIB, 8 * GIB, GIB)],
  [2048, steps(4 * GIB, 16 * GIB, GIB)],
  [4096, steps(8 * GIB, 30 * GIB, GIB)],
  [8192, steps(16 * GIB, 60 * GIB, 4 * GIB)],
  [16384, steps(32 * GIB, 120 * GIB, 8 * GIB)],
]);

const CPUS = [...FARGATE_SIZES.keys()];
const ANY_MEMORY = new Set([...FARGATE_SIZES.values()].flat());

export const CPU_PROBLEM = `must be ${CPUS.slice(0, -1).join(', ')} or ${CPUS.at(-1)}`;
export const MEMORY_PROBLEM = 'is not a size Fargate offers';

/** Whether `value` is a cpu size of Fargate. */
export const isCpu = (value) => CPUS.includes(value);

/** Whether `value` is a memory size Fargate offers with `cpuUnits`, or with some cpu when that is not given. */
export const isMemory = (value, cpuUnits) => (cpuUnits === undefined ? ANY_MEMORY.has(value) : FARGATE_SIZES.get(cpuUnits).includes(value));

function cpu(value) {
  if (!isCpu(value)) refuse('remote.cpu', CPU_PROBLEM);
  return value;
}

function memory(value, cpuUnits) {
  if (!isMemory(value, cpuUnits)) refuse('remote.memory', cpuUnits === undefined ? MEMORY_PROBLEM : `${MEMORY_PROBLEM} with remote.cpu`);
  return value;
}

/** The vCPU the cloud takes at once as `{ vcpuAtOnce }`, room for one run at least, or nothing when none is set. */
export function capacityField({ vcpuAtOnce }, at, cpuUnits) {
  if (vcpuAtOnce === undefined) return {};
  const one = cpuUnits / CPU_UNITS;
  if (!Number.isFinite(vcpuAtOnce) || vcpuAtOnce < one) refuse(`${at}.vcpuAtOnce`, `must be a number of at least ${one}, the vCPU of one run`);
  return { vcpuAtOnce };
}

/** The names of the account `value` holds, each refused as a field of `at`. */
export const accountFields = (value, at) => ({
  profile: text(value.profile, `${at}.profile`, PROFILE),
  region: text(value.region, `${at}.region`, REGION),
  cluster: text(value.cluster, `${at}.cluster`, CLUSTER),
  bucket: text(value.bucket, `${at}.bucket`, BUCKET),
  subnets: list(value.subnets, `${at}.subnets`, (item, field) => text(item, field, SUBNET)),
  securityGroup: text(value.securityGroup, `${at}.securityGroup`, SECURITY_GROUP),
  executionRole: text(value.executionRole, `${at}.executionRole`, ROLE_ARN),
});

function sizeFields(value) {
  const units = cpu(value.cpu);
  return { cpu: units, memory: memory(value.memory, units) };
}

/** The steps the container runs before every command, as `{ before }`, or nothing when none is set. */
function stepsField({ before }) {
  if (before === undefined) return {};
  return { before: list(before, 'remote.before', (step, at) => list(step, at, (word, field) => text(word, field)), { empty: true }) };
}

function completeSection(value) {
  object(value, 'remote', [...ACCOUNT_KEYS, ...PROJECT_KEYS]);
  const read = { ...accountFields(value, 'remote'), image: text(value.image, 'remote.image', REGISTRY_IMAGE), ...sizeFields(value) };
  return { ...read, ...capacityField(value, 'remote', read.cpu), ...stepsField(value) };
}

function ownImage(value) {
  if (typeof value === 'string' && value.includes('/') && value.split('/')[0].includes('.')) refuse('remote.image', 'must be a repository and a tag with no registry when remote.account is set');
  return text(value, 'remote.image', OWN_IMAGE);
}

/** The section that leaves the names of the account to the entry `account` of the machine's file. */
function shortSection(value) {
  object(value, 'remote', ['account', ...ACCOUNT_KEYS, ...PROJECT_KEYS]);
  const misplaced = ACCOUNT_KEYS.find((key) => Object.hasOwn(value, key));
  if (misplaced) refuse(`remote.${misplaced}`, 'is not used with remote.account');
  const account = text(value.account, 'remote.account', ENTRY_NAME);
  const image = ownImage(value.image);
  const units = Object.hasOwn(value, 'cpu') ? cpu(value.cpu) : undefined;
  const size = Object.hasOwn(value, 'memory') ? memory(value.memory, units) : undefined;
  return { account, image, ...(units === undefined ? {} : { cpu: units }), ...(size === undefined ? {} : { memory: size }), ...stepsField(value) };
}

export const remoteSection = (value) => (Object.hasOwn(object(value, 'remote'), 'account') ? shortSection(value) : completeSection(value));
