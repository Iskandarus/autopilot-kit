// What the configuration holds of AWS Fargate: the names of the account, the image in its registry and the sizes Fargate offers.

import { list, refuse, text } from '../../../../config/fields.mjs';

export const ACCOUNT_KEYS = ['profile', 'region', 'cluster', 'bucket', 'subnets', 'securityGroup', 'executionRole'];

const ACCOUNT_NUMBER = String.raw`(?<!\d)\d{12}(?!\d)`;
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

function ownImage(value) {
  if (typeof value === 'string' && value.includes('/') && value.split('/')[0].includes('.')) refuse('remote.image', 'must be a repository and a tag with no registry when remote.account is set');
  return text(value, 'remote.image', OWN_IMAGE);
}

/** The image of `remote` as `{ image }`: with its registry, or in the `short` form a repository of the account's own. */
export const imageField = ({ image }, { short }) => ({ image: short ? ownImage(image) : text(image, 'remote.image', REGISTRY_IMAGE) });
