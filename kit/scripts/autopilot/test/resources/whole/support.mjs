// The fixture of the whole places: a queue on a stepped clock, a place on a device, and the command called as a session does, waiting included.

import { fakeClock } from '../../support/clock/fake-clock.mjs';
import { openQueue } from '../../../resources/queue.mjs';
import { command } from '../short/support.mjs';
import { request, settled, setup, turns } from '../support.mjs';

export const DEVICE = 'emulator-5554';

export const device = (holder, extra = {}) => request(holder, { resource: DEVICE, ...extra });
export const whole = (holder, extra = {}) => request(holder, { alone: true, whole: true, ...extra });

/** `setup()` on a clock that only `advance` and `wait` move. */
export const steppedSetup = () => setup({ clock: fakeClock({ stepped: true }) });

/** One more queue on the files of `parts`, as a process started in the place of `key` opens it. */
export const queueInside = ({ dir, clock }, key) => openQueue({ dir, now: clock.now, sleep: clock.sleep, alive: () => true, watch: null, inside: key });

/** `join` with `argv` by `holder`, tracked while it waits; its place is joined when this answers. */
export async function joining(parts, holder, argv) {
  const tracked = settled(command(['join', ...argv, '--holder', holder], parts));
  await turns(3);
  return tracked;
}

/** The place the settled `join` printed. */
export const printedPlace = async (tracked) => JSON.parse((await tracked.promise).out);
