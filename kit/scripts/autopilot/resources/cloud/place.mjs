// The place of one cloud run of a check in the machine's queue: taken before the run, marked while its task may run, and given back at its end or left to the last moment the task may still run.

import { goneMessage, openQueue } from '../queue.mjs';
import { keepAlive } from '../run.mjs';
import { CLOUD } from './rules.mjs';

const MARGIN_MS = 10 * 60 * 1000;
const STARTING = 'starting';

/** What one run named by `fields` asks the queue for on the `machine` of a cloud, where it takes `vcpu` of the `capacity` it has at once, when it sets one. */
export const cloudRequest = ({ machine, vcpu, capacity }, fields) => ({
  resource: `${CLOUD}${machine}`, machine, vcpu, ...(capacity ? { capacity } : {}), ...fields, runnerPid: process.pid,
});

/** Waits in `queue` for a place of one run of `size` named by `fields`, or with `joined` as that call waits for a place joined before; throws when the queue gives none or `signal` ends the wait. The answer names its `resource` and `key`; its `starting` and `started` mark it with its task, answering why they could not or null, and `end(outcome, left)` gives it back, or with `left` keeps it for the task that names. */
export async function takeCloudPlace(size, { queue = openQueue(), joined = null, ...fields }, { signal } = {}) {
  const held = await (joined ? joined({ signal }) : queue.join(cloudRequest(size, fields), { signal }));
  const beating = new AbortController();
  const beat = keepAlive(queue, held, { signal: beating.signal });
  const whyNot = (change) => {
    try {
      return change() ? null : goneMessage(held.key);
    } catch (error) {
      return error.message;
    }
  };
  return {
    resource: held.resource,
    key: held.key,
    starting: (limitMs, livesMs = limitMs + MARGIN_MS) => whyNot(() => queue.mark(held.key, { cloudTask: STARTING, until: new Date(queue.now() + livesMs).toISOString() })),
    started: (task) => whyNot(() => queue.mark(held.key, { cloudTask: task })),
    async end(outcome, left) {
      beating.abort();
      await beat;
      whyNot(() => (left ? queue.mark(held.key, { left }) : queue.release(held.key, outcome)));
    },
  };
}
