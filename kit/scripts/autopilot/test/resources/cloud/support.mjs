// The fixture of the cloud places: the cloud of the sandbox project, a place in it and a reader of the state by holder.

import { readState, request } from '../support.mjs';

export const AWS = 'aws/123456789012/us-east-1';
export const CLOUD = `cloud:${AWS}`;
export const ARN = 'arn:aws:ecs:us-east-1:123456789012:task/autopilot-checks/0123456789abcdef0123456789abcdef';

/** A place of 8 vCPU for a run of 10 min in a cloud that takes 24 at once. */
export function cloudPlace(holder, extra = {}) {
  const { exclusive, ...fields } = request(holder, { resource: CLOUD, machine: AWS, vcpu: 8, capacity: 24, minutes: 10, runnerPid: 3001, ...extra });
  return fields;
}

/** The state of every place in `dir` by its holder. */
export const states = (dir) => Object.fromEntries(readState(dir).map((place) => [place.holder, place.state]));

export const isoAt = (ms) => new Date(ms).toISOString();
