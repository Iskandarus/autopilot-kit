// The place a command line of `resources.mjs` asks for: its kind, its minutes and who takes it, or why it is refused.

import { CLOUD, isCloud } from '../cloud/rules.mjs';
import { SHAREABLE, SHORT_MINUTES } from '../kinds.mjs';

export class UsageError extends Error {}

export function number(value, name) {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new UsageError(`--${name} takes a positive number, not ${value}`);
  return parsed;
}

/** The kind of a whole place, also marked alone on this computer so an older kit lets no short place in beside it; throws when the options cannot ask for one on `resource`. */
function wholeKind({ shared, short, alone }, resource) {
  if (shared || short || alone) throw new UsageError('a whole place is not --shared, --short or --alone');
  if (!SHAREABLE.includes(resource) && !isCloud(resource)) throw new UsageError(`only ${SHAREABLE.join(', ')} and ${CLOUD}<machine> are taken whole, not ${resource}`);
  return isCloud(resource) ? { exclusive: false, whole: true } : { exclusive: true, alone: true, whole: true };
}

/** The kind and the minutes of the place the options ask for on `resource`. */
export function kindOf(options, resource) {
  const { exclusive, shared, short, alone, whole } = options;
  const minutes = number(options.minutes, 'minutes');
  if (whole) return { ...wholeKind(options, resource), minutes };
  const shareable = SHAREABLE.includes(resource);
  const only = `only ${SHAREABLE.join(', ')} has`;
  if (short) {
    if (exclusive || shared || alone) throw new UsageError('a short place is not --exclusive, --shared or --alone');
    if (!shareable) throw new UsageError(`${only} short places, not ${resource}`);
    if (minutes > SHORT_MINUTES) throw new UsageError(`a short place is for at most ${SHORT_MINUTES} minutes, not ${minutes}`);
    return { exclusive: false, short: true, minutes: minutes ?? SHORT_MINUTES };
  }
  if (alone && shared) throw new UsageError('a place is --alone or --shared, not both');
  if (exclusive && shared) throw new UsageError('a place is --exclusive or --shared, not both');
  if (alone && !shareable) throw new UsageError(`${only} places that stand alone, not ${resource}`);
  return { exclusive: !shared, alone, minutes };
}

/** The machine of the cloud `resource` a whole place is joined on, by `command`. */
function wholeCloud(resource, command) {
  if (command !== 'join') throw new UsageError(`a whole cloud is taken with join, not with ${command}`);
  const machine = resource.slice(CLOUD.length);
  if (!machine.includes('/')) throw new UsageError(`name the cloud as list shows it, for example ${CLOUD}aws/<account>/<region>, not ${resource}`);
  return { machine };
}

/** The place `command` asks for with `options` on `resource`. */
export function placeOf(options, resource, env, command) {
  if (!resource) throw new UsageError('name the resource, for example cpu, emulator-5554, port:8080 or mouse-keyboard');
  if (isCloud(resource) && !options.whole) throw new UsageError(`a place on ${resource} is taken by the step that runs a check there, not by join or run`);
  const place = {
    resource,
    ...kindOf(options, resource),
    ...(isCloud(resource) ? wholeCloud(resource, command) : {}),
    holder: options.holder ?? env.AUTOPILOT_RESOURCES_HOLDER ?? 'unnamed',
    agent: options.agent,
    project: options.project,
    what: options.what,
    pid: number(options.pid, 'pid'),
  };
  return Object.fromEntries(Object.entries(place).filter(([, value]) => value !== undefined));
}
