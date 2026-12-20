// The rules of the places of a cloud: which resources are one, and which of its waiting places are let in by the vCPU it takes at once.

export const CLOUD = 'cloud:';

export const isCloud = (resource) => String(resource).startsWith(CLOUD);

const CPU_UNITS = 1024;

/** The vCPU one run of a `remote` section takes as `{ vcpu }`, with the `capacity` its cloud takes at once when the section sets one. */
export const placeSize = ({ cpu, vcpuAtOnce }) => ({ vcpu: cpu / CPU_UNITS, ...(vcpuAtOnce ? { capacity: vcpuAtOnce } : {}) });

const vcpuOf = ({ vcpu }) => (Number.isFinite(vcpu) && vcpu > 0 ? vcpu : 0);
const capacityOf = ({ capacity }) => (Number.isFinite(capacity) ? capacity : Infinity);

/** The places of `waiting` to let in beside `held`, in order and none past another: one with a capacity once its vCPU fits the strictest capacity among it and the holders, one with none at once. */
export function admissibleInCloud(held, waiting) {
  const inside = [...held];
  const admitted = [];
  let full = false;
  for (const entry of waiting) {
    const capacity = Math.min(...[entry, ...inside].map(capacityOf));
    const vcpu = [entry, ...inside].reduce((sum, place) => sum + vcpuOf(place), 0);
    const fits = capacityOf(entry) === Infinity || (!full && (inside.length === 0 || vcpu <= capacity));
    if (fits) {
      inside.push(entry);
      admitted.push(entry);
    } else full = true;
  }
  return admitted;
}
