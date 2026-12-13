// The remote section of the project's configuration: where a heavy check runs on AWS Fargate, refused when incomplete or of a size Fargate does not offer.

import { list, object, refuse, text } from '../../config/fields.mjs';

const KEYS = ['profile', 'region', 'cluster', 'bucket', 'subnets', 'securityGroup', 'executionRole', 'image', 'cpu', 'memory', 'vcpuAtOnce'];

const PROFILE = /^[\w.+@-]+$/;
const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;
const CLUSTER = /^[\w-]{1,255}$/;
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const SUBNET = /^subnet-[0-9a-f]{8,17}$/;
const SECURITY_GROUP = /^sg-[0-9a-f]{8,17}$/;
const ROLE_ARN = /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]+$/;
const IMAGE = /^\d{12}\.dkr\.ecr\.[a-z0-9-]+\.amazonaws\.com(\.cn)?\/[a-z0-9][a-z0-9._/-]*(:\w[\w.-]{0,127}|@sha256:[0-9a-f]{64})$/;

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

function cpu(value) {
  if (!CPUS.includes(value)) refuse('remote.cpu', `must be ${CPUS.slice(0, -1).join(', ')} or ${CPUS.at(-1)}`);
  return value;
}

function memory(value, cpuUnits) {
  if (!FARGATE_SIZES.get(cpuUnits).includes(value)) refuse('remote.memory', 'is not a size Fargate offers with remote.cpu');
  return value;
}

/** The vCPU the cloud takes at once, when the project sets it: room for one run at least. */
function vcpuAtOnce(value, cpuUnits) {
  const one = cpuUnits / CPU_UNITS;
  if (!Number.isFinite(value) || value < one) refuse('remote.vcpuAtOnce', `must be a number of at least ${one}, the vCPU of one run`);
  return value;
}

export function remoteSection(value) {
  object(value, 'remote', KEYS);
  const read = {
    profile: text(value.profile, 'remote.profile', PROFILE),
    region: text(value.region, 'remote.region', REGION),
    cluster: text(value.cluster, 'remote.cluster', CLUSTER),
    bucket: text(value.bucket, 'remote.bucket', BUCKET),
    subnets: list(value.subnets, 'remote.subnets', (item, field) => text(item, field, SUBNET)),
    securityGroup: text(value.securityGroup, 'remote.securityGroup', SECURITY_GROUP),
    executionRole: text(value.executionRole, 'remote.executionRole', ROLE_ARN),
    image: text(value.image, 'remote.image', IMAGE),
    cpu: cpu(value.cpu),
  };
  return { ...read, memory: memory(value.memory, read.cpu), ...(value.vcpuAtOnce === undefined ? {} : { vcpuAtOnce: vcpuAtOnce(value.vcpuAtOnce, read.cpu) }) };
}
