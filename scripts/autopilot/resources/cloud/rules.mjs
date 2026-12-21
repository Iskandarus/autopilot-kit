// The rules of the places of a cloud: which resources are one, and which of its waiting places are let in by the vCPU it takes at once.

export const CLOUD = 'cloud:';

export const isCloud = (resource) => String(resource).startsWith(CLOUD);

/** Whether two places are on one machine: the same cloud, or this computer for every other resource. */
export const sameMachine = (one, other) => one.resource === other.resource || (!isCloud(one.resource) && !isCloud(other.resource));

const CPU_UNITS = 1024;

/** The vCPU one run of a `remote` section takes as `{ vcpu }`, with the `capacity` its cloud takes at once when the section sets one. */
export const placeSize = ({ cpu, vcpuAtOnce }) => ({ vcpu: cpu / CPU_UNITS, ...(vcpuAtOnce ? { capacity: vcpuAtOnce } : {}) });

const vcpuOf = ({ vcpu }) => (Number.isFinite(vcpu) && vcpu > 0 ? vcpu : 0);
const capacityOf = ({ capacity }) => (Number.isFinite(capacity) ? capacity : Infinity);

/** Whether `entry` is let in beside the places `held` of its cloud, with the places `before` still waiting before it: one with a capacity once its vCPU fits the strictest capacity among it and the holders and nothing waits before it, one with none at once. */
export function fitsInCloud(entry, held, before) {
  if (capacityOf(entry) === Infinity) return true;
  if (before.length > 0) return false;
  const inside = [entry, ...held];
  return held.length === 0 || inside.reduce((sum, place) => sum + vcpuOf(place), 0) <= Math.min(...inside.map(capacityOf));
}
